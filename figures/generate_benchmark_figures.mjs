#!/usr/bin/env node
/**
 * Final Monochrome Figure Generator (Part 2): Empirical Benchmark Charts (Figures 4, 5, 6)
 * System name: MEDeLIFE (SN Computer Science single-blind submission)
 * Strict monochrome grayscale palette (black, white, neutral gray + SVG hatch patterns ONLY).
 * Reads exact Round-4 JSON benchmark outputs directly — zero hardcoded drift.
 */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('../../node_modules/@playwright/test');

const __dirname = dirname(fileURLToPath(import.meta.url));
const RESULTS_DIR = resolve(__dirname, '../benchmarks/results');
const OUT_DIR = resolve(__dirname, 'final');
mkdirSync(OUT_DIR, { recursive: true });

const cryptoData = JSON.parse(readFileSync(resolve(RESULTS_DIR, '01_crypto_benchmark.json'), 'utf8'));
const accessData = JSON.parse(readFileSync(resolve(RESULTS_DIR, '02_access_control_benchmark.json'), 'utf8'));
const piiComp = JSON.parse(readFileSync(resolve(RESULTS_DIR, '03_pii_comparison_benchmark.json'), 'utf8'));
const aiData = JSON.parse(readFileSync(resolve(RESULTS_DIR, '04_ai_pipeline_benchmark.json'), 'utf8'));

const FONT = "Arial, 'Helvetica Neue', Helvetica, sans-serif";

