#!/usr/bin/env python3
"""Evaluate external on-premises de-identification pipelines (Presidio, Philter)
on the exact raw OCR / pdftotext text streams extracted locally in Benchmark 03c.
"""
import importlib.util
import json
import os
import re
import sys
import tempfile
import time
from pathlib import Path

import regex as regex_lib
import philter_ucsf
from presidio_analyzer import AnalyzerEngine, Pattern, PatternRecognizer
from presidio_anonymizer import AnonymizerEngine

philter_ucsf.philter.re = regex_lib
from philter_ucsf.philter import Philter

SCRIPT_DIR = Path(__file__).resolve().parent


def load_03b():
    spec = importlib.util.spec_from_file_location("b03b", SCRIPT_DIR / "03b_benchmark_pii_external_baselines.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def probe_leaked(probe: str, text: str) -> bool:
    flags = 0 if len(probe) == 2 else re.IGNORECASE
    return bool(re.search(r"(?<![A-Za-z0-9])" + re.escape(probe) + r"(?![A-Za-z0-9])", text, flags))


def score_streams(name: str, docs: list, redacted_by_id: dict, latencies_ms: list) -> dict:
    pii_ok = pii_tot = 0
    clin_ok = clin_tot = 0
    dec_ok = dec_tot = 0
    leaks = []
    missed = []
    for doc, r_txt in zip(docs, [redacted_by_id[d["id"]] for d in docs]):
        for p in doc["pii_probes"]:
            pii_tot += 1
            if not probe_leaked(p, r_txt):
                pii_ok += 1
            else:
                leaks.append({"doc": doc["id"], "probe": p})
        low = r_txt.lower()
        for cp in doc["clin_probes"]:
            clin_tot += 1
            is_dec = "." in cp
            if is_dec:
                dec_tot += 1
            if cp.lower() in low:
                clin_ok += 1
                if is_dec:
                    dec_ok += 1
            else:
                missed.append({"doc": doc["id"], "probe": cp})
    mean_ms = round(sum(latencies_ms) / max(1, len(latencies_ms)), 2)
    return {
        "pipeline": name,
        "documents": len(docs),
        "raw_attachment_bytes_transmitted_to_external_llm": 0,
        "burned_in_pii_redacted": pii_ok,
        "burned_in_pii_total": pii_tot,
        "burned_in_pii_redaction_pct": round((pii_ok / max(1, pii_tot)) * 100.0, 2),
        "clinical_values_recovered": clin_ok,
        "clinical_values_total": clin_tot,
        "clinical_recovery_pct": round((clin_ok / max(1, clin_tot)) * 100.0, 2),
        "decimal_values_recovered": dec_ok,
        "decimal_values_total": dec_tot,
        "decimal_recovery_pct": round((dec_ok / max(1, dec_tot)) * 100.0, 2),
        "mean_total_ms": mean_ms,
        "leaked_pii_sample": leaks[:10],
        "missed_clinical_sample": missed[:10],
    }


def main():
    in_path = Path(sys.argv[1])
    out_path = Path(sys.argv[2])
    docs = json.loads(in_path.read_text(encoding="utf-8"))
    b03b = load_03b()

    # 1. Microsoft Presidio (+ Profile + Custom MY/MRN) on extracted OCR text
    analyzer = AnalyzerEngine()
    anonymizer = AnonymizerEngine()
    static_custom = b03b.build_presidio_my_mrn_recognizers()
    _ = analyzer.analyze(text=docs[0]["raw_ocr_text"], language="en", ad_hoc_recognizers=static_custom)
    pr_out, pr_ms = {}, []
    for d in docs:
        t0 = time.perf_counter()
        ad_hoc = list(static_custom)
        toks = b03b.build_profile_tokens(d.get("profile", {}))
        if toks:
            ad_hoc.append(PatternRecognizer(supported_entity="PATIENT_PROFILE_PII", deny_list=toks))
        res = analyzer.analyze(text=d["raw_ocr_text"], language="en", ad_hoc_recognizers=ad_hoc)
        anon = anonymizer.anonymize(text=d["raw_ocr_text"], analyzer_results=res)
        scrub_ms = (time.perf_counter() - t0) * 1000.0
        pr_out[d["id"]] = anon.text
        pr_ms.append(d["decrypt_ms"] + d["raw_ocr_ms"] + scrub_ms)

    # 2. UCSF Philter (+ Profile Blocklist) on extracted OCR text
    philter_dir = os.path.dirname(philter_ucsf.__file__)
    ph_out, ph_ms = {}, []
    with tempfile.TemporaryDirectory() as td:
        in_dir = os.path.join(td, "in") + "/"
        out_dir = os.path.join(td, "out") + "/"
        os.makedirs(in_dir, exist_ok=True)
        os.makedirs(out_dir, exist_ok=True)
        pre_s = time.perf_counter()
        for d in docs:
            txt = d["raw_ocr_text"]
            for tok in b03b.build_profile_tokens(d.get("profile", {})):
                pat = re.compile(r"(?<![A-Za-z0-9])" + re.escape(tok) + r"(?![A-Za-z0-9])", re.IGNORECASE)
                txt = pat.sub("[REDACTED_PROFILE]", txt)
            with open(os.path.join(in_dir, f"{d['id']}.txt"), "w", encoding="utf-8") as f:
                f.write(txt)
        pre_ms = (time.perf_counter() - pre_s) * 1000.0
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
            t0 = time.perf_counter()
            filt.map_coordinates()
            filt.transform()
            scrub_ms = (time.perf_counter() - t0) * 1000.0
        finally:
            os.chdir(old_cwd)
        per_doc_ms = (pre_ms + scrub_ms) / max(1, len(docs))
        for d in docs:
            with open(os.path.join(out_dir, f"{d['id']}.txt"), "r", encoding="utf-8") as f:
                ph_out[d["id"]] = f.read()
            ph_ms.append(d["decrypt_ms"] + d["raw_ocr_ms"] + per_doc_ms)

    out_path.write_text(json.dumps([
        score_streams("OCR + Microsoft Presidio 2.2.366 (+Profile+MY/MRN)", docs, pr_out, pr_ms),
        score_streams("OCR + UCSF Philter 1.0.3 (+Profile Blocklist)", docs, ph_out, ph_ms),
    ]), encoding="utf-8")


if __name__ == "__main__":
    main()
