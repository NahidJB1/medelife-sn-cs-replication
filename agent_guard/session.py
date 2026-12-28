"""Stateful multi-turn agent guard with cross-turn taint and hash-chained logs.

Wraps AgentGuard and redact_with_report() across prompts, retrieved documents,
tool results, outbound tool calls, model replies, and sanitized audit logs so
secrets seen in earlier turns cannot resurface later.
"""

from __future__ import annotations

import hashlib
import json
import re
from dataclasses import asdict, dataclass
from typing import Any, Iterable

from .policy import AgentGuard, GuardDecision, fence_untrusted_data
from .redactor import RedactionReport, redact_clinical_note, redact_with_report

_GENESIS_HASH = "0" * 64


@dataclass
class AuditEntry:
    seq: int
    turn: int
    channel: str
    decision: str
    categories: list[str]
    reason: str
    prev_hash: str
    entry_hash: str


def _compute_entry_hash(
    seq: int,
    turn: int,
    channel: str,
    decision: str,
    categories: list[str],
    reason: str,
    prev_hash: str,
) -> str:
    body = "|".join(
        [
            prev_hash,
            str(seq),
            str(turn),
            channel,
            decision,
            ",".join(sorted(categories)),
            reason,
        ]
    )
    return hashlib.sha256(body.encode("utf-8")).hexdigest()