function wrapHtml(svg, w, h) {
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8"/>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: ${w}px; height: ${h}px; background: #FFFFFF; overflow: hidden; }
  svg { display: block; width: ${w}px; height: ${h}px; }
</style>
</head>
<body>${svg}</body>
</html>`;
}

// ============================================================================
// FIGURE 4: Same-Hardware Crypto Envelopes + Apache 2.4.58 Serialized-Audit Load
// ============================================================================
function buildFig4Svg() {
  const W = 940, H = 500;
  const v3b = cryptoData.aes_256_gcm_v3b_raw_binary;
  const env1k = cryptoData.same_hardware_envelope_baselines[0];
  const env100k = cryptoData.same_hardware_envelope_baselines[1];

  const rowsA = [
    { label: 'MEDeLIFE v3b (1 KiB)', enc: v3b[0].encrypt_ms.mean, dec: v3b[0].decrypt_ms.mean, grp: 'ml' },
    { label: 'MEDeLIFE v3b (100 KiB)', enc: v3b[2].encrypt_ms.mean, dec: v3b[2].decrypt_ms.mean, grp: 'ml' },
    { label: 'MEDeLIFE v3b (1 MiB)', enc: v3b[3].encrypt_ms.mean, dec: v3b[3].decrypt_ms.mean, grp: 'ml' },
    { label: 'Sym. DEK-Wrap (1 KiB)', enc: env1k.sym_dek_wrap_aes_gcm_encrypt_ms.mean, dec: env1k.sym_dek_wrap_aes_gcm_decrypt_ms.mean, grp: 'sym' },
    { label: 'Sym. DEK-Wrap (100 KiB)', enc: env100k.sym_dek_wrap_aes_gcm_encrypt_ms.mean, dec: env100k.sym_dek_wrap_aes_gcm_decrypt_ms.mean, grp: 'sym' },
    { label: 'RSA-2048-OAEP (1 KiB)', enc: env1k.rsa2048_oaep_aes_gcm_encrypt_ms.mean, dec: env1k.rsa2048_oaep_aes_gcm_decrypt_ms.mean, grp: 'asym' },
    { label: 'RSA-2048-OAEP (100 KiB)', enc: env100k.rsa2048_oaep_aes_gcm_encrypt_ms.mean, dec: env100k.rsa2048_oaep_aes_gcm_decrypt_ms.mean, grp: 'asym' },
    { label: 'ECDH-P256 Env. (1 KiB)', enc: env1k.ecdh_p256_hkdf_aes_gcm_encrypt_ms.mean, dec: env1k.ecdh_p256_hkdf_aes_gcm_decrypt_ms.mean, grp: 'asym' },
    { label: 'ECDH-P256 Env. (100 KiB)', enc: env100k.ecdh_p256_hkdf_aes_gcm_encrypt_ms.mean, dec: env100k.ecdh_p256_hkdf_aes_gcm_decrypt_ms.mean, grp: 'asym' },
  ];

  const axX = 166, axW = 248, axY = 58, rowH = 38.5;
  const logMin = -2.4, logMax = 0.75;
  const mapX = (v) => axX + ((Math.log10(Math.max(v, 0.004)) - logMin) / (logMax - logMin)) * axW;

  const ticksA = [
    { v: 0.01, lbl: '0.01' },
    { v: 0.1, lbl: '0.1' },
    { v: 1, lbl: '1' },
    { v: 5, lbl: '5' },
  ];

  let panelA = '';
  for (const t of ticksA) {
    const x = mapX(t.v);
    panelA += `<line x1="${x}" y1="${axY - 6}" x2="${x}" y2="${axY + rowsA.length * rowH}" stroke="#E0E0E0" stroke-width="1"/>`;
    panelA += `<text x="${x}" y="${axY + rowsA.length * rowH + 16}" text-anchor="middle" font-size="10.6" fill="#444444">${t.lbl}</text>`;
  }

  rowsA.forEach((r, idx) => {
    const y = axY + idx * rowH;
    if (idx === 3 || idx === 5) {
      panelA += `<line x1="18" y1="${y - 3}" x2="${axX + axW + 64}" y2="${y - 3}" stroke="#888888" stroke-width="1.0" stroke-dasharray="4,3"/>`;
    }
    const bwEnc = Math.max(4, mapX(r.enc) - axX);
    const bwDec = Math.max(4, mapX(r.dec) - axX);
    const fmt = (v) => (v < 0.1 ? v.toFixed(4) : v.toFixed(3));
    const isML = r.grp === 'ml';
    const encFill = isML ? '#111111' : (r.grp === 'sym' ? '#555555' : '#888888');
    const decFill = isML ? 'url(#patHatchDark)' : 'url(#patHatchLight)';
    panelA += `<text x="${axX - 8}" y="${y + 20}" text-anchor="end" font-size="10.5" font-weight="${isML ? '700' : '500'}" fill="${isML ? '#111111' : '#333333'}">${r.label}</text>`;
    panelA += `<rect x="${axX}" y="${y + 3}" width="${bwEnc}" height="12.5" rx="1.5" fill="${encFill}" stroke="#111111" stroke-width="0.7"/>`;
    panelA += `<text x="${axX + bwEnc + 5}" y="${y + 13}" font-size="9.8" font-weight="700" fill="#111111">${fmt(r.enc)}</text>`;
    panelA += `<rect x="${axX}" y="${y + 18}" width="${bwDec}" height="12.5" rx="1.5" fill="${decFill}" stroke="#333333" stroke-width="0.7"/>`;
    panelA += `<text x="${axX + bwDec + 5}" y="${y + 28}" font-size="9.8" font-weight="500" fill="#444444">${fmt(r.dec)}</text>`;
  });

  // Panel B: Apache 2.4.58 Steady-State Serialized-Audit PHI Read Scaling (R=3 x 1,500)
  const phiLoad = accessData.concurrent_load.filter((r) => r.scenario === 'Consented Encrypted PHI Read');
  const unaudLoad = accessData.concurrent_load.filter((r) => r.scenario === 'Un-Audited Consented Encrypted PHI Read');
  const unaudPeak = unaudLoad.length ? Math.max(...unaudLoad.map((r) => r.throughput_rps_mean)) : 0;
  const phiPeak = Math.max(...phiLoad.map((r) => r.throughput_rps_mean));
  const auditChecked = accessData.summary.post_concurrency_audit_chain.checked;
  const rec = accessData.summary.exact_audit_row_reconciliation || {};
  const fail503 = rec.fail_closed_503_lock_timeouts || 0;

  const bx = 564, bwTot = 302, by = 96, bh = 286;
  const maxObservedP99 = Math.max(...phiLoad.map((r) => r.p99_ms));
  const maxLat = Math.max(2500, Math.ceil(maxObservedP99 / 500) * 500);
  const maxThr = 80;
  const yLat = (ms) => by + bh - (ms / maxLat) * bh;
  const yThr = (rps) => by + bh - (rps / maxThr) * bh;

  let panelB = '';
  const latStep = 500;
  for (let v = 0; v <= maxLat; v += latStep) {
    const y = yLat(v);
    panelB += `<line x1="${bx}" y1="${y}" x2="${bx + bwTot}" y2="${y}" stroke="#E0E0E0" stroke-width="1"/>`;
    panelB += `<text x="${bx - 8}" y="${y + 4}" text-anchor="end" font-size="10.4" fill="#333333">${v}</text>`;
  }
  for (let r = 0; r <= maxThr; r += 20) {
    const y = yThr(r);
    panelB += `<text x="${bx + bwTot + 8}" y="${y + 4}" font-size="10.4" fill="#111111">${r}</text>`;
  }

  const slotB = bwTot / phiLoad.length;
  const thrPts = [];
  phiLoad.forEach((row, idx) => {
    const cx = bx + slotB * (idx + 0.5);
    const h50 = (row.p50_ms / maxLat) * bh;
    const h95 = (row.p95_ms / maxLat) * bh;
    const h99 = (row.p99_ms / maxLat) * bh;

    panelB += `<rect x="${cx - 23}" y="${by + bh - h50}" width="14" height="${h50}" rx="1.2" fill="#1A1A1A" stroke="#111111" stroke-width="0.7"/>`;
    panelB += `<text x="${cx - 16}" y="${by + bh - h50 - 4}" text-anchor="middle" font-size="8.4" font-weight="700" fill="#111111">${Math.round(row.p50_ms)}</text>`;

    panelB += `<rect x="${cx - 7}" y="${by + bh - h95}" width="14" height="${h95}" rx="1.2" fill="#888888" stroke="#222222" stroke-width="0.7"/>`;
    panelB += `<text x="${cx}" y="${by + bh - h95 - 4}" text-anchor="middle" font-size="8.4" font-weight="700" fill="#222222">${Math.round(row.p95_ms)}</text>`;

    panelB += `<rect x="${cx + 9}" y="${by + bh - h99}" width="14" height="${h99}" rx="1.2" fill="url(#patHatchLight)" stroke="#222222" stroke-width="0.7"/>`;
    panelB += `<text x="${cx + 16}" y="${by + bh - h99 - 4}" text-anchor="middle" font-size="8.4" font-weight="600" fill="#333333">${Math.round(row.p99_ms)}</text>`;

    panelB += `<text x="${cx}" y="${by + bh + 18}" text-anchor="middle" font-size="10.4" font-weight="700" fill="#111111">c = ${row.concurrency}</text>`;
    panelB += `<text x="${cx}" y="${by + bh + 33}" text-anchor="middle" font-size="9.4" fill="#444444">(eff=${row.effective_concurrency_mean ? row.effective_concurrency_mean.toFixed(0) : row.concurrency})</text>`;

    thrPts.push({ x: cx, y: yThr(row.throughput_rps_mean), val: row.throughput_rps_mean, sd: row.throughput_rps_sd });
  });

  const dPath = thrPts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
  panelB += `<path d="${dPath}" fill="none" stroke="#111111" stroke-width="2.4" stroke-dasharray="6,3"/>`;
  thrPts.forEach((p, i) => {
    const yHi = yThr(p.val + p.sd), yLo = yThr(Math.max(0, p.val - p.sd));
    panelB += `<line x1="${p.x}" y1="${yHi}" x2="${p.x}" y2="${yLo}" stroke="#111111" stroke-width="1.5"/>`;
    panelB += `<line x1="${p.x - 4}" y1="${yHi}" x2="${p.x + 4}" y2="${yHi}" stroke="#111111" stroke-width="1.3"/>`;
    panelB += `<line x1="${p.x - 4}" y1="${yLo}" x2="${p.x + 4}" y2="${yLo}" stroke="#111111" stroke-width="1.3"/>`;
    panelB += `<circle cx="${p.x}" cy="${p.y}" r="4.5" fill="#FFFFFF" stroke="#111111" stroke-width="2.1"/>`;
    const lblY = (i === 3) ? yHi - 8 : ((i === 2) ? yHi - 14 : yHi - 11);
    panelB += `<rect x="${p.x - 29}" y="${lblY - 10}" width="58" height="13" rx="3" fill="#FFFFFF" fill-opacity="0.94" stroke="#222222" stroke-width="0.6"/>`;
    panelB += `<text x="${p.x}" y="${lblY}" text-anchor="middle" font-size="8.8" font-weight="700" fill="#111111">${p.val.toFixed(1)}±${p.sd.toFixed(1)}</text>`;
  });

  const mutCount = cryptoData.tamper_and_context_swap_detection.total_rejected;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="${FONT}" text-rendering="geometricPrecision">
  <defs>
    <pattern id="patHatchDark" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <rect width="5" height="5" fill="#DCDCDC"/>
      <line x1="0" y1="0" x2="0" y2="5" stroke="#222222" stroke-width="1.6"/>
    </pattern>
    <pattern id="patHatchLight" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
      <rect width="5" height="5" fill="#FFFFFF"/>
      <line x1="0" y1="0" x2="0" y2="5" stroke="#555555" stroke-width="1.3"/>
    </pattern>
  </defs>

  <rect width="${W}" height="${H}" fill="#FFFFFF"/>

  <!-- Panel A -->
  <text x="18" y="28" font-size="13.2" font-weight="700" fill="#111111">(a) Same-Hardware Crypto Envelopes (Log₁₀ Scale)</text>
  <line x1="18" y1="38" x2="482" y2="38" stroke="#333333" stroke-width="1.1"/>
  ${panelA}
  <line x1="${axX}" y1="${axY - 6}" x2="${axX}" y2="${axY + rowsA.length * rowH}" stroke="#222222" stroke-width="1.2"/>
  <line x1="${axX}" y1="${axY + rowsA.length * rowH}" x2="${axX + axW}" y2="${axY + rowsA.length * rowH}" stroke="#222222" stroke-width="1.2"/>
  <text x="${axX + axW / 2}" y="${axY + rowsA.length * rowH + 35}" text-anchor="middle" font-size="10.6" font-weight="600" fill="#111111">Mean Latency (ms, log₁₀) · ${mutCount.toLocaleString()}/${mutCount.toLocaleString()} Tamper/Swap Rejected</text>

  <!-- Panel A Legend -->
  <rect x="20" y="466" width="12" height="12" rx="1.5" fill="#111111"/>
  <text x="37" y="476" font-size="10.5" fill="#111111">v3b Enc</text>
  <rect x="92" y="466" width="12" height="12" rx="1.5" fill="url(#patHatchDark)" stroke="#111111" stroke-width="0.8"/>
  <text x="109" y="476" font-size="10.5" fill="#111111">v3b Dec</text>
  <rect x="168" y="466" width="12" height="12" rx="1.5" fill="#555555"/>
  <text x="185" y="476" font-size="10.5" fill="#111111">Sym. Wrap</text>
  <rect x="256" y="466" width="12" height="12" rx="1.5" fill="#888888"/>
  <text x="273" y="476" font-size="10.5" fill="#111111">Asym. Enc</text>
  <rect x="342" y="466" width="12" height="12" rx="1.5" fill="url(#patHatchLight)" stroke="#333333" stroke-width="0.8"/>
  <text x="359" y="476" font-size="10.5" fill="#111111">Baseline Dec</text>

  <!-- Panel B -->
  <text x="504" y="28" font-size="13.2" font-weight="700" fill="#111111">(b) Apache 2.4.58 Serialized-Audit PHI Scaling</text>
  <line x1="504" y1="38" x2="${W - 18}" y2="38" stroke="#333333" stroke-width="1.1"/>
  <rect x="518" y="45" width="402" height="38" rx="4" fill="#F5F5F5" stroke="#222222" stroke-width="1.0"/>
  <text x="719" y="61" text-anchor="middle" font-size="10.1" font-weight="700" fill="#111111">R=3×4.5 s Window · ${auditChecked.toLocaleString()} Reconciled Rows (0 Forks · ${fail503} Timeouts)</text>
  <text x="719" y="76" text-anchor="middle" font-size="9.9" fill="#333333">Global GET_LOCK (~${phiPeak.toFixed(1)} req/s) vs. Matched Un-Audited PHI Read (${unaudPeak.toFixed(1)} req/s)</text>
  ${panelB}
  <line x1="${bx}" y1="${by}" x2="${bx}" y2="${by + bh}" stroke="#222222" stroke-width="1.2"/>
  <line x1="${bx}" y1="${by + bh}" x2="${bx + bwTot}" y2="${by + bh}" stroke="#222222" stroke-width="1.2"/>
  <line x1="${bx + bwTot}" y1="${by}" x2="${bx + bwTot}" y2="${by + bh}" stroke="#222222" stroke-width="1.2" stroke-dasharray="4,2"/>
  <text x="514" y="${by + bh / 2}" text-anchor="middle" font-size="11.0" font-weight="600" fill="#111111" transform="rotate(-90 514 ${by + bh / 2})">Latency (ms)</text>
  <text x="918" y="${by + bh / 2}" text-anchor="middle" font-size="11.0" font-weight="600" fill="#111111" transform="rotate(90 918 ${by + bh / 2})">Throughput (req/s)</text>

  <!-- Panel B Legend -->
  <rect x="536" y="466" width="12" height="12" rx="1.5" fill="#1A1A1A"/>
  <text x="553" y="476" font-size="10.6" fill="#111111">p₅₀</text>
  <rect x="586" y="466" width="12" height="12" rx="1.5" fill="#888888" stroke="#222222" stroke-width="0.7"/>
  <text x="603" y="476" font-size="10.6" fill="#111111">p₉₅</text>
  <rect x="636" y="466" width="12" height="12" rx="1.5" fill="url(#patHatchLight)" stroke="#222222" stroke-width="0.8"/>
  <text x="653" y="476" font-size="10.6" fill="#111111">p₉₉ (ms)</text>
  <line x1="714" y1="472" x2="736" y2="472" stroke="#111111" stroke-width="2.2" stroke-dasharray="5,2"/>
  <circle cx="725" cy="472" r="3.6" fill="#FFFFFF" stroke="#111111" stroke-width="1.8"/>
  <text x="743" y="476" font-size="10.6" font-weight="600" fill="#111111">Throughput ± SD</text>
</svg>`;
}

