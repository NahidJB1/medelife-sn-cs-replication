"""Parity tests on MEDeLIFE's 60-note synthetic Malaysian clinical corpus.

Reads benchmarks/data/synthetic_malaysian_clinical_corpus_60.json read-only and
evaluates agent_guard.redact_clinical_note() using the same strict token-level
criteria as benchmarks/scripts/03_benchmark_pii_redaction.php.
"""

from __future__ import annotations

import json
import re
import unittest
from pathlib import Path
from typing import Any

from agent_guard import redact_clinical_note

CORPUS_PATH = (
    Path(__file__).resolve().parents[2]
    / "benchmarks"
    / "data"
    / "synthetic_malaysian_clinical_corpus_60.json"
)

_IGNORE_NAME_TOKENS: frozenset[str] = frozenset(
    {
        "bin", "binti", "anak", "no", "lot", "jalan", "lorong",
        "dr", "mr", "mrs", "ms", "madam", "puan", "encik",
        "cikgu", "nurse", "a/l", "a/p",
    }
)


def build_profile_tokens(profile: dict[str, Any]) -> list[str]:
    tokens: list[str] = []
    for field in ("name", "email", "phone", "national_id", "address", "em_name", "em_phone"):
        val = str(profile.get(field, "")).strip()
        if not val:
            continue
        tokens.append(val)
        if field in ("name", "em_name"):
            for part in re.split(r"\s+", val):
                if len(part) >= 2 and part.lower() not in ("bin", "binti", "a/l", "a/p", "anak"):
                    tokens.append(part)
    return sorted(set(tokens), key=len, reverse=True)


def is_pii_redacted_strict(redacted: str, pii_type: str, value: str) -> bool:
    name_types = {"unlabeled_patient_name", "unlabeled_third_party_name", "labeled_pii_and_dob"}
    if pii_type not in name_types:
        if value.lower() in redacted.lower():
            return False
        digits = re.sub(r"\D", "", value)
        if pii_type in ("malaysian_mykad", "phone") and len(digits) >= 8:
            if digits in re.sub(r"\D", "", redacted):
                return False
        return True

    if re.fullmatch(r"\d{1,4}[-/]\d{1,2}[-/]\d{1,4}", value) or value.upper().startswith("REG-"):
        return value.lower() not in redacted.lower()

    for raw in re.split(r"[\s,()|;:+]+", value):
        tok = raw.strip(".-_/")
        if len(tok) < 2 or tok.lower() in _IGNORE_NAME_TOKENS:
            continue
        if tok.isdigit() and len(tok) < 4:
            continue
        flags = 0 if len(tok) == 2 else re.IGNORECASE
        pat = re.compile(r"(?<![A-Za-z0-9])" + re.escape(tok) + r"(?![A-Za-z0-9])", flags)
        if pat.search(redacted):
            return False
    return True


def evaluate_corpus(corpus_path: Path = CORPUS_PATH) -> dict[str, Any]:
    data = json.loads(corpus_path.read_text(encoding="utf-8"))
    pii_stats: dict[str, list[int]] = {}
    clin_stats: dict[str, list[int]] = {}

    for note in data["notes"]:
        tokens = build_profile_tokens(note.get("profile", {}))
        redacted = redact_clinical_note(note["text"], profile_tokens=tokens).redacted_text

        for item in note.get("pii", []):
            cat = item["type"]
            rec = pii_stats.setdefault(cat, [0, 0])
            rec[1] += 1
            if is_pii_redacted_strict(redacted, cat, item["value"]):
                rec[0] += 1

        for item in note.get("clinical", []):
            cat = item["type"]
            rec = clin_stats.setdefault(cat, [0, 0])
            rec[1] += 1
            if item["value"].lower() in redacted.lower():
                rec[0] += 1

    return {
        "note_count": len(data["notes"]),
        "pii": {k: {"redacted": v[0], "total": v[1]} for k, v in sorted(pii_stats.items())},
        "clinical": {k: {"preserved": v[0], "total": v[1]} for k, v in sorted(clin_stats.items())},
    }


@unittest.skipUnless(CORPUS_PATH.is_file(), "60-note synthetic corpus not present")
class TestClinicalCorpusParity(unittest.TestCase):
    def test_structured_and_profile_pii_redacted_and_clinical_values_preserved(self) -> None:
        summary = evaluate_corpus()
        self.assertEqual(summary["note_count"], 60)

        # All 7 structured and profile-linked PII categories should redact cleanly
        for cat in (
            "email",
            "labeled_pii_and_dob",
            "malaysian_mykad",
            "mrn_pid",
            "passport_sg_id",
            "phone",
            "unlabeled_patient_name",
        ):
            st = summary["pii"][cat]
            self.assertEqual(
                st["redacted"],
                st["total"],
                f"Missed {cat}: {st['redacted']}/{st['total']}",
            )

        # Known deterministic failure state: unlabeled third-party names without NER
        third_party = summary["pii"]["unlabeled_third_party_name"]
        self.assertEqual(third_party["total"], 23)
        self.assertLess(third_party["redacted"], third_party["total"])

        # All non-date clinical measurements remain intact
        for cat, st in summary["clinical"].items():
            if cat == "clinical_date":
                # 69/70 expected due to known Note 50 "May" surname/month collision
                self.assertGreaterEqual(st["preserved"], st["total"] - 1)
            else:
                self.assertEqual(
                    st["preserved"],
                    st["total"],
                    f"Over-redacted clinical {cat}: {st['preserved']}/{st['total']}",
                )


if __name__ == "__main__":
    unittest.main()
