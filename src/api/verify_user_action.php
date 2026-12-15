<?php
require_once __DIR__ . '/db_connect.php';
require_once __DIR__ . '/clinic_guard.php';
$actor = require_user();
require_role($actor, ['admin']);
require_post();

ensure_clinic_tables();
$uid = text_input($_POST['uid'] ?? '', 100, true);
$action = enum_input($_POST['action'] ?? '', ['approve', 'reject', 'revoke']);

if (str_starts_with($uid, 'clinic_')) {
    $clinicTarget = row('SELECT id, created_by_uid, is_verified FROM clinics WHERE uid = ?', [$uid]);
    if (!$clinicTarget) fail(422, 'Invalid clinic verification target.');
    $creatorUser = row('SELECT id FROM users WHERE uid = ?', [$clinicTarget['created_by_uid']]);
    $auditUserId = (int)($creatorUser['id'] ?? $actor['id']);

    if ($action === 'revoke') {
        if (empty($clinicTarget['is_verified'])) fail(409, 'This clinic is not currently verified.');
        $reason = text_input($_POST['reason'] ?? '', 500) ?: 'Clinic verification revoked by administrator review.';
        $conn->begin_transaction();
        db_query("UPDATE clinics SET is_verified = 0, verification_status = 'rejected', rejection_reason = ? WHERE uid = ?", [$reason, $uid]);
        db_query("UPDATE verification_documents SET status = 'rejected', rejection_reason = ? WHERE uid = ? AND role = 'clinic' AND status = 'approved'", [$reason, $uid]);
        db_query(
            'INSERT INTO admin_audit_logs (admin_id, action_type, target_user_id, action_details, ip_address) VALUES (?, ?, ?, ?, ?)',
            [(int)$actor['id'], 'clinic_verification_revoke', $auditUserId, json_encode(['clinic_uid' => $uid, 'reason' => $reason]), $_SERVER['REMOTE_ADDR'] ?? '']
        );
        $conn->commit();
        respond(['status' => 'success']);
    }

    $docs = rows("SELECT DISTINCT document_type FROM verification_documents WHERE uid = ? AND role = 'clinic' AND status = 'pending'", [$uid]);
    if (!$docs) fail(409, 'No pending clinic documents to review.');
    $types = array_column($docs, 'document_type');
    if ($action === 'approve' && array_diff(['doc_clinic_license', 'doc_clinic_premises'], $types)) {
        fail(422, 'Both clinic registration documents must be submitted before approval.');
    }
    $reason = $action === 'reject'
        ? (text_input($_POST['reason'] ?? '', 500) ?: 'Please review your clinic registration documents and ensure they are valid.')
        : null;
    $conn->begin_transaction();
    if ($action === 'approve') {
        db_query("UPDATE clinics SET is_verified = 1, verification_status = 'approved', rejection_reason = NULL WHERE uid = ?", [$uid]);
    } else {
        db_query("UPDATE clinics SET verification_status = 'rejected', rejection_reason = ? WHERE uid = ?", [$reason, $uid]);
    }
    db_query(
        "UPDATE verification_documents SET status = ?, rejection_reason = ? WHERE uid = ? AND role = 'clinic' AND status = 'pending'",
        [$action === 'approve' ? 'approved' : 'rejected', $reason, $uid]
    );
    db_query(
        'INSERT INTO admin_audit_logs (admin_id, action_type, target_user_id, action_details, ip_address) VALUES (?, ?, ?, ?, ?)',
        [(int)$actor['id'], 'clinic_verification_' . $action, $auditUserId, json_encode(['clinic_uid' => $uid, 'documents' => $types, 'reason' => $reason]), $_SERVER['REMOTE_ADDR'] ?? '']
    );
    $conn->commit();
    respond(['status' => 'success']);
}

$target = row('SELECT id, role, is_verified FROM users WHERE uid = ?', [$uid]);
if (!$target || $target['role'] === 'admin') fail(422, 'Invalid verification target.');

ensure_policy_integrity_schema();
require_once __DIR__ . '/crypto.php';
$verMac = policy_verified_mac($uid, (string)$target['role'], 0);
if ($action === 'revoke') {
    if (empty($target['is_verified'])) fail(409, 'This account is not currently verified.');
    $reason = text_input($_POST['reason'] ?? '', 500) ?: 'Verification revoked by administrator review.';
    $conn->begin_transaction();
    db_query("UPDATE users SET is_verified = 0, verified_mac = ?, verification_status = 'rejected', rejection_reason = ? WHERE uid = ?", [$verMac, $reason, $uid]);
    db_query("UPDATE verification_documents SET status = 'rejected', rejection_reason = ? WHERE uid = ? AND status = 'approved'", [$reason, $uid]);
    db_query(
        'INSERT INTO admin_audit_logs (admin_id, action_type, target_user_id, action_details, ip_address) VALUES (?, ?, ?, ?, ?)',
        [(int)$actor['id'], 'verification_revoke', (int)$target['id'], json_encode(['reason' => $reason]), $_SERVER['REMOTE_ADDR'] ?? '']
    );
    $conn->commit();
    respond(['status' => 'success']);
}

$docs = rows("SELECT DISTINCT document_type FROM verification_documents WHERE uid = ? AND role = ? AND status = 'pending'", [$uid, $target['role']]);
if (!$docs) fail(409, 'No pending documents to review.');
$types = array_column($docs, 'document_type');
$required = $target['role'] === 'doctor'
    ? ['doc_id', 'doc_degree', 'doc_council', 'doc_apc']
    : ($target['role'] === 'pharmacy' ? ['doc_id', 'doc_license'] : ['doc_id']);
if ($action === 'approve' && array_diff($required, $types)) {
    fail(422, 'All required documents must be submitted before approval.');
}

$reason = $action === 'reject'
    ? (text_input($_POST['reason'] ?? '', 500) ?: 'Please review your documents and ensure they are clear and valid.')
    : null;
$conn->begin_transaction();
if ($action === 'approve') {
    $appMac = policy_verified_mac($uid, (string)$target['role'], 1);
    db_query("UPDATE users SET is_verified = 1, verified_mac = ?, verification_status = 'approved', rejection_reason = NULL WHERE uid = ?", [$appMac, $uid]);
} else {
    db_query("UPDATE users SET verification_status = 'rejected', rejection_reason = ? WHERE uid = ?", [$reason, $uid]);
}
db_query(
    "UPDATE verification_documents SET status = ?, rejection_reason = ? WHERE uid = ? AND status = 'pending'",
    [$action === 'approve' ? 'approved' : 'rejected', $reason, $uid]
);
db_query(
    'INSERT INTO admin_audit_logs (admin_id, action_type, target_user_id, action_details, ip_address) VALUES (?, ?, ?, ?, ?)',
    [(int)$actor['id'], 'verification_' . $action, (int)$target['id'], json_encode(['documents' => $types, 'reason' => $reason]), $_SERVER['REMOTE_ADDR'] ?? '']
);
$conn->commit();
respond(['status' => 'success']);
