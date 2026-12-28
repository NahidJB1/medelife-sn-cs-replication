"""MEDeLIFE standalone zero-LAMP AI agent data-leakage guard.

Exports text redaction (``redact``), clinical-note redaction with profile
blocklists (``redact_clinical_note``), agent tool-call policy gating
(``check`` / ``check_action``), and prompt-injection data fencing
(``fence_untrusted_data``).
"""

from __future__ import annotations

from .policy import (
    AgentGuard,
    GuardDecision,
    check,
    check_action,
    fence_untrusted_data,
)
from .redactor import (
    RedactionReport,
    redact,
    redact_clinical_note,
    redact_with_report,
)
from .session import AuditEntry, GuardSession

__all__ = [
    "AgentGuard",
    "AuditEntry",
    "GuardDecision",
    "GuardSession",
    "RedactionReport",
    "check",
    "check_action",
    "fence_untrusted_data",
    "redact",
    "redact_clinical_note",
    "redact_with_report",
]
