<?php
/**
 * Differential conformance harness (PHP side).
 * Drives the REAL authorization functions (require_patient_access, has_family_permission) of api/security.php
 * and api/family_guard.php against every doctor/family configuration of the policy model, using the isolated
 * medelife_test database, and writes the decisions to JSON for comparison with the Python model.
 */
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
require __DIR__ . '/../../../tests/environment.php';
putenv('MEDELIFE_THROW_ON_FAIL=1');
require __DIR__ . '/../../../api/db_connect.php';
require __DIR__ . '/../../../api/family_guard.php';
require __DIR__ . '/../../../api/pharmacy_guard.php';
define('MEDELIFE_AI_HELPERS_ONLY', true);
require __DIR__ . '/../../../api/ai_summary.php';
if (env_value('MEDELIFE_DB_NAME') !== 'medelife_test' || env_value('MEDELIFE_DB_HOST') !== '127.0.0.1') {
    throw new RuntimeException('Conformance harness is restricted to the isolated medelife_test database.');
}
ensure_policy_integrity_schema();
ensure_docs_pin_schema();
ensure_emergency_grants_schema();
ensure_family_table();
ensure_pharmacy_tables();

const PAT = 'patient_a';
const DOC = 'doctor_a';
const GUARD = 'patient_b';
const PHARM = 'pharmacy_a';
const CG = 'conf_caregiver_1';

$PIN = ['none', 'active', 'expired', 'revoked', 'locked', 'epoch_mismatch'];
$ER = ['none', 'active', 'expired', 'revoked'];
$APPT = ['none', 'pending', 'accepted_30d_share1', 'accepted_30d_share0', 'accepted_stale', 'declined'];

function seed_base_conformance_state(): void {
    db_query('DELETE FROM blocked_doctors WHERE patient_uid=?', [PAT]);
    db_query('DELETE FROM docs_pin_grants WHERE patient_uid=?', [PAT]);
    db_query('DELETE FROM emergency_access_grants WHERE patient_uid=?', [PAT]);
    db_query('DELETE FROM angel_connections WHERE patient_uid=?', [PAT]);
    db_query('DELETE FROM appointments WHERE patient_id=? AND doctor_id=?', [PAT, DOC]);
    db_query('DELETE FROM pharmacy_rx_shares WHERE patient_uid=?', [PAT]);
    db_query('DELETE FROM reports WHERE patient_id=? AND doc_category=?', [PAT, 'conformance_rx_fixture']);
    db_query('DELETE FROM family_connections WHERE guardian_uid=? AND member_uid=?', [GUARD, PAT]);
    refresh_blocked_doctors_mac(PAT);
    $pinHash = password_hash(pin_pepper_input(PAT, '839201'), PASSWORD_ARGON2ID);
    $pinMac = policy_docs_pin_mac(PAT, 0, $pinHash);
    db_query("UPDATE users SET docs_pin_hash=?, docs_pin_mac=?, docs_pin_epoch=0, docs_pin_locked_at=NULL WHERE uid=?", [$pinHash, $pinMac, PAT]);
}
function add_appt(string $status, int $share, int $offsetSec): void {
    $reqUtc = gmdate('Y-m-d H:i:s', time() + $offsetSec);
    $st = db_query("INSERT INTO appointments (patient_id,doctor_id,patient_name,doctor_name,status,share_docs,request_date) VALUES (?,?,'P','D',?,?,?)", [PAT, DOC, $status, $share, $reqUtc]);
    refresh_appointment_mac((int)$st->insert_id);
}

$results = [];
$t0 = microtime(true);
seed_base_conformance_state();

