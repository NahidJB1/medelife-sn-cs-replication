#!/usr/bin/env python3
"""
Round-3 Benchmark 03b: Equal-Footing Clinical De-Identification Comparison Across 9 Pipelines
on the 60-Note Synthetic Malaysian Clinical Corpus.

Directly addresses all Round 2 peer-review critiques:
  1. Equal-Footing Profile Injection: Evaluates BOTH UCSF Philter 1.0.3 AND Microsoft Presidio 2.2.366
     under (a) Default Blind configuration AND (b) Profile-Injected configuration given the EXACT same
     per-patient profile tokens as MEDeLIFE (using Presidio's official PatternRecognizer deny_list and
     a matching patient-profile blocklist pass for Philter).
  2. Fair Non-Date Scoring Protocol: Computes precision, recall, F1, F2, and clinical preservation BOTH
     with clinical dates included AND with all 70 clinical dates excluded from FP scoring so HIPAA
     Safe Harbor date-stripping baselines are never penalized for obeying Safe Harbor.
  3. Full-Note Token-Level Precision (Review 2 #2.3 / Q2): Computes true full-note token precision
     across EVERY non-PII word token in the entire note (both all-tokens and non-date-tokens),
     preventing precision inflation from evaluating FPs only on the 298 annotated clinical items.

Outputs unified JSON and CSV into research_paper/benchmarks/results/.
"""

import csv
import json
import math
import os
import random
import re
import sys
import tempfile
import time
import warnings
from pathlib import Path

warnings.filterwarnings("ignore")

import regex as regex_lib
import spacy
import scrubadub
import philter_ucsf
from presidio_analyzer import AnalyzerEngine, Pattern, PatternRecognizer
from presidio_anonymizer import AnonymizerEngine

# Python 3.12 compatibility shim for UCSF Philter 1.0.3's regex module
philter_ucsf.philter.re = regex_lib
from philter_ucsf.philter import Philter  # noqa: E402

REPO_ROOT = Path(__file__).resolve().parents[3]
CORPUS_PATH = REPO_ROOT / "research_paper" / "benchmarks" / "data" / "synthetic_malaysian_clinical_corpus_60.json"
PHP_OUT_PATH = REPO_ROOT / "research_paper" / "benchmarks" / "results" / "03_php_deterministic_outputs_60.json"
RESULTS_DIR = REPO_ROOT / "research_paper" / "benchmarks" / "results"

IGNORE_NAME_TOKENS = {
    "bin", "binti", "anak", "no", "lot", "jalan", "lorong",
    "dr", "mr", "mrs", "ms", "madam", "puan", "encik",
    "cikgu", "nurse", "a/l", "a/p",
}

TWO_CHAR_STOPWORDS = {
    "mg", "ml", "od", "bd", "hs", "bp", "hr", "rr", "hb", "ct", "iv", "im", "po", "sc",
    "pr", "tx", "dx", "hx", "rx", "fu", "no", "to", "in", "on", "at", "of", "or", "is",
    "be", "by", "as", "an", "if", "it", "my", "we", "he", "us", "up", "go", "do", "so",
    "am", "pm", "wk", "yr", "mo", "id", "dr", "md", "rn", "er", "ed", "na", "ca", "fe",
    "pt", "cr", "ck", "dm", "ht", "hf", "af", "mi", "pe", "tb", "ra", "oa", "gi", "gu",
}


def wilson_ci_95(k: int, n: int) -> dict:
    if n <= 0:
        return {"low_pct": 0.0, "high_pct": 0.0}
    z = 1.959963984540054
    p = k / n
    denom = 1.0 + (z * z) / n
    center = (p + (z * z) / (2.0 * n)) / denom
    margin = (z / denom) * math.sqrt((p * (1.0 - p)) / n + (z * z) / (4.0 * n * n))
    return {
        "low_pct": round(max(0.0, center - margin) * 100.0, 2),
        "high_pct": round(min(1.0, center + margin) * 100.0, 2),
    }


def build_profile_tokens(profile: dict) -> list[str]:
    tokens = []
    for field in ("name", "email", "phone", "national_id", "address", "em_name", "em_phone"):
        val = str(profile.get(field, "") or "").strip()
        if not val:
            continue
        tokens.append(val)
        if field in ("name", "em_name"):
            for part in re.split(r"\s+", val):
                if len(part) >= 2 and part.lower() not in ("bin", "binti", "a/l", "a/p", "anak"):
                    if len(part) == 2 and (part.lower() in TWO_CHAR_STOPWORDS or not re.match(r"^[A-Z][a-z]$", part)):
                        continue
                    tokens.append(part)
    # Deduplicate longest-first
    uniq = sorted(set(tokens), key=lambda s: (-len(s), s))
    return uniq


def apply_profile_blocklist(text: str, tokens: list[str], placeholder: str = "[REDACTED]") -> str:
    out = text
    for tok in tokens:
        if len(tok) == 2:
            out = re.sub(r"\b" + re.escape(tok) + r"\b", placeholder, out)
        else:
            out = re.sub(r"\b" + re.escape(tok) + r"\b", placeholder, out, flags=re.IGNORECASE)
    return out


