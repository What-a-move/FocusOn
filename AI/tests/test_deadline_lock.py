"""#558: E5 lock waiters are served by request deadline so in-flight requests finish first."""
from __future__ import annotations

import asyncio

import pytest

from AI.src.models.screen_activity.deadline_lock import REQUEST_DEADLINE, DeadlineLock


def test_waiters_are_served_earliest_deadline_first():
    async def scenario():
        lock = DeadlineLock()
        order: list[str] = []
        await lock.acquire()

        async def waiter(name: str, deadline: float):
            REQUEST_DEADLINE.set(deadline)
            async with lock:
                order.append(name)

        tasks = [asyncio.create_task(waiter("late", 30.0)), asyncio.create_task(waiter("early", 10.0)),
                 asyncio.create_task(waiter("middle", 20.0))]
        await asyncio.sleep(0)
        lock.release()
        await asyncio.gather(*tasks)
        return order, lock.locked()

    order, locked = asyncio.run(scenario())
    assert order == ["early", "middle", "late"]
    assert locked is False


def test_same_deadline_keeps_arrival_order():
    async def scenario():
        lock = DeadlineLock()
        order: list[int] = []
        await lock.acquire()

        async def waiter(i: int):
            async with lock:
                order.append(i)

        tasks = [asyncio.create_task(waiter(i)) for i in range(4)]
        await asyncio.sleep(0)
        lock.release()
        await asyncio.gather(*tasks)
        return order

    assert asyncio.run(scenario()) == [0, 1, 2, 3]


def test_cancelled_waiter_does_not_block_the_queue():
    async def scenario():
        lock = DeadlineLock()
        order: list[str] = []
        await lock.acquire()

        async def waiter(name: str, deadline: float):
            REQUEST_DEADLINE.set(deadline)
            async with lock:
                order.append(name)

        cancelled = asyncio.create_task(waiter("cancelled", 1.0))
        survivor = asyncio.create_task(waiter("survivor", 2.0))
        await asyncio.sleep(0)
        cancelled.cancel()
        await asyncio.sleep(0)
        lock.release()
        await survivor
        with pytest.raises(asyncio.CancelledError):
            await cancelled
        return order, lock.locked()

    order, locked = asyncio.run(scenario())
    assert order == ["survivor"]
    assert locked is False


def test_timeout_while_waiting_releases_nothing_it_did_not_hold():
    async def scenario():
        lock = DeadlineLock()
        await lock.acquire()
        with pytest.raises(TimeoutError):
            async with asyncio.timeout(0.01):
                await lock.acquire()
        lock.release()
        await asyncio.wait_for(lock.acquire(), timeout=1)
        lock.release()
        return lock.locked()

    assert asyncio.run(scenario()) is False


def test_release_without_acquire_raises():
    with pytest.raises(RuntimeError):
        DeadlineLock().release()


def test_app_uses_deadline_lock():
    from fastapi.testclient import TestClient

    from AI.src.main import create_app

    app = create_app(api_key="local-test-key-only-0123456789abcdef", classifier_factory=lambda: None,
                     jev_goal_matcher_factory=None)
    with TestClient(app):
        assert isinstance(app.state.activity_lock, DeadlineLock)


def test_deadline_lock_fast_fail_only_when_saturated_and_allowed():
    import time

    from AI.src.models.screen_activity.goal_match import _run_locked_budgeted

    async def scenario():
        lock = DeadlineLock()
        # Cold start (no hold observed yet): never estimates saturation.
        await lock.acquire()
        assert lock.estimated_wait_seconds(time.monotonic() + 1.0) == 0.0
        await asyncio.sleep(0.06)
        lock.release()
        assert lock.avg_hold_seconds >= 0.04

        # Hold lock and queue 2 earlier waiters so queue wait exceeds a tight budget.
        await lock.acquire()
        now = time.monotonic()

        async def queued_waiter(dl: float):
            REQUEST_DEADLINE.set(dl)
            async with lock:
                pass

        t1 = asyncio.create_task(queued_waiter(now + 0.05))
        t2 = asyncio.create_task(queued_waiter(now + 0.06))
        await asyncio.sleep(0)

        tight_deadline = now + 0.10
        assert lock.estimated_wait_seconds(tight_deadline) > 0.10
        with pytest.raises(asyncio.TimeoutError, match="LOCK_QUEUE_SATURATED"):
            await _run_locked_budgeted(lock, tight_deadline, lambda: "never", allow_fast_fail=True)

        # Clean up waiters.
        lock.release()
        await asyncio.gather(t1, t2)

    asyncio.run(scenario())