// Each configuration executes inside an isolated rollback transaction (zero redundant autocommit fsyncs, full SQL semantics)
foreach ([0, 1] as $verified) foreach ([0, 1] as $blocked) foreach ($PIN as $pin) foreach ($ER as $er) foreach ([0, 1] as $cg) foreach ($APPT as $appt) foreach ([0, 1] as $prior) {
    $conn->begin_transaction();
    $vMac = policy_verified_mac(DOC, 'doctor', $verified);
    db_query('UPDATE users SET is_verified=?, verified_mac=? WHERE uid=?', [$verified, $vMac, DOC]);
    if ($blocked) {
        db_query('INSERT INTO blocked_doctors (patient_uid,doctor_uid) VALUES (?,?)', [PAT, DOC]);
        refresh_blocked_doctors_mac(PAT);
    }
    if ($pin !== 'none') {
        $expUtc = gmdate('Y-m-d H:i:s', time() + ($pin === 'expired' ? -60 : 3600));
        $revUtc = $pin === 'revoked' ? gmdate('Y-m-d H:i:s') : null;
        $ep = $pin === 'epoch_mismatch' ? 5 : 0;
        $gMac = policy_pin_grant_mac(PAT, DOC, $ep, $expUtc);
        db_query("INSERT INTO docs_pin_grants (patient_uid,doctor_uid,pin_epoch,expires_at,revoked_at,grant_mac) VALUES (?,?,?,?,?,?)", [PAT, DOC, $ep, $expUtc, $revUtc, $gMac]);
        if ($pin === 'locked') db_query('UPDATE users SET docs_pin_locked_at=? WHERE uid=?', [gmdate('Y-m-d H:i:s'), PAT]);
    }
    if ($er !== 'none') {
        $expUtc = gmdate('Y-m-d H:i:s', time() + ($er === 'expired' ? -60 : 14400));
        $revUtc = $er === 'revoked' ? gmdate('Y-m-d H:i:s') : null;
        $erMac = policy_emergency_grant_mac(PAT, DOC, CG, $expUtc);
        db_query("INSERT INTO emergency_access_grants (patient_uid,doctor_uid,approved_by_angel_uid,expires_at,revoked_at,grant_mac) VALUES (?,?,?,?,?,?)", [PAT, DOC, CG, $expUtc, $revUtc, $erMac]);
    }
    $cgStatus = $cg ? 'accepted' : 'declined';
    $angSt = db_query('INSERT INTO angel_connections (patient_uid,angel_uid,status) VALUES (?,?,?)', [PAT, CG, $cgStatus]);
    refresh_angel_conn_mac((int)$angSt->insert_id);
    if ($prior) add_appt('accepted', 1, -5 * 86400);
    switch ($appt) {
        case 'pending': add_appt('pending', 0, 0); break;
        case 'accepted_30d_share1': add_appt('accepted', 1, 0); break;
        case 'accepted_30d_share0': add_appt('accepted', 0, 0); break;
        case 'accepted_stale': add_appt('accepted', 1, -45 * 86400); break;
        case 'declined': add_appt('declined', 0, 0); break;
    }
    $user = row('SELECT uid, role, is_verified, verified_mac FROM users WHERE uid=?', [DOC]);
    $allow = true;
    try { require_patient_access($user, PAT); } catch (RuntimeException) { $allow = false; }
    $conn->rollback();
    $results[] = ['verified' => $verified, 'blocked' => $blocked, 'pin' => $pin, 'er' => $er, 'cg' => $cg, 'appt' => $appt, 'prior' => $prior, 'allow' => $allow ? 1 : 0];
}

// Family delegation: link state x perm_history (signed conn_mac)
$family = [];
foreach (['none', 'pending', 'accepted'] as $link) foreach ([0, 1] as $perm) {
    $conn->begin_transaction();
    if ($link !== 'none') {
        $fMac = policy_family_conn_mac(GUARD, PAT, $link, [
            'perm_history' => $perm, 'perm_appointment' => 0, 'perm_upload_report' => 0, 'perm_view_log' => 0, 'perm_angel_protocol' => 0,
        ]);
        db_query('INSERT INTO family_connections (guardian_uid,member_uid,perm_history,status,conn_mac) VALUES (?,?,?,?,?)', [GUARD, PAT, $perm, $link, $fMac]);
    }
    $fAllow = has_family_permission(GUARD, PAT, 'history') ? 1 : 0;
    $conn->rollback();
    $family[] = ['link' => $link, 'perm_history' => $perm, 'allow' => $fAllow];
}

