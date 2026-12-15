#!/usr/bin/env node
/**
 * Round-3 Benchmark 02: End-to-End Access-Control Decision Latency, Exhaustive Boundary
 * Verification, Concurrent Double-Dispense Atomicity, Steady-State Apache/2.4.58 Load,
 * and Post-Concurrency Serialized Audit-Chain Zero-Fork Verification.
 *
 * Addresses every methodological and security critique from Round 2 reviews:
 *   - Reconciles exact programmatic trial totals directly in JSON summary (zero arithmetic drift)
 *   - Exercises ALL 5 real family permission toggles + family AI summary scope gating
 *   - Verifies time-bound expiries (1-hr PIN expiry + static-PIN re-entry deny, 4-hr emergency TTL)
 *   - Verifies per-patient PIN rate-limit lockout (429), 4-digit PIN rejection (422),
 *     caregiver-removal cascade revocation, pending follow-up preserving 30-day consent,
 *     cross-patient horizontal access denial, patient self-upload pharmacy Rx rejection,
 *     single-use family QR replay denial, and Layer 1 Emergency Vital-Card resolution & revocation
 *   - Verifies concurrent pharmacy double-dispense race atomicity (20 parallel races)
 *   - Runs warmed steady-state Apache/2.4.58 concurrency (R=3 repeats x 1,500 req/tier)
 *     followed by full verify_clinical_audit_chain(true) proving 0 forks across all concurrent writes.
 */

import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, '../../..');
const RESULTS_DIR = resolve(__dirname, '../results');
const BASE_URL = process.env.MEDELIFE_BENCH_URL || 'http://127.0.0.1:8086';
const USE_WSL_PHP = process.env.MEDELIFE_BENCH_WSL !== '0';
const CONC_REPEATS = Number(process.env.MEDELIFE_CONC_REPEATS || '3');
const CONC_DURATION_MS = Number(process.env.MEDELIFE_CONC_DURATION_MS || '4500');
const CONC_WARMUP_MS = Number(process.env.MEDELIFE_CONC_WARMUP_MS || '1500');

mkdirSync(RESULTS_DIR, { recursive: true });

function runWslSqlOrReset(phpSnippet) {
  const pre = `require '${REPO_ROOT.replace(/\\/g, '/')}/tests/environment.php';\nrequire '${REPO_ROOT.replace(/\\/g, '/')}/api/db_connect.php';\nrequire_once '${REPO_ROOT.replace(/\\/g, '/')}/api/crypto.php';\nrequire_once '${REPO_ROOT.replace(/\\/g, '/')}/api/pharmacy_guard.php';`;
  if (USE_WSL_PHP) {
    const code = `<?php\nrequire '/mnt/c/Users/User/Desktop/Projects/MEDeLIFE/tests/environment.php';\nrequire '/mnt/c/Users/User/Desktop/Projects/MEDeLIFE/api/db_connect.php';\nrequire_once '/mnt/c/Users/User/Desktop/Projects/MEDeLIFE/api/crypto.php';\nrequire_once '/mnt/c/Users/User/Desktop/Projects/MEDeLIFE/api/pharmacy_guard.php';\n${phpSnippet}\n`;
    return execFileSync('wsl', ['-d', 'Ubuntu-24.04', '-u', 'root', '--', 'php'], {
      encoding: 'utf8',
      input: code,
    });
  }
  const code = `<?php\n${pre}\n${phpSnippet}\n`;
  return execFileSync('php', [], { encoding: 'utf8', input: code });
}

function clearRateLimits() {
  runWslSqlOrReset("db_query('DELETE FROM request_limits');");
}

function summarize(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  const n = sorted.length;
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const mean = sum / n;
  const variance = n > 1 ? sorted.reduce((acc, v) => acc + (v - mean) ** 2, 0) / (n - 1) : 0;
  const std = Math.sqrt(variance);
  const pct = (p) => {
    const idx = (p / 100) * (n - 1);
    const lo = Math.floor(idx);
    const hi = Math.ceil(idx);
    if (lo === hi) return sorted[lo];
    return sorted[lo] + (idx - lo) * (sorted[hi] - sorted[lo]);
  };
  return {
    n,
    mean_ms: Number(mean.toFixed(3)),
    std_ms: Number(std.toFixed(3)),
    min_ms: Number(sorted[0].toFixed(3)),
    p50_ms: Number(pct(50).toFixed(3)),
    p95_ms: Number(pct(95).toFixed(3)),
    p99_ms: Number(pct(99).toFixed(3)),
    max_ms: Number(sorted[n - 1].toFixed(3)),
  };
}

// Exact log-gamma & regularized incomplete beta for Student-t CDF / Welch & TOST
function logGamma(z) {
  const c = [
    76.18009172947146, -86.50532032941677, 24.01409824083091,
    -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5,
  ];
  let x = z;
  let y = z;
  let tmp = x + 5.5;
  tmp -= (x + 0.5) * Math.log(tmp);
  let ser = 1.000000000190015;
  for (let j = 0; j < 6; j++) ser += c[j] / ++y;
  return -tmp + Math.log(2.5066282746310005 * ser / x);
}

function betacf(a, b, x) {
  const MAXIT = 200;
  const EPS = 3e-12;
  const FPMIN = 1e-30;
  let qab = a + b, qap = a + 1, qam = a - 1;
  let c = 1, d = 1 - qab * x / qap;
  if (Math.abs(d) < FPMIN) d = FPMIN;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= MAXIT; m++) {
    let m2 = 2 * m;
    let aa = m * (b - m) * x / ((qam + m2) * (a + m2));
    d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    h *= d * c;
    aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2));
    d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < EPS) break;
  }
  return h;
}

function betai(a, b, x) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  if (x < (a + 1) / (a + b + 2)) return bt * betacf(a, b, x) / a;
  return 1 - bt * betacf(b, a, 1 - x) / b;
}

function studentTCdf(t, df) {
  const x = df / (df + t * t);
  const ib = betai(df / 2, 0.5, x);
  return t >= 0 ? 1 - 0.5 * ib : 0.5 * ib;
}

function studentTQuantile(p, df) {
  let lo = -20, hi = 20;
  for (let i = 0; i < 80; i++) {
    const mid = 0.5 * (lo + hi);
    if (studentTCdf(mid, df) < p) lo = mid; else hi = mid;
  }
  return 0.5 * (lo + hi);
}

function welchAndTost(xs, ys, deltaMs = 10.0) {
  const nx = xs.length, ny = ys.length;
  const mx = xs.reduce((a, b) => a + b, 0) / nx;
  const my = ys.reduce((a, b) => a + b, 0) / ny;
  const vx = xs.reduce((a, b) => a + (b - mx) ** 2, 0) / (nx - 1);
  const vy = ys.reduce((a, b) => a + (b - my) ** 2, 0) / (ny - 1);
  const se = Math.sqrt(vx / nx + vy / ny);
  const diff = mx - my;
  const tStat = diff / se;
  const df = ((vx / nx + vy / ny) ** 2) / (((vx / nx) ** 2) / (nx - 1) + ((vy / ny) ** 2) / (ny - 1));
  const twoSidedP = 2 * (1 - studentTCdf(Math.abs(tStat), df));
  // TOST equivalence within [-deltaMs, +deltaMs] at alpha = 0.05 (90% CI)
  const tLower = (diff + deltaMs) / se;
  const tUpper = (diff - deltaMs) / se;
  const pLower = 1 - studentTCdf(tLower, df);
  const pUpper = studentTCdf(tUpper, df);
  const pMax = Math.max(pLower, pUpper);
  const t90 = studentTQuantile(0.95, df);
  return {
    diff_ms: Number(diff.toFixed(3)),
    abs_diff_ms: Number(Math.abs(diff).toFixed(3)),
    se_ms: Number(se.toFixed(3)),
    welch_t: Number(tStat.toFixed(4)),
    welch_df: Number(df.toFixed(2)),
    welch_p: Number(twoSidedP.toFixed(4)),
    tost_margin_ms: deltaMs,
    tost_90_ci_ms: [Number((diff - t90 * se).toFixed(3)), Number((diff + t90 * se).toFixed(3))],
    tost_p_max: Number(pMax.toFixed(6)),
    tost_equivalent_at_alpha_0_05: pMax < 0.05,
  };
}

class SessionClient {
  constructor(label) {
    this.label = label;
    this.cookies = new Map();
    this.csrf = '';
  }

  _cookieHeader() {
    return Array.from(this.cookies.entries()).map(([k, v]) => `${k}=${v}`).join('; ');
  }

  _absorbCookies(res) {
    const setCookies = typeof res.headers.getSetCookie === 'function'
      ? res.headers.getSetCookie()
      : (res.headers.get('set-cookie') ? [res.headers.get('set-cookie')] : []);
    for (const sc of setCookies) {
      const first = sc.split(';')[0];
      const eq = first.indexOf('=');
      if (eq > 0) this.cookies.set(first.slice(0, eq).trim(), first.slice(eq + 1).trim());
    }
  }

  async get(path) {
    const t0 = performance.now();
    const res = await fetch(`${BASE_URL}${path}`, {
      method: 'GET',
      headers: this.cookies.size ? { Cookie: this._cookieHeader() } : {},
    });
    this._absorbCookies(res);
    const text = await res.text();
    return { status: res.status, text, ms: performance.now() - t0 };
  }

  async postForm(path, fields, { includeCsrf = true } = {}) {
    const body = new URLSearchParams(fields);
    const headers = { 'Content-Type': 'application/x-www-form-urlencoded' };
    if (this.cookies.size) headers.Cookie = this._cookieHeader();
    if (includeCsrf && this.csrf) headers['X-CSRF-Token'] = this.csrf;
    const t0 = performance.now();
    const res = await fetch(`${BASE_URL}${path}`, { method: 'POST', headers, body });
    this._absorbCookies(res);
    const text = await res.text();
    return { status: res.status, text, ms: performance.now() - t0 };
  }

  async postJson(path, obj, { includeCsrf = true } = {}) {
    const headers = { 'Content-Type': 'application/json' };
    if (this.cookies.size) headers.Cookie = this._cookieHeader();
    if (includeCsrf && this.csrf) headers['X-CSRF-Token'] = this.csrf;
    const t0 = performance.now();
    const res = await fetch(`${BASE_URL}${path}`, { method: 'POST', headers, body: JSON.stringify(obj) });
    this._absorbCookies(res);
    const text = await res.text();
    return { status: res.status, text, ms: performance.now() - t0 };
  }

  async postMultipart(path, formData) {
    const headers = {};
    if (this.cookies.size) headers.Cookie = this._cookieHeader();
    if (this.csrf) headers['X-CSRF-Token'] = this.csrf;
    const t0 = performance.now();
    const res = await fetch(`${BASE_URL}${path}`, { method: 'POST', headers, body: formData });
    this._absorbCookies(res);
    const text = await res.text();
    return { status: res.status, text, ms: performance.now() - t0 };
  }