def is_pii_redacted_strict(redacted: str, pii_type: str, value: str) -> bool:
    is_name_type = pii_type in ("unlabeled_patient_name", "unlabeled_third_party_name", "labeled_pii_and_dob")
    if not is_name_type:
        if value.lower() in redacted.lower():
            return False
        digits_only = re.sub(r"\D", "", value)
        if pii_type in ("malaysian_mykad", "phone") and len(digits_only) >= 8:
            redacted_digits = re.sub(r"\D", "", redacted)
            if digits_only in redacted_digits:
                return False
        return True

    if re.match(r"^\d{1,4}[-\/]\d{1,2}[-\/]\d{1,4}$", value) or re.match(r"^REG-", value, re.I):
        return value.lower() not in redacted.lower()

    raw_tokens = re.split(r"[\s,()|;:+]+", value)
    for tok in raw_tokens:
        tok = tok.strip(".-_/")
        low = tok.lower()
        if len(tok) < 2 or low in IGNORE_NAME_TOKENS:
            continue
        if tok.isdigit() and len(tok) < 4:
            continue
        flags = 0 if len(tok) == 2 else re.IGNORECASE
        if re.search(r"(?<![A-Za-z0-9])" + re.escape(tok) + r"(?![A-Za-z0-9])", redacted, flags):
            return False
    return True


def is_clinical_preserved_strict(redacted: str, value: str) -> bool:
    norm_red = re.sub(r"\s+", " ", redacted.lower())
    norm_val = re.sub(r"\s+", " ", value.lower())
    return norm_val in norm_red


TOKEN_RE = re.compile(r"[A-Za-z0-9]+(?:/[A-Za-z0-9]+|\.[0-9]+)?")
PLACEHOLDER_RE = re.compile(r"\[REDACTED[^\]]*\]|<[A-Z_]+>|\{\{[A-Z_]+\}\}|\*+")
PII_LABEL_RE = re.compile(
    r"\b(?:patient\s*name|full\s*name|mykad|nric|passport(?:\s*(?:no|number))?|national[_\s-]*id|nid|ic\s*(?:no|number)|mrn|patient\s*id|reg(?:istration)?\s*no|dob|date\s+of\s+birth|birth\s*date|address|phone|mobile|tel(?:ephone)?|contact(?:\s*(?:no|number))?|email|emergency\s*contact|next\s*of\s*kin|nok)\b\s*[:#=-]?",
    re.IGNORECASE,
)


def compute_full_note_token_stats(note: dict, redacted: str) -> dict:
    """
    Computes unit-consistent full-note word-token metrics across EVERY alphanumeric token
    in the clinical note:
      - Pure token-level PII TP / FN across all ground-truth PII tokens
      - Full-note non-PII FP tokens (both all-tokens and non-date-tokens)
      - Mutually exclusive per-category FP breakdown summing identically to fp_all
        (clinical_dates + six_digit_counts + medication_dosages + labs_vitals_acronyms + general_prose_words == fp_all)
    """
    text = note["text"]
    n_chars = len(text)
    pii_mask = [False] * n_chars
    label_mask = [False] * n_chars
    cat_mask = [None] * n_chars

    def mark_span(val: str, mask, value=True, overwrite=True):
        if not val:
            return
        for m in re.finditer(re.escape(val), text, re.IGNORECASE):
            for idx in range(m.start(), m.end()):
                if overwrite or mask[idx] is None:
                    mask[idx] = value

    for item in note["pii"]:
        mark_span(item["value"], pii_mask, True, True)
    for m in PII_LABEL_RE.finditer(text):
        for idx in range(m.start(), m.end()):
            label_mask[idx] = True

    # Assign clinical categories in priority order for FP breakdown
    cat_priority = [
        ("clinical_date", "clinical_dates"),
        ("six_digit_count", "six_digit_counts"),
        ("medication_dosage", "medication_dosages"),
        ("vital_sign", "labs_vitals_acronyms"),
        ("lab_numeric", "labs_vitals_acronyms"),
        ("clinical_inequality", "labs_vitals_acronyms"),
        ("clinical_acronym", "labs_vitals_acronyms"),
    ]
    for raw_cat, bucket in cat_priority:
        for clin in note["clinical"]:
            if clin["type"] == raw_cat:
                mark_span(clin["value"], cat_mask, bucket, overwrite=False)

    # Surviving tokens in redacted output (after removing redaction placeholders)
    clean_red = PLACEHOLDER_RE.sub(" ", redacted)
    red_counts: dict[str, int] = {}
    for m in TOKEN_RE.finditer(clean_red):
        tok = m.group(0).lower()
        red_counts[tok] = red_counts.get(tok, 0) + 1

    # Partition original tokens into: PII tokens vs Non-PII tokens (by category)
    pii_orig_counts: dict[str, int] = {}
    non_pii_by_tok_and_cat: dict[str, list[str]] = {}
    date_orig_counts: dict[str, int] = {}

    for m in TOKEN_RE.finditer(text):
        s, e = m.start(), m.end()
        tok = m.group(0).lower()
        if any(pii_mask[i] for i in range(s, e)):
            if tok not in ("bin", "binti", "a/l", "a/p", "anak"):
                pii_orig_counts[tok] = pii_orig_counts.get(tok, 0) + 1
            continue
        if any(label_mask[i] for i in range(s, e)):
            continue
        if tok in ("bin", "binti", "a/l", "a/p", "anak"):
            continue
        # Determine category bucket for this non-PII token
        bucket = "general_prose_words"
        for i in range(s, e):
            if cat_mask[i] is not None:
                bucket = cat_mask[i]
                break
        non_pii_by_tok_and_cat.setdefault(tok, []).append(bucket)
        if bucket == "clinical_dates":
            date_orig_counts[tok] = date_orig_counts.get(tok, 0) + 1

    # Compute pure token-level PII TP/FN and non-PII FP per token cleanly
    # When a token appears in both PII and non-PII (rare), non-PII surviving tokens take precedence
    # for computing non-PII FP, and PII FN checks remaining excess above non-PII count (or exact remaining for PII-only tokens).
    fp_breakdown = {
        "clinical_dates": 0,
        "six_digit_counts": 0,
        "medication_dosages": 0,
        "labs_vitals_acronyms": 0,
        "general_prose_words": 0,
    }
    total_non_pii_all = 0
    total_non_pii_nondate = 0
    fp_all = 0
    fp_nondate = 0

    for tok, buckets in non_pii_by_tok_and_cat.items():
        cnt_all = len(buckets)
        cnt_date = sum(1 for b in buckets if b == "clinical_dates")
        cnt_nd = cnt_all - cnt_date
        total_non_pii_all += cnt_all
        total_non_pii_nondate += cnt_nd

        surviving = red_counts.get(tok, 0)
        deficit = max(0, cnt_all - surviving)
        if deficit > 0:
            fp_all += deficit
            # Attribute deficits in priority order: clinical_dates first (if date stripped), then annotated clinical categories, then general prose
            order = ["clinical_dates", "six_digit_counts", "medication_dosages", "labs_vitals_acronyms", "general_prose_words"]
            rem = deficit
            for b in order:
                avail = sum(1 for x in buckets if x == b)
                if avail > 0 and rem > 0:
                    take = min(avail, rem)
                    fp_breakdown[b] += take
                    rem -= take
            # Non-date FP is everything except clinical_dates
            fp_nondate += (deficit - min(cnt_date, deficit))

    # Pure token-level PII TP & FN
    # Total PII tokens = sum(pii_orig_counts.values()). For each PII token, how many leaked?
    # A PII occurrence leaked if surviving tokens exceed the non-PII occurrences of the same token.
    total_pii_tokens = sum(pii_orig_counts.values())
    token_fn = 0
    for tok, p_cnt in pii_orig_counts.items():
        non_pii_cnt = len(non_pii_by_tok_and_cat.get(tok, []))
        surviving = red_counts.get(tok, 0)
        leaked = min(p_cnt, max(0, surviving - non_pii_cnt))
        token_fn += leaked
    token_tp = total_pii_tokens - token_fn

    return {
        "token_tp": token_tp,
        "token_fn": token_fn,
        "total_pii_tokens": total_pii_tokens,
        "fp_all": fp_all,
        "total_non_pii_all": total_non_pii_all,
        "fp_nondate": fp_nondate,
        "total_non_pii_nondate": total_non_pii_nondate,
        "fp_breakdown": fp_breakdown,
    }