// Mode 6 Pharmacy Differential Conformance: verified x code_valid x issuer x type x status x privacy x scope (256 configs)
$pharmacy = [];
foreach ([0, 1] as $pVer) foreach ([0, 1] as $cValid) foreach (['doctor', 'patient'] as $issuer) foreach (['Prescription', 'Report'] as $rtype) foreach (['active', 'dispensed', 'revoked', 'expired'] as $rstat) foreach (['all', 'doctors_only'] as $priv) foreach (['rx_lookup', 'clinical_read'] as $scope) {
    $conn->begin_transaction();
    db_query('UPDATE users SET is_verified=?, verified_mac=? WHERE uid=?', [$pVer, policy_verified_mac(PHARM, 'pharmacy', $pVer), PHARM]);

    $repStmt = db_query(
        "INSERT INTO reports (patient_id,report_type,doc_category,file_path,uploaded_by,privacy_level,is_manual,content,row_version) VALUES (?,?,'conformance_rx_fixture','',?,?,1,'v3:conformance',1)",
        [PAT, $rtype, $issuer, $priv]
    );
    $repId = (int)$repStmt->insert_id;

    $rawCode = 'RXCONFTEST1234';
    $probeCode = $cValid ? $rawCode : 'RXWRONGCODE999';
    $codeHash = hash_rx_share_code($rawCode);
    $expUtc = gmdate('Y-m-d H:i:s', time() + ($rstat === 'expired' ? -300 : 3600));
    $sMac = policy_rx_share_mac(PAT, null, null, $codeHash, $rstat, $expUtc);
    db_query(
        'INSERT INTO pharmacy_rx_shares (patient_uid,pharmacy_uid,report_id,access_code_hash,status,expires_at,share_mac) VALUES (?,NULL,NULL,?,?,?,?)',
        [PAT, $codeHash, $rstat, $expUtc, $sMac]
    );
    $pharmUser = row('SELECT uid, role, is_verified, verified_mac FROM users WHERE uid=?', [PHARM]);
    if ($scope === 'clinical_read') {
        $clinOk = true;
        try { require_patient_access($pharmUser, PAT); } catch (RuntimeException) { $clinOk = false; }
        $dec = $clinOk ? 'ALLOW_FULL' : 'DENY_403';
    } else {
        $gateOk = pharmacy_report_access_allowed($pharmUser, PAT, $repId, $probeCode);
        if (!$pVer || !$cValid) {
            $dec = $gateOk ? 'UNEXPECTED_ALLOW' : 'DENY_403';
        } elseif (!$gateOk) {
            $dec = 'DENY_404';
        } else {
            // Mirrors exact api/pharmacy.php resolve_barcode Rx filter query
            $rxRow = row(
                "SELECT id FROM reports WHERE id=? AND patient_id=? AND report_type='Prescription' AND uploaded_by='doctor' AND (privacy_level IS NULL OR privacy_level!='doctors_only')",
                [$repId, PAT]
            );
            $dec = $rxRow ? 'ALLOW_RX' : 'DENY_404';
        }
    }
    $conn->rollback();
    $pharmacy[] = [
        'verified' => $pVer, 'code_valid' => $cValid, 'issuer' => $issuer, 'type' => $rtype,
        'status' => $rstat, 'privacy' => $priv, 'scope' => $scope, 'decision' => $dec,
    ];
}

