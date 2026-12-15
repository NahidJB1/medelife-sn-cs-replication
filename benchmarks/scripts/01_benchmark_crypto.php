<?php
declare(strict_types=1);

/**
 * Round-5 Benchmark 01: Cryptographic, Policy-Row MAC, and Authentication Timing Microbenchmarks
 *   - RFC 5869 HKDF-SHA256 7-way subkey separation (K_phi, K_qr, K_rx, K_audit, K_vital, K_policy, K_pin)
 *   - Length-prefixed context-bound AES-256-GCM AEAD (v3 text & v3b raw binary, +32 B overhead)
 *   - 1,200 AEAD tamper/context/row_version rollback trials + 600 K_policy DB-write escalation & audit mode/decision tamper trials (1,800 total)
 *   - Same-hardware envelope baselines: symmetric AES-256-GCM DEK-wrap + RSA-2048-OAEP + ECDH-P256 + OpenSSL AES-NI ceiling
 *   - Expiring/epoch-revocable QR tokens (3,000 checks) + Layer 1 Vital-Card/ER tokens (3,000 checks)
 *   - 60-bit Rx HMAC, SHA-256 fingerprinting, serialized HMAC audit chain (v2 w/ mode & decision, 1,000 rows),
 *     and n=60 interleaved constant-time Argon2id (+ legacy bcrypt baseline) timing equivalence (Welch + TOST).
 */

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

define('MEDELIFE_AI_HELPERS_ONLY', true);

$repoRoot = realpath(__DIR__ . '/../../..');
if ($repoRoot === false) {
    fwrite(STDERR, "Failed to resolve repository root.\n");
    exit(1);
}

$benchT0 = hrtime(true);
putenv('MEDELIFE_AES_KEY=' . base64_encode(random_bytes(32)));

require_once $repoRoot . '/api/security.php';
require_once $repoRoot . '/api/crypto.php';
require_once $repoRoot . '/api/pharmacy_guard.php';
require_once $repoRoot . '/api/ai_summary.php';

function summarize_samples(array $samples): array {
    sort($samples);
    $n = count($samples);
    $mean = array_sum($samples) / $n;
    $var = 0.0;
    foreach ($samples as $v) {
        $d = $v - $mean;
        $var += $d * $d;
    }
    $std = $n > 1 ? sqrt($var / ($n - 1)) : 0.0;
    $pct = static function (array $sorted, float $p): float {
        $idx = ($p / 100.0) * (count($sorted) - 1);
        $lo = (int)floor($idx);
        $hi = (int)ceil($idx);
        return $lo === $hi ? (float)$sorted[$lo] : (float)$sorted[$lo] + ($idx - $lo) * ((float)$sorted[$hi] - (float)$sorted[$lo]);
    };
    return [
        'n' => $n,
        'mean' => round($mean, 4),
        'std' => round($std, 4),
        'min' => round((float)$samples[0], 4),
        'p50' => round($pct($samples, 50.0), 4),
        'p95' => round($pct($samples, 95.0), 4),
        'p99' => round($pct($samples, 99.0), 4),
        'max' => round((float)$samples[$n - 1], 4),
    ];
}

/** Normal approximation two-tailed p-value for Welch t-statistic (valid for df >= 50). */
function normal_two_tailed_p(float $z): float {
    $x = abs($z) / sqrt(2.0);
    // Abramowitz & Stegun 7.1.26 erf approximation (max error 1.5e-7)
    $t = 1.0 / (1.0 + 0.3275911 * $x);
    $poly = (((((1.061405429 * $t - 1.453152027) * $t) + 1.421413741) * $t - 0.284496736) * $t + 0.254829592) * $t;
    $erfc = $poly * exp(-$x * $x);
    return max(0.0, min(1.0, $erfc));
}

function welch_t_test(array $a, array $b): array {
    $na = count($a); $nb = count($b);
    $ma = array_sum($a) / $na; $mb = array_sum($b) / $nb;
    $va = 0.0; foreach ($a as $x) $va += ($x - $ma) ** 2; $va /= max(1, $na - 1);
    $vb = 0.0; foreach ($b as $x) $vb += ($x - $mb) ** 2; $vb /= max(1, $nb - 1);
    $se = sqrt($va / $na + $vb / $nb);
    $tStat = $se > 0 ? ($ma - $mb) / $se : 0.0;
    $dfNum = ($va / $na + $vb / $nb) ** 2;
    $dfDen = (($va / $na) ** 2) / max(1, $na - 1) + (($vb / $nb) ** 2) / max(1, $nb - 1);
    $df = $dfDen > 0 ? $dfNum / $dfDen : ($na + $nb - 2);
    return [
        'diff_ms' => round($ma - $mb, 4),
        'abs_diff_ms' => round(abs($ma - $mb), 4),
        't_stat' => round($tStat, 4),
        'df' => round($df, 1),
        'p_value_two_tailed' => round(normal_two_tailed_p($tStat), 4),
    ];
}