def cluster_bootstrap_ci(note_rows: list[dict], metric_fn, n_boot: int = 2000, seed: int = 20261215) -> dict:
    rng = random.Random(seed)
    n = len(note_rows)
    vals = []
    for _ in range(n_boot):
        sample = [note_rows[rng.randrange(n)] for _ in range(n)]
        vals.append(metric_fn(sample))
    vals.sort()
    lo = vals[int(0.025 * (n_boot - 1))]
    hi = vals[int(0.975 * (n_boot - 1))]
    return {"low_pct": round(lo * 100.0, 2), "high_pct": round(hi * 100.0, 2)}


def evaluate_outputs(name: str, corpus: list, outputs_by_id: dict, latencies_us: list) -> dict:
    tp = fn = fp_all_clin = tn_all_clin = 0
    fp_nondate_clin = tn_nondate_clin = 0
    full_note_fp_all = full_note_tot_all = 0
    full_note_fp_nondate = full_note_tot_nondate = 0
    pure_tok_tp = pure_tok_fn = pure_tok_tot = 0
    fp_breakdown_tot = {
        "clinical_dates": 0,
        "six_digit_counts": 0,
        "medication_dosages": 0,
        "labs_vitals_acronyms": 0,
        "general_prose_words": 0,
    }
    by_pii = {}
    by_clin = {}
    missed_examples = []
    over_redacted_examples = []
    per_note_stats = []

    for note in corpus:
        nid = str(note["id"])
        redacted = outputs_by_id[nid]
        n_tp = n_fn = n_tn_nd = n_fp_nd = 0

        for item in note["pii"]:
            ptype = item["type"]
            if ptype not in by_pii:
                by_pii[ptype] = {"total": 0, "tp": 0, "fn": 0}
            by_pii[ptype]["total"] += 1
            if is_pii_redacted_strict(redacted, ptype, item["value"]):
                tp += 1
                n_tp += 1
                by_pii[ptype]["tp"] += 1
            else:
                fn += 1
                n_fn += 1
                by_pii[ptype]["fn"] += 1
                missed_examples.append({"note_id": note["id"], "type": ptype, "value": item["value"]})

        for clin in note["clinical"]:
            ctype = clin["type"]
            if ctype not in by_clin:
                by_clin[ctype] = {"total": 0, "preserved": 0, "over_redacted": 0}
            by_clin[ctype]["total"] += 1
            preserved = is_clinical_preserved_strict(redacted, clin["value"])
            if preserved:
                tn_all_clin += 1
                by_clin[ctype]["preserved"] += 1
                if ctype != "clinical_date":
                    tn_nondate_clin += 1
                    n_tn_nd += 1
            else:
                fp_all_clin += 1
                by_clin[ctype]["over_redacted"] += 1
                if ctype != "clinical_date":
                    fp_nondate_clin += 1
                    n_fp_nd += 1
                over_redacted_examples.append({"note_id": note["id"], "type": ctype, "value": clin["value"]})

        ts = compute_full_note_token_stats(note, redacted)
        full_note_fp_all += ts["fp_all"]
        full_note_tot_all += ts["total_non_pii_all"]
        full_note_fp_nondate += ts["fp_nondate"]
        full_note_tot_nondate += ts["total_non_pii_nondate"]
        pure_tok_tp += ts["token_tp"]
        pure_tok_fn += ts["token_fn"]
        pure_tok_tot += ts["total_pii_tokens"]
        for bk, bv in ts["fp_breakdown"].items():
            fp_breakdown_tot[bk] += bv

        per_note_stats.append({
            "tp": n_tp,
            "fn": n_fn,
            "tn_nd": n_tn_nd,
            "fp_nd": n_fp_nd,
            "tok_tp": ts["token_tp"],
            "tok_fn": ts["token_fn"],
            "tok_fp_nd": ts["fp_nondate"],
        })

    def f_scores(p: float, r: float) -> tuple[float, float]:
        f1 = (2 * p * r) / (p + r) if (p + r) > 0 else 0.0
        f2 = (5 * p * r) / (4 * p + r) if (4 * p + r) > 0 else 0.0
        return round(f1 * 100.0, 2), round(f2 * 100.0, 2)

    rec = tp / (tp + fn) if (tp + fn) > 0 else 0.0
    # Protocol A: Annotated-clinical FP precision (all 298 clinical items)
    prec_all = tp / (tp + fp_all_clin) if (tp + fp_all_clin) > 0 else 0.0
    f1_all, f2_all = f_scores(prec_all, rec)
    # Protocol B: Fair Non-Date Protocol (Safe-Harbor confound removed; 228 non-date clinical items)
    prec_nd = tp / (tp + fp_nondate_clin) if (tp + fp_nondate_clin) > 0 else 0.0
    f1_nd, f2_nd = f_scores(prec_nd, rec)
    # Protocol C (Legacy Mixed Entity-TP / Token-FP retained for backward reference)
    prec_full_all = tp / (tp + full_note_fp_all) if (tp + full_note_fp_all) > 0 else 0.0
    f1_full_all, f2_full_all = f_scores(prec_full_all, rec)
    prec_full_nd = tp / (tp + full_note_fp_nondate) if (tp + full_note_fp_nondate) > 0 else 0.0
    f1_full_nd, f2_full_nd = f_scores(prec_full_nd, rec)
    # Protocol C-Consistent: Pure Unit-Matched Token-Level Precision, Recall, F1, F2 (Token TP vs Token FP & Token FN)
    tok_rec = pure_tok_tp / (pure_tok_tp + pure_tok_fn) if (pure_tok_tp + pure_tok_fn) > 0 else 0.0
    tok_prec_all = pure_tok_tp / (pure_tok_tp + full_note_fp_all) if (pure_tok_tp + full_note_fp_all) > 0 else 0.0
    tok_f1_all, tok_f2_all = f_scores(tok_prec_all, tok_rec)
    tok_prec_nd = pure_tok_tp / (pure_tok_tp + full_note_fp_nondate) if (pure_tok_tp + full_note_fp_nondate) > 0 else 0.0
    tok_f1_nd, tok_f2_nd = f_scores(tok_prec_nd, tok_rec)

    # Note-level cluster bootstrap 95% CIs (n_boot = 2,000, accounts for within-note correlation across 60 notes)
    ci_recall_cluster = cluster_bootstrap_ci(
        per_note_stats,
        lambda rows: sum(r["tp"] for r in rows) / max(1, sum(r["tp"] + r["fn"] for r in rows)),
    )
    ci_clin_nd_cluster = cluster_bootstrap_ci(
        per_note_stats,
        lambda rows: sum(r["tn_nd"] for r in rows) / max(1, sum(r["tn_nd"] + r["fp_nd"] for r in rows)),
    )
    ci_tok_prec_nd_cluster = cluster_bootstrap_ci(
        per_note_stats,
        lambda rows: sum(r["tok_tp"] for r in rows) / max(1, sum(r["tok_tp"] + r["tok_fp_nd"] for r in rows)),
    )
    ci_tok_rec_cluster = cluster_bootstrap_ci(
        per_note_stats,
        lambda rows: sum(r["tok_tp"] for r in rows) / max(1, sum(r["tok_tp"] + r["tok_fn"] for r in rows)),
    )
    def _boot_tok_f1_nd(rows):
        ttp = sum(r["tok_tp"] for r in rows)
        tfn = sum(r["tok_fn"] for r in rows)
        tfp = sum(r["tok_fp_nd"] for r in rows)
        p = ttp / max(1, ttp + tfp)
        r = ttp / max(1, ttp + tfn)
        return (2 * p * r) / (p + r) if (p + r) > 0 else 0.0
    def _boot_tok_f2_nd(rows):
        ttp = sum(r["tok_tp"] for r in rows)
        tfn = sum(r["tok_fn"] for r in rows)
        tfp = sum(r["tok_fp_nd"] for r in rows)
        p = ttp / max(1, ttp + tfp)
        r = ttp / max(1, ttp + tfn)
        return (5 * p * r) / (4 * p + r) if (4 * p + r) > 0 else 0.0
    ci_tok_f1_nd_cluster = cluster_bootstrap_ci(per_note_stats, _boot_tok_f1_nd)
    ci_tok_f2_nd_cluster = cluster_bootstrap_ci(per_note_stats, _boot_tok_f2_nd)

    for k, v in by_pii.items():
        v["recall_pct"] = round((v["tp"] / max(1, v["total"])) * 100.0, 2)
        v["ci_95"] = wilson_ci_95(v["tp"], v["total"])
    for k, v in by_clin.items():
        v["preservation_pct"] = round((v["preserved"] / max(1, v["total"])) * 100.0, 2)
        v["ci_95"] = wilson_ci_95(v["preserved"], v["total"])

    pat_tp = sum(v["tp"] for k, v in by_pii.items() if k != "unlabeled_third_party_name")
    pat_tot = sum(v["total"] for k, v in by_pii.items() if k != "unlabeled_third_party_name")
    tp3_tp = by_pii.get("unlabeled_third_party_name", {}).get("tp", 0)
    tp3_tot = by_pii.get("unlabeled_third_party_name", {}).get("total", 0)

    lats = sorted(latencies_us)
    mean_us = sum(lats) / len(lats) if lats else 0.0
    p95_us = lats[int(math.floor(0.95 * (len(lats) - 1)))] if lats else 0.0

    total_clin = tn_all_clin + fp_all_clin
    total_nd_clin = tn_nondate_clin + fp_nondate_clin

    res = {
        "pipeline": name,
        "notes_evaluated": len(corpus),
        "total_pii_entities": tp + fn,
        "total_clinical_entities": total_clin,
        "total_nondate_clinical_entities": total_nd_clin,
        "tp": tp,
        "fn_leaked_pii": fn,
        "fp_over_redacted_clinical": fp_all_clin,
        "fp_over_redacted_nondate_clinical": fp_nondate_clin,
        "tn_preserved_clinical": tn_all_clin,
        "tn_preserved_nondate_clinical": tn_nondate_clin,
        "recall_pct": round(rec * 100.0, 2),
        "recall_ci_95": wilson_ci_95(tp, tp + fn),
        "patient_owned_pii_tp": pat_tp,
        "patient_owned_pii_total": pat_tot,
        "patient_owned_pii_recall_pct": round((pat_tp / max(1, pat_tot)) * 100.0, 2),
        "third_party_pii_tp": tp3_tp,
        "third_party_pii_total": tp3_tot,
        "third_party_pii_recall_pct": round((tp3_tp / max(1, tp3_tot)) * 100.0, 2),
        # Protocol A (All 298 annotated clinical items)
        "precision_annotated_all_pct": round(prec_all * 100.0, 2),
        "f1_annotated_all_pct": f1_all,
        "f2_annotated_all_pct": f2_all,
        "clinical_preservation_all_pct": round((tn_all_clin / max(1, total_clin)) * 100.0, 2),
        # Protocol B (Fair Non-Date: 228 non-date clinical items — Safe Harbor confound removed)
        "precision_nondate_pct": round(prec_nd * 100.0, 2),
        "f1_nondate_pct": f1_nd,
        "f2_nondate_pct": f2_nd,
        "clinical_preservation_nondate_pct": round((tn_nondate_clin / max(1, total_nd_clin)) * 100.0, 2),
        # Protocol C (True Full-Note Token Precision across entire clinical note)
        "full_note_non_pii_tokens_all": full_note_tot_all,
        "full_note_fp_tokens_all": full_note_fp_all,
        "full_note_precision_all_pct": round(prec_full_all * 100.0, 2),
        "full_note_f1_all_pct": f1_full_all,
        "full_note_non_pii_tokens_nondate": full_note_tot_nondate,
        "full_note_fp_tokens_nondate": full_note_fp_nondate,
        "full_note_precision_nondate_pct": round(prec_full_nd * 100.0, 2),
        "full_note_f1_nondate_pct": f1_full_nd,
        "full_note_token_preservation_nondate_pct": round(((full_note_tot_nondate - full_note_fp_nondate) / max(1, full_note_tot_nondate)) * 100.0, 2),
        # Protocol C-Consistent: Pure Unit-Matched Token-Level TP/FP/FN
        "pure_token_total_pii": pure_tok_tot,
        "pure_token_tp": pure_tok_tp,
        "pure_token_fn": pure_tok_fn,
        "pure_token_recall_pct": round(tok_rec * 100.0, 2),
        "pure_token_precision_all_pct": round(tok_prec_all * 100.0, 2),
        "pure_token_f1_all_pct": tok_f1_all,
        "pure_token_precision_nondate_pct": round(tok_prec_nd * 100.0, 2),
        "pure_token_f1_nondate_pct": tok_f1_nd,
        "pure_token_f2_nondate_pct": tok_f2_nd,
        "fp_token_breakdown": fp_breakdown_tot,
        "cluster_bootstrap_ci_95": {
            "n_boot": 2000,
            "cluster_unit": "clinical_note (M=60)",
            "entity_recall_pct": ci_recall_cluster,
            "clinical_preservation_nondate_pct": ci_clin_nd_cluster,
            "pure_token_recall_pct": ci_tok_rec_cluster,
            "pure_token_precision_nondate_pct": ci_tok_prec_nd_cluster,
            "pure_token_f1_nondate_pct": ci_tok_f1_nd_cluster,
            "pure_token_f2_nondate_pct": ci_tok_f2_nd_cluster,
        },
        "latency_ms_per_note": {"mean": round(mean_us / 1000.0, 3), "p95": round(p95_us / 1000.0, 3)},
        "pii_by_category": by_pii,
        "clinical_by_category": by_clin,
        "sample_over_redacted": over_redacted_examples[:12],
        "sample_missed_pii": missed_examples[:12],
    }

    print(
        f"[{name:48s}] Rec={res['recall_pct']:6.2f}% (Pat={res['patient_owned_pii_recall_pct']:6.2f}% 3rd={res['third_party_pii_recall_pct']:5.2f}%) | "
        f"ND-Clin={res['clinical_preservation_nondate_pct']:6.2f}% | "
        f"PureTok-P={res['pure_token_precision_nondate_pct']:6.2f}% PureTok-F1={res['pure_token_f1_nondate_pct']:6.2f}% (FP={full_note_fp_nondate:4d}) | "
        f"Lat={res['latency_ms_per_note']['mean']:6.2f}ms",
        file=sys.stderr,
    )
    return res