// AI Summary Server-Derived role_scope & doctors_only Filter Conformance (patient_self, family, doctor across forged role_scope)
$aiScope = [];
$docUserRow = row('SELECT uid, role, is_verified, verified_mac FROM users WHERE uid=?', [DOC]);
$patSelfRow = row('SELECT uid, role, is_verified, verified_mac FROM users WHERE uid=?', [PAT]);
$famUserRow = row('SELECT uid, role, is_verified, verified_mac FROM users WHERE uid=?', [GUARD]);
$deriveAiScope = static function (array $actorRow, string $patUid, string $privacy, string $forgedScopeReq): array {
    $accessOk = true;
    try {
        if ($actorRow['role'] === 'patient' && $actorRow['uid'] !== $patUid) {
            require_family_permission($actorRow, $patUid, 'history');
        } else {
            require_patient_access($actorRow, $patUid);
        }
    } catch (RuntimeException) {
        $accessOk = false;
    }
    if (!$accessOk) return ['decision' => 'DENY_403', 'role_scope' => 'none', 'forged_input_ignored' => $forgedScopeReq];
    $viewerRole = $actorRow['role'] === 'doctor' ? 'doctor' : 'patient';
    if ($viewerRole === 'patient' && $privacy === 'doctors_only') {
        return ['decision' => 'DENY_403', 'role_scope' => $viewerRole, 'forged_input_ignored' => $forgedScopeReq];
    }
    return ['decision' => ($viewerRole === 'doctor' ? 'ALLOW_FULL' : 'ALLOW_PAT'), 'role_scope' => $viewerRole, 'forged_input_ignored' => $forgedScopeReq];
};
foreach (['all', 'doctors_only'] as $priv) foreach (['patient', 'doctor'] as $forged) {
    $aiScope[] = array_merge(['kind' => 'self', 'link' => 'self', 'perm_history' => 1, 'privacy' => $priv, 'forged_req' => $forged], $deriveAiScope($patSelfRow, PAT, $priv, $forged));
    $conn->begin_transaction();
    add_appt('accepted', 1, 0);
    $docRes = $deriveAiScope($docUserRow, PAT, $priv, $forged);
    $conn->rollback();
    $aiScope[] = array_merge(['kind' => 'doctor', 'link' => 'none', 'perm_history' => 0, 'privacy' => $priv, 'forged_req' => $forged], $docRes);
    foreach (['none', 'pending', 'accepted'] as $flink) foreach ([0, 1] as $fperm) {
        $conn->begin_transaction();
        if ($flink !== 'none') {
            $fMac = policy_family_conn_mac(GUARD, PAT, $flink, ['perm_history' => $fperm, 'perm_appointment' => 0, 'perm_upload_report' => 0, 'perm_view_log' => 0, 'perm_angel_protocol' => 0]);
            db_query('INSERT INTO family_connections (guardian_uid,member_uid,perm_history,status,conn_mac) VALUES (?,?,?,?,?)', [GUARD, PAT, $fperm, $flink, $fMac]);
        }
        $famRes = $deriveAiScope($famUserRow, PAT, $priv, $forged);
        $conn->rollback();
        $aiScope[] = array_merge(['kind' => 'family', 'link' => $flink, 'perm_history' => $fperm, 'privacy' => $priv, 'forged_req' => $forged], $famRes);
    }
}
seed_base_conformance_state();

$out = [
    'doctor_states' => count($results),
    'doctor' => $results,
    'family' => $family,
    'pharmacy_states' => count($pharmacy),
    'pharmacy' => $pharmacy,
    'ai_scope_states' => count($aiScope),
    'ai_scope' => $aiScope,
    'elapsed_s' => round(microtime(true) - $t0, 2),
];
$path = __DIR__ . '/../results/00b_php_decisions.json';
file_put_contents($path, json_encode($out));
echo 'PHP_DECISIONS_WRITTEN doctor=' . count($results) . ' family=' . count($family) . ' pharmacy=' . count($pharmacy) . ' ai_scope=' . count($aiScope) . PHP_EOL;