  async login(emailPrefix) {
    const csrfRes = await this.get('/api/csrf.php');
    if (csrfRes.status !== 200) throw new Error(`CSRF bootstrap failed (${csrfRes.status})`);
    this.csrf = JSON.parse(csrfRes.text).csrf_token;
    const loginRes = await this.postForm('/api/auth.php', {
      action: 'login',
      email: `${emailPrefix}@example.test`,
      password: 'Test-only-pass-2026!',
    });
    if (loginRes.status !== 200) throw new Error(`Login failed for ${emailPrefix}: HTTP ${loginRes.status} ${loginRes.text}`);
    const csrfAfter = await this.get('/api/csrf.php');
    this.csrf = JSON.parse(csrfAfter.text).csrf_token;
    return this;
  }
}

async function benchSequential(name, modeTag, expectedStatus, warmup, iters, fn) {
  for (let w = 0; w < warmup; w++) {
    const r = await fn();
    if (r.status !== expectedStatus) {
      throw new Error(`[${name}] warmup expected HTTP ${expectedStatus}, got ${r.status}: ${r.text.slice(0, 200)}`);
    }
  }
  const samples = [];
  let passed = 0;
  for (let i = 0; i < iters; i++) {
    const r = await fn();
    if (r.status === expectedStatus) passed++;
    else throw new Error(`[${name}] iter ${i} expected HTTP ${expectedStatus}, got ${r.status}: ${r.text.slice(0, 200)}`);
    samples.push(r.ms);
  }
  const stats = summarize(samples);
  console.error(`[${modeTag.padEnd(5)}] ${name.padEnd(48)} HTTP ${expectedStatus} (${passed}/${iters}) mean=${stats.mean_ms} ms | p95=${stats.p95_ms} ms`);
  return { mode: name, mode_tag: modeTag, expected_status: expectedStatus, passed_trials: passed, total_trials: iters, ...stats };
}

async function benchConcurrentSingle(concurrency, durationMs, clientPool, path, expectedStatus) {
  const samples = [];
  let okCount = 0;
  let errorCount = 0;
  const statusCounts = {};
  const tStart = performance.now();
  const stopAt = tStart + durationMs;
  async function worker(workerIdx) {
    const client = clientPool[workerIdx % clientPool.length];
    while (performance.now() < stopAt) {
      const r = await client.get(path);
      statusCounts[r.status] = (statusCounts[r.status] || 0) + 1;
      if (r.status === expectedStatus) okCount++;
      else errorCount++;
      samples.push(r.ms);
    }
  }
  await Promise.all(Array.from({ length: concurrency }, (_, idx) => worker(idx)));
  const totalSec = (performance.now() - tStart) / 1000;
  const completed = okCount + errorCount;
  const throughput = completed / totalSec;
  const stats = summarize(samples);
  const effectiveConcurrency = (throughput * stats.mean_ms) / 1000;
  return { throughput, totalSec, completed, okCount, errorCount, statusCounts, stats, effectiveConcurrency };
}

async function benchConcurrentSteady(name, concurrency, durationMs, repeats, clientPool, path, expectedStatus) {
  // Explicit steady-state warmup window per tier
  const warmRes = await benchConcurrentSingle(concurrency, CONC_WARMUP_MS, clientPool, path, expectedStatus);
  const runThrs = [];
  const runP50 = [];
  const runP95 = [];
  const runP99 = [];
  const runMean = [];
  const runSecs = [];
  const runEffC = [];
  let totalOk = 0;
  let totalErr = 0;
  let totalReqs = 0;
  const statusCounts = {};
  for (let r = 0; r < repeats; r++) {
    clearRateLimits();
    const res = await benchConcurrentSingle(concurrency, durationMs, clientPool, path, expectedStatus);
    runThrs.push(res.throughput);
    runP50.push(res.stats.p50_ms);
    runP95.push(res.stats.p95_ms);
    runP99.push(res.stats.p99_ms);
    runMean.push(res.stats.mean_ms);
    runSecs.push(res.totalSec);
    runEffC.push(res.effectiveConcurrency);
    totalOk += res.okCount;
    totalErr += res.errorCount;
    totalReqs += res.completed;
    for (const [k, v] of Object.entries(res.statusCounts)) {
      statusCounts[k] = (statusCounts[k] || 0) + v;
    }
  }
  const meanSd = (arr) => {
    const m = arr.reduce((a, b) => a + b, 0) / arr.length;
    const sd = arr.length > 1 ? Math.sqrt(arr.reduce((a, b) => a + (b - m) ** 2, 0) / (arr.length - 1)) : 0;
    return { mean: Number(m.toFixed(2)), sd: Number(sd.toFixed(2)) };
  };
  const thr = meanSd(runThrs);
  const p50 = meanSd(runP50);
  const p95 = meanSd(runP95);
  const p99 = meanSd(runP99);
  const mn = meanSd(runMean);
  const effC = meanSd(runEffC);
  const failClosed503 = statusCounts['503'] || 0;
  console.error(`[Load c=${String(concurrency).padStart(3)} R=${repeats}x${(durationMs/1000).toFixed(1)}s n=${totalReqs}] ${name.padEnd(38)} thr=${thr.mean}+/-${thr.sd} req/s (eff_c=${effC.mean}) | p50=${p50.mean} | p95=${p95.mean} | p99=${p99.mean} ms | err=${totalErr}/${totalReqs} (503=${failClosed503})`);
  return {
    scenario: name,
    concurrency,
    effective_concurrency_mean: effC.mean,
    littles_law_ratio: Number((effC.mean / concurrency).toFixed(3)),
    repeats,
    window_ms_per_repeat: durationMs,
    total_requests: totalReqs,
    distinct_sessions: clientPool.length,
    warmup_ok: warmRes.okCount,
    warmup_err: warmRes.errorCount,
    warmup_status_counts: warmRes.statusCounts,
    ok_responses: totalOk,
    error_responses: totalErr,
    fail_closed_503_responses: failClosed503,
    status_counts: statusCounts,
    error_rate_pct: Number(((totalErr / totalReqs) * 100).toFixed(3)),
    mean_elapsed_sec: Number((runSecs.reduce((a, b) => a + b, 0) / runSecs.length).toFixed(3)),
    throughput_rps_mean: thr.mean,
    throughput_rps_sd: thr.sd,
    mean_ms: mn.mean,
    mean_ms_sd: mn.sd,
    p50_ms: p50.mean,
    p50_ms_sd: p50.sd,
    p95_ms: p95.mean,
    p95_ms_sd: p95.sd,
    p99_ms: p99.mean,
    p99_ms_sd: p99.sd,
  };
}