def run_philter(corpus: list, inject_profile: bool = False) -> tuple[dict, list]:
    philter_dir = os.path.dirname(philter_ucsf.__file__)
    outputs = {}
    latencies_us = []
    with tempfile.TemporaryDirectory() as td:
        in_dir = os.path.join(td, "in") + "/"
        out_dir = os.path.join(td, "out") + "/"
        os.makedirs(in_dir, exist_ok=True)
        os.makedirs(out_dir, exist_ok=True)
        pre_us = 0.0
        for note in corpus:
            txt = note["text"]
            if inject_profile:
                t_pre = time.perf_counter()
                txt = apply_profile_blocklist(txt, build_profile_tokens(note.get("profile", {})), "****")
                pre_us += (time.perf_counter() - t_pre) * 1e6
            with open(os.path.join(in_dir, f"{note['id']}.txt"), "w", encoding="utf-8") as f:
                f.write(txt)

        old_cwd = os.getcwd()
        os.chdir(philter_dir)
        try:
            filt = Philter({
                "verbose": False,
                "run_eval": False,
                "finpath": in_dir,
                "foutpath": out_dir,
                "outformat": "asterisk",
                "filters": os.path.join(philter_dir, "configs", "philter_delta.json"),
                "cachepos": None,
            })
            t_init = time.perf_counter()
            filt.map_coordinates()
            filt.transform()
            t_end = time.perf_counter()
        finally:
            os.chdir(old_cwd)

        per_note_us = (((t_end - t_init) * 1e6) + pre_us) / len(corpus)
        for note in corpus:
            nid = str(note["id"])
            with open(os.path.join(out_dir, f"{note['id']}.txt"), "r", encoding="utf-8") as f:
                outputs[nid] = f.read()
            latencies_us.append(per_note_us)
    return outputs, latencies_us


