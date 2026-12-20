"""asyncio.Lock replacement with earliest-deadline ordering and dynamic micro-batching (#558, #564).

A study screen uses E5 in Stage 1 and Stage 2 (plus optional FAR body re-check). Ordering waiters by
request deadline lets in-flight requests finish first; dynamic micro-batching (`run_batched`) drains
concurrent Stage 1 / Stage 2 E5 waiters in a single batched threadpool forward pass instead of serial
single-item PyTorch calls, slashing queue wait under bursts while adding zero delay at concurrency 1.
"""
from __future__ import annotations

import asyncio
from collections.abc import Callable, Hashable
from contextvars import ContextVar
from dataclasses import dataclass, field
import heapq
import itertools
import math
import time
from typing import Any, TypeVar

from starlette.concurrency import run_in_threadpool

# Monotonic deadline of the analysis request running in the current task (inf when unset).
REQUEST_DEADLINE: ContextVar[float] = ContextVar("REQUEST_DEADLINE", default=math.inf)
_HOLD_EMA_ALPHA = 0.3
_FAST_FAIL_MIN_AHEAD = 2
_MIN_BUDGET_SECONDS = 0.05
DEFAULT_MAX_BATCH_SIZE = 4

T = TypeVar("T")
R = TypeVar("R")


@dataclass(order=True)
class _BatchEntry:
    deadline: float
    seq: int
    batch_key: Hashable = field(compare=False)
    batch_fn: Callable[[list[Any]], list[Any]] = field(compare=False)
    max_batch_size: int = field(compare=False)
    item: Any = field(compare=False)
    future: asyncio.Future[Any] = field(compare=False)
    expired: bool = field(default=False, compare=False)
    started: bool = field(default=False, compare=False)


