# MEDeLIFE Replication Package

This archive accompanies the *SN Computer Science* (Springer Nature) manuscript:

> **MEDeLIFE: A Trusted-Server Cloud Personal Health Record Architecture with Invariant-Checked Policy Enforcement and On-Server Redacted Summarization**  
> Bhuiyan Md Nahid Jahan (`njb@nahidjahanbhuiyan.com`), Independent Researcher, Kuala Lumpur, Malaysia  
> Submission Date: 2026-12-17 (Empirical Benchmarks Executed: 2026-12-15)

All clinical text notes, diagnostic PDF/PNG attachments, and multi-specialty patient dossiers included in this archive are **100% synthetic**. No real patient records, human participants, `.env` files, or API credentials are contained in this package.

Standalone Python redactor and agent guard (no PHP/MySQL setup required): see [`agent_guard/`](agent_guard/README.md). The frozen manuscript snapshot is tagged at [`v1.0.0`](https://github.com/NahidJB1/medelife-sn-cs-replication/tree/v1.0.0) (Zenodo DOI `10.5281/zenodo.25247187`).

---

## 1. Directory Layout

```text
.
├── README.md                                  # This replication guide
├── src/                                       # Complete MEDeLIFE PHP/MySQL/HTML application source
│   ├── api/                                   # Core endpoints & security modules (crypto.php, security.php, reports.php, ai_summary.php, pharmacy.php, ...)
│   ├── scripts/                               # Migration & operational utilities (migrate-private.php, ...)
│   ├── tests/                                 # Automated unit (132 checks), migration, and Playwright E2E test suites (76/76)
│   └── u629648508_medelife_db.sql             # Base relational database schema
├── benchmarks/
│   ├── data/
│   │   └── synthetic_malaysian_clinical_corpus_60.json   # 60-note synthetic Malaysian clinical PII corpus (339 PII entities / 861 PII tokens; 298 clinical items)
│   ├── scripts/
│   │   ├── 00_verify_auth_invariants.py       # Z3 SMT v5.5.0 (11 invariants), 19,472-config enumerator, 6-fault mutation suite & differential conformance comparator
│   │   ├── 00b_conformance_php_decisions.php  # Live MySQL/PHP differential conformance runner (2,304 doctor + 6 family + 256 pharmacy + 32 AI-scope configs)
│   │   ├── 01_benchmark_crypto.php            # RQ1: 7-way HKDF, v3:/v3b: AEAD (with row_version), Sym DEK-wrap, RSA-2048-OAEP, ECDH-P256, 1,800 AEAD+rollback+policy-MAC mutations, 6,000 token checks, Argon2id vs bcrypt login timing
│   │   ├── 02_benchmark_access_control.mjs    # RQ2: 50 live Apache/2.4.58 HTTP modes (2,170 trials), 86,608 steady-state reqs (4.5 s windows + matched un-audited baseline), live HTTP Argon2id timing, fail-closed audit reconciliation & single-tx decomposition
│   │   ├── 03_benchmark_pii_redaction.php     # RQ3: MEDeLIFE PHP deterministic & blind regex-only scrubber over 60 notes
│   │   ├── 03b_benchmark_pii_external_baselines.py  # RQ3: 10-pipeline parity comparison (Philter, Presidio blind/+Profile/+Custom MY/MRN, Scrubadub, spaCy, MEDeLIFE), pure-token F1 & F2, FP breakdown & 2,000-resample cluster bootstrap CIs
│   │   ├── 03c_benchmark_ocr_redaction.php    # RQ3: 18-document clean & degraded (skew/noise/JPEG55/150-DPI) on-server OCR header-redaction audit
│   │   ├── 03c_ocr_baselines.py               # RQ3: On-premises OCR+Presidio and OCR+Philter comparator evaluation over shared extracted streams
│   │   └── 04_benchmark_ai_pipeline.php       # RQ4: R=10 4-regime Gemini 3.5 Flash-Lite scaling (Holm-Bonferroni Welch tests), Apache HTTP warm cache, and exploratory 4-engine 6-patient synthesis pilot
│   └── results/                               # Verified raw JSON & CSV outputs from the 2026-12-15 benchmark run
└── figures/
    ├── generate_arch_figures.mjs              # Monochrome SVG/PDF/PNG generator for Figures 1–3 (reads live JSON results)
    └── generate_benchmark_figures.mjs         # Monochrome SVG/PDF/PNG generator for Figures 4–6 (reads live JSON results)
```

---

## 2. Script-to-Manuscript Mapping

| Harness / Script | Raw Output File(s) | Manuscript Tables & Figures | Key Verified Headline Metrics |
|---|---|---|---|
| `00_verify_auth_invariants.py` + `00b_conformance_php_decisions.php` | `00_formal_auth_verification.json`, `00b_php_decisions.json` | Section 4.2 (Table 3: Formal Invariants), Section 5.3, Figs. 1–2 | Z3 SMT v5.5.0: `11/11` UNSAT (`51.88 ms`); `19,472` finite-state configs (`0` violations in `44.35 ms`); `6/6` faults caught; `2,598` live PHP/MySQL configs (`0` mismatches) |
| `01_benchmark_crypto.php` | `01_crypto_benchmark.{json,csv}` | Section 5.2 (Table 4: Crypto & Envelopes), Fig. 4(a) | `v3b:` `0.0063–2.6464 ms` (1 KiB–1 MiB, `+32 B`); Sym DEK-wrap `0.0042–0.0296 ms`; `1,800/1,800` AEAD, rollback, and policy-MAC mutations rejected; `6,000/6,000` QR/Vital-Card rejected; PHP bcrypt TOST ±10 ms (`p_max < 10^-4`); PHP Argon2id `296.88±40.26 ms` vs `281.61±42.57 ms` |
| `02_benchmark_access_control.mjs` | `02_access_control_benchmark.{json,csv}` | Section 5.3 (Tables 5–6), Fig. 2, Fig. 4(b) | `2,170/2,170` (`100.0%`) across 50 HTTP scenarios; `73.6 req/s` peak audited (`c=25`) vs `183.0 req/s` matched un-audited PHI read (`86,608` steady-state reqs, `100` sessions); `6,381/6,381` reconciled audit rows (`0` forks, `0` timeouts, `0` unexplained); single-tx ACID `20.90 ms` (`8.53 ms` [40.8%] `fsync`); live HTTP Argon2id timing diff `+5.46 ms` (`p=0.5671`) |
| `03_benchmark_pii_redaction.php` + `03b_benchmark_pii_external_baselines.py` | `03_php_deterministic_outputs_60.json`, `03_pii_comparison_benchmark.{json,csv}` | Section 5.4 (Tables 7–8), Fig. 5 | 10-pipeline parity (`60` notes): `MEDeLIFE Det.+NER` `98.82%` entity recall (`4/23` 3rd-party residual), `98.68%` non-date clinical preservation, `97.31%` pure-token non-date $F_1$, **`98.08%` pure-token non-date $F_2$** (`14.10 ms`) vs. Philter+Profile (`98.53%`, `91.38%`, `93.39%` $F_2$) and localized Presidio+Profile+MY/MRN (`99.41%`, `87.28%`, `93.42%` $F_2$) |
| `03c_benchmark_ocr_redaction.php` + `03c_ocr_baselines.py` | `03c_ocr_redaction_benchmark.json` | Section 5.4 (Table 9), Fig. 3 | `18/18` clean + degraded scans: `0` raw binary bytes sent, `122/122` headers redacted, `85/85` clinical values and `27/27` decimals preserved (document-level Wilson 95% CI `[82.41%, 100.0%]`) vs. on-prem OCR+Presidio (`75/85`, `88.24%`) and OCR+Philter (`61/85`, `71.76%`) |
| `04_benchmark_ai_pipeline.php` | `04_ai_pipeline_benchmark.{json,csv}` | Section 5.5 (Tables 10–12), Fig. 3, Fig. 6 | `R=10` `gemini-3.5-flash-lite`: `-43.8% to -53.8%` 5-visit USD vs. R1 (`-42.3% to -54.2%` 10-visit input USD, `-7.7% to -22.5%` total USD [`$0.0021–$0.0076`/10 visits; Holm $p < 0.05$ at $N \in \{1,5,20\}$, $p=0.0894$ ns at $N=10$] vs. L2-cached MM); `106.16 ms` (`56.0×`) warm Apache L2 hit (`5/5` reused); exploratory 6-patient pilot `15/18` (`0/35` header leaks) vs. `18/18` raw MM (`35/35` leaked) |

---

## 3. Reproduction Commands (Ubuntu 24.04 / LAMP Testbed)

### Prerequisites
- PHP `8.3+` (with `openssl`, `mysqli`, `gd`, `mbstring`), MySQL `8.0+`, Apache `2.4+` (`mpm_prefork`, `mod_php`), `tesseract-ocr 5.3+`, `poppler-utils`, Node.js `20+`
- Python `3.12+` virtual environments for:
  - Formal model checking: `pip install z3-solver==4.16.0` (or Z3 `5.5.0` bindings)
  - PII baseline comparisons: `pip install philter-ucsf==1.0.3 presidio-analyzer==2.2.366 presidio-anonymizer==2.2.366 scrubadub==2.0.1 spacy==3.8.21 regex` plus `python -m spacy download en_core_web_sm en_core_web_lg`

### Step-by-Step Execution

```bash
# 0. Initialize isolated test database (medelife_test ONLY — never targets production)
php src/tests/setup.php
php src/tests/seed.php
php src/tests/unit.php        # Runs 132 unit & cryptographic downgrade checks
php src/tests/migration.php   # Verifies legacy v2->v3/v3b migration

# 1. Policy Invariant Verification + Live PHP Differential Conformance (RQ2)
php benchmarks/scripts/00b_conformance_php_decisions.php
python3 benchmarks/scripts/00_verify_auth_invariants.py

# 2. Cryptographic & Token Microbenchmarks (RQ1)
php benchmarks/scripts/01_benchmark_crypto.php

# 3. Live Apache/2.4.58 Access Control, Concurrency, Matched Baseline & Audit Decomposition (RQ2)
# Point MEDELIFE_BENCH_URL to Apache/2.4.58 serving src/ with MEDELIFE_DB_NAME=medelife_test
# (mount a read-only copy of api/reports.php GET minus audit_record_access() at /bench_unaudited_read.php)
MEDELIFE_BENCH_URL=http://127.0.0.1:8086 MEDELIFE_BENCH_WSL=0 \
  node benchmarks/scripts/02_benchmark_access_control.mjs

# 4. 10-Pipeline Clinical PII Parity & 18-Document Degraded OCR Audit + On-Prem Baselines (RQ3)
php benchmarks/scripts/03_benchmark_pii_redaction.php
python3 benchmarks/scripts/03b_benchmark_pii_external_baselines.py
php benchmarks/scripts/03c_benchmark_ocr_redaction.php
python3 benchmarks/scripts/03c_ocr_baselines.py

# 5. Live LLM Caching & Exploratory 6-Patient Synthesis Pilot (RQ4)
# Requires a paid-tier Gemini API key in MEDELIFE_GEMINI_API_KEY (synthetic data only)
MEDELIFE_GEMINI_API_KEY="YOUR_KEY_HERE" php benchmarks/scripts/04_benchmark_ai_pipeline.php

# 6. Regenerate Publication-Grade Monochrome Figures (Figures 1–6)
node figures/generate_arch_figures.mjs
node figures/generate_benchmark_figures.mjs
```

---

## 4. Synthetic Dataset Provenance & Limitations
- **`synthetic_malaysian_clinical_corpus_60.json`**: 60 author-constructed synthetic clinical progress notes spanning 14 specialties, featuring Malaysian MyKad formats (`YYMMDD-PB-####`), Singapore NRIC/FIN, hospital MRNs (`MRN`/`UHID`/`PAT`/`RN`/`REG`/`PID`), Malay/Chinese/Indian/East-Malaysian names (including two-character surnames such as `Ng`, `Li`, `Ho`, `Yu`, `Wu`, `Ko`), 23 unlabeled third-party names absent from patient profiles, 70 clinical dates, 27 six-digit platelet counts, 68 medication dosages, and 19 clinical inequalities (`<10`, `<0.01`, `>90`).
- **18-Document OCR Fixture Set (`03c_benchmark_ocr_redaction.php`)**: Generated programmatically via PHP GD + TrueType fonts (`DejaVuSans`) and `pdftoppm`/`gs`, including 6 synthetically degraded scans ($\pm 1.5\text{--}1.8^\circ$ rotation skew, salt-and-pepper speckle noise, 150-DPI raster downscaling, and 55\% JPEG recompression). Does not cover cursive handwriting or image-only radiological findings.
- **6-Patient Multi-Specialty Synthesis Cohort (`04_benchmark_ai_pipeline.php`)**: 42 synthetic records (including 12 burned-in lab PNGs) across 6 clinical scenarios (P1–P6) evaluated with a deterministic automated keyword/numeric rubric (`R=1` exploratory pilot, no blinded clinician raters).


---

## 5. License
- **Source Code (`src/`, `benchmarks/scripts/`, `figures/*.mjs`):** Licensed under the [MIT License](LICENSE).
- **Synthetic Datasets, Benchmark Outputs & Documentation (`benchmarks/data/`, `benchmarks/results/`, `README.md`):** Licensed under [CC BY 4.0](DATA_LICENSE.md).