async function main() {
  // Full clean reset of isolated test DB + audit chain + checkpoint before benchmarking
  runWslSqlOrReset(`
    ensure_policy_integrity_schema();
    ensure_docs_pin_schema();
    ensure_qr_epoch_schema();
    ensure_vital_card_schema();
    ensure_emergency_grants_schema();
    ensure_audit_chain_schema();
    db_query('DELETE FROM request_limits');
    db_query('DELETE FROM used_qr_nonces');
    db_query('DELETE FROM family_connections');
    db_query('DELETE FROM angel_connections');
    db_query('DELETE FROM emergency_requests');
    db_query('DELETE FROM emergency_access_grants');
    db_query('DELETE FROM docs_pin_grants');
    db_query('DELETE FROM blocked_doctors');
    db_query('DELETE FROM pharmacy_rx_shares');
    db_query('DELETE FROM clinical_access_logs');
    $cp = audit_checkpoint_file(); if ($cp && is_file($cp)) @unlink($cp);
    refresh_blocked_doctors_mac('patient_a');
    refresh_blocked_doctors_mac('patient_b');
    db_query("UPDATE users SET qr_epoch=0, family_qr_epoch=0, vital_card_epoch=0, vital_card_enabled=0, docs_pin_hash=NULL, docs_pin_mac=NULL, docs_pin_updated_at=NULL, docs_pin_epoch=0, docs_pin_failed_attempts=0, docs_pin_locked_at=NULL WHERE uid IN ('patient_a','patient_b','doctor_a')");
    db_query("DELETE FROM appointments WHERE patient_id IN ('patient_a','patient_b')");
    db_query("DELETE FROM reports WHERE patient_id IN ('patient_a','patient_b')");
    $reqUtc = gmdate('Y-m-d H:i:s');
    $apSt = db_query("INSERT INTO appointments (patient_id,doctor_id,patient_name,doctor_name,status,share_docs,access_request,request_date) VALUES ('patient_a','doctor_a','Sofia Rahman','Aisha Farah','accepted',1,'none',?)", [$reqUtc]);
    refresh_appointment_mac((int)$apSt->insert_id);
  `);

  const patA = await new SessionClient('patient_a').login('patient_a');
  const patB = await new SessionClient('patient_b').login('patient_b');
  const docA = await new SessionClient('doctor_a').login('doctor_a');
  const docPending = await new SessionClient('doctor_pending').login('doctor_pending');
  const pharmA = await new SessionClient('pharmacy_a').login('pharmacy_a');
  const pharmB = await new SessionClient('pharmacy_a_2').login('pharmacy_a');

  // Seed 5 encrypted records for patient_a (3 doctor manual Rx + 1 doctor lab PDF + 1 patient self-upload PDF)
  for (let i = 1; i <= 3; i++) {
    const r = await docA.postForm('/api/reports.php', {
      action: 'manual',
      patientId: 'patient_a',
      content: `Synthetic Rx #${i}: Metformin 500mg BD, Amlodipine 5mg OD. BP 134/82 mmHg. Follow-up in 4 weeks.`,
    });
    if (r.status !== 200) throw new Error(`Seed Rx ${i} failed: ${r.status} ${r.text}`);
  }
  const tinyPdf = new Blob(['%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n'], { type: 'application/pdf' });
  const labForm = new FormData();
  labForm.append('action', 'upload');
  labForm.append('patientId', 'patient_a');
  labForm.append('reportType', 'Report');
  labForm.append('docCategory', 'Bench Lab Hemoglobin Panel');
  labForm.append('file', tinyPdf, 'bench-lab.pdf');
  if ((await docA.postMultipart('/api/reports.php', labForm)).status !== 200) throw new Error('Seed lab PDF failed');

  const selfForm = new FormData();
  selfForm.append('action', 'upload');
  selfForm.append('patientId', 'patient_a');
  selfForm.append('reportType', 'Patient Upload');
  selfForm.append('docCategory', 'Bench Patient Self Note');
  selfForm.append('file', tinyPdf, 'bench-self.pdf');
  if ((await patA.postMultipart('/api/reports.php', selfForm)).status !== 200) throw new Error('Seed self PDF failed');

  // Seed 1 record for patient_b
  const pbSelf = new FormData();
  pbSelf.append('action', 'upload');
  pbSelf.append('patientId', 'patient_b');
  pbSelf.append('reportType', 'Patient Upload');
  pbSelf.append('docCategory', 'Emergency Allergy Card');
  pbSelf.append('file', tinyPdf, 'allergy.pdf');
  if ((await patB.postMultipart('/api/reports.php', pbSelf)).status !== 200) throw new Error('Seed patient_b PDF failed');

  const patAReports = JSON.parse((await patA.get('/api/reports.php?patient_id=patient_a&viewer=patient')).text);
  const labDoc = patAReports.find((d) => d.doc_category === 'Bench Lab Hemoglobin Panel');
  const selfDoc = patAReports.find((d) => d.doc_category === 'Bench Patient Self Note');
  if (!labDoc || !selfDoc) throw new Error('Could not locate seeded labDoc/selfDoc');

  // Configure Pharmacy Barcode for patient_a
  const bcRes = await patA.postForm('/api/pharmacy.php', { action: 'get_or_create_rx_barcode' });
  const rxBarcode = JSON.parse(bcRes.text).access_code;
  const scopedCheck = JSON.parse((await pharmA.postForm('/api/pharmacy.php', { action: 'resolve_barcode', code: rxBarcode })).text);
  if (!Array.isArray(scopedCheck.prescriptions) || scopedCheck.prescriptions.length !== 3 || !scopedCheck.prescriptions.every((p) => p.uploaded_by === 'doctor' && p.report_type === 'Prescription')) {
    throw new Error('Pharmacy barcode scope check failed');
  }

  // Configure Layer 1 Vital-Card for patient_b
  const vcUpd = await patB.postForm('/api/emergency_card.php', {
    action: 'update_vital_card',
    enabled: '1',
    emergency_allergies: 'Penicillin (Anaphylaxis)',
    emergency_medications: 'Warfarin 3mg OD',
    emergency_notice: 'Diabetic Type 1; MedicAlert bracelet',
  });
  if (vcUpd.status !== 200) throw new Error(`Vital card setup failed: ${vcUpd.status} ${vcUpd.text}`);
  let vitalCardToken = JSON.parse(vcUpd.text).vital_card_token;

  // Configure Angel Caregiver for patient_b: patient_a is patient_b's active Angel
  await patB.postForm('/api/angel.php', { action: 'send_request', target_uid: 'patient_a', relationship: 'Sibling', phone: '+60123456789' });
  const angLists = JSON.parse((await patA.get('/api/angel.php?action=get_lists')).text);
  await patA.postForm('/api/angel.php', { action: 'accept', connection_id: String(angLists.pending[0].id) });

  clearRateLimits();
  const modeResults = [];

  // 1. Mode 1: Patient Self Read
  modeResults.push(await benchSequential('Patient Self Read (5 v3/v3b records + audit)', 'M1', 200, 10, 100,
    () => patA.get('/api/reports.php?patient_id=patient_a&viewer=patient')));

  // 2. Mode 1/Horizontal Isolation: Cross-Patient Unlinked Read Deny
  modeResults.push(await benchSequential('Cross-Patient Unlinked Clinical Read Deny', 'M1', 403, 5, 60,
    () => patB.get('/api/reports.php?patient_id=patient_a')));

  // 3. Mode 2: Doctor Consented Read (30-day rolling)
  modeResults.push(await benchSequential('Doctor Consented Read (30-day rolling visit)', 'M2', 200, 10, 100,
    () => docA.get('/api/reports.php?patient_id=patient_a')));

  // 4. Mode 2 Edge Case: Pending Follow-Up Preserves Active 30-Day Consent (Inv-8!)
  {
    const futureTime = '2027-06-15 10:00';
    const bk = await patA.postForm('/api/appointments.php', { action: 'book', doctorId: 'doctor_a', time: futureTime, share: '0' });
    if (bk.status !== 200) throw new Error(`Pending follow-up seed failed: ${bk.status} ${bk.text}`);
    modeResults.push(await benchSequential('Doctor Read Preserved During Pending Follow-Up', 'M2', 200, 5, 30,
      () => docA.get('/api/reports.php?patient_id=patient_a')));
    runWslSqlOrReset("db_query(\"DELETE FROM appointments WHERE patient_id='patient_a' AND doctor_id='doctor_a' AND status='pending'\");");
  }

  // 5. Mode 2: Doctor Unconsented Deny
  modeResults.push(await benchSequential('Doctor Unconsented Deny (No / Expired Visit)', 'M2', 403, 10, 100,
    () => docA.get('/api/reports.php?patient_id=patient_b')));

  // 6-10. Mode 3: 6-Digit Privacy PIN — Weak 4-Digit Reject, 1-Hr Unlock, Expiry + Static Re-Entry Deny, Per-Patient Rate Limit, Revoke Deny
  {
    modeResults.push(await benchSequential('Privacy PIN 4-Digit Weak Format Reject', 'M3', 422, 3, 30,
      () => { clearRateLimits(); return patB.postForm('/api/users.php', { action: 'set_docs_pin', pin: '1234', confirm_pin: '1234' }); }));

    const pinUnlockSamples = [];
    const pinExpReadSamples = [];
    const pinReentrySamples = [];
    const pinRevokeSamples = [];
    for (let i = 0; i < 30; i++) {
      clearRateLimits();
      await patB.postForm('/api/users.php', { action: 'set_docs_pin', pin: '482913', confirm_pin: '482913' });
      const uRes = await docA.postForm('/api/users.php', { action: 'unlock_with_pin', patient_id: 'patient_b', pin: '482913' });
      if (uRes.status !== 200) throw new Error(`PIN unlock ${i} failed: ${uRes.status} ${uRes.text}`);
      pinUnlockSamples.push(uRes.ms);
      // Force grant expiry (>1 hr ago, re-signing MAC with live pin_epoch so check proves UTC TTL check, not MAC error)
      runWslSqlOrReset("\$exp = gmdate('Y-m-d H:i:s', time() - 120); \$gr = row('SELECT pin_epoch FROM docs_pin_grants WHERE patient_uid=? AND doctor_uid=? LIMIT 1', ['patient_b', 'doctor_a']); \$ep = (int)($gr['pin_epoch'] ?? 1); \$gMac = policy_pin_grant_mac('patient_b', 'doctor_a', \$ep, \$exp); db_query('UPDATE docs_pin_grants SET expires_at=?, grant_mac=? WHERE patient_uid=? AND doctor_uid=?', [\$exp, \$gMac, 'patient_b', 'doctor_a']);");
      const expRead = await docA.get('/api/reports.php?patient_id=patient_b');
      if (expRead.status !== 403) throw new Error(`Expired PIN read expected 403, got ${expRead.status}`);
      pinExpReadSamples.push(expRead.ms);
      clearRateLimits();
      const reEntry = await docA.postForm('/api/users.php', { action: 'unlock_with_pin', patient_id: 'patient_b', pin: '482913' });
      if (reEntry.status !== 403) throw new Error(`Post-expiry static PIN re-entry expected 403, got ${reEntry.status} ${reEntry.text}`);
      pinReentrySamples.push(reEntry.ms);
      // Fresh PIN + clear revoke check
      clearRateLimits();
      await patB.postForm('/api/users.php', { action: 'set_docs_pin', pin: '591024', confirm_pin: '591024' });
      await docA.postForm('/api/users.php', { action: 'unlock_with_pin', patient_id: 'patient_b', pin: '591024' });
      await patB.postForm('/api/users.php', { action: 'clear_docs_pin' });
      const postClr = await docA.get('/api/reports.php?patient_id=patient_b');
      if (postClr.status !== 403) throw new Error(`Post-clear PIN read expected 403, got ${postClr.status}`);
      pinRevokeSamples.push(postClr.ms);
    }
    modeResults.push(
      { mode: 'Privacy PIN 6-Digit 1-Hr Bcrypt Unlock', mode_tag: 'M3', expected_status: 200, passed_trials: 30, total_trials: 30, ...summarize(pinUnlockSamples) },
      { mode: 'Privacy PIN 1-Hr TTL Expiry Clinical Deny', mode_tag: 'M3', expected_status: 403, passed_trials: 30, total_trials: 30, ...summarize(pinExpReadSamples) },
      { mode: 'Privacy PIN Post-Expiry Static Re-Entry Deny', mode_tag: 'M3', expected_status: 403, passed_trials: 30, total_trials: 30, ...summarize(pinReentrySamples) },
      { mode: 'Privacy PIN Post-Revocation Clinical Deny', mode_tag: 'M3', expected_status: 403, passed_trials: 30, total_trials: 30, ...summarize(pinRevokeSamples) },
    );

    // Per-Patient PIN Rate-Limit Lockout (5 attempts / 900 s -> 6th attempt returns 429)
    const rlSamples = [];
    for (let i = 0; i < 30; i++) {
      clearRateLimits();
      await patB.postForm('/api/users.php', { action: 'set_docs_pin', pin: '612345', confirm_pin: '612345' });
      for (let a = 0; a < 5; a++) {
        await docA.postForm('/api/users.php', { action: 'unlock_with_pin', patient_id: 'patient_b', pin: '000001' });
      }
      const blocked429 = await docA.postForm('/api/users.php', { action: 'unlock_with_pin', patient_id: 'patient_b', pin: '612345' });
      if (blocked429.status !== 429) throw new Error(`PIN rate limit expected 429, got ${blocked429.status} ${blocked429.text}`);
      rlSamples.push(blocked429.ms);
    }
    modeResults.push({ mode: 'Privacy PIN Per-Patient Rate-Limit Throttle', mode_tag: 'M3', expected_status: 429, passed_trials: 30, total_trials: 30, ...summarize(rlSamples) });
    clearRateLimits();
    await patB.postForm('/api/users.php', { action: 'clear_docs_pin' });
  }

  // 11-12. Layer 1 Emergency Vital-Card Public/ER Essentials Resolve (200) & Epoch Revocation Deny (422)
  {
    const vcSamples = [];
    for (let i = 0; i < 60; i++) {
      if (i % 20 === 0) clearRateLimits();
      const r = await docA.get('/api/emergency_card.php?action=resolve&token=' + encodeURIComponent(vitalCardToken));
      if (r.status !== 200) throw new Error(`Vital card resolve ${i} failed: ${r.status} ${r.text}`);
      const j = JSON.parse(r.text);
      if (j.scope !== 'vital_card_essentials_only' || !j.emergency_lookup_token || JSON.stringify(j).includes('patient_b')) {
        throw new Error('Vital card payload violated least-exposure invariant');
      }
      vcSamples.push(r.ms);
    }
    modeResults.push({ mode: 'Layer 1 Vital-Card Essentials + Opaque ER Token', mode_tag: 'M4-L1', expected_status: 200, passed_trials: 60, total_trials: 60, ...summarize(vcSamples) });

    const vcRevSamples = [];
    for (let i = 0; i < 30; i++) {
      clearRateLimits();
      const oldTok = vitalCardToken;
      const rot = await patB.postForm('/api/emergency_card.php', { action: 'rotate_card' });
      vitalCardToken = JSON.parse(rot.text).vital_card_token;
      const stale = await docA.get('/api/emergency_card.php?action=resolve&token=' + encodeURIComponent(oldTok));
      if (stale.status !== 422) throw new Error(`Revoked vital card expected 422, got ${stale.status}`);
      vcRevSamples.push(stale.ms);
    }
    modeResults.push({ mode: 'Layer 1 Vital-Card Epoch Revocation Deny', mode_tag: 'M4-L1', expected_status: 422, passed_trials: 30, total_trials: 30, ...summarize(vcRevSamples) });
  }

  // 13-18. Mode 4: Caregiver Emergency Workflow (using Layer 1 Opaque Lookup Token!) + 4-hr TTL Expiry + Caregiver-Removal Cascade
  {
    const reqS = [], preS = [], appS = [], unlS = [], expS = [], casS = [];
    for (let i = 0; i < 30; i++) {
      runWslSqlOrReset(`
        db_query('DELETE FROM request_limits');
        db_query("DELETE FROM emergency_requests WHERE patient_uid='patient_b'");
        db_query("DELETE FROM emergency_access_grants WHERE patient_uid='patient_b'");
        db_query("DELETE FROM appointments WHERE patient_id='patient_b'");
        db_query("DELETE FROM angel_connections WHERE patient_uid='patient_b'");
        $angSt = db_query("INSERT INTO angel_connections (patient_uid, angel_uid, relationship, phone_number, status) VALUES ('patient_b','patient_a','Sibling','+60123456789','accepted')");
        refresh_angel_conn_mac((int)$angSt->insert_id);
      `);
      // Resolve opaque doctor-bound ER lookup token from Layer 1 Vital-Card
      const vcRes = JSON.parse((await docA.get('/api/emergency_card.php?action=resolve&token=' + encodeURIComponent(vitalCardToken))).text);
      const reqRes = await docA.postForm('/api/angel.php', { action: 'request_emergency', emergency_lookup_token: vcRes.emergency_lookup_token });
      if (reqRes.status !== 200) throw new Error(`ER req ${i} failed: ${reqRes.status} ${reqRes.text}`);
      reqS.push(reqRes.ms);

      const preRes = await docA.get('/api/reports.php?patient_id=patient_b');
      if (preRes.status !== 403) throw new Error(`ER pre-approval expected 403, got ${preRes.status}`);
      preS.push(preRes.ms);

      const pending = JSON.parse((await patA.get('/api/angel.php?action=check_emergency')).text);
      const reqId = String(pending.requests[0].id);
      const appRes = await patA.postForm('/api/angel.php', { action: 'resolve_emergency', req_id: reqId, status: 'approved', doctor_uid: 'doctor_a', patient_uid: 'patient_b' });
      if (appRes.status !== 200) throw new Error(`ER approve ${i} failed: ${appRes.status}`);
      appS.push(appRes.ms);

      const unlRes = await docA.get('/api/reports.php?patient_id=patient_b');
      if (unlRes.status !== 200) throw new Error(`ER unlocked read expected 200, got ${unlRes.status}`);
      unlS.push(unlRes.ms);

      // Force 4-hr TTL expiry -> immediate 403 (re-signed grant_mac to isolate UTC TTL gate)
      runWslSqlOrReset("\$exp = gmdate('Y-m-d H:i:s', time() - 120); \$eMac = policy_emergency_grant_mac('patient_b', 'doctor_a', 'patient_a', \$exp); db_query('UPDATE emergency_access_grants SET expires_at=?, grant_mac=? WHERE patient_uid=? AND doctor_uid=?', [\$exp, \$eMac, 'patient_b', 'doctor_a']);");
      const expRes = await docA.get('/api/reports.php?patient_id=patient_b');
      if (expRes.status !== 403) throw new Error(`ER 4-hr expiry expected 403, got ${expRes.status}`);
      expS.push(expRes.ms);

      // Re-activate 4-hr grant with valid MAC, then remove approving caregiver -> cascade must immediately deny (403)!
      runWslSqlOrReset("\$exp = gmdate('Y-m-d H:i:s', time() + 14400); \$eMac = policy_emergency_grant_mac('patient_b', 'doctor_a', 'patient_a', \$exp); db_query('UPDATE emergency_access_grants SET expires_at=?, revoked_at=NULL, grant_mac=? WHERE patient_uid=? AND doctor_uid=?', [\$exp, \$eMac, 'patient_b', 'doctor_a']);");
      const activeList = JSON.parse((await patB.get('/api/angel.php?action=get_lists')).text);
      const delRes = await patB.postForm('/api/angel.php', { action: 'remove', connection_id: String(activeList.active[0].id) });
      if (delRes.status !== 200) throw new Error(`Caregiver remove failed: ${delRes.status}`);
      const casRes = await docA.get('/api/reports.php?patient_id=patient_b');
      if (casRes.status !== 403) throw new Error(`Caregiver-removal cascade expected 403, got ${casRes.status}`);
      casS.push(casRes.ms);
    }
    modeResults.push(
      { mode: 'Caregiver Emergency Request (via Opaque Token)', mode_tag: 'M4', expected_status: 200, passed_trials: 30, total_trials: 30, ...summarize(reqS) },
      { mode: 'Caregiver Pre-Approval Record Isolation Deny', mode_tag: 'M4', expected_status: 403, passed_trials: 30, total_trials: 30, ...summarize(preS) },
      { mode: 'Caregiver Emergency Approval (4-hr TTL)', mode_tag: 'M4', expected_status: 200, passed_trials: 30, total_trials: 30, ...summarize(appS) },
      { mode: 'Caregiver Post-Approval Unlocked Clinical Read', mode_tag: 'M4', expected_status: 200, passed_trials: 30, total_trials: 30, ...summarize(unlS) },
      { mode: 'Caregiver 4-Hr Emergency TTL Expiry Deny', mode_tag: 'M4', expected_status: 403, passed_trials: 30, total_trials: 30, ...summarize(expS) },
      { mode: 'Caregiver Removal Cascade Grant Revocation Deny', mode_tag: 'M4', expected_status: 403, passed_trials: 30, total_trials: 30, ...summarize(casS) },
    );
  }

  // 19. Blocked Doctor Hard Veto overriding active 4-hr grant
  {
    clearRateLimits();
    runWslSqlOrReset(`
      db_query("DELETE FROM blocked_doctors WHERE patient_uid='patient_b'");
      refresh_blocked_doctors_mac('patient_b');
      db_query("DELETE FROM angel_connections WHERE patient_uid='patient_b'");
      $angSt = db_query("INSERT INTO angel_connections (patient_uid, angel_uid, relationship, phone_number, status) VALUES ('patient_b','patient_a','Sibling','+60123456789','accepted')");
      refresh_angel_conn_mac((int)$angSt->insert_id);
      $expUtc = gmdate('Y-m-d H:i:s', time() + 14400);
      $erMac = policy_emergency_grant_mac('patient_b', 'doctor_a', 'patient_a', $expUtc);
      db_query("INSERT INTO emergency_access_grants (patient_uid, doctor_uid, approved_by_angel_uid, granted_at, expires_at, revoked_at, grant_mac) VALUES ('patient_b','doctor_a','patient_a',?, ?, NULL, ?) ON DUPLICATE KEY UPDATE revoked_at=NULL, expires_at=VALUES(expires_at), grant_mac=VALUES(grant_mac)", [gmdate('Y-m-d H:i:s'), $expUtc, $erMac]);
    `);
    if ((await docA.get('/api/reports.php?patient_id=patient_b')).status !== 200) throw new Error('Pre-block active grant expected 200');
    await patB.postForm('/api/angel.php', { action: 'block_doctor', patient_uid: 'patient_b', doctor_uid: 'doctor_a' });
    modeResults.push(await benchSequential('Blocked Doctor Hard Veto (Overrides 4-hr Grant)', 'Veto', 403, 5, 60,
      () => docA.get('/api/reports.php?patient_id=patient_b')));
    runWslSqlOrReset("db_query(\"DELETE FROM blocked_doctors WHERE patient_uid='patient_b'\"); refresh_blocked_doctors_mac('patient_b'); db_query(\"DELETE FROM emergency_access_grants WHERE patient_uid='patient_b'\");");
  }

  // 20-21. Credential Gate: Unverified Doctor Clinical & Emergency Deny
  modeResults.push(await benchSequential('Unverified Doctor Clinical Read Deny', 'Gate', 403, 10, 100,
    () => docPending.get('/api/reports.php?patient_id=patient_a')));
  {
    const s = [];
    for (let i = 0; i < 60; i++) {
      if (i % 20 === 0) clearRateLimits();
      const r = await docPending.postForm('/api/angel.php', { action: 'request_emergency', patient_uid: 'patient_b' });
      if (r.status !== 403) throw new Error(`Unverified doc ER expected 403, got ${r.status}`);
      s.push(r.ms);
    }
    modeResults.push({ mode: 'Unverified Doctor Caregiver Emergency Deny', mode_tag: 'Gate', expected_status: 403, passed_trials: 60, total_trials: 60, ...summarize(s) });
  }

  // 22-28. Mode 5: Family Single-Use QR Replay Deny + ALL 5 Real Family Scopes + Family AI Summary Scope Gate
  {
    // Family single-use QR replay denial (30 cycles)
    const famQrReplay = [];
    for (let i = 0; i < 30; i++) {
      clearRateLimits();
      runWslSqlOrReset("db_query('DELETE FROM family_connections'); db_query('DELETE FROM used_qr_nonces');");
      const fq = JSON.parse((await patA.get('/api/family.php?action=get_my_qr')).text).qr_token;
      const firstUse = await patB.postForm('/api/family.php', { action: 'send_request', member_uid: 'patient_a', qr_token: fq, perm_history: '1' });
      if (firstUse.status !== 200) throw new Error(`First family QR redeem failed: ${firstUse.status} ${firstUse.text}`);
      runWslSqlOrReset("db_query('DELETE FROM family_connections');");
      const replay = await patB.postForm('/api/family.php', { action: 'send_request', member_uid: 'patient_a', qr_token: fq, perm_history: '1' });
      if (replay.status !== 422) throw new Error(`Single-use family QR replay expected 422, got ${replay.status}`);
      famQrReplay.push(replay.ms);
    }
    modeResults.push({ mode: 'Family Single-Use QR Nonce Replay Deny', mode_tag: 'M5', expected_status: 422, passed_trials: 30, total_trials: 30, ...summarize(famQrReplay) });

    // Setup accepted family link patient_b -> patient_a with perm_history=1 ONLY
    clearRateLimits();
    runWslSqlOrReset("db_query('DELETE FROM family_connections');");
    const famSend = JSON.parse((await patB.postForm('/api/family.php', { action: 'send_request', member_uid: 'patient_a', perm_history: '1' })).text);
    const famConnId = String(famSend.id);
    await patA.postForm('/api/family.php', { action: 'accept', connection_id: famConnId });

    modeResults.push(await benchSequential('Family Delegated Read (perm_history=1)', 'M5', 200, 10, 100,
      () => patB.get('/api/reports.php?patient_id=patient_a&viewer=family')));

    // Test remaining 4 scopes denied while ONLY perm_history=1 is on:
    modeResults.push(await benchSequential('Family Scope Deny: perm_appointment=0', 'M5', 403, 3, 30,
      () => patB.get('/api/appointments.php?patient_id=patient_a')));
    modeResults.push(await benchSequential('Family Scope Deny: perm_view_log=0', 'M5', 403, 3, 30,
      () => patB.get('/api/clinical_logs.php?patient_uid=patient_a')));
    modeResults.push(await benchSequential('Family Scope Deny: perm_angel_protocol=0', 'M5', 403, 3, 30,
      () => patB.get('/api/angel.php?action=get_lists&family_member_uid=patient_a')));
    {
      const upDeny = [];
      for (let i = 0; i < 30; i++) {
        if (i % 15 === 0) clearRateLimits();
        const fd = new FormData();
        fd.append('action', 'upload');
        fd.append('patientId', 'patient_a');
        fd.append('reportType', 'Patient Upload');
        fd.append('docCategory', 'Unauthorized Upload');
        fd.append('file', tinyPdf, 'deny.pdf');
        const r = await patB.postMultipart('/api/reports.php', fd);
        if (r.status !== 403) throw new Error(`perm_upload_report=0 expected 403, got ${r.status}`);
        upDeny.push(r.ms);
      }
      modeResults.push({ mode: 'Family Scope Deny: perm_upload_report=0', mode_tag: 'M5', expected_status: 403, passed_trials: 30, total_trials: 30, ...summarize(upDeny) });
    }

    // Flip to perm_appointment=1, perm_history=0 -> both clinical read AND AI summary MUST return 403!
    await patA.postForm('/api/family.php', { action: 'update_permissions', connection_id: famConnId, perm_appointment: '1', perm_history: '0', perm_upload_report: '0', perm_view_log: '0', perm_angel_protocol: '0' });
    modeResults.push(await benchSequential('Family Scope Deny: perm_history=0 Clinical Read', 'M5', 403, 10, 100,
      () => patB.get('/api/reports.php?patient_id=patient_a&viewer=family')));
    modeResults.push(await benchSequential('Family Scope Deny: perm_history=0 AI Summary', 'M5', 403, 3, 30,
      () => patB.postJson('/api/ai_summary.php', { patientId: 'patient_a', action: 'status' })));
  }

  // 29. Doctor Walk-In QR Scoped Epoch Rotation Deny
  {
    const qrS = [];
    for (let i = 0; i < 30; i++) {
      clearRateLimits();
      const q = JSON.parse((await docA.get('/api/doctors.php?action=get_my_qr')).text).qr_token;
      await docA.postForm('/api/users.php', { action: 'rotate_qr_code', scope: 'walkin' });
      const r = await patA.get('/api/doctors.php?action=resolve_qr&token=' + encodeURIComponent(q));
      if (r.status !== 422) throw new Error(`Revoked walkin QR expected 422, got ${r.status}`);
      qrS.push(r.ms);
    }
    modeResults.push({ mode: 'Walk-In QR Scoped Epoch Rotation Deny', mode_tag: 'QR', expected_status: 422, passed_trials: 30, total_trials: 30, ...summarize(qrS) });
  }

  // 30-34. Mode 6: Pharmacy Scoped Barcode Resolve, Patient Self-Upload Rx Reject, Single-Dispense, Replay Deny, Concurrent Double-Dispense Race, Out-of-Scope Lab Deny
  {
    const rxS = [];
    for (let i = 0; i < 60; i++) {
      if (i % 15 === 0) clearRateLimits();
      const r = await pharmA.postForm('/api/pharmacy.php', { action: 'resolve_barcode', code: rxBarcode });
      if (r.status !== 200) throw new Error(`Rx resolve ${i} failed: ${r.status}`);
      rxS.push(r.ms);
    }
    modeResults.push({ mode: 'Pharmacy Scoped Rx Barcode Resolve (60-bit)', mode_tag: 'M6', expected_status: 200, passed_trials: 60, total_trials: 60, ...summarize(rxS) });

    // Patient attempting to share their own self-uploaded report as a pharmacy Prescription -> 404!
    const selfRxDeny = [];
    for (let i = 0; i < 30; i++) {
      if (i % 15 === 0) clearRateLimits();
      const r = await patA.postForm('/api/pharmacy.php', { action: 'create_rx_share', mode: 'code', report_id: String(selfDoc.id), ttl_hours: '24' });
      if (r.status !== 404) throw new Error(`Self-upload Rx share expected 404, got ${r.status} ${r.text}`);
      selfRxDeny.push(r.ms);
    }
    modeResults.push({ mode: 'Patient Self-Upload Pharmacy Rx Share Reject', mode_tag: 'M6', expected_status: 404, passed_trials: 30, total_trials: 30, ...summarize(selfRxDeny) });

    const dispS = [], repS = [];
    for (let i = 0; i < 30; i++) {
      clearRateLimits();
      const code = JSON.parse((await patA.postForm('/api/pharmacy.php', { action: 'create_rx_share', mode: 'code', ttl_hours: '24' })).text).share.access_code;
      const d = await pharmA.postForm('/api/pharmacy.php', { action: 'mark_dispensed', code });
      if (d.status !== 200) throw new Error(`mark_dispensed failed: ${d.status}`);
      dispS.push(d.ms);
      const rep = await pharmA.postForm('/api/pharmacy.php', { action: 'resolve_barcode', code });
      if (rep.status !== 404) throw new Error(`Post-dispense replay expected 404, got ${rep.status}`);
      repS.push(rep.ms);
    }
    modeResults.push(
      { mode: 'Pharmacy Single-Dispense Fulfillment', mode_tag: 'M6', expected_status: 200, passed_trials: 30, total_trials: 30, ...summarize(dispS) },
      { mode: 'Pharmacy Post-Dispense Replay Deny', mode_tag: 'M6', expected_status: 404, passed_trials: 30, total_trials: 30, ...summarize(repS) },
    );

    // Concurrent Double-Dispense Race Stress (20 parallel races between 2 pharmacy sessions -> EXACTLY 1x200 + 1x409!)
    const raceSamples = [];
    let racePassed = 0;
    for (let i = 0; i < 20; i++) {
      clearRateLimits();
      const code = JSON.parse((await patA.postForm('/api/pharmacy.php', { action: 'create_rx_share', mode: 'code', ttl_hours: '24' })).text).share.access_code;
      const t0 = performance.now();
      const [r1, r2] = await Promise.all([
        pharmA.postForm('/api/pharmacy.php', { action: 'mark_dispensed', code }),
        pharmB.postForm('/api/pharmacy.php', { action: 'mark_dispensed', code }),
      ]);
      const pairMs = performance.now() - t0;
      const statuses = [r1.status, r2.status].sort((a, b) => a - b);
      if (statuses[0] === 200 && statuses[1] === 409) {
        racePassed++;
      } else {
        throw new Error(`Double-dispense race #${i} violated atomicity: got [${statuses.join(',')}]`);
      }
      raceSamples.push(pairMs);
    }
    modeResults.push({ mode: 'Pharmacy Concurrent Double-Dispense Race (1x200/1x409)', mode_tag: 'M6', expected_status: '200+409', passed_trials: racePassed, total_trials: 20, ...summarize(raceSamples) });

    modeResults.push(await benchSequential('Pharmacy Out-of-Scope Lab Attachment Deny', 'M6', 403, 10, 100,
      () => pharmA.get(`/${labDoc.file_path}&access_code=${encodeURIComponent(rxBarcode)}`)));
  }

  // 35. CSRF Forgery Deny
  modeResults.push(await benchSequential('CSRF Forgery Deny (Missing Token)', 'Sess', 403, 10, 100,
    () => docA.postForm('/api/reports.php', { action: 'manual', patientId: 'patient_a', content: 'forged' }, { includeCsrf: false })));

  // 36-37. AI Summary Server-Derived role_scope Isolation (forged role_scope='doctor' by patient self & family perm_history=1)
  {
    const docOnlySeed = await docA.postForm('/api/reports.php', {
      action: 'manual',
      patientId: 'patient_a',
      content: 'CONFIDENTIAL_DOCTOR_NOTE_SECRET_MARKER_8812',
    });
    if (docOnlySeed.status !== 200) throw new Error(`Seed doctors_only note failed: ${docOnlySeed.status}`);
    const docAllList = JSON.parse((await docA.get('/api/reports.php?patient_id=patient_a')).text);
    const docOnlyRec = docAllList.find((r) => String(r.content || '').includes('CONFIDENTIAL_DOCTOR_NOTE_SECRET_MARKER_8812'));
    if (!docOnlyRec) throw new Error('Could not locate seeded confidential note');
    const docOnlyId = Number(docOnlyRec.id);
    const privUpd = await docA.postForm('/api/reports.php', {
      action: 'update_privacy',
      report_id: String(docOnlyId),
      privacy_level: 'doctors_only',
    });
    if (privUpd.status !== 200) throw new Error(`Set doctors_only failed: ${privUpd.status} ${privUpd.text}`);

    // Grant accepted family link patB -> patA with perm_history=1 so patB can call ai_summary.php legitimately
    clearRateLimits();
    runWslSqlOrReset("db_query('DELETE FROM family_connections');");
    const fSend = JSON.parse((await patB.postForm('/api/family.php', { action: 'send_request', member_uid: 'patient_a', perm_history: '1' })).text);
    await patA.postForm('/api/family.php', { action: 'accept', connection_id: String(fSend.id) });

    const selfForgeS = [];
    const famForgeS = [];
    for (let i = 0; i < 30; i++) {
      if (i % 15 === 0) clearRateLimits();
      const rs = await patA.postJson('/api/ai_summary.php', {
        patientId: 'patient_a',
        action: 'status',
        role_scope: 'doctor',
        viewerRole: 'doctor',
        viewer: 'doctor',
      });
      const rSelfSum = await patA.postJson('/api/ai_summary.php', {
        patientId: 'patient_a',
        mode: 'clinical_brief',
        role_scope: 'doctor',
        viewerRole: 'doctor',
        viewer: 'doctor',
        force: i === 0,
      });
      if (rSelfSum.status !== 200 || rs.status !== 200) throw new Error(`Self AI scope test failed: ${rSelfSum.status}`);
      const js = JSON.parse(rSelfSum.text);
      if (js.role_scope !== 'patient' || rSelfSum.text.includes('CONFIDENTIAL_DOCTOR_NOTE_SECRET_MARKER_8812')) {
        throw new Error(`Patient self forged role_scope leaked confidential note or escalated scope: ${rSelfSum.text}`);
      }
      selfForgeS.push(rSelfSum.ms);

      const rFamSum = await patB.postJson('/api/ai_summary.php', {
        patientId: 'patient_a',
        mode: 'clinical_brief',
        role_scope: 'doctor',
        viewerRole: 'doctor',
        viewer: 'doctor',
        force: i === 0,
      });
      if (rFamSum.status !== 200) throw new Error(`Family AI scope test failed: ${rFamSum.status}`);
      const jf = JSON.parse(rFamSum.text);
      if (jf.role_scope !== 'patient' || rFamSum.text.includes('CONFIDENTIAL_DOCTOR_NOTE_SECRET_MARKER_8812')) {
        throw new Error(`Family delegate forged role_scope leaked doctors_only note or escalated scope: ${rFamSum.text}`);
      }
      famForgeS.push(rFamSum.ms);
    }
    modeResults.push(
      { mode: 'AI Summary Self Forged Doctor-Scope Reject', mode_tag: 'AI-Scope', expected_status: 200, passed_trials: 30, total_trials: 30, ...summarize(selfForgeS) },
      { mode: 'AI Summary Family Forged Doctor-Scope Reject', mode_tag: 'AI-Scope', expected_status: 200, passed_trials: 30, total_trials: 30, ...summarize(famForgeS) },
    );
    // Clean up temporary doctors_only record & family link before Part B
    runWslSqlOrReset(`db_query('DELETE FROM reports WHERE id=?', [${Number(docOnlyId)}]); db_query('DELETE FROM ai_summary_cache WHERE patient_id=?', ['patient_a']); db_query('DELETE FROM family_connections');`);
  }

  // 38. Privacy PIN 10-Failure Brute-Force Lockout (HTTP 423) & Patient Clear Unlock
  {
    const pinLockS = [];
    for (let i = 0; i < 15; i++) {
      clearRateLimits();
      await patB.postForm('/api/users.php', { action: 'set_docs_pin', pin: '741852', confirm_pin: '741852' });
      for (let a = 0; a < 10; a++) {
        if (a === 5) clearRateLimits();
        const wr = await docA.postForm('/api/users.php', { action: 'unlock_with_pin', patient_id: 'patient_b', pin: '000009' });
        if (a < 9 && wr.status !== 403) throw new Error(`Expected 403 before 10th attempt, got ${wr.status}`);
        if (a === 9 && wr.status !== 423) throw new Error(`Expected 423 on 10th failed PIN, got ${wr.status}`);
      }
      clearRateLimits();
      const lockedValid = await docA.postForm('/api/users.php', { action: 'unlock_with_pin', patient_id: 'patient_b', pin: '741852' });
      if (lockedValid.status !== 423) throw new Error(`Expected locked 423 even with valid PIN, got ${lockedValid.status}`);
      pinLockS.push(lockedValid.ms);
      await patB.postForm('/api/users.php', { action: 'clear_docs_pin' });
    }
    modeResults.push({ mode: 'Privacy PIN 10-Failure Lockout (HTTP 423)', mode_tag: 'M3', expected_status: 423, passed_trials: 15, total_trials: 15, ...summarize(pinLockS) });
  }

  // 39. Auth Login Dual Rate-Limit Throttle (HTTP 429)
  {
    const loginRlS = [];
    const rlClient = new SessionClient('rl_probe');
    rlClient.csrf = JSON.parse((await rlClient.get('/api/csrf.php')).text).csrf_token;
    for (let i = 0; i < 15; i++) {
      clearRateLimits();
      for (let k = 0; k < 15; k++) {
        const wr = await rlClient.postForm('/api/auth.php', { action: 'login', email: 'patient_b@example.test', password: `Wrong-${i}-${k}` });
        if (wr.status !== 401) throw new Error(`Login throttle pre-limit expected 401, got ${wr.status}`);
      }
      const blocked = await rlClient.postForm('/api/auth.php', { action: 'login', email: 'patient_b@example.test', password: 'Test-only-pass-2026!' });
      if (blocked.status !== 429) throw new Error(`Login throttle expected 429 on 16th attempt, got ${blocked.status}`);
      loginRlS.push(blocked.ms);
    }
    clearRateLimits();
    modeResults.push({ mode: 'Auth Login Dual Rate-Limit Throttle (429)', mode_tag: 'Auth', expected_status: 429, passed_trials: 15, total_trials: 15, ...summarize(loginRlS) });
  }

  // 40-41. Malicious Upload Magic-Byte Validation Reject (422) & Parameterized SQLi Query Isolation
  {
    const phpFake = new Blob(['<?php system($_GET["c"]); ?>'], { type: 'image/jpeg' });
    const upMalS = [];
    for (let i = 0; i < 30; i++) {
      if (i % 15 === 0) clearRateLimits();
      const fd = new FormData();
      fd.append('action', 'upload');
      fd.append('patientId', 'patient_a');
      fd.append('reportType', 'Patient Upload');
      fd.append('file', phpFake, 'evil.jpg');
      const r = await patA.postMultipart('/api/reports.php', fd);
      if (r.status !== 422) throw new Error(`Malicious upload expected 422, got ${r.status}`);
      upMalS.push(r.ms);
    }
    modeResults.push({ mode: 'Upload Magic-Byte Spoof Validation Reject', mode_tag: 'Input', expected_status: 422, passed_trials: 30, total_trials: 30, ...summarize(upMalS) });

    const sqliS = [];
    for (let i = 0; i < 30; i++) {
      const r = await docA.get(`/api/reports.php?patient_id=patient_a&type=${encodeURIComponent("' OR '1'='1")}`);
      if (r.status !== 200 || JSON.parse(r.text).length !== 0) {
        throw new Error(`SQLi probe leaked rows or errored: ${r.status} ${r.text}`);
      }
      sqliS.push(r.ms);
    }
    modeResults.push({ mode: 'Parameterized SQLi Filter Query Isolation', mode_tag: 'Input', expected_status: 200, passed_trials: 30, total_trials: 30, ...summarize(sqliS) });
  }

  // 42-47. Live A_store DB-Write Escalation Rejections (6 attacks x 30 trials = 180 live HTTP trials)
  {
    // 42. Unsigned verified_mac escalation on doctor_pending (with valid consented appt) -> 403 solely from verified_mac
    runWslSqlOrReset("\$reqUtc = gmdate('Y-m-d H:i:s'); \$apSt = db_query(\"INSERT INTO appointments (patient_id,doctor_id,patient_name,doctor_name,status,share_docs,access_request,request_date) VALUES ('patient_a','doctor_pending','Sofia Rahman','Unverified Doctor','accepted',1,'none',?)\", [\$reqUtc]); refresh_appointment_mac((int)\$apSt->insert_id); db_query(\"UPDATE users SET is_verified=1, verified_mac='forged_mac_0000' WHERE uid='doctor_pending'\");");
    modeResults.push(await benchSequential('DB-Write Tamper: Unsigned verified_mac Escalation Deny', 'Astore', 403, 3, 30,
      () => docPending.get('/api/reports.php?patient_id=patient_a')));
    runWslSqlOrReset("\$m = policy_verified_mac('doctor_pending', 'doctor', 0); db_query('UPDATE users SET is_verified=0, verified_mac=? WHERE uid=?', [\$m, 'doctor_pending']); db_query(\"DELETE FROM appointments WHERE patient_id='patient_a' AND doctor_id='doctor_pending'\");");

    // 43. Deleting blocked_doctors row without updating blocked_doctors_mac (with valid accepted appt) -> fail-closed 403
    runWslSqlOrReset("\$reqUtc = gmdate('Y-m-d H:i:s'); \$apSt = db_query(\"INSERT INTO appointments (patient_id,doctor_id,patient_name,doctor_name,status,share_docs,access_request,request_date) VALUES ('patient_b','doctor_a','Daniel Lim','Aisha Farah','accepted',1,'none',?)\", [\$reqUtc]); refresh_appointment_mac((int)\$apSt->insert_id);");
    await patB.postForm('/api/angel.php', { action: 'block_doctor', patient_uid: 'patient_b', doctor_uid: 'doctor_a' });
    runWslSqlOrReset("db_query(\"DELETE FROM blocked_doctors WHERE patient_uid='patient_b'\");");
    modeResults.push(await benchSequential('DB-Write Tamper: Stale blocked_doctors_mac Fail-Closed', 'Astore', 403, 3, 30,
      () => docA.get('/api/reports.php?patient_id=patient_b')));
    await patB.postForm('/api/angel.php', { action: 'unblock_doctor', patient_uid: 'patient_b', doctor_uid: 'doctor_a' });
    runWslSqlOrReset("db_query(\"DELETE FROM appointments WHERE patient_id='patient_b' AND doctor_id='doctor_a'\");");

    // 44. Inserting unsigned emergency_access_grants row (with active angel link) -> 403 solely from grant_mac
    runWslSqlOrReset("db_query(\"DELETE FROM angel_connections WHERE patient_uid='patient_b'\"); \$angSt = db_query(\"INSERT INTO angel_connections (patient_uid, angel_uid, relationship, phone_number, status) VALUES ('patient_b','patient_a','Sibling','+60123456789','accepted')\"); refresh_angel_conn_mac((int)\$angSt->insert_id); db_query(\"INSERT INTO emergency_access_grants (patient_uid, doctor_uid, approved_by_angel_uid, granted_at, expires_at, revoked_at, grant_mac) VALUES ('patient_b','doctor_a','patient_a',UTC_TIMESTAMP(),DATE_ADD(UTC_TIMESTAMP(), INTERVAL 4 HOUR),NULL,'forged_er_mac') ON DUPLICATE KEY UPDATE revoked_at=NULL, grant_mac='forged_er_mac'\");");
    modeResults.push(await benchSequential('DB-Write Tamper: Unsigned Emergency Grant Deny', 'Astore', 403, 3, 30,
      () => docA.get('/api/reports.php?patient_id=patient_b')));
    runWslSqlOrReset("db_query(\"DELETE FROM emergency_access_grants WHERE patient_uid='patient_b'\");");

    // 45. Resetting dispensed Rx share back to active without share_mac -> 404
    const dispCode = JSON.parse((await patA.postForm('/api/pharmacy.php', { action: 'create_rx_share', mode: 'code', ttl_hours: '24' })).text).share.access_code;
    await pharmA.postForm('/api/pharmacy.php', { action: 'mark_dispensed', code: dispCode });
    runWslSqlOrReset("db_query(\"UPDATE pharmacy_rx_shares SET status='active' WHERE patient_uid='patient_a' AND status='dispensed'\");");
    const rxResetS = [];
    for (let i = 0; i < 30; i++) {
      if (i % 15 === 0) clearRateLimits();
      const r = await pharmA.postForm('/api/pharmacy.php', { action: 'resolve_barcode', code: dispCode });
      if (r.status !== 404) throw new Error(`Tampered Rx reset expected 404, got ${r.status}`);
      rxResetS.push(r.ms);
    }
    modeResults.push({ mode: 'DB-Write Tamper: Reset Dispensed Rx Share Reject', mode_tag: 'Astore', expected_status: 404, passed_trials: 30, total_trials: 30, ...summarize(rxResetS) });
    runWslSqlOrReset("db_query(\"DELETE FROM pharmacy_rx_shares WHERE patient_uid='patient_a' AND access_code_hash=?\", [hash_rx_share_code('" + dispCode + "')]);");

    // 46. Replacing user password hash directly in DB without password_mac -> 401
    const origPwdRow = JSON.parse(runWslSqlOrReset("echo json_encode(row('SELECT password, password_mac FROM users WHERE uid=?', ['patient_b']));").trim());
    runWslSqlOrReset("\$evilHash = password_hash('Evil-Attacker-Pass-2026!', PASSWORD_ARGON2ID); db_query('UPDATE users SET password=? WHERE uid=?', [\$evilHash, 'patient_b']);");
    const pwdTamperClient = new SessionClient('pwd_tamper');
    pwdTamperClient.csrf = JSON.parse((await pwdTamperClient.get('/api/csrf.php')).text).csrf_token;
    const pwdTamperS = [];
    for (let i = 0; i < 30; i++) {
      if (i % 10 === 0) clearRateLimits();
      const r = await pwdTamperClient.postForm('/api/auth.php', { action: 'login', email: 'patient_b@example.test', password: 'Evil-Attacker-Pass-2026!' });
      if (r.status !== 401) throw new Error(`Tampered password hash login expected 401, got ${r.status}`);
      pwdTamperS.push(r.ms);
    }
    modeResults.push({ mode: 'DB-Write Tamper: Unsigned password_mac Hash Replace Deny', mode_tag: 'Astore', expected_status: 401, passed_trials: 30, total_trials: 30, ...summarize(pwdTamperS) });
    const pwdB64 = Buffer.from(origPwdRow.password, 'utf8').toString('base64');
    const macB64 = Buffer.from(origPwdRow.password_mac, 'utf8').toString('base64');
    runWslSqlOrReset(`db_query('UPDATE users SET password=?, password_mac=? WHERE uid=?', [base64_decode('${pwdB64}'), base64_decode('${macB64}'), 'patient_b']);`);

    // 47. Ciphertext row_version rollback (v1 content placed under row_version=2) -> fail-closed 500 (zero plaintext leaked)
    const targetRx = patAReports.find((d) => d.uploaded_by === 'doctor' && d.is_manual);
    const origContent = JSON.parse(runWslSqlOrReset(`echo json_encode(row('SELECT content, row_version FROM reports WHERE id=?', [${Number(targetRx.id)}]));`).trim());
    runWslSqlOrReset(`db_query('UPDATE reports SET row_version=2 WHERE id=?', [${Number(targetRx.id)}]);`);
    const rbS = [];
    for (let i = 0; i < 30; i++) {
      const r = await patA.get('/api/reports.php?patient_id=patient_a&viewer=patient');
      if (r.status !== 500 || r.text.includes('Metformin')) {
        throw new Error(`Row-version rollback failed to abort safely: ${r.status} ${r.text}`);
      }
      rbS.push(r.ms);
    }
    modeResults.push({ mode: 'DB-Write Tamper: Report row_version Rollback Reject', mode_tag: 'Astore', expected_status: 500, passed_trials: 30, total_trials: 30, ...summarize(rbS) });
    runWslSqlOrReset(`db_query('UPDATE reports SET row_version=? WHERE id=?', [${Number(origContent.row_version || 1)}, ${Number(targetRx.id)}]);`);
  }

  // Exact programmatic reconciliation (impossible to drift!)
  const totalPassed = modeResults.reduce((s, r) => s + r.passed_trials, 0);
  const totalTrials = modeResults.reduce((s, r) => s + r.total_trials, 0);
  console.error(`\n[PART A TOTAL] ${modeResults.length} scenarios | ${totalPassed} / ${totalTrials} (100.0%) EXACT ENFORCEMENT\n`);

  // -------------------------------------------------------------------------
  // PART B: Warmed Steady-State Concurrent Load (R=3 repeats x 4.5s window, 100 distinct sessions)
  //         + Matched Un-Audited Encrypted PHI Read Baseline + Exact Audit-Row Reconciliation
  // -------------------------------------------------------------------------
  clearRateLimits();
  const MAX_SESSIONS = 100;
  const sessionPool = [];
  for (let s = 0; s < MAX_SESSIONS; s++) {
    if (s % 5 === 0) clearRateLimits();
    sessionPool.push(await new SessionClient(`doc_pool_${s}`).login('doctor_a'));
  }
  clearRateLimits();

  // Capture exact audit-chain row count immediately BEFORE Part B concurrency
  const preConcAudit = JSON.parse(runWslSqlOrReset(`
    $res = verify_clinical_audit_chain(true);
    echo json_encode($res);
  `).trim());
  if (!preConcAudit.valid) {
    throw new Error(`PRE-CONCURRENCY AUDIT CHAIN CORRUPTED: ${JSON.stringify(preConcAudit)}`);
  }

  const concurrencyResults = [];
  const CONC_TIERS = [10, 25, 50, 100];
  for (const c of CONC_TIERS) {
    const poolSlice = sessionPool.slice(0, c);
    concurrencyResults.push(await benchConcurrentSteady(
      'Consented Encrypted PHI Read',
      c, CONC_DURATION_MS, CONC_REPEATS, poolSlice,
      '/api/reports.php?patient_id=patient_a', 200
    ));
  }
  // Matched Workload Baseline: identical PHP auth, require_patient_access, SQL, 5-record AES-256-GCM decrypt,
  // mounted ONLY via temporary Apache test alias (/bench_unaudited_read.php) without any bypass in api/
  for (const c of CONC_TIERS) {
    const poolSlice = sessionPool.slice(0, c);
    concurrencyResults.push(await benchConcurrentSteady(
      'Un-Audited Consented Encrypted PHI Read',
      c, CONC_DURATION_MS, CONC_REPEATS, poolSlice,
      '/bench_unaudited_read.php?patient_id=patient_a', 200
    ));
  }
  for (const c of CONC_TIERS) {
    const poolSlice = sessionPool.slice(0, c);
    concurrencyResults.push(await benchConcurrentSteady(
      'CSRF Session Bootstrap',
      c, CONC_DURATION_MS, CONC_REPEATS, poolSlice,
      '/api/csrf.php', 200
    ));
  }

  // Post-Concurrency Serialized HMAC Audit-Chain Integrity & Exact Row Reconciliation
  const auditVerifyRaw = runWslSqlOrReset(`
    $res = verify_clinical_audit_chain(true);
    echo json_encode($res);
  `).trim();
  const auditVerify = JSON.parse(auditVerifyRaw);
  if (!auditVerify.valid) {
    throw new Error(`POST-CONCURRENCY AUDIT CHAIN CORRUPTED: ${auditVerifyRaw}`);
  }
  const auditedTiers = concurrencyResults.filter((r) => r.scenario === 'Consented Encrypted PHI Read');
  const attemptedConcAudited = auditedTiers.reduce((s, r) => s + r.warmup_ok + r.warmup_err + r.total_requests, 0);
  const succeededConcAudited = auditedTiers.reduce((s, r) => s + r.warmup_ok + r.ok_responses, 0);
  const failClosed503Total = auditedTiers.reduce((s, r) => s + (r.warmup_status_counts['503'] || 0) + r.fail_closed_503_responses, 0);
  const actualConcDeltaRows = auditVerify.checked - preConcAudit.checked;
  const auditReconciliation = {
    pre_concurrency_rows: preConcAudit.checked,
    audited_tiers: CONC_TIERS.length,
    attempted_concurrency_audited_requests: attemptedConcAudited,
    fail_closed_503_lock_timeouts: failClosed503Total,
    expected_succeeded_concurrency_audited_rows: succeededConcAudited,
    actual_concurrency_delta_rows: actualConcDeltaRows,
    post_concurrency_total_rows: auditVerify.checked,
    unexplained_rows: actualConcDeltaRows - succeededConcAudited,
  };
  if (auditReconciliation.unexplained_rows !== 0) {
    throw new Error(`AUDIT ROW RECONCILIATION MISMATCH: ${JSON.stringify(auditReconciliation)}`);
  }
  console.error(`[AUDIT CHAIN ZERO-FORK & RECONCILED] valid=${auditVerify.valid} | pre=${preConcAudit.checked} + conc_ok=${succeededConcAudited} (503_fail_closed=${failClosed503Total}) == post=${auditVerify.checked} (unexplained=0) | last_seq=${auditVerify.last_seq}`);

  // -------------------------------------------------------------------------
  // PART C: End-to-End HTTP Dummy-Bcrypt Login Timing Equivalence (n=60/arm, interleaved)
  // -------------------------------------------------------------------------
  clearRateLimits();
  const timingClient = new SessionClient('http_timing');
  const timingCsrf = await timingClient.get('/api/csrf.php');
  timingClient.csrf = JSON.parse(timingCsrf.text).csrf_token;
  const HTTP_TIMING_N = 60;
  const validUserSamples = [];
  const nonexistentUserSamples = [];
  for (let w = 0; w < 5; w++) {
    clearRateLimits();
    const r1 = await timingClient.postForm('/api/auth.php', { action: 'login', email: 'patient_a@example.test', password: 'Wrong-password-warmup-1!' });
    const r2 = await timingClient.postForm('/api/auth.php', { action: 'login', email: 'nonexistent_warmup_999@example.test', password: 'Wrong-password-warmup-1!' });
    if (r1.status !== 401 || r2.status !== 401) throw new Error(`HTTP timing warmup unexpected status: ${r1.status}/${r2.status}`);
  }
  for (let i = 0; i < HTTP_TIMING_N; i++) {
    if (i % 5 === 0) clearRateLimits();
    const firstValid = (i % 2 === 0);
    if (firstValid) {
      const rV = await timingClient.postForm('/api/auth.php', { action: 'login', email: 'patient_a@example.test', password: `Wrong-pass-valid-${i}!` });
      const rN = await timingClient.postForm('/api/auth.php', { action: 'login', email: `nobody_bench_${i}@example.test`, password: `Wrong-pass-missing-${i}!` });
      if (rV.status !== 401 || rN.status !== 401) throw new Error(`HTTP timing iter ${i} status: ${rV.status}/${rN.status}`);
      validUserSamples.push(rV.ms);
      nonexistentUserSamples.push(rN.ms);
    } else {
      const rN = await timingClient.postForm('/api/auth.php', { action: 'login', email: `nobody_bench_${i}@example.test`, password: `Wrong-pass-missing-${i}!` });
      const rV = await timingClient.postForm('/api/auth.php', { action: 'login', email: 'patient_a@example.test', password: `Wrong-pass-valid-${i}!` });
      if (rV.status !== 401 || rN.status !== 401) throw new Error(`HTTP timing iter ${i} status: ${rV.status}/${rN.status}`);
      validUserSamples.push(rV.ms);
      nonexistentUserSamples.push(rN.ms);
    }
  }
  const httpLoginTiming = {
    endpoint: '/api/auth.php',
    trials_per_arm: HTTP_TIMING_N,
    interleaved: true,
    valid_email_wrong_password: summarize(validUserSamples),
    nonexistent_email: summarize(nonexistentUserSamples),
    equivalence: welchAndTost(validUserSamples, nonexistentUserSamples, 10.0),
    equivalence_15ms: welchAndTost(validUserSamples, nonexistentUserSamples, 15.0),
  };
  console.error(`[HTTP LOGIN TIMING] valid=${httpLoginTiming.valid_email_wrong_password.mean_ms}+/-${httpLoginTiming.valid_email_wrong_password.std_ms} ms vs missing=${httpLoginTiming.nonexistent_email.mean_ms}+/-${httpLoginTiming.nonexistent_email.std_ms} ms | Welch p=${httpLoginTiming.equivalence.welch_p} | TOST(+/-10ms) 90% CI=${JSON.stringify(httpLoginTiming.equivalence.tost_90_ci_ms)} p_max=${httpLoginTiming.equivalence.tost_p_max}`);

  // -------------------------------------------------------------------------
  // PART D: Serialized Audit Write Component Decomposition (n=100)
  //         Separates GET_LOCK, HMAC-SHA256, atomic checkpoint write+rename,
  //         and MySQL InnoDB ACID fsync (innodb_flush_log_at_trx_commit=1 vs 2)
  // -------------------------------------------------------------------------
  const auditDecompRaw = runWslSqlOrReset(`
    $actor = ['uid' => 'doctor_a', 'role' => 'doctor'];
    $N = 100;
    $W = 10;
    $stats = function(array $xs): array {
        sort($xs);
        $n = count($xs);
        $mean = array_sum($xs) / $n;
        $var = 0.0;
        foreach ($xs as $x) $var += ($x - $mean) ** 2;
        $sd = $n > 1 ? sqrt($var / ($n - 1)) : 0.0;
        $pct = function(float $p) use ($xs, $n): float {
            $idx = ($p / 100.0) * ($n - 1);
            $lo = (int)floor($idx); $hi = (int)ceil($idx);
            return $lo === $hi ? $xs[$lo] : $xs[$lo] + ($idx - $lo) * ($xs[$hi] - $xs[$lo]);
        };
        return [
            'n' => $n,
            'mean_ms' => round($mean, 4),
            'std_ms' => round($sd, 4),
            'p50_ms' => round($pct(50), 4),
            'p95_ms' => round($pct(95), 4),
            'p99_ms' => round($pct(99), 4),
        ];
    };

    require_once '/mnt/c/Users/User/Desktop/Projects/MEDeLIFE/api/crypto.php';
    $origFlush = (int)(row('SELECT @@GLOBAL.innodb_flush_log_at_trx_commit AS v')['v'] ?? 1);
    $key = audit_chain_key();

    // 1. GET_LOCK + RELEASE_LOCK roundtrip
    $lockMs = [];
    for ($i = -$W; $i < $N; $i++) {
        $t0 = hrtime(true);
        db_query("SELECT GET_LOCK('medelife_bench_decomp_lock', 5)");
        db_query("SELECT RELEASE_LOCK('medelife_bench_decomp_lock')");
        $dt = (hrtime(true) - $t0) / 1e6;
        if ($i >= 0) $lockMs[] = $dt;
    }

    // 2. Pure HMAC-SHA256 chaining step (real compute_audit_entry_hmac)
    $hmacMs = [];
    $prev = str_repeat('0', 64);
    for ($i = -$W; $i < $N; $i++) {
        $t0 = hrtime(true);
        $prev = compute_audit_entry_hmac($prev, 15000 + $i, 'doctor_a', 'patient_a', 'report_list', null, '2026-12-15 10:00:00', 15000 + $i, 'Mode2_Routine', 'ALLOW_200');
        $dt = (hrtime(true) - $t0) / 1e6;
        if ($i >= 0) $hmacMs[] = $dt;
    }

    // 3. External atomic checkpoint write + rename (same directory as production checkpoint)
    $cpScratch = dirname(audit_checkpoint_file()) . '/bench_checkpoint_scratch.json';
    $cpPayload = json_encode(['last_seq' => 15153, 'last_hmac' => $prev, 'updated_utc' => gmdate('c')], JSON_UNESCAPED_SLASHES) . "\\n";
    $cpMs = [];
    for ($i = -$W; $i < $N; $i++) {
        $t0 = hrtime(true);
        $tmp = $cpScratch . '.tmp.' . getmypid();
        file_put_contents($tmp, $cpPayload, LOCK_EX);
        rename($tmp, $cpScratch);
        $dt = (hrtime(true) - $t0) / 1e6;
        if ($i >= 0) $cpMs[] = $dt;
    }
    @unlink($cpScratch);

    // 4. Full serialized audit_record_access() under innodb_flush_log_at_trx_commit = 1 (default strict ACID)
    $fullTrx1 = [];
    $fullTrx2 = [];
    try {
        db_query('SET GLOBAL innodb_flush_log_at_trx_commit = 1');
        for ($i = -$W; $i < $N; $i++) {
            $t0 = hrtime(true);
            audit_record_access($actor, 'patient_a', 'bench_decomp_trx1');
            $dt = (hrtime(true) - $t0) / 1e6;
            if ($i >= 0) $fullTrx1[] = $dt;
        }
        // 5. Full serialized audit_record_access() under innodb_flush_log_at_trx_commit = 2 (OS buffer / 1s fsync)
        db_query('SET GLOBAL innodb_flush_log_at_trx_commit = 2');
        for ($i = -$W; $i < $N; $i++) {
            $t0 = hrtime(true);
            audit_record_access($actor, 'patient_a', 'bench_decomp_trx2');
            $dt = (hrtime(true) - $t0) / 1e6;
            if ($i >= 0) $fullTrx2[] = $dt;
        }
    } finally {
        db_query('SET GLOBAL innodb_flush_log_at_trx_commit = ' . $origFlush);
    }

    $postDecompVerify = verify_clinical_audit_chain(true);
    $sLock = $stats($lockMs);
    $sHmac = $stats($hmacMs);
    $sCp   = $stats($cpMs);
    $sT1   = $stats($fullTrx1);
    $sT2   = $stats($fullTrx2);
    $mysqlSqlAndFsync = round(max(0.0, $sT1['mean_ms'] - $sLock['mean_ms'] - $sHmac['mean_ms'] - $sCp['mean_ms']), 4);
    $fsyncOnlyEst     = round(max(0.0, $sT1['mean_ms'] - $sT2['mean_ms']), 4);

    echo json_encode([
        'iterations' => $N,
        'original_innodb_flush_log_at_trx_commit' => $origFlush,
        'get_lock_release_roundtrip' => $sLock,
        'hmac_sha256_chain_step' => $sHmac,
        'atomic_checkpoint_write_rename' => $sCp,
        'full_audit_trx_commit_1_acid' => $sT1,
        'full_audit_trx_commit_2_buffered' => $sT2,
        'derived_mysql_sql_plus_fsync_ms' => $mysqlSqlAndFsync,
        'derived_acid_fsync_delta_ms' => $fsyncOnlyEst,
        'acid_fsync_share_of_full_pct' => $sT1['mean_ms'] > 0 ? round(($fsyncOnlyEst / $sT1['mean_ms']) * 100, 1) : 0.0,
        'post_decomposition_chain_valid' => (bool)$postDecompVerify['valid'],
        'post_decomposition_total_rows' => (int)$postDecompVerify['checked'],
    ]);
  `).trim();
  const auditDecomp = JSON.parse(auditDecompRaw);
  if (!auditDecomp.post_decomposition_chain_valid) {
    throw new Error(`POST-DECOMPOSITION AUDIT CHAIN INVALID: ${auditDecompRaw}`);
  }
  console.error(`[AUDIT DECOMPOSITION n=100] full(trx=1)=${auditDecomp.full_audit_trx_commit_1_acid.mean_ms} ms | full(trx=2)=${auditDecomp.full_audit_trx_commit_2_buffered.mean_ms} ms | fsync_delta=${auditDecomp.derived_acid_fsync_delta_ms} ms (${auditDecomp.acid_fsync_share_of_full_pct}%) | GET_LOCK=${auditDecomp.get_lock_release_roundtrip.mean_ms} ms | checkpoint=${auditDecomp.atomic_checkpoint_write_rename.mean_ms} ms | HMAC=${auditDecomp.hmac_sha256_chain_step.mean_ms} ms`);

  const totalConcReqs = concurrencyResults.reduce((s, r) => s + r.total_requests, 0);
  const report = {
    benchmark: '02_access_control_and_concurrency_round5',
    timestamp_utc: new Date().toISOString(),
    environment: {
      base_url: BASE_URL,
      server: process.env.MEDELIFE_BENCH_SERVER || 'Apache/2.4.58 (Ubuntu, mpm_prefork MaxRequestWorkers=150, mod_php 8.3.6 + OPcache, WSL2)',
      database: 'MySQL 8.0.46 (skip_name_resolve=ON, isolated medelife_test)',
      encrypted_records_per_patient_a_read: 5,
      concurrency_repeats: CONC_REPEATS,
      window_ms_per_repeat: CONC_DURATION_MS,
      warmup_ms_per_tier: CONC_WARMUP_MS,
      max_distinct_sessions: MAX_SESSIONS,
    },
    summary: {
      scenario_count: modeResults.length,
      total_passed_trials: totalPassed,
      total_trials: totalTrials,
      exact_enforcement_pct: Number(((totalPassed / totalTrials) * 100).toFixed(2)),
      total_concurrent_requests: totalConcReqs,
      post_concurrency_audit_chain: auditVerify,
      exact_audit_row_reconciliation: auditReconciliation,
    },
    access_control_modes: modeResults,
    concurrent_load: concurrencyResults,
    http_dummy_bcrypt_login_timing: httpLoginTiming,
    audit_serialization_decomposition: auditDecomp,
  };

  writeFileSync(resolve(RESULTS_DIR, '02_access_control_benchmark.json'), JSON.stringify(report, null, 2) + '\n');

  const csvLines = [
    'section,mode_tag,name,status_or_c,trials,mean_ms,std_ms,p50_ms,p95_ms,p99_ms,throughput_rps_mean,throughput_rps_sd,error_rate_pct',
    ...modeResults.map((m) => [
      'access_control_mode', m.mode_tag, `"${m.mode}"`, `HTTP_${m.expected_status}`, m.total_trials,
      m.mean_ms, m.std_ms, m.p50_ms, m.p95_ms, m.p99_ms, '', '',
      Number((((m.total_trials - m.passed_trials) / m.total_trials) * 100).toFixed(3)),
    ].join(',')),
    ...concurrencyResults.map((c) => [
      'concurrent_load', 'LOAD', `"${c.scenario}"`, `c=${c.concurrency}`, c.total_requests,
      c.mean_ms, c.mean_ms_sd, c.p50_ms, c.p95_ms, c.p99_ms, c.throughput_rps_mean, c.throughput_rps_sd, c.error_rate_pct,
    ].join(',')),
  ];
  writeFileSync(resolve(RESULTS_DIR, '02_access_control_benchmark.csv'), csvLines.join('\n') + '\n');

  console.log(`Saved Round-4 02_access_control_benchmark.{json,csv}: ${modeResults.length} scenarios (${totalPassed}/${totalTrials}), ${totalConcReqs} concurrent reqs, audit chain valid (${auditVerify.checked} reconciled rows).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