def build_presidio_my_mrn_recognizers() -> list[PatternRecognizer]:
    return [
        PatternRecognizer(
            supported_entity="MY_MYKAD",
            patterns=[Pattern("mykad", r"\b\d{6}-?\d{2}-?\d{4}\b", 0.90)],
        ),
        PatternRecognizer(
            supported_entity="MY_MRN",
            patterns=[Pattern("my_mrn", r"\b(?:MRN|UHID|PAT|RN|REG|PID)[-#:\s]*(?=[A-Z0-9-]*\d)[A-Z0-9-]{4,14}\b", 0.90)],
        ),
        PatternRecognizer(
            supported_entity="MY_PHONE",
            patterns=[Pattern("my_phone", r"(?<!\d)(?:\+?60|\+?65|01)[-\s]?\d{1,2}[-\s]?\d{3,4}[-\s]?\d{4}(?!\d)", 0.85)],
        ),
        PatternRecognizer(
            supported_entity="MY_PASSPORT",
            patterns=[Pattern("my_passport", r"\b[A-Z]\d{7,8}\b", 0.70)],
        ),
        PatternRecognizer(
            supported_entity="LABELED_DOB",
            patterns=[Pattern("labeled_dob", r"(?i)\b(?:DOB|Date\s+of\s+Birth|Birth\s+Date)\s*[:=-]\s*\d{1,4}[-\/]\d{1,2}[-\/]\d{1,4}", 0.90)],
        ),
    ]


