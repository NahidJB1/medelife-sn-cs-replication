<?php
header('Content-Type: application/json');
require_once __DIR__ . '/db_connect.php';
require_once __DIR__ . '/clinic_guard.php';
$actor = require_user();
require_role($actor, ['admin']);
if ($_SERVER['REQUEST_METHOD'] !== 'GET') require_post();

ensure_clinic_tables();
$filter = enum_input($_GET['status'] ?? 'pending', ['pending', 'approved', 'rejected', 'all']);

try {
    if ($filter === 'pending') {
        $userQueue = rows(
            "SELECT u.uid, u.name, u.email, u.role, u.reg_num, u.specialist, u.verification_status,
                    COUNT(v.id) AS doc_count, MIN(v.submitted_at) AS submitted_at
             FROM users u
             JOIN verification_documents v ON u.uid = v.uid
             WHERE u.is_verified = 0 AND v.status = 'pending'
             GROUP BY u.uid, u.name, u.email, u.role, u.reg_num, u.specialist, u.verification_status
             ORDER BY submitted_at ASC"
        );
        $clinicQueue = rows(
            "SELECT c.uid, c.name, c.email, 'clinic' AS role, c.license_no AS reg_num, c.location AS specialist, c.verification_status,
                    COUNT(v.id) AS doc_count, MIN(v.submitted_at) AS submitted_at
             FROM clinics c
             JOIN verification_documents v ON c.uid = v.uid AND v.role = 'clinic'
             WHERE c.is_verified = 0 AND v.status = 'pending'
             GROUP BY c.uid, c.name, c.email, c.license_no, c.location, c.verification_status
             ORDER BY submitted_at ASC"
        );
        $queue = array_merge($userQueue, $clinicQueue);
    } elseif ($filter === 'all') {
        $userQueue = rows(
            "SELECT u.uid, u.name, u.email, u.role, u.reg_num, u.specialist, u.verification_status, u.rejection_reason,
                    COUNT(v.id) AS doc_count, MAX(v.submitted_at) AS submitted_at
             FROM users u
             JOIN verification_documents v ON u.uid = v.uid
             GROUP BY u.uid, u.name, u.email, u.role, u.reg_num, u.specialist, u.verification_status, u.rejection_reason
             ORDER BY submitted_at DESC
             LIMIT 200"
        );
        $clinicQueue = rows(
            "SELECT c.uid, c.name, c.email, 'clinic' AS role, c.license_no AS reg_num, c.location AS specialist, c.verification_status, c.rejection_reason,
                    COUNT(v.id) AS doc_count, MAX(v.submitted_at) AS submitted_at
             FROM clinics c
             JOIN verification_documents v ON c.uid = v.uid AND v.role = 'clinic'
             GROUP BY c.uid, c.name, c.email, c.license_no, c.location, c.verification_status, c.rejection_reason
             ORDER BY submitted_at DESC
             LIMIT 100"
        );
        $queue = array_merge($userQueue, $clinicQueue);
    } else {
        $userQueue = rows(
            "SELECT u.uid, u.name, u.email, u.role, u.reg_num, u.specialist, u.verification_status, u.rejection_reason,
                    COUNT(v.id) AS doc_count, MAX(v.submitted_at) AS submitted_at
             FROM users u
             JOIN verification_documents v ON u.uid = v.uid
             WHERE v.status = ?
             GROUP BY u.uid, u.name, u.email, u.role, u.reg_num, u.specialist, u.verification_status, u.rejection_reason
             ORDER BY submitted_at DESC
             LIMIT 200",
            [$filter]
        );
        $clinicQueue = rows(
            "SELECT c.uid, c.name, c.email, 'clinic' AS role, c.license_no AS reg_num, c.location AS specialist, c.verification_status, c.rejection_reason,
                    COUNT(v.id) AS doc_count, MAX(v.submitted_at) AS submitted_at
             FROM clinics c
             JOIN verification_documents v ON c.uid = v.uid AND v.role = 'clinic'
             WHERE v.status = ?
             GROUP BY c.uid, c.name, c.email, c.license_no, c.location, c.verification_status, c.rejection_reason
             ORDER BY submitted_at DESC
             LIMIT 100",
            [$filter]
        );
        $queue = array_merge($userQueue, $clinicQueue);
    }

    echo json_encode(['status' => 'success', 'data' => $queue]);
} catch (Exception $e) {
    error_log('get_verification_queue error: ' . $e->getMessage());
    http_response_code(500);
    echo json_encode(['status' => 'error', 'message' => 'Failed to load verification queue.']);
}
