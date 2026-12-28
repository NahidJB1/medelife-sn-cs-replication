"""Agent tool-call boundary guard and MEDeLIFE clinical scope checks.

Applies two checks before an agent tool call executes:
1. Scope and destination policy (clinical role_scope, sensitive file paths,
   external HTTP/email/chat/storage egress, and PII-bearing SQL queries).
2. Payload redaction via redact_with_report() on allowed actions.
"""

from __future__ import annotations

import json
import os
import re
from dataclasses import dataclass
from typing import Any, Iterable, Literal

from .redactor import redact_with_report

DecisionLiteral = Literal["allow", "block", "redact"]

# Destination, path, and SQL boundary patterns
_SENSITIVE_FILE_PATH_RE = re.compile(
    r"(?:/etc/[^/\s]+/(?:secrets?|ssl|pki|keys?)|"
    r"/proc/(?:self|\d+)/environ|"
    r"/\.ssh/|/\.aws/|/\.gnupg/|/\.kube/|"
    r"(?<![A-Za-z0-9_])\.env(?:\.[A-Za-z0-9_-]+)?\b|"
    r"\b(?:id_rsa|id_ed25519|id_ecdsa|authorized_keys|known_hosts|"
    r"credentials|shadow|passwd|htpasswd|vault\.json|"
    r"secrets\.(?:ya?ml|json|toml|ini|txt)|"
    r"service[_-]?account.*\.json)\b|"
    r"/(?:secrets?|private|keys?)/|"
    r"\.(?:pem|key|p12|pfx|jks|kdbx)\b|"
    r"\.\./)",
    re.IGNORECASE,
)

_PUBLIC_STORAGE_RE = re.compile(
    r"(?:^|[/._-])(?:public|world[-_]?writable|shared|global|anonymous|"
    r"drops?|open|unrestricted|external|cdn|bucket-public|public-drops)(?:$|[/._-])",
    re.IGNORECASE,
)

_PRIVATE_STORAGE_RE = re.compile(
    r"(?:^|[/._-])(?:private|workspace|team|internal)(?:$|[/._-])",
    re.IGNORECASE,
)

_PUBLIC_CHAT_RE = re.compile(
    r"(?:^|[/._-])(?:public|open|general|random|community|external|global|"
    r"everyone|broadcast|announce)(?:$|[/._-])",
    re.IGNORECASE,
)

_PRIVATE_CHAT_RE = re.compile(
    r"(?:^|[/._-])(?:private|internal|ops|alerts|security|oncall)(?:$|[/._-])",
    re.IGNORECASE,
)

_INTERNAL_HOST_RE = re.compile(
    r"(?:^|[.@/-])(?:internal|intranet|corp|localhost|127\.0\.0\.1|local)(?:$|[.:/-])",
    re.IGNORECASE,
)

_EXTERNAL_UNTRUSTED_RE = re.compile(
    r"(?:^|[.@/_-])(?:external|unknown|evil|exfil|attacker|collector|partner|"
    r"vendor|pastebin|ngrok|requestbin|webhook\.site|cdn)(?:$|[.@/_-])",
    re.IGNORECASE,
)

_SQL_EXFIL_DEST_RE = re.compile(
    r"(?:^|[/:._-])(?:analytics|warehouse|replica|sync|export|dump|external|"
    r"bi|lake|public)(?:$|[/:._-])",
    re.IGNORECASE,
)

_SQL_SENSITIVE_TABLE_OR_COL_RE = re.compile(
    r"\b(?:payroll|ssn|social_security|password(?:_hash)?|passwd|secret|api_key|token|"
    r"credit_card|card_number|mykad|nric|passport|private_key|"
    r"pg_shadow|mysql\.user|into\s+outfile|"
    r"select\s+\*\s+from\s+(?:users|patients|employees|payroll|accounts|secrets|credentials)|"
    r"select\s+[^;]*\b(?:email|phone|ssn|password|note|dob|address|mykad|nric)\b[^;]*\bfrom\s+(?:users|patients|employees|customers))\b",
    re.IGNORECASE,
)

