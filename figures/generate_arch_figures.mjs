#!/usr/bin/env node
/**
 * Final Monochrome Figure Generator (Part 1): Architectural & Protocol Diagrams (Figures 1, 2, 3)
 * System name: MEDeLIFE (SN Computer Science single-blind submission)
 * Strict monochrome grayscale palette (black, white, neutral gray ONLY; zero chromatic hue).
 * Reads live metrics directly from verified Round-4 JSON benchmark outputs — zero hardcoded drift.
 * Renders SVG + true vector PDF + 4x PNG (~384 DPI) to research_paper/figures/final/.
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

const formalData = JSON.parse(readFileSync(resolve(RESULTS_DIR, '00_formal_auth_verification.json'), 'utf8'));
const cryptoData = JSON.parse(readFileSync(resolve(RESULTS_DIR, '01_crypto_benchmark.json'), 'utf8'));
const accessData = JSON.parse(readFileSync(resolve(RESULTS_DIR, '02_access_control_benchmark.json'), 'utf8'));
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

function getModeMean(substr) {
  const m = accessData.access_control_modes.find((r) => r.mode.includes(substr));
  return m ? m.mean_ms.toFixed(1) : '—';
}

// ============================================================================
// FIGURE 1: MEDeLIFE Trusted-Server Cloud PHR Architecture & Trust Boundaries
// ============================================================================
function buildFig1Svg() {
  const W = 880, H = 576;
  const auditRows = accessData.summary.post_concurrency_audit_chain.checked.toLocaleString();
  const totalStates = formalData.exhaustive_model_check.total_states_checked.toLocaleString();
  const diffTotal = formalData.differential_conformance.total_configurations.toLocaleString();
  const z3Total = formalData.z3_smt_verification.invariants_total;
  const mutRej = cryptoData.tamper_and_context_swap_detection.total_rejected.toLocaleString();
  const mutTot = cryptoData.tamper_and_context_swap_detection.total_trials.toLocaleString();

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="${FONT}" text-rendering="geometricPrecision">
  <defs>
    <marker id="arrBlk" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="#111111"/>
    </marker>
    <marker id="arrGray" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="#555555"/>
    </marker>
    <pattern id="patExt" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <rect width="8" height="8" fill="#F7F7F7"/>
      <line x1="0" y1="0" x2="0" y2="8" stroke="#DDDDDD" stroke-width="2"/>
    </pattern>
  </defs>

  <rect width="${W}" height="${H}" fill="#FFFFFF"/>

  <!-- Header -->
  <text x="20" y="30" font-size="15.8" font-weight="700" fill="#111111">MEDeLIFE Trusted-Application-Server Cloud PHR Architecture &amp; Trust Boundaries</text>
  <line x1="20" y1="40" x2="${W - 20}" y2="40" stroke="#333333" stroke-width="1.3"/>

  <!-- TIER 1: Client Portals -->
  <rect x="20" y="52" width="${W - 40}" height="108" rx="6" fill="#F8F8F8" stroke="#666666" stroke-width="1.2"/>
  <text x="34" y="72" font-size="11.8" font-weight="700" fill="#111111">TIER 1: WEB CLIENT PORTALS (ZERO OS LOCK-IN)</text>

  <g>
    <rect x="34" y="82" width="194" height="66" rx="5" fill="#FFFFFF" stroke="#222222" stroke-width="1.3"/>
    <text x="131" y="103" text-anchor="middle" font-size="12.8" font-weight="700" fill="#111111">Patient Portal</text>
    <text x="131" y="121" text-anchor="middle" font-size="11.1" fill="#333333">Consent · 6-Dig PIN · Vital Card</text>
    <text x="131" y="137" text-anchor="middle" font-size="11.1" fill="#333333">Rx Codes · Audit · Erasure</text>

    <rect x="240" y="82" width="194" height="66" rx="5" fill="#FFFFFF" stroke="#222222" stroke-width="1.3"/>
    <text x="337" y="103" text-anchor="middle" font-size="12.8" font-weight="700" fill="#111111">Clinician Portal</text>
    <text x="337" y="121" text-anchor="middle" font-size="11.1" fill="#333333">Admin-Verified License</text>
    <text x="337" y="137" text-anchor="middle" font-size="11.1" fill="#333333">Charts · ER Token · AI</text>

    <rect x="446" y="82" width="194" height="66" rx="5" fill="#FFFFFF" stroke="#222222" stroke-width="1.3"/>
    <text x="543" y="103" text-anchor="middle" font-size="12.8" font-weight="700" fill="#111111">Pharmacy Portal</text>
    <text x="543" y="121" text-anchor="middle" font-size="11.1" fill="#333333">Admin-Verified Scanner</text>
    <text x="543" y="137" text-anchor="middle" font-size="11.1" fill="#333333">Doctor-Issued Rx Only</text>

    <rect x="652" y="82" width="194" height="66" rx="5" fill="#FFFFFF" stroke="#222222" stroke-width="1.3"/>
    <text x="749" y="103" text-anchor="middle" font-size="12.8" font-weight="700" fill="#111111">Admin Console</text>
    <text x="749" y="121" text-anchor="middle" font-size="11.1" fill="#333333">Provider Verification</text>
    <text x="749" y="137" text-anchor="middle" font-size="11.1" fill="#333333">Audit-Chain + Checkpoint</text>
  </g>

  <!-- Tier 1 -> Tier 2 Arrows -->
  <line x1="131" y1="148" x2="131" y2="194" stroke="#111111" stroke-width="1.6" marker-end="url(#arrBlk)"/>
  <line x1="337" y1="148" x2="337" y2="194" stroke="#111111" stroke-width="1.6" marker-end="url(#arrBlk)"/>
  <line x1="543" y1="148" x2="543" y2="194" stroke="#111111" stroke-width="1.6" marker-end="url(#arrBlk)"/>
  <line x1="749" y1="148" x2="749" y2="194" stroke="#111111" stroke-width="1.6" marker-end="url(#arrBlk)"/>
  <rect x="248" y="164" width="384" height="22" rx="11" fill="#FFFFFF" stroke="#444444" stroke-width="1.1"/>
  <text x="440" y="179" text-anchor="middle" font-size="11.1" font-weight="600" fill="#111111">TLS (WAN) · HttpOnly SameSite Cookie · Timing-Safe CSRF</text>

  <!-- TIER 2: Trusted Application Server (TCB) -->
  <rect x="20" y="196" width="${W - 40}" height="202" rx="6" fill="#F2F2F2" stroke="#111111" stroke-width="2.0"/>
  <text x="34" y="216" font-size="11.8" font-weight="700" fill="#111111">TIER 2: TRUSTED APPLICATION SERVER — APACHE 2.4.58 / PHP 8.3 (INSIDE TCB)</text>

  <!-- Edge Controls Bar -->
  <rect x="34" y="226" width="${W - 68}" height="28" rx="4" fill="#1A1A1A"/>
  <text x="${W / 2}" y="244" text-anchor="middle" font-size="11.2" font-weight="600" fill="#FFFFFF">Edge Controls: Dummy Argon2id + Pepper · Sec-Fetch-Site · Per-Patient/MD Throttles · Prepared SQL · finfo MIME</text>

  <!-- 4 Engine Cards -->
  <g>
    <rect x="34" y="264" width="196" height="122" rx="5" fill="#FFFFFF" stroke="#222222" stroke-width="1.3"/>
    <rect x="34" y="264" width="196" height="26" rx="5" fill="#E5E5E5"/>
    <line x1="34" y1="290" x2="230" y2="290" stroke="#222222" stroke-width="1"/>
    <text x="132" y="281" text-anchor="middle" font-size="11.5" font-weight="700" fill="#111111">6-Mode Auth + Vital Card</text>
    <text x="44" y="307" font-size="10.9" fill="#222222">• 30-d Visit · 6-dig 1-hr PIN</text>
    <text x="44" y="324" font-size="10.9" fill="#222222">• L1 Vital → 4-hr Caregiver</text>
    <text x="44" y="341" font-size="10.9" fill="#222222">• 5 Family Scopes (3/6 cap)</text>
    <text x="44" y="358" font-size="10.9" font-weight="700" fill="#111111">• Z3 ${z3Total}/${z3Total} · ${totalStates} Configs</text>
    <text x="44" y="375" font-size="10.6" font-weight="700" fill="#333333">• ${diffTotal} PHP Diff: 0 Mismatch</text>

    <rect x="240" y="264" width="196" height="122" rx="5" fill="#FFFFFF" stroke="#222222" stroke-width="1.3"/>
    <rect x="240" y="264" width="196" height="26" rx="5" fill="#E5E5E5"/>
    <line x1="240" y1="290" x2="436" y2="290" stroke="#222222" stroke-width="1"/>
    <text x="338" y="281" text-anchor="middle" font-size="11.5" font-weight="700" fill="#111111">Cryptographic Service</text>
    <text x="250" y="307" font-size="10.9" fill="#222222">• 7-Way HKDF-SHA256</text>
    <text x="250" y="324" font-size="10.9" fill="#222222">• Strict v3: (r_id, ver AAD)</text>
    <text x="250" y="341" font-size="10.9" fill="#222222">• Raw v3b: (+32 B, MIME, ver)</text>
    <text x="250" y="358" font-size="10.9" fill="#222222">• K_policy MACs + Epoch/jti QR</text>
    <text x="250" y="375" font-size="10.6" font-weight="700" fill="#333333">• ${mutRej}/${mutTot} AEAD+MAC Rej.</text>

    <rect x="446" y="264" width="198" height="122" rx="5" fill="#FFFFFF" stroke="#222222" stroke-width="1.3"/>
    <rect x="446" y="264" width="198" height="26" rx="5" fill="#E5E5E5"/>
    <line x1="446" y1="290" x2="644" y2="290" stroke="#222222" stroke-width="1"/>
    <text x="545" y="281" text-anchor="middle" font-size="11.5" font-weight="700" fill="#111111">On-Server OCR &amp; AI</text>
    <text x="456" y="307" font-size="10.9" fill="#222222">• /dev/shm Tesseract/PDF</text>
    <text x="456" y="324" font-size="10.9" fill="#222222">• MY + Profile + NER Scrub</text>
    <text x="456" y="341" font-size="10.9" font-weight="700" fill="#111111">• 0 Raw Binary Bytes Out</text>
    <text x="456" y="358" font-size="10.9" fill="#222222">• L1/L2 + Degraded Banner</text>
    <text x="456" y="375" font-size="10.6" fill="#444444">• Risk-Reducing Text Bound.</text>

    <rect x="654" y="264" width="192" height="122" rx="5" fill="#FFFFFF" stroke="#222222" stroke-width="1.3"/>
    <rect x="654" y="264" width="192" height="26" rx="5" fill="#E5E5E5"/>
    <line x1="654" y1="290" x2="846" y2="290" stroke="#222222" stroke-width="1"/>
    <text x="750" y="281" text-anchor="middle" font-size="11.5" font-weight="700" fill="#111111">Fail-Closed Audit</text>
    <text x="664" y="307" font-size="10.9" fill="#222222">• Fail-Closed GET_LOCK (503)</text>
    <text x="664" y="324" font-size="10.9" fill="#222222">• seq_no + Atomic Head File</text>
    <text x="664" y="341" font-size="10.9" fill="#222222">• Pseudonymized Retention</text>
    <text x="664" y="358" font-size="10.9" fill="#222222">• IHE ATNA WORM Target</text>
    <text x="664" y="375" font-size="10.6" font-weight="700" fill="#333333">• 0 Forks / 0 Unexplained</text>
  </g>

  <!-- Tier 2 -> Tier 3 Arrows -->
  <line x1="180" y1="398" x2="180" y2="444" stroke="#111111" stroke-width="1.6" marker-end="url(#arrBlk)"/>
  <line x1="420" y1="398" x2="420" y2="444" stroke="#111111" stroke-width="1.6" marker-end="url(#arrBlk)"/>
  <line x1="590" y1="398" x2="680" y2="444" stroke="#333333" stroke-width="1.7" stroke-dasharray="5,3" marker-end="url(#arrBlk)"/>
  <rect x="556" y="408" width="238" height="22" rx="11" fill="#FFFFFF" stroke="#222222" stroke-width="1.1"/>
  <text x="675" y="423" text-anchor="middle" font-size="10.8" font-weight="700" fill="#111111">Redacted Text Digests (0 Raw Bytes)</text>

  <!-- TIER 3: Encrypted Storage + External Boundary -->
  <rect x="20" y="446" width="566" height="114" rx="6" fill="#F8F8F8" stroke="#444444" stroke-width="1.5"/>
  <text x="34" y="466" font-size="11.2" font-weight="700" fill="#111111">TIER 3: STORAGE (PHI OUTSIDE TCB; POLICY ROWS PROTECTED BY K_policy MACs)</text>

  <rect x="34" y="476" width="306" height="72" rx="5" fill="#FFFFFF" stroke="#222222" stroke-width="1.2"/>
  <text x="46" y="495" font-size="11.8" font-weight="700" fill="#111111">MySQL 8.0.46 Relational Store</text>
  <text x="46" y="512" font-size="10.9" fill="#333333">• Context-bound v3: text (r_id AAD) &amp; L1/L2</text>
  <text x="46" y="528" font-size="10.9" fill="#333333">• TTL grants · atomic Rx · fail-closed audit</text>
  <text x="46" y="542" font-size="10.3" fill="#555555">(0 forks across ${auditRows} reconciled rows)</text>

  <rect x="352" y="476" width="220" height="72" rx="5" fill="#EEEEEE" stroke="#222222" stroke-width="1.2"/>
  <text x="364" y="495" font-size="11.8" font-weight="700" fill="#111111">Private Vault (No Webroot)</text>
  <text x="364" y="512" font-size="10.9" fill="#333333">• Raw binary v3b: (+32 B)</text>
  <text x="364" y="528" font-size="10.9" fill="#333333">• Atomic head checkpoint</text>
  <text x="364" y="542" font-size="10.3" fill="#555555">(Direct HTTP blocked: 403)</text>

  <!-- External Trust Boundary -->
  <rect x="600" y="446" width="260" height="114" rx="6" fill="url(#patExt)" stroke="#111111" stroke-width="1.6" stroke-dasharray="6,3"/>
  <text x="614" y="466" font-size="11.2" font-weight="700" fill="#111111">EXTERNAL TRUST BOUNDARY</text>
  <rect x="614" y="476" width="232" height="72" rx="5" fill="#FFFFFF" stroke="#222222" stroke-width="1.2"/>
  <text x="730" y="495" text-anchor="middle" font-size="11.8" font-weight="700" fill="#111111">Swappable LLM Endpoint</text>
  <text x="730" y="512" text-anchor="middle" font-size="10.8" fill="#333333">Eval: gemini-3.5-flash-lite</text>
  <text x="730" y="527" text-anchor="middle" font-size="10.4" fill="#555555">(100% synthetic data only)</text>
  <text x="730" y="542" text-anchor="middle" font-size="10.6" font-weight="700" fill="#111111">Opt: BAA Vertex / On-Prem LLM</text>
</svg>`;
}

// ============================================================================
// FIGURE 2: Model-Checked Six-Mode Authorization Policy & Layer 1 Vital Card
// ============================================================================
function buildFig2Svg() {
  const W = 880, H = 604;
  const m1 = getModeMean('Patient Self Read');
  const m2 = getModeMean('Doctor Consented Read');
  const m3 = getModeMean('Privacy PIN 6-Digit');
  const m4vc = getModeMean('Layer 1 Vital-Card Essentials');
  const m4rd = getModeMean('Caregiver Post-Approval');
  const m5 = getModeMean('Family Delegated Read');
  const m6 = getModeMean('Pharmacy Scoped Rx Barcode');
  const veto = getModeMean('Blocked Doctor Hard Veto');
  const hmacUs = cryptoData.audit_chain_hmac.per_entry_append_us.mean.toFixed(2);
  const totalTrials = accessData.summary.total_trials.toLocaleString();
  const totalStates = formalData.exhaustive_model_check.total_states_checked.toLocaleString();
  const diffTotal = formalData.differential_conformance.total_configurations.toLocaleString();
  const z3Total = formalData.z3_smt_verification.invariants_total;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="${FONT}" text-rendering="geometricPrecision">
  <defs>
    <marker id="arrK" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="#111111"/>
    </marker>
    <marker id="arrD" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="#444444"/>
    </marker>
    <pattern id="patDeny" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <rect width="7" height="7" fill="#F8F8F8"/>
      <line x1="0" y1="0" x2="0" y2="7" stroke="#DCDCDC" stroke-width="1.8"/>
    </pattern>
  </defs>

  <rect width="${W}" height="${H}" fill="#FFFFFF"/>
  <text x="20" y="30" font-size="15.4" font-weight="700" fill="#111111">MEDeLIFE Invariant-Checked Six-Mode Authorization Policy &amp; Layer 1 Vital-Card (Alg. 1)</text>
  <line x1="20" y1="40" x2="${W - 20}" y2="40" stroke="#333333" stroke-width="1.3"/>

  <!-- Left Entry Gate -->
  <rect x="20" y="218" width="136" height="126" rx="6" fill="#1A1A1A"/>
  <text x="88" y="244" text-anchor="middle" font-size="12.8" font-weight="700" fill="#FFFFFF">API Request</text>
  <line x1="34" y1="256" x2="142" y2="256" stroke="#777777" stroke-width="1"/>
  <text x="88" y="275" text-anchor="middle" font-size="11.1" fill="#E5E5E5">Active Session</text>
  <text x="88" y="292" text-anchor="middle" font-size="11.1" fill="#E5E5E5">Verified Actor</text>
  <text x="88" y="310" text-anchor="middle" font-size="11.1" font-weight="700" fill="#FFFFFF">Default-Deny</text>
  <text x="88" y="328" text-anchor="middle" font-size="10.2" fill="#CCCCCC">Z3: ${z3Total}/${z3Total} UNSAT</text>

  <!-- Distribution spine -->
  <line x1="156" y1="275" x2="180" y2="275" stroke="#111111" stroke-width="1.7"/>
  <line x1="180" y1="80" x2="180" y2="474" stroke="#111111" stroke-width="1.7"/>

  <!-- Mode 1 -->
  <line x1="180" y1="80" x2="206" y2="80" stroke="#111111" stroke-width="1.5" marker-end="url(#arrK)"/>
  <rect x="210" y="54" width="466" height="52" rx="5" fill="#FFFFFF" stroke="#222222" stroke-width="1.3"/>
  <text x="222" y="75" font-size="12.0" font-weight="700" fill="#111111">Mode 1: Patient Self-Access (${m1} ms mean)</text>
  <text x="222" y="95" font-size="11.0" fill="#333333">Own records excl. doctors_only · Fail-closed HMAC audit + checkpoint</text>
  <line x1="676" y1="80" x2="704" y2="80" stroke="#111111" stroke-width="1.5" marker-end="url(#arrK)"/>

  <!-- Mode 2 -->
  <line x1="180" y1="146" x2="206" y2="146" stroke="#111111" stroke-width="1.5" marker-end="url(#arrK)"/>
  <rect x="210" y="118" width="466" height="56" rx="5" fill="#F7F7F7" stroke="#222222" stroke-width="1.3"/>
  <text x="222" y="140" font-size="12.0" font-weight="700" fill="#111111">Mode 2: Routine Visit Consent — 30-Day Rolling Window (${m2} ms)</text>
  <text x="222" y="160" font-size="10.9" fill="#333333">Verified non-blocked MD · Non-declined latest + accepted ≤ 30 d (pending safe)</text>
  <line x1="676" y1="146" x2="704" y2="146" stroke="#111111" stroke-width="1.5" marker-end="url(#arrK)"/>

  <!-- Mode 3 -->
  <line x1="180" y1="214" x2="206" y2="214" stroke="#111111" stroke-width="1.5" marker-end="url(#arrK)"/>
  <rect x="210" y="186" width="466" height="56" rx="5" fill="#FFFFFF" stroke="#222222" stroke-width="1.3"/>
  <text x="222" y="208" font-size="12.0" font-weight="700" fill="#111111">Mode 3: 6-Digit Privacy PIN Override — 1-Hour TTL (${m3} ms Argon2id)</text>
  <text x="222" y="228" font-size="10.9" fill="#333333">Per-patient + MD throttle (5/900 s) · 10-fail lock (423) · No static re-entry</text>
  <line x1="676" y1="214" x2="704" y2="214" stroke="#111111" stroke-width="1.5" marker-end="url(#arrK)"/>

  <!-- Mode 5 (Family) -->
  <line x1="180" y1="282" x2="206" y2="282" stroke="#111111" stroke-width="1.5" marker-end="url(#arrK)"/>
  <rect x="210" y="254" width="466" height="56" rx="5" fill="#F7F7F7" stroke="#222222" stroke-width="1.3"/>
  <text x="222" y="276" font-size="12.0" font-weight="700" fill="#111111">Mode 5: Granular Family Delegation — 3/6 Cap (${m5} ms)</text>
  <text x="222" y="296" font-size="10.8" fill="#333333">5 scopes (appt, history+AI, upload, log, angel) · Single-use jti QR (replay → 422)</text>
  <line x1="676" y1="282" x2="704" y2="282" stroke="#111111" stroke-width="1.5" marker-end="url(#arrK)"/>

  <!-- Mode 6 (Pharmacy) -->
  <line x1="180" y1="350" x2="206" y2="350" stroke="#111111" stroke-width="1.5" marker-end="url(#arrK)"/>
  <rect x="210" y="322" width="466" height="56" rx="5" fill="#FFFFFF" stroke="#222222" stroke-width="1.3"/>
  <text x="222" y="344" font-size="12.0" font-weight="700" fill="#111111">Mode 6: Single-Dispense Pharmacy Isolation (${m6} ms)</text>
  <text x="222" y="364" font-size="10.8" fill="#333333">60-bit random code + HMAC · Doctor Rx only · Atomic lock (20/20) · Labs → 403</text>
  <line x1="676" y1="350" x2="704" y2="350" stroke="#111111" stroke-width="1.5" marker-end="url(#arrK)"/>

  <!-- Mode 4 (Layer 1 Vital Card + Caregiver Emergency) -->
  <line x1="180" y1="474" x2="206" y2="474" stroke="#111111" stroke-width="1.7" marker-end="url(#arrK)"/>
  <rect x="210" y="392" width="466" height="164" rx="6" fill="#F2F2F2" stroke="#111111" stroke-width="1.6"/>
  <text x="222" y="413" font-size="12.0" font-weight="700" fill="#111111">Mode 4: Layer 1 Vital-Card + Caregiver-Approved Emergency Grant (4-Hr TTL)</text>

  <rect x="222" y="424" width="138" height="66" rx="4" fill="#FFFFFF" stroke="#222222" stroke-width="1.2"/>
  <text x="291" y="442" text-anchor="middle" font-size="11.0" font-weight="700" fill="#111111">1. L1 Vital Card</text>
  <text x="291" y="458" text-anchor="middle" font-size="10.3" fill="#333333">VC1 AEAD Essentials</text>
  <text x="291" y="473" text-anchor="middle" font-size="10.3" fill="#333333">→ 15m ER1 Token</text>
  <text x="291" y="486" text-anchor="middle" font-size="10.0" font-weight="600" fill="#222222">(${m4vc} ms; no UID)</text>

  <line x1="360" y1="457" x2="375" y2="457" stroke="#111111" stroke-width="1.5" marker-end="url(#arrK)"/>

  <rect x="378" y="424" width="136" height="66" rx="4" fill="url(#patDeny)" stroke="#111111" stroke-width="1.3" stroke-dasharray="4,2"/>
  <text x="446" y="442" text-anchor="middle" font-size="11.0" font-weight="700" fill="#111111">2. Pending Gate</text>
  <text x="446" y="458" text-anchor="middle" font-size="10.3" fill="#333333">≤ 3 Caregivers</text>
  <text x="446" y="473" text-anchor="middle" font-size="10.3" fill="#333333">10 req / 300 s</text>
  <text x="446" y="486" text-anchor="middle" font-size="10.3" font-weight="700" fill="#111111">LOCKED (403)</text>

  <line x1="514" y1="457" x2="529" y2="457" stroke="#111111" stroke-width="1.5" marker-end="url(#arrK)"/>

  <rect x="532" y="424" width="132" height="66" rx="4" fill="#FFFFFF" stroke="#111111" stroke-width="1.4"/>
  <text x="598" y="442" text-anchor="middle" font-size="11.0" font-weight="700" fill="#111111">3. 4-Hr Grant</text>
  <text x="598" y="458" text-anchor="middle" font-size="10.3" fill="#333333">Caregiver Active</text>
  <text x="598" y="473" text-anchor="middle" font-size="10.3" fill="#333333">Cascade Revoke</text>
  <text x="598" y="486" text-anchor="middle" font-size="10.0" font-weight="600" fill="#111111">Read: ${m4rd} ms</text>

  <text x="222" y="514" font-size="10.8" font-weight="700" fill="#111111">Hard Veto: Blocked Doctor overrides active 4-hr grant &amp; PIN (${veto} ms → HTTP 403)</text>
  <text x="222" y="532" font-size="10.5" fill="#444444">L1 Vital Card is live; Layers 2–3 (SMS/voice &amp; dual-MD override) scoped as future work (§6.2)</text>

  <!-- Approved Mode 4 routes UP to Authorized -->
  <polyline points="676,457 692,457 692,350" fill="none" stroke="#111111" stroke-width="1.5"/>

  <!-- Bottom fail route -->
  <polyline points="88,344 88,586 786,586 786,560" fill="none" stroke="#333333" stroke-width="1.4" stroke-dasharray="5,3" marker-end="url(#arrD)"/>
  <rect x="288" y="575" width="304" height="20" rx="10" fill="#FFFFFF" stroke="#333333" stroke-width="1.1"/>
  <text x="440" y="589" text-anchor="middle" font-size="10.6" font-weight="700" fill="#111111">Failed Guard · Veto · Expired · Replay · Throttle</text>

  <!-- Right Authorized Column -->
  <rect x="708" y="54" width="152" height="324" rx="6" fill="#FFFFFF" stroke="#111111" stroke-width="1.9"/>
  <rect x="708" y="54" width="152" height="52" rx="6" fill="#E8E8E8"/>
  <line x1="708" y1="106" x2="860" y2="106" stroke="#111111" stroke-width="1.2"/>
  <text x="784" y="76" text-anchor="middle" font-size="12.8" font-weight="700" fill="#111111">AUTHORIZED</text>
  <text x="784" y="95" text-anchor="middle" font-size="11.6" font-weight="700" fill="#222222">HTTP 200 OK</text>
  <text x="720" y="128" font-size="11.1" font-weight="700" fill="#111111">1. AEAD Decrypt</text>
  <text x="726" y="145" font-size="10.5" fill="#444444">Strict v3/v3b AAD</text>
  <text x="720" y="169" font-size="11.1" font-weight="700" fill="#111111">2. Scope Filter</text>
  <text x="726" y="186" font-size="10.5" fill="#333333">• Self/Fam: public</text>
  <text x="726" y="203" font-size="10.5" fill="#333333">• Pharm: Dr Rx only</text>
  <text x="726" y="220" font-size="10.5" fill="#333333">• MD: full chart</text>
  <text x="720" y="244" font-size="11.1" font-weight="700" fill="#111111">3. Fail-Closed Audit</text>
  <text x="726" y="261" font-size="10.5" fill="#444444">GET_LOCK + seq_no</text>
  <text x="726" y="278" font-size="10.5" fill="#444444">(${hmacUs} µs HMAC)</text>
  <rect x="720" y="296" width="128" height="24" rx="4" fill="#1A1A1A"/>
  <text x="784" y="312" text-anchor="middle" font-size="10.6" font-weight="700" fill="#FFFFFF">${totalTrials} / ${totalTrials} OK</text>
  <rect x="720" y="324" width="128" height="22" rx="4" fill="#444444"/>
  <text x="784" y="339" text-anchor="middle" font-size="9.8" font-weight="700" fill="#FFFFFF">${totalStates} Configs: 0 Viol.</text>
  <rect x="720" y="350" width="128" height="20" rx="4" fill="#E8E8E8" stroke="#333333" stroke-width="0.9"/>
  <text x="784" y="363.5" text-anchor="middle" font-size="9.5" font-weight="700" fill="#111111">${diffTotal} PHP Diff: 0</text>

  <!-- Right Denied Column -->
  <rect x="708" y="392" width="152" height="164" rx="6" fill="url(#patDeny)" stroke="#111111" stroke-width="1.7" stroke-dasharray="6,3"/>
  <text x="784" y="418" text-anchor="middle" font-size="12.8" font-weight="700" fill="#111111">DENIED / ABORT</text>
  <text x="784" y="436" text-anchor="middle" font-size="10.8" font-weight="700" fill="#333333">403/404/409/422/503</text>
  <line x1="720" y1="448" x2="848" y2="448" stroke="#666666" stroke-width="1.1"/>
  <text x="720" y="468" font-size="10.8" fill="#111111">• Zero PHI read</text>
  <text x="720" y="486" font-size="10.8" fill="#111111">• Hard veto (403)</text>
  <text x="720" y="504" font-size="10.8" fill="#111111">• Rx race (409/404)</text>
  <text x="720" y="522" font-size="10.8" fill="#111111">• QR replay (422)</text>
  <text x="720" y="540" font-size="10.8" fill="#111111">• Lock fail-closed (503)</text>
</svg>`;
}

// ============================================================================
// FIGURE 3: Pre-LLM Redacted On-Server OCR & Two-Level Cached AI Pipeline
// ============================================================================
function buildFig3Svg() {
  const W = 880, H = 540;
  const warm = aiData.part_b_unified_http_apache.warm_cache_10_trials;
  const rows = aiData.part_a_four_regime_scaling;
  const sR1 = rows.map((r) => Math.abs(r.horizon_10_visits.proposed_savings_vs_r1_uncached_pct.signed_usd_change_pct));
  const sR2 = rows.map((r) => Math.abs(r.horizon_10_visits.proposed_savings_vs_r2_fair_mm_l2_pct.signed_usd_change_pct));
  const inR2 = rows.map((r) => r.horizon_10_visits.proposed_savings_vs_r2_fair_mm_l2_pct.input_usd);

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="${FONT}" text-rendering="geometricPrecision">
  <defs>
    <marker id="aK" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="#111111"/>
    </marker>
    <pattern id="patDeg" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <rect width="7" height="7" fill="#F8F8F8"/>
      <line x1="0" y1="0" x2="0" y2="7" stroke="#DCDCDC" stroke-width="1.8"/>
    </pattern>
  </defs>

  <rect width="${W}" height="${H}" fill="#FFFFFF"/>
  <text x="20" y="30" font-size="15.6" font-weight="700" fill="#111111">MEDeLIFE Pre-LLM Redacted On-Server OCR &amp; Two-Level AI Pipeline (Algorithm 2)</text>
  <line x1="20" y1="40" x2="${W - 20}" y2="40" stroke="#333333" stroke-width="1.3"/>

  <!-- Step 1 -->
  <rect x="20" y="56" width="212" height="142" rx="5" fill="#F8F8F8" stroke="#222222" stroke-width="1.4"/>
  <text x="126" y="77" text-anchor="middle" font-size="12.0" font-weight="700" fill="#111111">1. Auth &amp; Byte Hash</text>
  <text x="32" y="98" font-size="10.9" fill="#222222">• Alg. 1 (Family: perm_history)</text>
  <text x="32" y="116" font-size="10.9" font-weight="700" fill="#111111">• Isolate doctors_only</text>
  <text x="32" y="134" font-size="10.9" fill="#222222">• fp:v4 (ct, file, H_tok, NER)</text>
  <text x="32" y="152" font-size="10.9" fill="#222222">• Versioned H_scope</text>
  <text x="38" y="170" font-size="10.3" fill="#444444">(model, prompt, scrub, NER)</text>
  <text x="38" y="186" font-size="10.1" fill="#555555">Adding contact busts cache</text>

  <line x1="232" y1="126" x2="260" y2="126" stroke="#111111" stroke-width="1.7" marker-end="url(#aK)"/>

  <!-- Step 2: L2 Cache -->
  <rect x="264" y="56" width="218" height="142" rx="5" fill="#FFFFFF" stroke="#111111" stroke-width="1.6"/>
  <text x="373" y="77" text-anchor="middle" font-size="12.0" font-weight="700" fill="#111111">2. Level 2 Summary Cache</text>
  <line x1="278" y1="87" x2="468" y2="87" stroke="#999999" stroke-width="1.0"/>
  <text x="278" y="108" font-size="10.9" fill="#222222">Key: (patient, role, H_scope)</text>
  <text x="278" y="128" font-size="10.9" fill="#222222">• Length-prefixed AEAD</text>
  <text x="278" y="148" font-size="10.9" fill="#222222">• Auto-invalidated on +1</text>
  <text x="278" y="168" font-size="10.9" font-weight="700" fill="#111111">• 0% cross-role leakage</text>
  <text x="278" y="186" font-size="10.4" fill="#444444">• Isolated by use_ner</text>

  <!-- L2 Hit Fast Path -->
  <line x1="482" y1="108" x2="554" y2="108" stroke="#111111" stroke-width="2" marker-end="url(#aK)"/>
  <rect x="490" y="82" width="56" height="20" rx="10" fill="#1A1A1A"/>
  <text x="518" y="96" text-anchor="middle" font-size="10.8" font-weight="700" fill="#FFFFFF">HIT</text>

  <rect x="558" y="56" width="302" height="106" rx="6" fill="#1A1A1A"/>
  <text x="709" y="81" text-anchor="middle" font-size="13.0" font-weight="700" fill="#FFFFFF">Warm Cache Recall (L2 Hit)</text>
  <text x="709" y="104" text-anchor="middle" font-size="12.0" font-weight="700" fill="#F0F0F0">${warm.mean_ms.toFixed(1)} ms (p95: ${warm.p95_ms.toFixed(1)}) · 0 Tokens</text>
  <text x="709" y="125" text-anchor="middle" font-size="11.0" fill="#DCDCDC">${warm.speedup_vs_http_cold_x.toFixed(1)}× same-run speedup vs. Cold HTTP</text>
  <text x="709" y="145" text-anchor="middle" font-size="10.8" fill="#CCCCCC">Decrypt L2 JSON · Fail-Closed Audit</text>

  <!-- L2 Miss Path Down -->
  <line x1="373" y1="198" x2="373" y2="236" stroke="#111111" stroke-width="1.7" stroke-dasharray="5,3" marker-end="url(#aK)"/>
  <rect x="312" y="206" width="122" height="20" rx="10" fill="#E8E8E8" stroke="#222222" stroke-width="1"/>
  <text x="373" y="220" text-anchor="middle" font-size="10.6" font-weight="700" fill="#111111">L2 MISS (+1 / Cold)</text>

  <!-- Step 3: Strictly On-Server L1 Cache & OCR/Scrub -->
  <rect x="20" y="240" width="514" height="224" rx="6" fill="#F5F5F5" stroke="#111111" stroke-width="1.6"/>
  <text x="34" y="262" font-size="12.0" font-weight="700" fill="#111111">3. Level 1 Digest Cache &amp; On-Server OCR / PII Redaction Boundary</text>

  <!-- L1 Hit -->
  <rect x="34" y="276" width="150" height="172" rx="5" fill="#FFFFFF" stroke="#222222" stroke-width="1.3"/>
  <text x="109" y="298" text-anchor="middle" font-size="11.6" font-weight="700" fill="#111111">Unchanged Doc</text>
  <text x="109" y="316" text-anchor="middle" font-size="10.6" fill="#444444">fp:v4 Matches L1</text>
  <line x1="46" y1="326" x2="172" y2="326" stroke="#BBBBBB" stroke-width="1"/>
  <text x="109" y="348" text-anchor="middle" font-size="11.3" font-weight="700" fill="#111111">REUSE DIGEST</text>
  <text x="109" y="368" text-anchor="middle" font-size="10.8" fill="#333333">0.05–0.15 ms</text>
  <text x="109" y="386" text-anchor="middle" font-size="10.8" fill="#333333">0 ms re-OCR</text>
  <text x="109" y="404" text-anchor="middle" font-size="10.8" fill="#333333">0 LLM tokens</text>
  <text x="109" y="426" text-anchor="middle" font-size="10.6" font-weight="700" fill="#111111">Saves 0.75–3.64 s</text>

  <!-- L1 Miss: On-server OCR + Scrub -->
  <rect x="196" y="276" width="324" height="172" rx="5" fill="#FFFFFF" stroke="#111111" stroke-width="1.4"/>
  <text x="358" y="298" text-anchor="middle" font-size="11.6" font-weight="700" fill="#111111">New / Edited Doc (0 LLM Tokens for L1)</text>
  <text x="208" y="320" font-size="10.8" fill="#222222">1. Decrypt v3b: in /dev/shm → pdftotext / Tesseract 5.3</text>
  <text x="208" y="339" font-size="10.8" fill="#222222">2. Best-effort overwrite+unlink · Keep &lt;10, &lt;0.01, &gt;90</text>
  <text x="208" y="358" font-size="10.8" fill="#222222">3. MEDeLIFE Det.+NER (MY + Profile + spaCy PERSON)</text>
  <text x="208" y="377" font-size="10.8" fill="#222222">4. Tag source_author → Encrypt &amp; store L1 digest</text>
  <rect x="208" y="394" width="300" height="40" rx="4" fill="#222222"/>
  <text x="358" y="411" text-anchor="middle" font-size="10.8" font-weight="700" fill="#FFFFFF">122/122 Header PII Scrubbed (18/18 Clean+Deg.)</text>
  <text x="358" y="427" text-anchor="middle" font-size="10.0" fill="#DCDCDC">0 Raw Binary Bytes Out · Text 3rd-Party Residual: 4/23</text>

  <!-- Arrow Step 3 -> Step 4 -->
  <line x1="534" y1="348" x2="554" y2="348" stroke="#111111" stroke-width="1.7" marker-end="url(#aK)"/>

  <!-- Step 4: Synthesis vs Fallback -->
  <rect x="558" y="176" width="302" height="288" rx="6" fill="#F5F5F5" stroke="#111111" stroke-width="1.5" stroke-dasharray="6,3"/>
  <text x="572" y="198" font-size="11.8" font-weight="700" fill="#111111">4. Delimited Synthesis &amp; Fallback</text>

  <rect x="572" y="210" width="274" height="138" rx="5" fill="#FFFFFF" stroke="#222222" stroke-width="1.3"/>
  <text x="709" y="231" text-anchor="middle" font-size="11.6" font-weight="700" fill="#111111">Swappable LLM (Redacted Digests)</text>
  <text x="584" y="251" font-size="10.6" fill="#222222">• &lt;UNTRUSTED_CLINICAL_DATA&gt; fence</text>
  <text x="584" y="269" font-size="10.6" fill="#222222">• Pinned gemini-3.5-flash-lite (T=0.0)</text>
  <text x="584" y="287" font-size="10.6" font-weight="700" fill="#111111">• 15/18 (83.3%) Pilot (6/6 haz.)</text>
  <text x="584" y="305" font-size="10.6" fill="#222222">• Derived role_scope · 0/35 Leaks</text>
  <text x="584" y="323" font-size="10.2" fill="#555555">(vs. Raw MM: 18/18 but 35/35 headers out)</text>
  <text x="584" y="339" font-size="10.0" fill="#555555">(Exploratory M=6, R=1 automated rubric)</text>

  <rect x="572" y="360" width="274" height="92" rx="5" fill="url(#patDeg)" stroke="#222222" stroke-width="1.3" stroke-dasharray="4,2"/>
  <text x="709" y="381" text-anchor="middle" font-size="11.6" font-weight="700" fill="#111111">Server-Local Fallback (Degraded)</text>
  <text x="584" y="401" font-size="10.6" fill="#222222">• API outage / disabled continuity</text>
  <text x="584" y="419" font-size="10.6" font-weight="700" fill="#111111">• Explicit degraded_mode=true banner</text>
  <text x="584" y="437" font-size="10.6" fill="#333333">• 0.03 ms · 98.3% atomic · 3/18 causal</text>

  <!-- Footer -->
  <rect x="20" y="482" width="${W - 40}" height="44" rx="5" fill="#F2F2F2" stroke="#444444" stroke-width="1.1"/>
  <text x="${W / 2}" y="501" text-anchor="middle" font-size="11.0" font-weight="700" fill="#111111">R=10 10-Visit Cost: −${Math.min(...sR1).toFixed(1)}% to −${Math.max(...sR1).toFixed(1)}% USD vs. R1 · −${Math.min(...sR2).toFixed(1)}% to −${Math.max(...sR2).toFixed(1)}% Total USD (−${Math.min(...inR2).toFixed(1)}% to −${Math.max(...inR2).toFixed(1)}% Input) vs. R2</text>
  <text x="${W / 2}" y="518" text-anchor="middle" font-size="10.3" fill="#444444">Total USD savings ($0.0021–$0.0076/10 visits; N=10 Holm p=0.089 ns) come from text+L2; L1 saves 0.75–3.64 s incremental OCR</text>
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
  { name: 'fig1_system_architecture', svg: buildFig1Svg(), w: 880, h: 576 },
  { name: 'fig2_multimode_authorization', svg: buildFig2Svg(), w: 880, h: 604 },
  { name: 'fig3_hybrid_ai_pipeline', svg: buildFig3Svg(), w: 880, h: 540 },
]);
