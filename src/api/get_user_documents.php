<?php
header('Content-Type: application/json');
require_once __DIR__ . '/db_connect.php';
require_once __DIR__ . '/clinic_guard.php';
$actor = require_user();
require_role($actor, ['admin']);
if ($_SERVER['REQUEST_METHOD'] !== 'GET') require_post();

ensure_clinic_tables();
$uid = text_input($_GET['uid'] ?? '', 100, false);
if ($uid === '') {
    echo json_encode(['status' => 'error', 'message' => 'UID required']);
    exit;
}

$includeAll = !empty($_GET['all']);

try {
    $userMeta = row(
        'SELECT uid, name, email, role, is_verified, verification_status, rejection_reason,
                reg_num, specialist, degrees, institute, address, phone, time
         FROM users WHERE uid = ?',
        [$uid]
    );
    if (!$userMeta && str_starts_with($uid, 'clinic_')) {
        $clinicRow = row(
            "SELECT uid, name, email, 'clinic' AS role, is_verified, verification_status, rejection_reason,
                    license_no AS reg_num, location AS specialist, location, website, no_website, '' AS degrees, '' AS institute, address, phone, operating_hours AS time
             FROM clinics WHERE uid = ?",
            [$uid]
        );
        if ($clinicRow) $userMeta = $clinicRow;
    }
    if (!$userMeta) fail(404, 'User not found.');

    $sql = $includeAll
        ? 'SELECT id, document_type, file_path, status, rejection_reason, submitted_at FROM verification_documents WHERE uid = ? ORDER BY id DESC'
        : "SELECT id, document_type, file_path, status, rejection_reason, submitted_at FROM verification_documents WHERE uid = ? AND status = 'pending' ORDER BY id DESC";
    $docs = rows($sql, [$uid]);
    if ($includeAll && !$docs) {
        $docs = rows('SELECT id, document_type, file_path, status, rejection_reason, submitted_at FROM verification_documents WHERE uid = ? ORDER BY id DESC', [$uid]);
    }
    foreach ($docs as &$doc) {
        $doc['file_path'] = '../api/file.php?path=' . rawurlencode(preg_replace('~^\.\./~', '', (string)$doc['file_path']));
    }
    echo json_encode(['status' => 'success', 'data' => $docs, 'user' => $userMeta]);
} catch (Exception $e) {
    http_response_code(500);
    echo json_encode(['status' => 'error', 'message' => 'Database error.']);
}