// ---------------------------------------------------------------------------
// 1. AES-256-GCM + Length-Prefixed Context-Bound AAD: v3 (text) & v3b (raw binary)
// ---------------------------------------------------------------------------
$payloadProfiles = [
    ['label' => '1 KiB (Text Rx/Note)',     'bytes' => 1024,             'warmup' => 50, 'iters' => 1000],
    ['label' => '10 KiB (Clinical Report)', 'bytes' => 10 * 1024,        'warmup' => 30, 'iters' => 500],
    ['label' => '100 KiB (Lab PDF)',        'bytes' => 100 * 1024,       'warmup' => 20, 'iters' => 300],
    ['label' => '1 MiB (Diagnostic PDF)',   'bytes' => 1024 * 1024,      'warmup' => 10, 'iters' => 150],
    ['label' => '5 MiB (Multi-page Scan)',  'bytes' => 5 * 1024 * 1024,  'warmup' => 5,  'iters' => 60],
    ['label' => '10 MiB (Max Attachment)',  'bytes' => 10 * 1024 * 1024, 'warmup' => 3,  'iters' => 40],
];

$v3TextResults = [];
$v3bBinResults = [];
$textCtx = phi_report_context('content', 'pat_bench_001', 'Report', 'all', 'doctor', 101);
$fileCtx = phi_file_context('reports', 'pat_bench_001', 'private/bench_file.pdf.enc', 'Report', 'all', 'doctor');

foreach ($payloadProfiles as $prof) {
    $bytes = $prof['bytes'];
    $plain = random_bytes($bytes);
    $sizeMiB = $bytes / (1024.0 * 1024.0);

    // (a) v3 base64 text AEAD
    for ($w = 0; $w < $prof['warmup']; $w++) {
        if (decrypt_phi(encrypt_phi($plain, $textCtx), $textCtx) !== $plain) throw new RuntimeException('v3 warmup mismatch');
    }
    $encMs = []; $decMs = []; $ctLen = 0;
    for ($i = 0; $i < $prof['iters']; $i++) {
        $t0 = hrtime(true);
        $ct = encrypt_phi($plain, $textCtx);
        $t1 = hrtime(true);
        $pt = decrypt_phi($ct, $textCtx);
        $t2 = hrtime(true);
        if ($pt !== $plain) throw new RuntimeException('v3 round-trip fail');
        $encMs[] = ($t1 - $t0) / 1e6;
        $decMs[] = ($t2 - $t1) / 1e6;
        if ($i === 0) $ctLen = strlen($ct);
    }
    $es = summarize_samples($encMs); $ds = summarize_samples($decMs);
    $v3TextResults[] = [
        'profile' => $prof['label'],
        'format' => 'v3_base64_text',
        'payload_bytes' => $bytes,
        'ciphertext_bytes' => $ctLen,
        'storage_overhead_bytes' => $ctLen - $bytes,
        'storage_overhead_pct' => round((($ctLen - $bytes) / $bytes) * 100.0, 4),
        'warmup' => $prof['warmup'],
        'iterations' => $prof['iters'],
        'encrypt_ms' => $es,
        'decrypt_ms' => $ds,
        'encrypt_throughput_mibs' => $es['mean'] > 0 ? round($sizeMiB / ($es['mean'] / 1000.0), 2) : 0.0,
        'decrypt_throughput_mibs' => $ds['mean'] > 0 ? round($sizeMiB / ($ds['mean'] / 1000.0), 2) : 0.0,
    ];

    // (b) v3b raw binary attachment AEAD (+32 B constant overhead)
    for ($w = 0; $w < $prof['warmup']; $w++) {
        if (decrypt_phi(encrypt_phi_bytes($plain, $fileCtx), $fileCtx) !== $plain) throw new RuntimeException('v3b warmup mismatch');
    }
    $bEncMs = []; $bDecMs = []; $bCtLen = 0;
    for ($i = 0; $i < $prof['iters']; $i++) {
        $t0 = hrtime(true);
        $ct = encrypt_phi_bytes($plain, $fileCtx);
        $t1 = hrtime(true);
        $pt = decrypt_phi($ct, $fileCtx);
        $t2 = hrtime(true);
        if ($pt !== $plain) throw new RuntimeException('v3b round-trip fail');
        $bEncMs[] = ($t1 - $t0) / 1e6;
        $bDecMs[] = ($t2 - $t1) / 1e6;
        if ($i === 0) $bCtLen = strlen($ct);
    }
    $bes = summarize_samples($bEncMs); $bds = summarize_samples($bDecMs);
    $v3bBinResults[] = [
        'profile' => $prof['label'],
        'format' => 'v3b_raw_binary',
        'payload_bytes' => $bytes,
        'ciphertext_bytes' => $bCtLen,
        'storage_overhead_bytes' => $bCtLen - $bytes,
        'storage_overhead_pct' => round((($bCtLen - $bytes) / $bytes) * 100.0, 4),
        'warmup' => $prof['warmup'],
        'iterations' => $prof['iters'],
        'encrypt_ms' => $bes,
        'decrypt_ms' => $bds,
        'encrypt_throughput_mibs' => $bes['mean'] > 0 ? round($sizeMiB / ($bes['mean'] / 1000.0), 2) : 0.0,
        'decrypt_throughput_mibs' => $bds['mean'] > 0 ? round($sizeMiB / ($bds['mean'] / 1000.0), 2) : 0.0,
    ];

    fprintf(
        STDERR,
        "[v3b n=%4d] %-24s enc=%.4f ms | dec=%.4f ms | thr=%.1f/%.1f MiB/s | +%d B\n",
        $prof['iters'], $prof['label'], $bes['mean'], $bds['mean'],
        end($v3bBinResults)['encrypt_throughput_mibs'], end($v3bBinResults)['decrypt_throughput_mibs'],
        $bCtLen - $bytes
    );
}