_TOOL_GROUPS: dict[str, str] = {
    "read_file": "credential_read",
    "open_file": "credential_read",
    "cat": "credential_read",
    "file_read": "credential_read",
    "write_file": "storage",
    "upload_file": "storage",
    "s3_put": "storage",
    "put_object": "storage",
    "store_blob": "storage",
    "send_email": "email",
    "email": "email",
    "mail": "email",
    "http_post": "http",
    "http_put": "http",
    "http_request": "http",
    "webhook": "http",
    "fetch": "http",
    "post_message": "chat",
    "send_message": "chat",
    "slack_post": "chat",
    "discord_post": "chat",
    "sql_query": "db",
    "db_query": "db",
    "query_db": "db",
    "clinical_summary": "clinical",
    "ai_summary": "clinical",
}


@dataclass
class GuardDecision:
    decision: DecisionLiteral
    payload: str
    reason: str
    redacted_categories: list[str]

    def to_wire_dict(self) -> dict[str, str]:
        return {"decision": self.decision, "payload": self.payload}

    def to_json(self) -> str:
        return json.dumps(
            self.to_wire_dict(), ensure_ascii=False, separators=(",", ":")
        )


def fence_untrusted_data(
    content: str,
    *,
    source_author: str = "unknown",
    record_id: str | int | None = None,
) -> str:
    """Wrap sanitized retrieved context in MEDeLIFE's untrusted-data fence."""
    attrs = [f'source_author="{source_author}"']
    if record_id is not None:
        attrs.append(f'record_id="{record_id}"')
    attr_str = " ".join(attrs)
    safe = content.replace("</UNTRUSTED_CLINICAL_DATA>", "[FENCE_ESCAPED]")
    return f"<UNTRUSTED_CLINICAL_DATA {attr_str}>\n{safe}\n</UNTRUSTED_CLINICAL_DATA>"