def run_presidio(corpus: list, inject_profile: bool = False, custom_my_mrn: bool = False) -> tuple[dict, list]:
    analyzer = AnalyzerEngine()
    anonymizer = AnonymizerEngine()
    static_custom = build_presidio_my_mrn_recognizers() if custom_my_mrn else []
    _ = analyzer.analyze(text=corpus[0]["text"], language="en", ad_hoc_recognizers=static_custom if static_custom else None)
    outputs = {}
    latencies_us = []
    for note in corpus:
        t0 = time.perf_counter()
        ad_hoc = list(static_custom)
        if inject_profile:
            toks = build_profile_tokens(note.get("profile", {}))
            if toks:
                ad_hoc.append(PatternRecognizer(supported_entity="PATIENT_PROFILE_PII", deny_list=toks))
        results = analyzer.analyze(text=note["text"], language="en", ad_hoc_recognizers=ad_hoc if ad_hoc else None)
        anon = anonymizer.anonymize(text=note["text"], analyzer_results=results)
        dt_us = (time.perf_counter() - t0) * 1e6
        outputs[str(note["id"])] = anon.text
        latencies_us.append(dt_us)
    return outputs, latencies_us


def run_scrubadub(corpus: list) -> tuple[dict, list]:
    scrubber = scrubadub.Scrubber()
    _ = scrubber.clean(corpus[0]["text"])
    outputs = {}
    latencies_us = []
    for note in corpus:
        t0 = time.perf_counter()
        cleaned = scrubber.clean(note["text"])
        dt_us = (time.perf_counter() - t0) * 1e6
        outputs[str(note["id"])] = cleaned
        latencies_us.append(dt_us)
    return outputs, latencies_us


