"""Keep the test suite offline.

Screen transfer to TypeSafe JEV is on by default (#377). Tests that build the app
without injecting a fake matcher would otherwise send fixture screens to the real
service whenever AI/.env holds a TYPESAFE_API_KEY.
"""
import sys

import pytest


def _clear_settings_cache():
    for name in ("AI.src.config", "src.config"):
        module = sys.modules.get(name)
        # Some tests replace get_settings with a plain function.
        clear = getattr(getattr(module, "get_settings", None), "cache_clear", None)
        if clear is not None:
            clear()


@pytest.fixture(autouse=True)
def _no_real_screen_transfer(monkeypatch):
    monkeypatch.setenv("SCREEN_JEV_TRANSFER_ENABLED", "false")
    _clear_settings_cache()
    yield
    _clear_settings_cache()