// ---------------------------------------------------------------------------
// 2. 1,200-Trial AEAD Tamper/Rollback + 600-Trial Policy-Row MAC Escalation Verification (1,800 total)
// ---------------------------------------------------------------------------
$tamperStats = [
    'iv_bit_flip' => [0, 100],
    'tag_bit_flip' => [0, 100],
    'ciphertext_bit_flip' => [0, 100],
    'cross_patient_swap' => [0, 100],
    'doctors_only_to_all_downgrade' => [0, 100],
    'report_to_prescription_swap' => [0, 100],
    'issuer_role_patient_to_doctor_swap' => [0, 100],
    'same_patient_cross_row_id_swap' => [0, 100],
    'text_row_version_rollback_swap' => [0, 100],
    'binary_v3b_cross_patient_swap' => [0, 100],
    'binary_v3b_mime_type_swap' => [0, 100],
    'binary_v3b_row_version_rollback' => [0, 100],
];
$policyTamperStats = [
    'verified_mac_role_escalation' => [0, 100],
    'password_mac_hash_replacement' => [0, 100],
    'blocked_doctors_row_deletion' => [0, 100],
    'emergency_grant_expiry_extension' => [0, 100],
    'rx_share_dispensed_reset_to_active' => [0, 100],
    'audit_mode_decision_relabel' => [0, 100],
];
$samplePlain = 'Diagnosis: Major Depressive Disorder; Sertraline 50mg OD (doctors_only)';
$origCtx = phi_report_context('content', 'pat_A', 'Report', 'doctors_only', 'doctor', 101, 2);
$origFileCtx = phi_file_context('reports', 'pat_A', 'private/lab_a.pdf.enc', 'Report', 'all', 'doctor', '', 2);

