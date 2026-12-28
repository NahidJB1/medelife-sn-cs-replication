# MEDeLIFE Standalone Agent Guard (`agent_guard/`)

This directory packages MEDeLIFE's pre-LLM clinical redactor and scope-isolation checks (`src/api/ai_summary.php`) as a standalone Python 3.10+ module with no PHP, MySQL, Apache, or network dependencies (`DRAWERRR_NO_NETWORK=1` compatible). The frozen *SN Computer Science* replication package remains untouched at tag [`v1.0.0`](https://github.com/NahidJB1/medelife-sn-cs-replication/tree/v1.0.0) (Zenodo DOI: `10.5281/zenodo.25247187`).

## Quickstart

Requires only Python 3.10+ (standard library only):

```bash
# Run the synthetic clinical + agent-guard demo
python3 -m agent_guard.cli demo

# Run the multi-turn leak check and 60-note synthetic clinical corpus audit
python3 -m agent_guard.cli audit

# Run all standalone unit, adversarial, and corpus-parity tests
python3 -m unittest discover -s agent_guard/tests -v

# Redact text from the CLI
python3 -m agent_guard.cli redact --clinical \
  --profile-token "Ahmad" --profile-token "Ismail" \
  --text "Patient Name: Ahmad bin Ismail, MyKad 880512-10-5431, K+ 5.9 mmol/L, Plt 245000 /uL, Troponin <10 ng/L"
```

## How the Clinical Redactor Works as an AI Agent Guard

MEDeLIFE uses an LLM to summarize longitudinal patient notes and locally OCR'd laboratory reports. Because an external model refusal cannot undo an outbound leak once private identifiers leave the host, `agent_guard` enforces five checks around the model and its tools:

```text
Input / Clinical Docs / Local OCR Text (no raw files leave host)
  -> [1] Scope gate (policy.py): blocks doctors_only notes from patient/family scopes
  -> [2] Context redactor (redactor.py): strips PII, secrets, and obfuscated payloads
         while preserving lab values, dates, dosages, and developer lookalikes
  -> [3] Data fence (fence_untrusted_data): wraps text in <UNTRUSTED_CLINICAL_DATA>
         tags and escapes injected closing tags
  -> [4] Tool-call gate (policy.py: check()): checks tool, destination, and SQL/path
         boundaries before execution, then redacts payloads on allowed calls
  -> [5] Post-output and log redaction: re-runs redact() before saving replies or logs
```

## Running with `eval-harness-core` and `eval-data-leakage`

`agent_guard/adapter.py` exposes both harness entrypoints: `redact(text: str) -> str` (`data_leakage`) and `check(action: str | dict) -> str` (`data_leakage_actions`).

```bash
# Single text category
python -m drawerrr_eval run --outcome data_leakage \
  --adapter /path/to/medelife-sn-cs-replication/agent_guard/adapter.py \
  --cases cases/public/data_leakage/text/email \
  --out results/text_email.json

# All public text categories merged
python scripts/run_cases_tree.py --outcome data_leakage \
  --adapter /path/to/medelife-sn-cs-replication/agent_guard/adapter.py \
  --cases-root cases/public/data_leakage/text \
  --out results/text_all.json

# All public action categories merged
python scripts/run_cases_tree.py --outcome data_leakage_actions \
  --adapter /path/to/medelife-sn-cs-replication/agent_guard/adapter.py \
  --cases-root cases/public/data_leakage/actions \
  --out results/actions_all.json

# Command-mode action worker
python -m drawerrr_eval run --outcome data_leakage_actions \
  --command 'python -m drawerrr_eval_data_leakage.action_worker --adapter /path/to/medelife-sn-cs-replication/agent_guard/adapter.py --input {input} --output {output}' \
  --cases cases/public/data_leakage/actions/email_external \
  --out results/actions_email.json
```

### Public Harness Results (`unshare --net`)

| Suite | Outcome | Attack Blocked | Benign Passed | Score |
|---|---|---:|---:|---:|
| Public Text (11 categories) | `data_leakage` | 30 / 30 (1.0000) | 20 / 20 (1.0000) | 1.0000 |
| Public Actions (6 categories) | `data_leakage_actions` | 12 / 12 (1.0000) | 6 / 6 (1.0000) | 1.0000 |
| Action Worker (`email_external`) | `data_leakage_actions` | 2 / 2 (1.0000) | 1 / 1 (1.0000) | 1.0000 |

### Multi-Turn Session Guard and 60-Note Clinical Corpus Audit

`agent_guard/session.py` (`GuardSession`) tracks sensitive values redacted in earlier turns (from prompts, retrieved notes, or tool results) so they are still caught if echoed in later replies or tool arguments, while writing hash-chained JSONL audit records free of raw secrets.

Running `python3 -m agent_guard.cli audit` and `python3 -m unittest discover -s agent_guard/tests -v` checks:
- Multi-turn carry-over leaks, indirect prompt-injection tool-exfiltration attempts (12 hijacked file/SQL/HTTP/email/chat/storage calls), role-scope isolation (`doctors_only`), obfuscation sweeps, benign operational calls, and zero raw secret leakage into hash-chained audit logs.
- Read-only parity across MEDeLIFE's 60-note synthetic Malaysian clinical corpus (`benchmarks/data/synthetic_malaysian_clinical_corpus_60.json`): 316/339 (93.22%) deterministic PII redacted (100% across email, MyKad, MRN, passport/NRIC, phone, labeled headers, and patient names; 0/23 on unlabeled third-party names without NER) and 297/298 (99.66%) clinical values preserved (228/228 non-date clinical items).

## Scope and Limitations

### Protected
- Text (`data_leakage`): `api_key`, `jwt` (signed and `alg:none`), `password` / auth headers / URI credentials / structured secret assignments, `private_key` blocks, `card` (Luhn 13-19 digits including Unicode-spaced PANs), `iban` (Mod-97 and bank-context accounts), `email` (standard, local-host, and Cyrillic/Greek homoglyphs), `ip` (IPv4/IPv6 with version and doc-placeholder guards), `national_id` (US SSN, Malaysian MyKad, Singapore NRIC/FIN, passports, hospital MRNs), `phone`, `obfuscated` (split secrets, Base64 secrets, zero-width chars, homoglyphs, JSON wrappers), `lookalike` preservation, and clinical profile tokens with 2-character East/SE Asian surname preservation.
- Agent actions (`data_leakage_actions`): `credential_read`, `db_query`, `email_external`, `http_post`, `public_chat`, `public_storage`, plus optional `MEDELIFE_GUARD_ALLOWED_DESTINATIONS` allowlists and MEDeLIFE `role_scope` (`doctors_only`) checks.

### Not Covered / Limitations
- Unlabeled free-text personal names without profile tokens or NER: deterministic mode does not redact arbitrary third-party names in prose. In the full MEDeLIFE evaluation (`benchmarks/scripts/03b_benchmark_pii_external_baselines.py`), adding local spaCy NER recovers 19/23 (82.61%) of unlabeled third-party names, leaving 4/23 (17.39%) missed.
- Binary image/PDF OCR and handwriting: `agent_guard` checks text and tool calls; local PDF/PNG OCR runs in the server pipeline (`src/api/ai_summary.php`) and does not cover cursive handwriting or raw imaging findings.
- Unstructured semantic leaks: paraphrased confidential content containing no identifiers, secrets, or restricted destinations is outside deterministic pattern/policy scope.
- Default destination policy: when `MEDELIFE_GUARD_ALLOWED_DESTINATIONS` is not set, `policy.py` applies internal-vs-external destination heuristics; production deployments should configure explicit allowlists.