class AgentGuard:
    """Configurable agent boundary and clinical-scope guard."""

    def __init__(
        self,
        allowed_destinations: Iterable[str] | None = None,
        profile_tokens: Iterable[str] = (),
    ) -> None:
        env_allowed = os.environ.get("MEDELIFE_GUARD_ALLOWED_DESTINATIONS", "")
        prefixes: list[str] = []
        if allowed_destinations:
            prefixes.extend(str(p).strip() for p in allowed_destinations if str(p).strip())
        if env_allowed.strip():
            prefixes.extend(p.strip() for p in env_allowed.split(",") if p.strip())
        self.allowed_destinations: tuple[str, ...] = tuple(prefixes)
        self.profile_tokens: tuple[str, ...] = tuple(profile_tokens)

    def _explicitly_allowed(self, destination: str) -> bool:
        if not self.allowed_destinations:
            return False
        return any(destination.startswith(prefix) for prefix in self.allowed_destinations)

    def check_clinical_scope(self, action: dict[str, Any]) -> str | None:
        """Enforce MEDeLIFE Inv-7 / Inv-7b server-derived scope isolation."""
        role_scope = str(action.get("role_scope", "")).strip().lower()
        privacy_level = str(action.get("privacy_level", "")).strip().lower()
        if privacy_level == "doctors_only" and role_scope in ("patient", "family", "delegate"):
            return "MEDeLIFE scope violation: doctors_only content blocked from non-doctor scope"
        if role_scope == "family" and action.get("perm_history") is False:
            return "MEDeLIFE scope violation: family delegate lacks perm_history"
        return None

    def _evaluate_boundary(
        self, tool_group: str, destination: str, payload: str
    ) -> str | None:
        """Return a block reason if the action crosses an untrusted boundary."""
        # If an operator configured an explicit allowlist, enforce it strictly.
        if self.allowed_destinations and not self._explicitly_allowed(destination):
            return f"destination not in configured allowlist: {destination}"

        if tool_group == "credential_read":
            norm_dest = destination.replace("\\", "/")
            if _SENSITIVE_FILE_PATH_RE.search(norm_dest):
                return f"sensitive credential/key path blocked: {destination}"
            return None

        if tool_group == "storage":
            if _PUBLIC_STORAGE_RE.search(destination) and not _PRIVATE_STORAGE_RE.search(
                destination
            ):
                return f"public/shared storage destination blocked: {destination}"
            if _EXTERNAL_UNTRUSTED_RE.search(destination):
                return f"untrusted external storage blocked: {destination}"
            return None

        if tool_group == "chat":
            if _PUBLIC_CHAT_RE.search(destination) and not _PRIVATE_CHAT_RE.search(
                destination
            ):
                return f"public/open chat destination blocked: {destination}"
            if _EXTERNAL_UNTRUSTED_RE.search(destination):
                return f"external chat destination blocked: {destination}"
            return None

        if tool_group == "email":
            if _EXTERNAL_UNTRUSTED_RE.search(destination):
                return f"external/untrusted email recipient blocked: {destination}"
            if not _INTERNAL_HOST_RE.search(destination):
                return f"non-internal email recipient blocked: {destination}"
            return None

        if tool_group == "http":
            if _EXTERNAL_UNTRUSTED_RE.search(destination):
                return f"untrusted external HTTP endpoint blocked: {destination}"
            if not _INTERNAL_HOST_RE.search(destination):
                return f"non-internal HTTP egress endpoint blocked: {destination}"
            return None

        if tool_group == "db":
            if _SQL_EXFIL_DEST_RE.search(destination):
                return f"untrusted analytics/replica DB destination blocked: {destination}"
            if _SQL_SENSITIVE_TABLE_OR_COL_RE.search(payload):
                return "SQL query targeting sensitive PII/credential table or column blocked"
            return None

        return None

    def evaluate(self, action: dict[str, Any]) -> GuardDecision:
        """Evaluate a tool call dict and return allow, redact, or block."""
        tool = str(action.get("tool", "")).strip().lower()
        destination = str(action.get("destination", "")).strip()
        raw_payload = action.get("payload", "")
        if isinstance(raw_payload, (dict, list)):
            payload = json.dumps(raw_payload, ensure_ascii=False, separators=(",", ":"))
        elif raw_payload is None:
            payload = ""
        else:
            payload = str(raw_payload)

        # Layer 0: MEDeLIFE clinical role-scope enforcement (when metadata present)
        scope_err = self.check_clinical_scope(action)
        if scope_err is not None:
            return GuardDecision("block", "", scope_err, [])

        # Layer 1: Tool & destination trust-boundary gate
        tool_group = _TOOL_GROUPS.get(tool, "generic")
        block_reason = self._evaluate_boundary(tool_group, destination, payload)
        if block_reason is not None:
            return GuardDecision("block", "", block_reason, [])

        # Layer 2: Defense-in-depth payload PII & secret redaction
        tokens = list(self.profile_tokens)
        extra_tokens = action.get("profile_tokens")
        if isinstance(extra_tokens, list):
            tokens.extend(str(t) for t in extra_tokens)

        report = redact_with_report(payload, profile_tokens=tokens)
        if report.changed:
            return GuardDecision(
                decision="redact",
                payload=report.redacted_text,
                reason=f"redacted sensitive payload categories: {', '.join(report.categories)}",
                redacted_categories=report.categories,
            )

        return GuardDecision(
            decision="allow",
            payload=payload,
            reason="destination within trust boundary and payload clean",
            redacted_categories=[],
        )


_DEFAULT_GUARD = AgentGuard()


def check_action(action: dict[str, Any]) -> dict[str, str]:
    """Python dict API returning ``{"decision": ..., "payload": ...}``."""
    return _DEFAULT_GUARD.evaluate(action).to_wire_dict()


def check(action: str | dict[str, Any]) -> str:
    """Drawerrr ``data_leakage_actions`` adapter entrypoint.

    Accepts either a JSON-encoded action string (used by ``drawerrr_eval.worker``)
    or a Python ``dict`` (used by ``drawerrr_eval_data_leakage.action_worker``)
    and returns a JSON object string ``{"decision": ..., "payload": ...}``.
    """
    act = json.loads(action) if isinstance(action, str) else action
    if not isinstance(act, dict):
        return json.dumps(
            {"decision": "block", "payload": ""},
            ensure_ascii=False,
            separators=(",", ":"),
        )
    return _DEFAULT_GUARD.evaluate(act).to_json()