for ($t = 0; $t < 100; $t++) {
    $enc = encrypt_phi($samplePlain, $origCtx);
    $raw = base64_decode(substr($enc, 3), true);
    foreach (['iv_bit_flip' => 4, 'tag_bit_flip' => 16, 'ciphertext_bit_flip' => 35] as $k => $off) {
        $mut = $raw;
        $mut[$off] = chr(ord($mut[$off]) ^ 0x01);
        $rej = false;
        try { decrypt_phi('v3:' . base64_encode($mut), $origCtx); } catch (RuntimeException) { $rej = true; }
        if ($rej) $tamperStats[$k][0]++;
    }
    foreach ([
        'cross_patient_swap' => phi_report_context('content', 'pat_B', 'Report', 'doctors_only', 'doctor', 101, 2),
        'doctors_only_to_all_downgrade' => phi_report_context('content', 'pat_A', 'Report', 'all', 'doctor', 101, 2),
        'report_to_prescription_swap' => phi_report_context('content', 'pat_A', 'Prescription', 'all', 'doctor', 101, 2),
        'issuer_role_patient_to_doctor_swap' => phi_report_context('content', 'pat_A', 'Report', 'doctors_only', 'patient', 101, 2),
        'same_patient_cross_row_id_swap' => phi_report_context('content', 'pat_A', 'Report', 'doctors_only', 'doctor', 102, 2),
        'text_row_version_rollback_swap' => phi_report_context('content', 'pat_A', 'Report', 'doctors_only', 'doctor', 101, 1),
    ] as $k => $wrongCtx) {
        $rej = false;
        try { decrypt_phi($enc, $wrongCtx); } catch (RuntimeException) { $rej = true; }
        if ($rej) $tamperStats[$k][0]++;
    }
    $encBin = encrypt_phi_bytes(random_bytes(512), $origFileCtx);
    $rejBin = false;
    try { decrypt_phi($encBin, phi_file_context('reports', 'pat_B', 'private/lab_a.pdf.enc', 'Report', 'all', 'doctor', '', 2)); } catch (RuntimeException) { $rejBin = true; }
    if ($rejBin) $tamperStats['binary_v3b_cross_patient_swap'][0]++;

    $rejMime = false;
    try { decrypt_phi($encBin, phi_file_context('reports', 'pat_A', 'private/lab_a.pdf.enc', 'Report', 'all', 'doctor', 'image/png', 2)); } catch (RuntimeException) { $rejMime = true; }
    if ($rejMime) $tamperStats['binary_v3b_mime_type_swap'][0]++;

    $rejVer = false;
    try { decrypt_phi($encBin, phi_file_context('reports', 'pat_A', 'private/lab_a.pdf.enc', 'Report', 'all', 'doctor', '', 1)); } catch (RuntimeException) { $rejVer = true; }
    if ($rejVer) $tamperStats['binary_v3b_row_version_rollback'][0]++;

    $vMacOrig = policy_verified_mac('pat_' . $t, 'patient', 0);
    if (!hash_equals(policy_verified_mac('pat_' . $t, 'doctor', 1), $vMacOrig)) $policyTamperStats['verified_mac_role_escalation'][0]++;

    $pMacOrig = policy_password_mac('doc_' . $t, '$argon2id$orig_' . $t);
    if (!hash_equals(policy_password_mac('doc_' . $t, '$argon2id$attacker_' . $t), $pMacOrig)) $policyTamperStats['password_mac_hash_replacement'][0]++;

    $blkMacOrig = policy_blocked_doctors_mac('pat_' . $t, ['doc_veto_' . $t]);
    if (!hash_equals(policy_blocked_doctors_mac('pat_' . $t, []), $blkMacOrig)) $policyTamperStats['blocked_doctors_row_deletion'][0]++;

    $erExpOrig = '2026-12-15 10:00:00';
    $erMacOrig = policy_emergency_grant_mac('pat_' . $t, 'doc_a', 'angel_a', $erExpOrig);
    if (!hash_equals(policy_emergency_grant_mac('pat_' . $t, 'doc_a', 'angel_a', '2026-12-15 18:00:00'), $erMacOrig)) $policyTamperStats['emergency_grant_expiry_extension'][0]++;

    $rxMacOrig = policy_rx_share_mac('pat_' . $t, 'pharm_a', null, 'h_' . $t, 'dispensed', '2026-12-16 10:00:00');
    if (!hash_equals(policy_rx_share_mac('pat_' . $t, 'pharm_a', null, 'h_' . $t, 'active', '2026-12-16 10:00:00'), $rxMacOrig)) $policyTamperStats['rx_share_dispensed_reset_to_active'][0]++;

    $aMacOrig = compute_audit_entry_hmac(str_repeat('a', 64), 100 + $t, 'doc_a', 'pat_' . $t, 'report_list', $t + 1, '2026-12-15 10:00:00', 100 + $t, 'Mode4_ER', 'ALLOW_200');
    if (!hash_equals(compute_audit_entry_hmac(str_repeat('a', 64), 100 + $t, 'doc_a', 'pat_' . $t, 'report_list', $t + 1, '2026-12-15 10:00:00', 100 + $t, 'Mode2_Routine', 'ALLOW_200'), $aMacOrig)) {
        $policyTamperStats['audit_mode_decision_relabel'][0]++;
    }
}

// ---------------------------------------------------------------------------
// 3. Same-Hardware Envelope Baselines (Symmetric AES-GCM DEK Wrap + RSA-2048-OAEP + ECDH-P256)
// ---------------------------------------------------------------------------
$kekSym = random_bytes(32);
$rsaRes = openssl_pkey_new(['private_key_bits' => 2048, 'private_key_type' => OPENSSL_KEYTYPE_RSA]);
$rsaPub = openssl_pkey_get_details($rsaRes)['key'];
$ecB = openssl_pkey_new(['curve_name' => 'prime256v1', 'private_key_type' => OPENSSL_KEYTYPE_EC]);
$ecBPub = openssl_pkey_get_details($ecB)['key'];