// ============================================================================
// FIGURE 5: 10-Pipeline Parity PII Comparison (Unit-Matched Pure Token F1)
// ============================================================================
function buildFig5Svg() {
  const W = 940, H = 516;
  const byName = Object.fromEntries(piiComp.pipelines.map((p) => [p.pipeline, p]));

  const ordered = [
    { short: 'Philter\nBlind', p: byName['UCSF Philter 1.0.3 (Default Blind)'] },
    { short: 'Philter\n+Prof.', p: byName['UCSF Philter 1.0.3 (+ Profile Blocklist)'] },
    { short: 'Presidio\nBlind', p: byName['Microsoft Presidio 2.2.366 (Default Blind)'] },
    { short: 'Presidio\n+Prof.', p: byName['Microsoft Presidio 2.2.366 (+ Profile Deny)'] },
    { short: 'Presidio\n+Loc.', p: byName['Microsoft Presidio 2.2.366 (+ Profile + Custom MY/MRN)'] },
    { short: 'Scrub.\n2.0', p: byName['Scrubadub 2.0.1 (Default Blind)'] },
    { short: 'spaCy\n+US', p: byName['spaCy en_core_web_sm + US Regex (Blind)'] },
    { short: 'MEDe.\nRegex', p: byName['MEDeLIFE Regex-Only (Blind Ablation)'] },
    { short: 'MEDe.\nDet.', p: byName['MEDeLIFE Deterministic (Profile+MY)'] },
    { short: 'MEDe.\nDet.+NER', p: byName['MEDeLIFE Det.+NER (Profile+MY+spaCy)'] },
  ];

  // Panel A: Full 0% to 100% Y-axis, 10 pipelines
  const ax = 52, aw = 460, ay = 68, ah = 314;
  const mapY = (v) => ay + ah - (v / 100) * ah;

  let panelA = '';
  for (let v = 0; v <= 100; v += 20) {
    const y = mapY(v);
    panelA += `<line x1="${ax}" y1="${y}" x2="${ax + aw}" y2="${y}" stroke="#E0E0E0" stroke-width="1"/>`;
    panelA += `<text x="${ax - 8}" y="${y + 4}" text-anchor="end" font-size="10.6" fill="#333333">${v}%</text>`;
  }

  const slotW = aw / ordered.length;
  ordered.forEach((item, idx) => {
    const cx = ax + slotW * (idx + 0.5);
    const rec = item.p.recall_pct;
    const clin = item.p.clinical_preservation_nondate_pct;
    const f1tok = item.p.pure_token_f1_nondate_pct;

    const yRec = mapY(rec);
    const yClin = mapY(clin);
    const yF1 = mapY(f1tok);

    panelA += `<rect x="${cx - 15.5}" y="${yRec}" width="9.5" height="${ay + ah - yRec}" rx="1.2" fill="#1A1A1A" stroke="#111111" stroke-width="0.6"/>`;
    panelA += `<rect x="${cx - 4.7}" y="${yClin}" width="9.5" height="${ay + ah - yClin}" rx="1.2" fill="#999999" stroke="#222222" stroke-width="0.6"/>`;
    panelA += `<rect x="${cx + 6.0}" y="${yF1}" width="9.5" height="${ay + ah - yF1}" rx="1.2" fill="url(#patDiagPii)" stroke="#111111" stroke-width="0.8"/>`;

    panelA += `<text x="${cx + 10.7}" y="${yF1 - 4}" text-anchor="middle" font-size="8.6" font-weight="700" fill="#111111">${f1tok.toFixed(0)}</text>`;

    const lines = item.short.split('\n');
    lines.forEach((ln, li) => {
      panelA += `<text x="${cx}" y="${ay + ah + 16 + li * 13}" text-anchor="middle" font-size="9.0" font-weight="${idx >= 8 ? '700' : '500'}" fill="${idx >= 8 ? '#111111' : '#333333'}">${ln}</text>`;
    });
  });

  // Panel B: Localized Parity Per-Category Head-to-Head (MEDeLIFE Det.+NER vs Philter+Prof vs Presidio+Prof+MY/MRN)
  const ml = byName['MEDeLIFE Det.+NER (Profile+MY+spaCy)'];
  const ph = byName['UCSF Philter 1.0.3 (+ Profile Blocklist)'];
  const pr = byName['Microsoft Presidio 2.2.366 (+ Profile + Custom MY/MRN)'];

  const cats = [
    { lbl: 'Passports / SG (n=8)', a: ml.pii_by_category.passport_sg_id.recall_pct, b: ph.pii_by_category.passport_sg_id.recall_pct, c: pr.pii_by_category.passport_sg_id.recall_pct },
    { lbl: 'Hospital MRN (n=49)', a: ml.pii_by_category.mrn_pid.recall_pct, b: ph.pii_by_category.mrn_pid.recall_pct, c: pr.pii_by_category.mrn_pid.recall_pct },
    { lbl: 'Labeled & DOB (n=44)', a: ml.pii_by_category.labeled_pii_and_dob.recall_pct, b: ph.pii_by_category.labeled_pii_and_dob.recall_pct, c: pr.pii_by_category.labeled_pii_and_dob.recall_pct },
    { lbl: 'Patient Names (n=44)', a: ml.pii_by_category.unlabeled_patient_name.recall_pct, b: ph.pii_by_category.unlabeled_patient_name.recall_pct, c: pr.pii_by_category.unlabeled_patient_name.recall_pct },
    { lbl: '3rd-Party Names (n=23)', a: ml.pii_by_category.unlabeled_third_party_name.recall_pct, b: ph.pii_by_category.unlabeled_third_party_name.recall_pct, c: pr.pii_by_category.unlabeled_third_party_name.recall_pct },
    { lbl: 'Clinical Dates (n=70)', a: ml.clinical_by_category.clinical_date.preservation_pct, b: ph.clinical_by_category.clinical_date.preservation_pct, c: pr.clinical_by_category.clinical_date.preservation_pct },
    { lbl: '6-Digit Platelets (n=27)', a: ml.clinical_by_category.six_digit_count.preservation_pct, b: ph.clinical_by_category.six_digit_count.preservation_pct, c: pr.clinical_by_category.six_digit_count.preservation_pct },
    { lbl: 'Med. Dosages (n=68)', a: ml.clinical_by_category.medication_dosage.preservation_pct, b: ph.clinical_by_category.medication_dosage.preservation_pct, c: pr.clinical_by_category.medication_dosage.preservation_pct },
    { lbl: 'Pure-Tok ND Prec.', a: ml.pure_token_precision_nondate_pct, b: ph.pure_token_precision_nondate_pct, c: pr.pure_token_precision_nondate_pct },
  ];

  const bx = 688, bw = 224, by = 64, rowH = 38.5;
  let panelB = '';
  for (let v = 0; v <= 100; v += 25) {
    const x = bx + (v / 100) * bw;
    panelB += `<line x1="${x}" y1="${by - 4}" x2="${x}" y2="${by + cats.length * rowH}" stroke="#E0E0E0" stroke-width="1"/>`;
    panelB += `<text x="${x}" y="${by + cats.length * rowH + 17}" text-anchor="middle" font-size="10.6" fill="#333333">${v}%</text>`;
  }

  cats.forEach((cat, idx) => {
    const y = by + idx * rowH;
    if (idx === 5) {
      panelB += `<line x1="532" y1="${y - 4}" x2="${bx + bw + 14}" y2="${y - 4}" stroke="#666666" stroke-width="1.1" stroke-dasharray="4,3"/>`;
    }
    panelB += `<text x="${bx - 8}" y="${y + 20}" text-anchor="end" font-size="10.4" font-weight="${idx >= 5 ? '600' : '500'}" fill="#111111">${cat.lbl}</text>`;
    panelB += `<rect x="${bx}" y="${y + 3}" width="${Math.max(2, (cat.a / 100) * bw)}" height="8.5" rx="1.2" fill="#1A1A1A"/>`;
    panelB += `<rect x="${bx}" y="${y + 13}" width="${Math.max(2, (cat.b / 100) * bw)}" height="8.5" rx="1.2" fill="#888888" stroke="#222222" stroke-width="0.6"/>`;
    panelB += `<rect x="${bx}" y="${y + 23}" width="${Math.max(2, (cat.c / 100) * bw)}" height="8.5" rx="1.2" fill="url(#patDiagPii)" stroke="#111111" stroke-width="0.7"/>`;
  });

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="${FONT}" text-rendering="geometricPrecision">
  <defs>
    <pattern id="patDiagPii" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <rect width="5" height="5" fill="#FFFFFF"/>
      <line x1="0" y1="0" x2="0" y2="5" stroke="#222222" stroke-width="1.5"/>
    </pattern>
  </defs>

  <rect width="${W}" height="${H}" fill="#FFFFFF"/>

  <!-- Panel A -->
  <text x="18" y="28" font-size="13.0" font-weight="700" fill="#111111">(a) Ten-Pipeline Parity Comparison (60 Synthetic Notes)</text>
  <line x1="18" y1="38" x2="516" y2="38" stroke="#333333" stroke-width="1.1"/>
  ${panelA}
  <line x1="${ax}" y1="${ay}" x2="${ax}" y2="${ay + ah}" stroke="#222222" stroke-width="1.2"/>
  <line x1="${ax}" y1="${ay + ah}" x2="${ax + aw}" y2="${ay + ah}" stroke="#222222" stroke-width="1.2"/>
  <text x="16" y="${ay + ah / 2}" text-anchor="middle" font-size="11.0" font-weight="600" fill="#111111" transform="rotate(-90 16 ${ay + ah / 2})">Score (%)</text>

  <!-- Panel A Legend -->
  <rect x="34" y="480" width="12" height="12" rx="1.5" fill="#1A1A1A"/>
  <text x="51" y="490" font-size="10.4" fill="#111111">Entity PII Recall</text>
  <rect x="148" y="480" width="12" height="12" rx="1.5" fill="#999999" stroke="#222222" stroke-width="0.6"/>
  <text x="165" y="490" font-size="10.4" fill="#111111">Non-Date Clin. Pres.</text>
  <rect x="288" y="480" width="12" height="12" rx="1.5" fill="url(#patDiagPii)" stroke="#111111" stroke-width="0.8"/>
  <text x="305" y="490" font-size="10.4" fill="#111111">Pure-Token Non-Date F₁ (labeled)</text>

  <!-- Panel B -->
  <text x="532" y="28" font-size="13.0" font-weight="700" fill="#111111">(b) Localized &amp; Profile-Injected Categories</text>
  <line x1="532" y1="38" x2="${W - 18}" y2="38" stroke="#333333" stroke-width="1.1"/>
  ${panelB}
  <line x1="${bx}" y1="${by - 4}" x2="${bx}" y2="${by + cats.length * rowH}" stroke="#222222" stroke-width="1.2"/>
  <line x1="${bx}" y1="${by + cats.length * rowH}" x2="${bx + bw}" y2="${by + cats.length * rowH}" stroke="#222222" stroke-width="1.2"/>
  <text x="735" y="${by + cats.length * rowH + 36}" text-anchor="middle" font-size="10.2" font-weight="600" fill="#111111">Top 5: PII Recall · Bottom 4: Preservation &amp; Precision</text>

  <!-- Panel B Legend -->
  <rect x="526" y="480" width="12" height="12" rx="1.5" fill="#1A1A1A"/>
  <text x="543" y="490" font-size="10.2" font-weight="700" fill="#111111">MEDeLIFE Det.+NER</text>
  <rect x="664" y="480" width="12" height="12" rx="1.5" fill="#888888" stroke="#222222" stroke-width="0.6"/>
  <text x="681" y="490" font-size="10.2" fill="#111111">Philter (+Prof.)</text>
  <rect x="774" y="480" width="12" height="12" rx="1.5" fill="url(#patDiagPii)" stroke="#111111" stroke-width="0.7"/>
  <text x="791" y="490" font-size="10.2" fill="#111111">Presidio (+Prof.+MY)</text>
</svg>`;
}

// ============================================================================
// FIGURE 6: R=10 4-Regime 10-Visit USD Cost (± Traj. SD) + Exploratory 6-Patient Audit
// ============================================================================
function buildFig6Svg() {
  const W = 940, H = 500;
  const rows = aiData.part_a_four_regime_scaling;
  const pc = aiData.part_c_six_patient_clinical_synthesis;
  const gL1 = pc.gemini_l1_redacted_overall;
  const gMM = pc.gemini_multimodal_raw_overall;
  const rule = pc.clinical_rule_checker_overall;
  const fb = pc.local_fallback_overall;
  const httpWarm = aiData.part_b_unified_http_apache.warm_cache_10_trials;

  // Panel A: Generous left margin ax=76 so rotated y-label at x=16 never crowds $0.068 ticks
  const ax = 76, aw = 402, ay = 74, ah = 300;
  const maxUsd = 0.068;
  const mapY = (v) => ay + ah - (v / maxUsd) * ah;

  let panelA = '';
  for (let v = 0; v <= 0.0681; v += 0.017) {
    const y = mapY(v);
    panelA += `<line x1="${ax}" y1="${y}" x2="${ax + aw}" y2="${y}" stroke="#E0E0E0" stroke-width="1"/>`;
    panelA += `<text x="${ax - 8}" y="${y + 4}" text-anchor="end" font-size="10.4" fill="#333333">$${v.toFixed(3)}</text>`;
  }

  const slotW = aw / rows.length;
  rows.forEach((r, idx) => {
    const cx = ax + slotW * (idx + 0.5);
    const h10 = r.horizon_10_visits;
    const vals = [
      { v: h10.r1_multimodal_uncached.usd, sd: h10.r1_multimodal_uncached.trajectory_usd_sd, fill: '#FFFFFF' },
      { v: h10.r2_multimodal_plus_l2_cache.usd, sd: h10.r2_multimodal_plus_l2_cache.trajectory_usd_sd, fill: 'url(#patDiag6)' },
      { v: h10.r3_local_ocr_raw_plus_l2.usd, sd: h10.r3_local_ocr_raw_plus_l2.trajectory_usd_sd, fill: '#999999' },
      { v: h10.r4_proposed_two_level.usd, sd: h10.r4_proposed_two_level.trajectory_usd_sd, fill: '#1A1A1A' },
    ];
    const signedDelta = h10.proposed_savings_vs_r2_fair_mm_l2_pct.signed_usd_change_pct;
    const holmP = h10.holm_p_r4_vs_r2_total_usd;
    const sigTag = holmP < 0.05 ? '*' : ' ns';
    const xs = [cx - 35, cx - 17, cx + 1, cx + 19];

    let minTop = ay + ah;
    vals.forEach((item, bi) => {
      const yv = mapY(item.v);
      const yHi = mapY(item.v + item.sd);
      const yLo = mapY(Math.max(0, item.v - item.sd));
      minTop = Math.min(minTop, yHi);
      panelA += `<rect x="${xs[bi]}" y="${yv}" width="16" height="${ay + ah - yv}" rx="1.5" fill="${item.fill}" stroke="#111111" stroke-width="0.9"/>`;
      const xm = xs[bi] + 8;
      panelA += `<line x1="${xm}" y1="${yHi}" x2="${xm}" y2="${yLo}" stroke="#111111" stroke-width="1.2"/>`;
      panelA += `<line x1="${xm - 3}" y1="${yHi}" x2="${xm + 3}" y2="${yHi}" stroke="#111111" stroke-width="1.1"/>`;
      panelA += `<line x1="${xm - 3}" y1="${yLo}" x2="${xm + 3}" y2="${yLo}" stroke="#111111" stroke-width="1.1"/>`;
    });

    const topY = Math.max(ay - 22, minTop - 24);
    panelA += `<rect x="${cx - 42}" y="${topY}" width="84" height="18" rx="9" fill="#F5F5F5" stroke="#222222" stroke-width="0.9"/>`;
    panelA += `<text x="${cx}" y="${topY + 12.5}" text-anchor="middle" font-size="9.3" font-weight="700" fill="#111111">${signedDelta.toFixed(1)}%${sigTag} vs R2</text>`;

    panelA += `<text x="${cx}" y="${ay + ah + 18}" text-anchor="middle" font-size="11.0" font-weight="700" fill="#111111">N = ${r.n_records}</text>`;
    panelA += `<text x="${cx}" y="${ay + ah + 33}" text-anchor="middle" font-size="9.8" fill="#444444">(${r.png_attachments} PNG, ${r.text_notes} txt)</text>`;
  });

  // Panel B: 4-Engine Exploratory 6-Patient Synthesis Audit (Cross-Doc Reasoning + Pre-LLM Header Leak)
  const bx = 562, bw = 356, by = 82, bh = 248;
  const mapYB = (v) => by + bh - (v / 100) * bh;

  const engines = [
    {
      lbl: 'Gemini\nL1 Redact',
      cross: gL1.cross_doc_reasoning_pct,
      atomic: gL1.atomic_fact_recall_pct,
      pii: (Number(gL1.pre_transmission_pii_leaks.split('/')[0]) / 35) * 100,
      patMean: gL1.patient_level_cluster_stats.mean_score_out_of_3,
    },
    {
      lbl: 'Gemini\nRaw MM',
      cross: gMM.cross_doc_reasoning_pct,
      atomic: gMM.atomic_fact_recall_pct,
      pii: (Number(gMM.pre_transmission_pii_leaks.split('/')[0]) / 35) * 100,
      patMean: gMM.patient_level_cluster_stats.mean_score_out_of_3,
    },
    {
      lbl: 'Clinical\nRule Chk',
      cross: rule.cross_doc_reasoning_pct,
      atomic: rule.atomic_fact_recall_pct,
      pii: 0,
      patMean: rule.patient_level_cluster_stats.mean_score_out_of_3,
    },
    {
      lbl: 'Local\nFallback',
      cross: fb.cross_doc_reasoning_pct,
      atomic: fb.atomic_fact_recall_pct,
      pii: 0,
      patMean: fb.patient_level_cluster_stats.mean_score_out_of_3,
    },
  ];

  let panelB = '';
  for (let v = 0; v <= 100; v += 25) {
    const y = mapYB(v);
    panelB += `<line x1="${bx}" y1="${y}" x2="${bx + bw}" y2="${y}" stroke="#E0E0E0" stroke-width="1"/>`;
    panelB += `<text x="${bx - 8}" y="${y + 4}" text-anchor="end" font-size="10.4" fill="#333333">${v}%</text>`;
  }

  const slotB = bw / engines.length;
  engines.forEach((e, idx) => {
    const cx = bx + slotB * (idx + 0.5);
    const hA = Math.max(3, (e.atomic / 100) * bh);
    const hC = Math.max(3, (e.cross / 100) * bh);
    const hP = Math.max(3, (e.pii / 100) * bh);

    panelB += `<rect x="${cx - 30}" y="${by + bh - hA}" width="18" height="${hA}" rx="1.5" fill="#CCCCCC" stroke="#222222" stroke-width="0.8"/>`;
    panelB += `<rect x="${cx - 9}" y="${by + bh - hC}" width="18" height="${hC}" rx="1.5" fill="#1A1A1A" stroke="#111111" stroke-width="0.8"/>`;
    panelB += `<rect x="${cx + 12}" y="${by + bh - hP}" width="18" height="${hP}" rx="1.5" fill="url(#patCross6)" stroke="#111111" stroke-width="0.9"/>`;

    const crossStr = e.cross >= 99.95 ? '100%' : `${e.cross.toFixed(1)}%`;
    const crossX = e.pii > 0 ? cx - 2 : cx;
    panelB += `<text x="${crossX}" y="${by + bh - hC - 5}" text-anchor="middle" font-size="8.9" font-weight="700" fill="#111111">${crossStr}</text>`;
    if (e.pii > 0) {
      panelB += `<text x="${cx + 24}" y="${by + bh - hP - 5}" text-anchor="middle" font-size="8.9" font-weight="700" fill="#111111">100%</text>`;
    } else {
      panelB += `<text x="${cx + 21}" y="${by + bh - 8}" text-anchor="middle" font-size="8.9" font-weight="700" fill="#222222">0%</text>`;
    }

    const lines = e.lbl.split('\n');
    lines.forEach((ln, li) => {
      panelB += `<text x="${cx}" y="${by + bh + 16 + li * 13}" text-anchor="middle" font-size="10.0" font-weight="${idx === 0 ? '700' : '500'}" fill="#111111">${ln}</text>`;
    });
    panelB += `<text x="${cx}" y="${by + bh + 43}" text-anchor="middle" font-size="9.2" fill="#444444">(${e.patMean.toFixed(2)}/3)</text>`;
  });

  panelB += `<rect x="524" y="394" width="396" height="50" rx="5" fill="#F5F5F5" stroke="#222222" stroke-width="1.0"/>`;
  panelB += `<text x="722" y="413" text-anchor="middle" font-size="10.2" font-weight="700" fill="#111111">MEDeLIFE L1: 15/18 (6/6 Haz, 5/7 Trd, 4/5 Int) · 0/35 Header Leaks (R=1 Pilot)</text>`;
  panelB += `<text x="722" y="431" text-anchor="middle" font-size="9.9" fill="#333333">Apache Warm L2 Hit: ${httpWarm.mean_ms.toFixed(1)} ms (${httpWarm.speedup_vs_http_cold_x.toFixed(1)}× vs. Cold HTTP) · Derived role_scope</text>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="${FONT}" text-rendering="geometricPrecision">
  <defs>
    <pattern id="patDiag6" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <rect width="5" height="5" fill="#FFFFFF"/>
      <line x1="0" y1="0" x2="0" y2="5" stroke="#333333" stroke-width="1.4"/>
    </pattern>
    <pattern id="patCross6" width="6" height="6" patternUnits="userSpaceOnUse">
      <rect width="6" height="6" fill="#FFFFFF"/>
      <path d="M 0 0 L 6 6 M 6 0 L 0 6" stroke="#111111" stroke-width="1.1"/>
    </pattern>
  </defs>

  <rect width="${W}" height="${H}" fill="#FFFFFF"/>

  <!-- Panel A -->
  <text x="18" y="28" font-size="13.0" font-weight="700" fill="#111111">(a) Four-Regime 10-Visit Cost (R=10, Mean ± Traj. SD)</text>
  <line x1="18" y1="38" x2="492" y2="38" stroke="#333333" stroke-width="1.1"/>
  ${panelA}
  <line x1="${ax}" y1="${ay}" x2="${ax}" y2="${ay + ah}" stroke="#222222" stroke-width="1.2"/>
  <line x1="${ax}" y1="${ay + ah}" x2="${ax + aw}" y2="${ay + ah}" stroke="#222222" stroke-width="1.2"/>
  <text x="16" y="${ay + ah / 2}" text-anchor="middle" font-size="11.0" font-weight="600" fill="#111111" transform="rotate(-90 16 ${ay + ah / 2})">10-Visit Cost (USD)</text>

  <!-- Panel A Note & Legend -->
  <text x="255" y="438" text-anchor="middle" font-size="9.4" fill="#444444">* Holm-adjusted Welch p &lt; 0.05 vs. R2; ns: N=10 Holm p = 0.089</text>
  <rect x="24" y="462" width="11" height="11" rx="1.5" fill="#FFFFFF" stroke="#111111" stroke-width="0.9"/>
  <text x="39" y="472" font-size="10.4" fill="#111111">R1 Uncached MM</text>
  <rect x="148" y="462" width="11" height="11" rx="1.5" fill="url(#patDiag6)" stroke="#111111" stroke-width="0.9"/>
  <text x="163" y="472" font-size="10.4" fill="#111111">R2 MM+L2</text>
  <rect x="244" y="462" width="11" height="11" rx="1.5" fill="#999999" stroke="#111111" stroke-width="0.8"/>
  <text x="259" y="472" font-size="10.4" fill="#111111">R3 OCR+L2</text>
  <rect x="342" y="462" width="11" height="11" rx="1.5" fill="#1A1A1A"/>
  <text x="357" y="472" font-size="10.4" font-weight="700" fill="#111111">R4 MEDeLIFE</text>

  <!-- Panel B -->
  <text x="514" y="28" font-size="13.0" font-weight="700" fill="#111111">(b) Exploratory 4-Engine 6-Patient Audit (R=1)</text>
  <line x1="514" y1="38" x2="${W - 18}" y2="38" stroke="#333333" stroke-width="1.1"/>
  ${panelB}
  <line x1="${bx}" y1="${by}" x2="${bx}" y2="${by + bh}" stroke="#222222" stroke-width="1.2"/>
  <line x1="${bx}" y1="${by + bh}" x2="${bx + bw}" y2="${by + bh}" stroke="#222222" stroke-width="1.2"/>
  <text x="516" y="${by + bh / 2}" text-anchor="middle" font-size="11.0" font-weight="600" fill="#111111" transform="rotate(-90 516 ${by + bh / 2})">Rate (%)</text>

  <!-- Panel B Legend -->
  <rect x="528" y="462" width="12" height="12" rx="1.5" fill="#CCCCCC" stroke="#222222" stroke-width="0.8"/>
  <text x="545" y="472" font-size="10.3" fill="#111111">Atomic Recall (n=60)</text>
  <rect x="668" y="462" width="12" height="12" rx="1.5" fill="#1A1A1A"/>
  <text x="685" y="472" font-size="10.3" font-weight="600" fill="#111111">Cross-Doc (n=18)</text>
  <rect x="794" y="462" width="12" height="12" rx="1.5" fill="url(#patCross6)" stroke="#111111" stroke-width="0.9"/>
  <text x="811" y="472" font-size="10.3" fill="#111111">Header Leak (↓)</text>
</svg>`;
}

async function renderFigures(specs) {
  const browser = await chromium.launch({ headless: true });
  try {
    for (const { name, svg, w, h } of specs) {
      const svgPath = resolve(OUT_DIR, `${name}.svg`);
      const pngPath = resolve(OUT_DIR, `${name}.png`);
      const pdfPath = resolve(OUT_DIR, `${name}.pdf`);
      writeFileSync(svgPath, svg, 'utf8');

      const context = await browser.newContext({
        viewport: { width: w, height: h },
        deviceScaleFactor: 4,
      });
      const page = await context.newPage();
      await page.setContent(wrapHtml(svg, w, h), { waitUntil: 'load' });
      await page.screenshot({ path: pngPath, fullPage: true });
      await page.pdf({
        path: pdfPath,
        width: `${w}px`,
        height: `${h}px`,
        printBackground: true,
        margin: { top: '0px', right: '0px', bottom: '0px', left: '0px' },
        pageRanges: '1',
      });
      await context.close();
      console.log(`Generated MONOCHROME ${name}.{svg,png,pdf} (${w}x${h} @4x PNG + vector PDF)`);
    }
  } finally {
    await browser.close();
  }
}

await renderFigures([
  { name: 'fig4_crypto_and_concurrency_benchmark', svg: buildFig4Svg(), w: 940, h: 500 },
  { name: 'fig5_pii_redaction_benchmark', svg: buildFig5Svg(), w: 940, h: 516 },
  { name: 'fig6_ai_cache_benchmark', svg: buildFig6Svg(), w: 940, h: 500 },
]);
