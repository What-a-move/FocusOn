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


def test_run_batched_coalesces_burst_in_deadline_order_and_bounds_batch_size():
    import time

    async def scenario():
        lock = DeadlineLock()
        observed_batches: list[list[str]] = []

        def batch_fn(items: list[str]) -> list[str]:
            observed_batches.append(list(items))
            time.sleep(0.02)
            return [f"ok:{item}" for item in items]

        now = time.monotonic()
        # Launch 10 concurrent items with staggered deadlines and max_batch_size=4 -> batches of [4, 4, 2]
        names_and_dls = [
            ("r9", now + 2.9),
            ("r1", now + 2.1),
            ("r5", now + 2.5),
            ("r3", now + 2.3),
            ("r7", now + 2.7),
            ("r2", now + 2.2),
            ("r8", now + 2.8),
            ("r4", now + 2.4),
            ("r10", now + 3.0),
            ("r6", now + 2.6),
        ]
        tasks = [
            asyncio.create_task(
                lock.run_batched(dl, "stage1", batch_fn, name, max_batch_size=4)
            )
            for name, dl in names_and_dls
        ]
        results = await asyncio.gather(*tasks)
        return results, observed_batches, lock.locked()

    results, batches, still_locked = asyncio.run(scenario())
    assert results == [f"ok:{n}" for n in ("r9", "r1", "r5", "r3", "r7", "r2", "r8", "r4", "r10", "r6")]
    assert [len(b) for b in batches] == [4, 4, 2]
    # Flattened execution order must strictly follow earliest-deadline-first.
    assert [item for b in batches for item in b] == [f"r{i}" for i in range(1, 11)]
    assert still_locked is False


def test_run_batched_skips_expired_waiter_and_keeps_lock_on_in_flight_timeout():
    import time

    async def scenario():
        lock = DeadlineLock()
        executed: list[str] = []

        def slow_batch_fn(items: list[str]) -> list[str]:
            executed.append(",".join(items))
            time.sleep(0.18)
            return [f"done:{x}" for x in items]

        now = time.monotonic()
        # First batch holds lock for ~180ms; second item has 70ms budget so it expires while queued.
        t_first = asyncio.create_task(lock.run_batched(now + 1.5, "k1", slow_batch_fn, "first", max_batch_size=1))
        await asyncio.sleep(0.01)
        t_expired = asyncio.create_task(lock.run_batched(time.monotonic() + 0.07, "k1", slow_batch_fn, "expired", max_batch_size=1))
        t_survivor = asyncio.create_task(lock.run_batched(now + 1.6, "k1", slow_batch_fn, "survivor", max_batch_size=1))

        with pytest.raises((TimeoutError, asyncio.TimeoutError)):
            await t_expired
        # First worker is still running so lock must remain held right after t_expired times out.
        locked_mid_flight = lock.locked()
        res_first, res_survivor = await asyncio.gather(t_first, t_survivor)
        return res_first, res_survivor, executed, locked_mid_flight, lock.locked()

    r1, r2, executed, locked_mid, locked_end = asyncio.run(scenario())
    assert (r1, r2) == ("done:first", "done:survivor")
    assert executed == ["first", "survivor"]
    assert locked_mid is True
    assert locked_end is False