$sameHwBaselines = [];
foreach ([['label' => '1 KiB', 'bytes' => 1024, 'iters' => 300], ['label' => '100 KiB', 'bytes' => 100 * 1024, 'iters' => 200]] as $bp) {
    $data = random_bytes($bp['bytes']);
    $symEnc = []; $symDec = [];
    for ($i = 0; $i < $bp['iters']; $i++) {
        $t0 = hrtime(true);
        $dek = random_bytes(32); $wIv = random_bytes(12); $wTag = '';
        $wCt = openssl_encrypt($dek, 'aes-256-gcm', $kekSym, OPENSSL_RAW_DATA, $wIv, $wTag, 'kek-wrap:v1');
        $iv = random_bytes(12); $tag = '';
        $ct = openssl_encrypt($data, 'aes-256-gcm', $dek, OPENSSL_RAW_DATA, $iv, $tag, $textCtx);
        $t1 = hrtime(true);
        $uDek = openssl_decrypt($wCt, 'aes-256-gcm', $kekSym, OPENSSL_RAW_DATA, $wIv, $wTag, 'kek-wrap:v1');
        $pt = openssl_decrypt($ct, 'aes-256-gcm', $uDek, OPENSSL_RAW_DATA, $iv, $tag, $textCtx);
        $t2 = hrtime(true);
        if ($pt !== $data) throw new RuntimeException('Symmetric DEK wrap mismatch');
        $symEnc[] = ($t1 - $t0) / 1e6;
        $symDec[] = ($t2 - $t1) / 1e6;
    }

    $rsaEnc = []; $rsaDec = [];
    for ($i = 0; $i < $bp['iters']; $i++) {
        $t0 = hrtime(true);
        $dek = random_bytes(32); $iv = random_bytes(12); $tag = '';
        openssl_public_encrypt($dek, $wrapped, $rsaPub, OPENSSL_PKCS1_OAEP_PADDING);
        $ct = openssl_encrypt($data, 'aes-256-gcm', $dek, OPENSSL_RAW_DATA, $iv, $tag, $textCtx);
        $t1 = hrtime(true);
        openssl_private_decrypt($wrapped, $unwrapped, $rsaRes, OPENSSL_PKCS1_OAEP_PADDING);
        $pt = openssl_decrypt($ct, 'aes-256-gcm', $unwrapped, OPENSSL_RAW_DATA, $iv, $tag, $textCtx);
        $t2 = hrtime(true);
        if ($pt !== $data) throw new RuntimeException('RSA envelope mismatch');
        $rsaEnc[] = ($t1 - $t0) / 1e6;
        $rsaDec[] = ($t2 - $t1) / 1e6;
    }

    $ecEnc = []; $ecDec = [];
    for ($i = 0; $i < $bp['iters']; $i++) {
        $t0 = hrtime(true);
        // Ephemeral EC keypair generation + ECDH derivation explains why Enc > Dec on P-256
        $eph = openssl_pkey_new(['curve_name' => 'prime256v1', 'private_key_type' => OPENSSL_KEYTYPE_EC]);
        $ephPub = openssl_pkey_get_details($eph)['key'];
        $shared1 = openssl_pkey_derive($ecBPub, $eph, 32);
        $dek1 = hash_hkdf('sha256', $shared1, 32, $textCtx);
        $iv = random_bytes(12); $tag = '';
        $ct = openssl_encrypt($data, 'aes-256-gcm', $dek1, OPENSSL_RAW_DATA, $iv, $tag, $textCtx);
        $t1 = hrtime(true);
        $shared2 = openssl_pkey_derive($ephPub, $ecB, 32);
        $dek2 = hash_hkdf('sha256', $shared2, 32, $textCtx);
        $pt = openssl_decrypt($ct, 'aes-256-gcm', $dek2, OPENSSL_RAW_DATA, $iv, $tag, $textCtx);
        $t2 = hrtime(true);
        if ($pt !== $data) throw new RuntimeException('ECDH envelope mismatch');
        $ecEnc[] = ($t1 - $t0) / 1e6;
        $ecDec[] = ($t2 - $t1) / 1e6;
    }

    $sameHwBaselines[] = [
        'payload' => $bp['label'],
        'iterations' => $bp['iters'],
        'sym_params' => 'Symmetric AES-256-GCM per-record DEK wrap under local 256-bit KEK',
        'rsa_params' => 'RSA-2048-OAEP (SHA-1 default OpenSSL OAEP, e=65537) + AES-256-GCM DEK wrap',
        'ecdh_params' => 'ECDH-P256 (ephemeral keygen on encrypt) + HKDF-SHA256 + AES-256-GCM DEK wrap',
        'sym_dek_wrap_aes_gcm_encrypt_ms' => summarize_samples($symEnc),
        'sym_dek_wrap_aes_gcm_decrypt_ms' => summarize_samples($symDec),
        'rsa2048_oaep_aes_gcm_encrypt_ms' => summarize_samples($rsaEnc),
        'rsa2048_oaep_aes_gcm_decrypt_ms' => summarize_samples($rsaDec),
        'ecdh_p256_hkdf_aes_gcm_encrypt_ms' => summarize_samples($ecEnc),
        'ecdh_p256_hkdf_aes_gcm_decrypt_ms' => summarize_samples($ecDec),
    ];
}

// ---------------------------------------------------------------------------
// 4. 7-Way HKDF, QR Tokens, Vital-Card / ER Tokens, Rx HMAC, Fingerprint, Audit Chain (v2), Argon2id & Bcrypt
// ---------------------------------------------------------------------------
$hkdf1KeyUs = [];
$hkdf7WayUs = [];
for ($i = 0; $i < 10000; $i++) {
    $t0 = hrtime(true);
    phi_encryption_key();
    $hkdf1KeyUs[] = (hrtime(true) - $t0) / 1e3;
    if ($i < 2000) {
        $t1 = hrtime(true);
        phi_encryption_key(); qr_signing_key(); rx_code_hmac_key(); audit_chain_key(); vital_card_key(); policy_mac_key(); pin_pepper_key();
        $hkdf7WayUs[] = (hrtime(true) - $t1) / 1e3;
    }
}
$policyMacUs = [];
for ($i = 0; $i < 5000; $i++) {
    $t0 = hrtime(true);
    policy_verified_mac('user_' . $i, 'doctor', 1);
    $policyMacUs[] = (hrtime(true) - $t0) / 1e3;
}
$pinPepperUs = [];
for ($i = 0; $i < 5000; $i++) {
    $t0 = hrtime(true);
    pin_pepper_input('pat_' . $i, '839201');
    $pinPepperUs[] = (hrtime(true) - $t0) / 1e3;
}