def redact_spacy_person_only(nlp, text: str) -> str:
    doc = nlp(text)
    spans = []
    clinical_guard = re.compile(
        r"(?:\d|mg|mcg|mmol|umol|g/dl|/ul|mmhg|bpm|iu/l|hba1c|egfr|tsh|alt|ast|alp|crp|esr|inr|ldl|hdl|spo2|pid|rn|tb|copd|ckd|pcos|lscs|nihss|curb|hfmref|tab|cap|syr|inj|od|bd|tds|qid|prn|metformin|amlodipine|atorvastatin|perindopril|losartan|bisoprolol|empagliflozin|warfarin|aspirin|clopidogrel|carbimazole|propranolol|prednisolone|omeprazole|tamsulosin|paracetamol|tramadol|amoxicillin|azithromycin|levothyroxine|isotretinoin|apixaban|gabapentin|levetiracetam|sertraline|lithium|quetiapine|escitalopram|rivaroxaban|celecoxib|imatinib|deferasirox|symbicort|tiotropium|fluticasone|salbutamol|nifedipine|labetalol|tranexamic|maltofer|doxorubicin|cyclophosphamide|ondansetron|tenofovir|methotrexate|pantoprazole|domperidone|latanoprost|mecobalamin|redacted)",
        re.I,
    )
    for ent in doc.ents:
        if ent.label_ == "PERSON":
            val = ent.text.strip()
            if len(val) < 3 or clinical_guard.search(val):
                continue
            spans.append((ent.start_char, ent.end_char))
    if not spans:
        return text
    out = []
    last = 0
    for s, e in sorted(spans):
        if s < last:
            continue
        out.append(text[last:s])
        out.append("[REDACTED_NER]")
        last = e
    out.append(text[last:])
    return "".join(out)


def run_spacy_us_regex(nlp, corpus: list) -> tuple[dict, list]:
    us_email = re.compile(r"\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b", re.I)
    us_phone = re.compile(r"(?<!\d)(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}(?!\d)")
    us_ssn = re.compile(r"(?<!\d)\d{3}-\d{2}-\d{4}(?!\d)")
    _ = nlp(corpus[0]["text"])
    outputs = {}
    latencies_us = []
    for note in corpus:
        t0 = time.perf_counter()
        txt = us_email.sub("[REDACTED_EMAIL]", note["text"])
        txt = us_ssn.sub("[REDACTED_SSN]", txt)
        txt = us_phone.sub("[REDACTED_PHONE]", txt)
        txt = redact_spacy_person_only(nlp, txt)
        dt_us = (time.perf_counter() - t0) * 1e6
        outputs[str(note["id"])] = txt
        latencies_us.append(dt_us)
    return outputs, latencies_us


def run_hybrid_det_plus_spacy(nlp, corpus: list, php_det_outputs: dict, php_mean_us: float) -> tuple[dict, list]:
    _ = nlp(php_det_outputs[str(corpus[0]["id"])])
    outputs = {}
    latencies_us = []
    for note in corpus:
        nid = str(note["id"])
        base_txt = php_det_outputs[nid]
        t0 = time.perf_counter()
        hybrid_txt = redact_spacy_person_only(nlp, base_txt)
        dt_us = (time.perf_counter() - t0) * 1e6
        outputs[nid] = hybrid_txt
        latencies_us.append(php_mean_us + dt_us)
    return outputs, latencies_us