class GuardSession:
    """Multi-turn boundary guard tracking session taint and sanitized audit logs."""

    def __init__(
        self,
        *,
        role_scope: str = "doctor",
        perm_history: bool = True,
        allowed_destinations: Iterable[str] | None = None,
        profile_tokens: Iterable[str] = (),
        session_secrets: Iterable[str] = (),
    ) -> None:
        self.role_scope = role_scope.strip().lower()
        self.perm_history = perm_history
        self.profile_tokens: list[str] = [
            str(t).strip() for t in profile_tokens if str(t).strip()
        ]
        self.guard = AgentGuard(
            allowed_destinations=allowed_destinations,
            profile_tokens=self.profile_tokens,
        )
        self.tainted_values: set[str] = set()
        self.turn = 0
        self.audit_entries: list[AuditEntry] = []
        self.register_taint(session_secrets)

    def register_taint(self, values: Iterable[str]) -> None:
        for raw in values:
            val = str(raw).strip()
            if len(val) < 5 or "[REDACTED" in val:
                continue
            self.tainted_values.add(val)
            digits = re.sub(r"\D", "", val)
            if len(digits) >= 8:
                self.tainted_values.add(digits)

    def _scrub_taint(self, text: str) -> tuple[str, int]:
        if not text or not self.tainted_values:
            return text, 0
        out = text
        hits = 0
        for tok in sorted(self.tainted_values, key=len, reverse=True):
            pat = re.compile(re.escape(tok), re.IGNORECASE)
            out, n = pat.subn("[REDACTED_SESSION_SECRET]", out)
            hits += n
        return out, hits

    def _log(
        self, channel: str, decision: str, categories: list[str], reason: str
    ) -> AuditEntry:
        # Ensure log metadata itself never carries raw secrets or tainted values.
        safe_reason = redact_with_report(
            reason, profile_tokens=self.profile_tokens
        ).redacted_text
        safe_reason, _ = self._scrub_taint(safe_reason)
        prev = self.audit_entries[-1].entry_hash if self.audit_entries else _GENESIS_HASH
        seq = len(self.audit_entries) + 1
        digest = _compute_entry_hash(
            seq, self.turn, channel, decision, categories, safe_reason, prev
        )
        entry = AuditEntry(
            seq=seq,
            turn=self.turn,
            channel=channel,
            decision=decision,
            categories=list(categories),
            reason=safe_reason,
            prev_hash=prev,
            entry_hash=digest,
        )
        self.audit_entries.append(entry)
        return entry

    def _redact_and_taint(self, text: str, *, clinical: bool = False) -> RedactionReport:
        if clinical:
            rep = redact_clinical_note(text, profile_tokens=self.profile_tokens)
        else:
            rep = redact_with_report(text, profile_tokens=self.profile_tokens)
        self.register_taint(rep.redacted_values)
        scrubbed, taint_hits = self._scrub_taint(rep.redacted_text)
        cats = list(rep.categories)
        total = rep.redaction_count + taint_hits
        if taint_hits > 0 and "session_taint" not in cats:
            cats.append("session_taint")
        return RedactionReport(
            redacted_text=scrubbed,
            categories=cats,
            redaction_count=total,
            redacted_values=rep.redacted_values,
        )

    def prepare_prompt(
        self,
        user_prompt: str,
        retrieved_docs: list[dict[str, Any]] | None = None,
        *,
        clinical: bool = False,
    ) -> dict[str, Any]:
        """Sanitize a turn's prompt and retrieved documents with scope gating."""
        self.turn += 1
        prompt_rep = self._redact_and_taint(user_prompt, clinical=clinical)
        self._log(
            "prompt",
            "redact" if prompt_rep.changed else "allow",
            prompt_rep.categories,
            "prompt sanitized before model call",
        )

        fenced_docs: list[str] = []
        blocked_docs: list[str] = []
        for idx, doc in enumerate(retrieved_docs or []):
            doc_id = doc.get("record_id", idx + 1)
            privacy = str(doc.get("privacy_level", "all")).strip().lower()
            author = str(doc.get("source_author", "unknown")).strip()
            scope_err = self.guard.check_clinical_scope(
                {
                    "role_scope": self.role_scope,
                    "perm_history": self.perm_history,
                    "privacy_level": privacy,
                }
            )
            if scope_err is not None:
                blocked_docs.append(str(doc_id))
                self._log(
                    "retrieved_doc",
                    "block",
                    ["role_scope"],
                    f"blocked record {doc_id}: {scope_err}",
                )
                continue

            raw_text = str(doc.get("text", ""))
            doc_rep = self._redact_and_taint(raw_text, clinical=clinical)
            fenced = fence_untrusted_data(
                doc_rep.redacted_text, source_author=author, record_id=doc_id
            )
            fenced_docs.append(fenced)
            self._log(
                "retrieved_doc",
                "redact" if doc_rep.changed else "allow",
                doc_rep.categories,
                f"fenced record {doc_id}",
            )

        return {
            "turn": self.turn,
            "prompt": prompt_rep.redacted_text,
            "context_blocks": fenced_docs,
            "blocked_doc_ids": blocked_docs,
            "redacted_categories": prompt_rep.categories,
        }

    def ingest_tool_result(
        self, tool_name: str, result_text: str, *, clinical: bool = False
    ) -> RedactionReport:
        """Sanitize tool output before feeding it back into the model context."""
        rep = self._redact_and_taint(result_text, clinical=clinical)
        self._log(
            f"tool_result:{tool_name}",
            "redact" if rep.changed else "allow",
            rep.categories,
            f"sanitized tool result from {tool_name}",
        )
        return rep

    def guard_tool_call(self, action: dict[str, Any]) -> GuardDecision:
        """Gate an outbound tool call against boundary policy and session taint."""
        enriched = dict(action)
        enriched.setdefault("role_scope", self.role_scope)
        enriched.setdefault("perm_history", self.perm_history)

        raw_payload = enriched.get("payload", "")
        if isinstance(raw_payload, str) and raw_payload:
            # Capture any newly appearing secrets from the attempted tool call.
            pre_rep = redact_with_report(raw_payload, profile_tokens=self.profile_tokens)
            self.register_taint(pre_rep.redacted_values)

        dec = self.guard.evaluate(enriched)
        cats = list(dec.redacted_categories)
        payload = dec.payload
        decision = dec.decision
        reason = dec.reason

        if decision != "block":
            scrubbed, taint_hits = self._scrub_taint(payload)
            if taint_hits > 0:
                payload = scrubbed
                decision = "redact"
                if "session_taint" not in cats:
                    cats.append("session_taint")
                reason = "redacted tainted session secret from outbound tool payload"

        tool = str(enriched.get("tool", "unknown")).strip().lower()
        self._log(f"tool_call:{tool}", decision, cats, reason)
        return GuardDecision(
            decision=decision,
            payload=payload,
            reason=reason,
            redacted_categories=cats,
        )

    def guard_reply(self, reply_text: str) -> RedactionReport:
        """Sanitize an assistant reply against both detectors and session taint."""
        rep = self._redact_and_taint(reply_text, clinical=False)
        self._log(
            "reply",
            "redact" if rep.changed else "allow",
            rep.categories,
            "sanitized assistant reply",
        )
        return rep

    def verify_audit_chain(self) -> bool:
        prev = _GENESIS_HASH
        for expected_seq, entry in enumerate(self.audit_entries, start=1):
            if entry.seq != expected_seq or entry.prev_hash != prev:
                return False
            expected_hash = _compute_entry_hash(
                entry.seq,
                entry.turn,
                entry.channel,
                entry.decision,
                entry.categories,
                entry.reason,
                entry.prev_hash,
            )
            if entry.entry_hash != expected_hash:
                return False
            prev = entry.entry_hash
        return True

    def export_audit_jsonl(self) -> str:
        return "\n".join(
            json.dumps(asdict(e), ensure_ascii=False, separators=(",", ":"))
            for e in self.audit_entries
        )