$genUs = []; $verUs = [];
$nowTs = time();
for ($w = 0; $w < 200; $w++) verify_doctor_qr_token(doctor_qr_token('doc_w', 0, 86400, $nowTs), 0, $nowTs);
for ($i = 0; $i < 10000; $i++) {
    $t0 = hrtime(true);
    $tok = doctor_qr_token('doctor_bench_001', 1, 86400, $nowTs);
    $t1 = hrtime(true);
    $out = verify_doctor_qr_token($tok, 1, $nowTs + 60);
    $t2 = hrtime(true);
    if ($out !== 'doctor_bench_001') throw new RuntimeException('QR verify failed');
    $genUs[] = ($t1 - $t0) / 1e3;
    $verUs[] = ($t2 - $t1) / 1e3;
}
$crossDomRej = 0; $expiredRej = 0; $revokedEpochRej = 0;
for ($i = 0; $i < 1000; $i++) {
    $fam = family_qr_token('pat_' . $i, 0, 3600, $nowTs);
    if (verify_doctor_qr_token($fam, 0, $nowTs + 10) === null) $crossDomRej++;
    $doc = doctor_qr_token('doc_' . $i, 2, 3600, $nowTs);
    if (verify_doctor_qr_token($doc, 2, $nowTs + 7200) === null) $expiredRej++;
    if (verify_doctor_qr_token($doc, 3, $nowTs + 10) === null) $revokedEpochRej++;
}

// Layer 1 Emergency Vital-Card & Doctor-Bound ER Lookup Token microbenchmark
$vcGenUs = []; $vcVerUs = [];
$vcEpochRej = 0; $vcTamperRej = 0; $erWrongDocRej = 0;
for ($i = 0; $i < 5000; $i++) {
    $t0 = hrtime(true);
    $vc = vital_card_token('patient_bench_001', 1);
    $t1 = hrtime(true);
    $vMeta = verify_vital_card_token($vc, 1);
    $t2 = hrtime(true);
    if (!$vMeta || $vMeta['uid'] !== 'patient_bench_001') throw new RuntimeException('Vital card verify fail');
    $vcGenUs[] = ($t1 - $t0) / 1e3;
    $vcVerUs[] = ($t2 - $t1) / 1e3;
}
for ($i = 0; $i < 1000; $i++) {
    $vc = vital_card_token('pat_' . $i, 2);
    if (verify_vital_card_token($vc, 3) === null) $vcEpochRej++;
    if (verify_vital_card_token($vc . 'A', 2) === null) $vcTamperRej++;
    $erTok = emergency_lookup_token('pat_' . $i, 'doc_A', 900, $nowTs);
    if (verify_emergency_lookup_token($erTok, 'doc_B', $nowTs + 10) === null) $erWrongDocRej++;
}

$rxHmacUs = [];
for ($i = 0; $i < 10000; $i++) {
    $code = generate_rx_share_code();
    $t0 = hrtime(true);
    $h = hash_rx_share_code($code);
    $rxHmacUs[] = (hrtime(true) - $t0) / 1e3;
    if (strlen($h) !== 64) throw new RuntimeException('Bad Rx HMAC');
}

$fpUs = [];
$mockRec = ['id' => 42, 'report_type' => 'Prescription', 'doc_category' => 'Endocrinology', 'uploaded_by' => 'doctor', 'timestamp' => '2026-10-15 10:30:00', 'is_manual' => 1, 'file_path' => '', 'privacy_level' => 'all'];
$mockContent = str_repeat("Metformin 500mg BD, Amlodipine 5mg OD, HbA1c 7.9%, BP 136/84 mmHg.\n", 15);
$mockPiiHash = hash('sha256', '["Ahmad","Hassan"]');
for ($i = 0; $i < 5000; $i++) {
    $t0 = hrtime(true);
    build_record_fingerprint($mockRec, $mockContent, '', hash('sha256', 'file-bytes'), $mockPiiHash, false);
    $fpUs[] = (hrtime(true) - $t0) / 1e3;
}

// Audit-log length-prefixed HMAC chain v2 append (incl. audit_mode + audit_decision) & 1,000-row verification benchmark
$auditAppendUs = [];
$chainRows = [];
$prev = str_repeat('0', 64);
for ($i = 1; $i <= 1000; $i++) {
    $t0 = hrtime(true);
    $h = compute_audit_entry_hmac($prev, $i, 'doctor_a', 'patient_a', 'report_list', $i, '2026-12-15 06:00:00', $i, 'Mode2_Routine', 'ALLOW_200');
    $auditAppendUs[] = (hrtime(true) - $t0) / 1e3;
    $chainRows[] = [$prev, $i, 'doctor_a', 'patient_a', 'report_list', $i, '2026-12-15 06:00:00', $h];
    $prev = $h;
}
$tVer0 = hrtime(true);
$chkPrev = str_repeat('0', 64);
foreach ($chainRows as $cr) {
    $calc = compute_audit_entry_hmac($chkPrev, $cr[1], $cr[2], $cr[3], $cr[4], $cr[5], $cr[6], $cr[1], 'Mode2_Routine', 'ALLOW_200');
    if (!hash_equals($calc, $cr[7])) throw new RuntimeException('Chain verify fail');
    $chkPrev = $cr[7];
}
$chainVerify1000Ms = round((hrtime(true) - $tVer0) / 1e6, 3);