def main():
    corpus_data = json.loads(CORPUS_PATH.read_text(encoding="utf-8"))
    corpus = corpus_data["notes"]
    php_data = json.loads(PHP_OUT_PATH.read_text(encoding="utf-8"))
    nlp = spacy.load("en_core_web_sm")

    print(f"Running 10 PII pipelines (incl. Profile-Injected Philter/Presidio + Localized Presidio MY/MRN + Pure Token-Level Precision & Cluster Bootstrap CIs) on {len(corpus)} notes...", file=sys.stderr)

    results = []

    p_def_out, p_def_lat = run_philter(corpus, inject_profile=False)
    results.append(evaluate_outputs("UCSF Philter 1.0.3 (Default Blind)", corpus, p_def_out, p_def_lat))

    p_inj_out, p_inj_lat = run_philter(corpus, inject_profile=True)
    results.append(evaluate_outputs("UCSF Philter 1.0.3 (+ Profile Blocklist)", corpus, p_inj_out, p_inj_lat))

    pr_def_out, pr_def_lat = run_presidio(corpus, inject_profile=False)
    results.append(evaluate_outputs("Microsoft Presidio 2.2.366 (Default Blind)", corpus, pr_def_out, pr_def_lat))

    pr_inj_out, pr_inj_lat = run_presidio(corpus, inject_profile=True)
    results.append(evaluate_outputs("Microsoft Presidio 2.2.366 (+ Profile Deny)", corpus, pr_inj_out, pr_inj_lat))

    pr_loc_out, pr_loc_lat = run_presidio(corpus, inject_profile=True, custom_my_mrn=True)
    results.append(evaluate_outputs("Microsoft Presidio 2.2.366 (+ Profile + Custom MY/MRN)", corpus, pr_loc_out, pr_loc_lat))

    scrub_out, scrub_lat = run_scrubadub(corpus)
    results.append(evaluate_outputs("Scrubadub 2.0.1 (Default Blind)", corpus, scrub_out, scrub_lat))

    spacy_out, spacy_lat = run_spacy_us_regex(nlp, corpus)
    results.append(evaluate_outputs("spaCy en_core_web_sm + US Regex (Blind)", corpus, spacy_out, spacy_lat))

    regex_lat = [php_data["regex_only_latency_us"]["mean"]] * len(corpus)
    results.append(evaluate_outputs("MEDeLIFE Regex-Only (Blind Ablation)", corpus, php_data["regex_only_ablation"], regex_lat))

    det_lat = [php_data["deterministic_latency_us"]["mean"]] * len(corpus)
    results.append(evaluate_outputs("MEDeLIFE Deterministic (Profile+MY)", corpus, php_data["deterministic_profile_plus_regex"], det_lat))

    hyb_out, hyb_lat = run_hybrid_det_plus_spacy(
        nlp, corpus, php_data["deterministic_profile_plus_regex"], php_data["deterministic_latency_us"]["mean"]
    )
    results.append(evaluate_outputs("MEDeLIFE Det.+NER (Profile+MY+spaCy)", corpus, hyb_out, hyb_lat))

    report = {
        "benchmark": "03b_pii_external_baselines_60note_round4_parity",
        "corpus_file": "research_paper/benchmarks/data/synthetic_malaysian_clinical_corpus_60.json",
        "notes_evaluated": len(corpus),
        "strict_token_level_scoring": True,
        "scoring_protocols": {
            "protocol_a_annotated_all": "Annotated clinical items (n=298 incl. 70 dates) — reflects clinical-date utility",
            "protocol_b_fair_nondate": "Non-date clinical items (n=228 excl. 70 dates) — removes HIPAA Safe Harbor date confound",
            "protocol_c_pure_token_nondate": "Unit-consistent full-note pure word-token Precision, Recall, and F1 (excl. clinical dates) — matches token-level TP against token-level FP across every word in the note, with note-level cluster bootstrap 95% CIs (2,000 resamples)",
        },
        "tool_versions": {
            "philter_ucsf": "1.0.3 (configs/philter_delta.json)",
            "presidio_analyzer": "2.2.366",
            "presidio_anonymizer": "2.2.366",
            "scrubadub": "2.0.1",
            "spacy": f"{spacy.__version__} (en_core_web_sm 3.8.0)",
        },
        "pipelines": results,
    }

    out_json = RESULTS_DIR / "03_pii_comparison_benchmark.json"
    out_json.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")

    out_csv = RESULTS_DIR / "03_pii_comparison_benchmark.csv"
    with out_csv.open("w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow([
            "pipeline", "tp", "fn", "recall_pct", "pat_owned_rec_pct", "third_party_rec_pct",
            "clin_pres_all_pct", "clin_pres_nondate_pct", "prec_nondate_pct", "f1_nondate_pct", "f2_nondate_pct",
            "pure_tok_tp", "pure_tok_fn", "full_note_fp_nondate", "pure_tok_prec_nondate_pct", "pure_tok_f1_nondate_pct",
            "pure_tok_f2_nondate_pct", "full_note_tok_pres_nondate_pct", "mean_latency_ms",
        ])
        for r in results:
            w.writerow([
                r["pipeline"], r["tp"], r["fn_leaked_pii"], r["recall_pct"],
                r["patient_owned_pii_recall_pct"], r["third_party_pii_recall_pct"],
                r["clinical_preservation_all_pct"], r["clinical_preservation_nondate_pct"],
                r["precision_nondate_pct"], r["f1_nondate_pct"], r["f2_nondate_pct"],
                r["pure_token_tp"], r["pure_token_fn"], r["full_note_fp_tokens_nondate"],
                r["pure_token_precision_nondate_pct"], r["pure_token_f1_nondate_pct"],
                r["pure_token_f2_nondate_pct"], r["full_note_token_preservation_nondate_pct"],
                r["latency_ms_per_note"]["mean"],
            ])

    print(f"Saved Round-4 {out_json.name} and {out_csv.name} successfully.")


if __name__ == "__main__":
    main()
