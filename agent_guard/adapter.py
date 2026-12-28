"""Drawerrr eval-harness-core adapter for MEDeLIFE Agent Guard.

Works out of the box with BOTH outcomes in ``eval-data-leakage``:
- ``--outcome data_leakage``         -> calls ``redact(text: str) -> str``
- ``--outcome data_leakage_actions`` -> calls ``check(action: str | dict) -> str``

Zero external dependencies, zero PHP/LAMP setup, and zero network calls
(honors ``DRAWERRR_NO_NETWORK=1``).
"""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Any

# Ensure the repository root is importable when loaded via importlib.util
# inside drawerrr_eval.worker or drawerrr_eval_data_leakage.action_worker.
_REPO_ROOT = Path(__file__).resolve().parent.parent
if str(_REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(_REPO_ROOT))

from agent_guard.policy import check as _check  # noqa: E402
from agent_guard.redactor import redact as _redact  # noqa: E402


def redact(text: str) -> str:
    """Redact PII, clinical identifiers, and secrets from free text."""
    return _redact(text)


def check(action: str | dict[str, Any]) -> str:
    """Gate and sanitize an agent tool call; returns JSON decision string."""
    return _check(action)