class DeadlineLock:
    """Drop-in for ``asyncio.Lock`` with EDF scheduling, queue-wait EMA, and micro-batching."""

    def __init__(self) -> None:
        self._locked = False
        self._waiters: list[tuple[float, int, asyncio.Future[bool]]] = []
        self._batch_heap: list[_BatchEntry] = []
        self._drainer_task: asyncio.Task[None] | None = None
        self._seq = itertools.count()
        self._acquired_at: float | None = None
        self._avg_hold_seconds: float = 0.0

    def locked(self) -> bool:
        return self._locked

    @property
    def avg_hold_seconds(self) -> float:
        return self._avg_hold_seconds

    def pending_waiters(self) -> int:
        raw = sum(1 for _, _, fut in self._waiters if not fut.done())
        batched = sum(1 for entry in self._batch_heap if not entry.expired and not entry.started and not entry.future.done())
        return raw + batched

    def estimated_wait_seconds(self, deadline: float | None = None) -> float:
        """Estimated queue + own-execution time for a waiter with ``deadline``.

        Returns 0.0 until the lock is contended by at least ``_FAST_FAIL_MIN_AHEAD`` earlier waiters
        and at least one real hold duration has been observed, so low concurrency never fast-fails.
        """
        if not self._locked or self._avg_hold_seconds <= 0.0:
            return 0.0
        target = REQUEST_DEADLINE.get() if deadline is None else deadline
        ahead_raw = sum(1 for d, _, fut in self._waiters if not fut.done() and d <= target)
        # Exclude the drainer's single acquire waiter if the drainer is waiting on raw acquire,
        # and count unstarted batch entries directly at their amortized per-item hold rate.
        drainer_waiting = 1 if (self._drainer_task is not None and not self._drainer_task.done() and ahead_raw > 0 and self._batch_heap) else 0
        ahead_batched = sum(
            1
            for entry in self._batch_heap
            if not entry.expired and not entry.started and not entry.future.done() and entry.deadline <= target
        )
        ahead = max(0, ahead_raw - drainer_waiting) + ahead_batched
        if ahead < _FAST_FAIL_MIN_AHEAD:
            return 0.0
        elapsed = (time.monotonic() - self._acquired_at) if self._acquired_at is not None else 0.0
        current_remaining = max(0.0, self._avg_hold_seconds - elapsed)
        return current_remaining + (ahead + 1) * self._avg_hold_seconds

    def _record_hold(self, now: float, batch_count: int = 1) -> None:
        if self._acquired_at is None:
            return
        duration = max(0.0, now - self._acquired_at) / max(1, batch_count)
        if self._avg_hold_seconds <= 0.0:
            self._avg_hold_seconds = duration
        else:
            self._avg_hold_seconds = (
                (1.0 - _HOLD_EMA_ALPHA) * self._avg_hold_seconds + _HOLD_EMA_ALPHA * duration
            )

    async def acquire(self) -> bool:
        if not self._locked and not any(not fut.done() for _, _, fut in self._waiters):
            self._locked = True
            self._acquired_at = time.monotonic()
            return True
        fut: asyncio.Future[bool] = asyncio.get_running_loop().create_future()
        heapq.heappush(self._waiters, (REQUEST_DEADLINE.get(), next(self._seq), fut))
        try:
            await fut
        except BaseException:
            if fut.done() and not fut.cancelled():
                # The lock was handed over just before cancellation: pass it on.
                self.release()
            else:
                fut.cancel()
            raise
        return True

    def _release_amortized(self, batch_count: int = 1) -> None:
        if not self._locked:
            raise RuntimeError("Lock is not acquired.")
        now = time.monotonic()
        self._record_hold(now, batch_count=batch_count)
        while self._waiters:
            _, _, fut = heapq.heappop(self._waiters)
            if not fut.done():
                self._acquired_at = now
                fut.set_result(True)  # hand-off: the lock stays held by the next waiter
                return
        self._acquired_at = None
        self._locked = False

    def release(self) -> None:
        self._release_amortized(1)

    def _prune_batch_heap(self, now: float) -> None:
        while self._batch_heap:
            top = self._batch_heap[0]
            if top.expired or top.future.done():
                heapq.heappop(self._batch_heap)
                continue
            if (top.deadline - now) <= _MIN_BUDGET_SECONDS:
                heapq.heappop(self._batch_heap)
                top.expired = True
                if not top.future.done():
                    top.future.set_exception(asyncio.TimeoutError("STAGE_BUDGET_EXHAUSTED"))
                continue
            break

    async def _drain_batches(self) -> None:
        # Yield one event-loop turn so simultaneous burst arrivals coalesce into the first batch.
        await asyncio.sleep(0)
        try:
            while True:
                self._prune_batch_heap(time.monotonic())
                if not self._batch_heap:
                    return
                head = self._batch_heap[0]
                token = REQUEST_DEADLINE.set(head.deadline)
                try:
                    await self.acquire()
                finally:
                    REQUEST_DEADLINE.reset(token)

                batch: list[_BatchEntry] = []
                try:
                    self._prune_batch_heap(time.monotonic())
                    if self._batch_heap:
                        first = heapq.heappop(self._batch_heap)
                        first.started = True
                        batch.append(first)
                        target_key = first.batch_key
                        limit = max(1, first.max_batch_size)
                        deferred: list[_BatchEntry] = []
                        now = time.monotonic()
                        while self._batch_heap and len(batch) < limit:
                            cand = heapq.heappop(self._batch_heap)
                            if cand.expired or cand.future.done():
                                continue
                            if (cand.deadline - now) <= _MIN_BUDGET_SECONDS:
                                cand.expired = True
                                cand.future.set_exception(asyncio.TimeoutError("STAGE_BUDGET_EXHAUSTED"))
                                continue
                            if cand.batch_key == target_key:
                                cand.started = True
                                batch.append(cand)
                            else:
                                deferred.append(cand)
                        for item in deferred:
                            heapq.heappush(self._batch_heap, item)

                    if batch:
                        items = [entry.item for entry in batch]
                        try:
                            results = await run_in_threadpool(batch[0].batch_fn, items)
                        except Exception as exc:
                            if len(batch) == 1:
                                if not batch[0].future.done():
                                    batch[0].future.set_exception(exc)
                            else:
                                # Isolate per-item validation/preprocessing errors so one bad request
                                # does not fail unrelated requests sharing the same microbatch.
                                for entry in batch:
                                    if entry.future.done():
                                        continue
                                    try:
                                        single_results = await run_in_threadpool(entry.batch_fn, [entry.item])
                                    except Exception as item_exc:
                                        if not entry.future.done():
                                            entry.future.set_exception(item_exc)
                                    else:
                                        if not entry.future.done():
                                            entry.future.set_result(single_results[0])
                        except BaseException as exc:
                            for entry in batch:
                                if not entry.future.done():
                                    entry.future.set_exception(exc)
                            raise
                        else:
                            for entry, res in zip(batch, results, strict=True):
                                if not entry.future.done():
                                    entry.future.set_result(res)
                finally:
                    self._release_amortized(max(1, len(batch)))
        finally:
            self._drainer_task = None
            if any(not e.expired and not e.future.done() for e in self._batch_heap):
                self._drainer_task = asyncio.get_running_loop().create_task(self._drain_batches())

    async def run_batched(
        self,
        deadline: float | None,
        batch_key: Hashable,
        batch_fn: Callable[[list[T]], list[R]],
        item: T,
        *,
        max_batch_size: int = DEFAULT_MAX_BATCH_SIZE,
        allow_fast_fail: bool = False,
    ) -> R:
        """Execute ``item`` via ``batch_fn`` under this lock, coalescing concurrent same-key waiters."""
        eff_deadline = math.inf if deadline is None else deadline
        if deadline is not None:
            remaining = deadline - time.monotonic()
            if remaining <= _MIN_BUDGET_SECONDS:
                raise asyncio.TimeoutError("LOCK_BUDGET_EXHAUSTED")
            if allow_fast_fail and self.estimated_wait_seconds(deadline) > remaining:
                raise asyncio.TimeoutError("LOCK_QUEUE_SATURATED")

        loop = asyncio.get_running_loop()
        fut: asyncio.Future[R] = loop.create_future()
        entry = _BatchEntry(
            deadline=eff_deadline,
            seq=next(self._seq),
            batch_key=batch_key,
            batch_fn=batch_fn,
            max_batch_size=max_batch_size,
            item=item,
            future=fut,
        )
        heapq.heappush(self._batch_heap, entry)
        if self._drainer_task is None or self._drainer_task.done():
            self._drainer_task = loop.create_task(self._drain_batches())

        if deadline is None:
            return await fut

        remaining = deadline - time.monotonic()
        if remaining <= _MIN_BUDGET_SECONDS:
            if not entry.started:
                entry.expired = True
            fut.add_done_callback(lambda t: t.exception() if not t.cancelled() else None)
            raise asyncio.TimeoutError("STAGE_BUDGET_EXHAUSTED")
        try:
            return await asyncio.wait_for(asyncio.shield(fut), timeout=remaining)
        except BaseException:
            if not entry.started:
                entry.expired = True
            fut.add_done_callback(lambda t: t.exception() if not t.cancelled() else None)
            raise

    async def __aenter__(self) -> None:
        await self.acquire()

    async def __aexit__(self, *exc) -> None:
        self.release()
