"""asyncio.Lock replacement that serves waiters earliest-request-deadline first (#558).

A study screen takes the E5 lock up to three times (Stage 1, Stage 2 E5, body re-check). With a FIFO
lock every re-entry goes to the back of the queue, so under a burst all requests advance together and
most of them miss the analysis budget. Ordering waiters by the request deadline lets requests that are
already in progress finish first; tracking EMA hold time also enables queue fast-fail when an incoming
request cannot plausibly finish within its remaining budget.
"""
from __future__ import annotations

import asyncio
from contextvars import ContextVar
import heapq
import itertools
import math
import time

# Monotonic deadline of the analysis request running in the current task (inf when unset).
REQUEST_DEADLINE: ContextVar[float] = ContextVar("REQUEST_DEADLINE", default=math.inf)
_HOLD_EMA_ALPHA = 0.3
_FAST_FAIL_MIN_AHEAD = 2


class DeadlineLock:
    """Drop-in for ``asyncio.Lock`` (acquire/release/locked/async with) with EDF and queue-wait EMA."""

    def __init__(self) -> None:
        self._locked = False
        self._waiters: list[tuple[float, int, asyncio.Future[bool]]] = []
        self._seq = itertools.count()
        self._acquired_at: float | None = None
        self._avg_hold_seconds: float = 0.0

    def locked(self) -> bool:
        return self._locked

    @property
    def avg_hold_seconds(self) -> float:
        return self._avg_hold_seconds

    def pending_waiters(self) -> int:
        return sum(1 for _, _, fut in self._waiters if not fut.done())

    def estimated_wait_seconds(self, deadline: float | None = None) -> float:
        """Estimated queue + own-execution time for a waiter with ``deadline``.

        Returns 0.0 until the lock is contended by at least ``_FAST_FAIL_MIN_AHEAD`` earlier waiters
        and at least one real hold duration has been observed, so low concurrency never fast-fails.
        """
        if not self._locked or self._avg_hold_seconds <= 0.0:
            return 0.0
        target = REQUEST_DEADLINE.get() if deadline is None else deadline
        ahead = sum(1 for d, _, fut in self._waiters if not fut.done() and d <= target)
        if ahead < _FAST_FAIL_MIN_AHEAD:
            return 0.0
        elapsed = (time.monotonic() - self._acquired_at) if self._acquired_at is not None else 0.0
        current_remaining = max(0.0, self._avg_hold_seconds - elapsed)
        return current_remaining + (ahead + 1) * self._avg_hold_seconds

    def _record_hold(self, now: float) -> None:
        if self._acquired_at is None:
            return
        duration = max(0.0, now - self._acquired_at)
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

    def release(self) -> None:
        if not self._locked:
            raise RuntimeError("Lock is not acquired.")
        now = time.monotonic()
        self._record_hold(now)
        while self._waiters:
            _, _, fut = heapq.heappop(self._waiters)
            if not fut.done():
                self._acquired_at = now
                fut.set_result(True)  # hand-off: the lock stays held by the next waiter
                return
        self._acquired_at = None
        self._locked = False

    async def __aenter__(self) -> None:
        await self.acquire()

    async def __aexit__(self, *exc) -> None:
        self.release()
