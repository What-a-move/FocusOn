"""asyncio.Lock replacement that serves waiters earliest-request-deadline first (#558).

A study screen takes the E5 lock up to three times (Stage 1, Stage 2 E5, body re-check). With a FIFO
lock every re-entry goes to the back of the queue, so under a burst all requests advance together and
most of them miss the analysis budget. Ordering waiters by the request deadline lets requests that are
already in progress finish first; the model work and the decisions are unchanged.
"""
from __future__ import annotations

import asyncio
from contextvars import ContextVar
import heapq
import itertools
import math

# Monotonic deadline of the analysis request running in the current task (inf when unset).
REQUEST_DEADLINE: ContextVar[float] = ContextVar("REQUEST_DEADLINE", default=math.inf)


class DeadlineLock:
    """Drop-in for ``asyncio.Lock`` (acquire/release/locked/async with)."""

    def __init__(self) -> None:
        self._locked = False
        self._waiters: list[tuple[float, int, asyncio.Future[bool]]] = []
        self._seq = itertools.count()

    def locked(self) -> bool:
        return self._locked

    async def acquire(self) -> bool:
        if not self._locked and not any(not fut.done() for _, _, fut in self._waiters):
            self._locked = True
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
        while self._waiters:
            _, _, fut = heapq.heappop(self._waiters)
            if not fut.done():
                fut.set_result(True)  # hand-off: the lock stays held by the next waiter
                return
        self._locked = False

    async def __aenter__(self) -> None:
        await self.acquire()

    async def __aexit__(self, *exc) -> None:
        self.release()