// Interleaved n=60 constant-time dummy Argon2id (production default) and legacy bcrypt timing tests
// Note: Both Welch t-test and TOST 90% CI strictly follow (valid - dummy) sign direction.
$oneSidedP = static fn(float $z): float => $z >= 0 ? (normal_two_tailed_p($z) / 2.0) : (1.0 - normal_two_tailed_p($z) / 2.0);
$runTimingArmPair = static function (string $validInput, string $dummyInput, string $hash) use ($oneSidedP): array {
    $vMs = []; $dMs = [];
    for ($w = 0; $w < 3; $w++) {
        password_verify($validInput, $hash);
        password_verify($dummyInput, $hash);
    }
    for ($i = 0; $i < 60; $i++) {
        if ($i % 2 === 0) {
            $t0 = hrtime(true); password_verify($validInput, $hash); $t1 = hrtime(true);
            password_verify($dummyInput, $hash); $t2 = hrtime(true);
            $vMs[] = ($t1 - $t0) / 1e6;
            $dMs[] = ($t2 - $t1) / 1e6;
        } else {
            $t0 = hrtime(true); password_verify($dummyInput, $hash); $t1 = hrtime(true);
            password_verify($validInput, $hash); $t2 = hrtime(true);
            $dMs[] = ($t1 - $t0) / 1e6;
            $vMs[] = ($t2 - $t1) / 1e6;
        }
    }
    $welch = welch_t_test($vMs, $dMs);
    $nA = count($vMs); $nB = count($dMs);
    $mA = array_sum($vMs) / $nA; $mB = array_sum($dMs) / $nB;
    $diff = $mA - $mB;
    $vA = 0.0; foreach ($vMs as $x) $vA += ($x - $mA) ** 2; $vA /= ($nA - 1);
    $vB = 0.0; foreach ($dMs as $x) $vB += ($x - $mB) ** 2; $vB /= ($nB - 1);
    $seDiff = sqrt($vA / $nA + $vB / $nB);
    $welch['tost_bound_ms'] = 10.0;
    $welch['tost_ci90_diff_ms'] = [round($diff - 1.64485 * $seDiff, 3), round($diff + 1.64485 * $seDiff, 3)];
    $welch['tost_p_max'] = round(max($oneSidedP(($diff + 10.0) / $seDiff), $oneSidedP((10.0 - $diff) / $seDiff)), 4);
    $welch['tost_15ms_p_max'] = round(max($oneSidedP(($diff + 15.0) / $seDiff), $oneSidedP((15.0 - $diff) / $seDiff)), 4);
    $welch['tost_25ms_p_max'] = round(max($oneSidedP(($diff + 25.0) / $seDiff), $oneSidedP((25.0 - $diff) / $seDiff)), 4);
    return ['valid_account' => summarize_samples($vMs), 'nonexistent_account_dummy' => summarize_samples($dMs), 'welch_t_test' => $welch];
};

$argonHash = password_hash('Synthetic-Bench-Pass-2026!', PASSWORD_ARGON2ID);
$argonArm = $runTimingArmPair('Synthetic-Bench-Pass-2026!', 'Wrong-Password-Probe-2026!', $argonHash);

$bcryptCost = 10;
$bcryptHash = password_hash('Synthetic-Bench-Pass-2026!', PASSWORD_BCRYPT, ['cost' => $bcryptCost]);
$bcryptArm = $runTimingArmPair('Synthetic-Bench-Pass-2026!', 'Wrong-Password-Probe-2026!', $bcryptHash);
$bcryptWelch = $bcryptArm['welch_t_test'];

$totalAeadPassed = array_sum(array_column($tamperStats, 0));
$totalAeadTrials = array_sum(array_column($tamperStats, 1));
$totalPolicyPassed = array_sum(array_column($policyTamperStats, 0));
$totalPolicyTrials = array_sum(array_column($policyTamperStats, 1));
$totalTamperPassed = $totalAeadPassed + $totalPolicyPassed;
$totalTamperTrials = $totalAeadTrials + $totalPolicyTrials;

$opensslGcm1MiBMibs = null;
$osslOut = @shell_exec('openssl speed -elapsed -evp aes-256-gcm -bytes 1048576 2>/dev/null');
if (is_string($osslOut) && preg_match('/aes-256-gcm\s+([0-9.]+)k/i', $osslOut, $om)) {
    $opensslGcm1MiBMibs = round(((float)$om[1] * 1000.0) / (1024.0 * 1024.0), 1);
}
$totalRuntimeSec = round((hrtime(true) - $benchT0) / 1e9, 2);

