<?php
header('Content-Type: application/json');
require_once '../api/db_connect.php';
$actor = require_user();
require_role($actor, ['admin']);
if ($_SERVER['REQUEST_METHOD'] !== 'GET') require_post();

if (!isset($conn) || $conn->connect_error) {
    http_response_code(500);
    echo json_encode(['status' => 'error', 'message' => 'Database connection failed.']);
    exit();
}

try {
    $query = "SELECT u.uid, u.name, u.email, u.is_verified, u.verification_status, u.rejection_reason,
                     u.account_status, u.status_reason, u.penalty_expiration,
                     u.specialist, u.degrees, u.institute, u.reg_num, u.phone, u.address, u.time, u.created_at,
                     COALESCE(ap.total_appts, 0) AS total_appointments,
                     COALESCE(ap.pending_appts, 0) AS pending_appointments
              FROM users u
              LEFT JOIN (
                  SELECT doctor_id,
                         COUNT(*) AS total_appts,
                         SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending_appts
                  FROM appointments
                  GROUP BY doctor_id
              ) ap ON ap.doctor_id = u.uid
              WHERE u.role = 'doctor'
              ORDER BY u.created_at DESC";
    $result = $conn->query($query);
    if (!$result) throw new Exception('Query failed.');

    echo json_encode(['status' => 'success', 'data' => $result->fetch_all(MYSQLI_ASSOC)]);
} catch (Exception $e) {
    http_response_code(500);
    echo json_encode(['status' => 'error', 'message' => 'Database query error.']);
}