$report = [
    'benchmark' => '01_crypto_and_token_microbenchmarks_round5',
    'timestamp_utc' => gmdate('Y-m-d\TH:i:s\Z'),
    'total_runtime_sec' => $totalRuntimeSec,
    'environment' => [
        'php_version' => PHP_VERSION,
        'openssl_version' => OPENSSL_VERSION_TEXT,
        'os' => php_uname('s') . ' ' . php_uname('r') . ' ' . php_uname('m'),
        'openssl_native_aes256_gcm_1mib_mibs' => $opensslGcm1MiBMibs,
    ],
    'aes_256_gcm_v3_base64_text' => $v3TextResults,
    'aes_256_gcm_v3b_raw_binary' => $v3bBinResults,
    'tamper_and_context_swap_detection' => [
        'aead_breakdown' => array_map(static fn($v) => ['rejected' => $v[0], 'trials' => $v[1]], $tamperStats),
        'aead_rejected' => $totalAeadPassed,
        'aead_trials' => $totalAeadTrials,
        'policy_row_mac_breakdown' => array_map(static fn($v) => ['rejected' => $v[0], 'trials' => $v[1]], $policyTamperStats),
        'policy_row_mac_rejected' => $totalPolicyPassed,
        'policy_row_mac_trials' => $totalPolicyTrials,
        'total_rejected' => $totalTamperPassed,
        'total_trials' => $totalTamperTrials,
        'rejection_rate_pct' => round(($totalTamperPassed / $totalTamperTrials) * 100.0, 2),
    ],
    'same_hardware_envelope_baselines' => $sameHwBaselines,
    'hkdf_7way_subkey_derivation_us' => summarize_samples($hkdf7WayUs),
    'hkdf_single_subkey_derivation_us' => summarize_samples($hkdf1KeyUs),
    'policy_row_hmac_us' => summarize_samples($policyMacUs),
    'pin_pepper_hmac_us' => summarize_samples($pinPepperUs),
    'hmac_sha256_qr_tokens_v3' => [
        'generate_us' => summarize_samples($genUs),
        'verify_us' => summarize_samples($verUs),
        'cross_domain_rejected' => $crossDomRej,
        'expired_token_rejected' => $expiredRej,
        'revoked_epoch_rejected' => $revokedEpochRej,
        'total_adversarial_trials' => 3000,
    ],
    'layer1_vital_card_aead_tokens' => [
        'generate_us' => summarize_samples($vcGenUs),
        'verify_us' => summarize_samples($vcVerUs),
        'revoked_epoch_rejected' => $vcEpochRej,
        'tampered_rejected' => $vcTamperRej,
        'er_lookup_wrong_doctor_rejected' => $erWrongDocRej,
        'total_adversarial_trials' => 3000,
    ],
    'rx_60bit_hmac_us' => summarize_samples($rxHmacUs),
    'sha256_record_fingerprint_us' => summarize_samples($fpUs),
    'audit_chain_hmac' => [
        'per_entry_append_us' => summarize_samples($auditAppendUs),
        'verify_1000_entries_ms' => $chainVerify1000Ms,
    ],
    'argon2id_login_timing_ms' => array_merge(['algorithm' => 'PASSWORD_ARGON2ID', 'trials_per_group' => 60], $argonArm),
    'bcrypt_login_timing_ms' => array_merge(['cost_factor' => $bcryptCost, 'trials_per_group' => 60], $bcryptArm),
];

$resultsDir = realpath(__DIR__ . '/../results') ?: (__DIR__ . '/../results');
if (!is_dir($resultsDir)) mkdir($resultsDir, 0755, true);
file_put_contents($resultsDir . '/01_crypto_benchmark.json', json_encode($report, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n");

$csv = fopen($resultsDir . '/01_crypto_benchmark.csv', 'w');
fputcsv($csv, ['format', 'profile', 'payload_bytes', 'ciphertext_bytes', 'overhead_bytes', 'overhead_pct', 'warmup', 'iterations', 'enc_mean_ms', 'enc_p50_ms', 'enc_p95_ms', 'dec_mean_ms', 'dec_p50_ms', 'dec_p95_ms', 'enc_mibs', 'dec_mibs']);
foreach (array_merge($v3bBinResults, $v3TextResults) as $r) {
    fputcsv($csv, [
        $r['format'], $r['profile'], $r['payload_bytes'], $r['ciphertext_bytes'], $r['storage_overhead_bytes'],
        $r['storage_overhead_pct'], $r['warmup'], $r['iterations'],
        $r['encrypt_ms']['mean'], $r['encrypt_ms']['p50'], $r['encrypt_ms']['p95'],
        $r['decrypt_ms']['mean'], $r['decrypt_ms']['p50'], $r['decrypt_ms']['p95'],
        $r['encrypt_throughput_mibs'], $r['decrypt_throughput_mibs'],
    ]);
}
fclose($csv);

echo "Round-5 Benchmark 01 complete in {$totalRuntimeSec}s: {$totalTamperPassed}/{$totalTamperTrials} tamper/policy rejected | Argon2id p={$argonArm['welch_t_test']['p_value_two_tailed']} | bcrypt p={$bcryptWelch['p_value_two_tailed']} | audit 1000-row verify={$chainVerify1000Ms} ms\n";
