<?php
header('Content-Type: application/json');
require_once '../api/db_connect.php';
require_once '../api/pharmacy_guard.php';
$actor = require_user();
require_role($actor, ['admin']);
if ($_SERVER['REQUEST_METHOD'] !== 'GET') require_post();

ensure_pharmacy_tables();
ensure_pharmacy_location_columns();

try {
    $query = "SELECT u.uid, u.name, u.email, u.is_verified, u.verification_status, u.rejection_reason,
                     u.account_status, u.status_reason, u.penalty_expiration,
                     u.reg_num, u.phone, u.address, u.time, u.latitude, u.longitude, u.created_at,
                     pp.established_year, pp.website, pp.location, pp.services, pp.about, pp.social_links,
                     COALESCE(rx.active_shares, 0) AS active_rx_shares
              FROM users u
              LEFT JOIN pharmacy_profiles pp ON pp.user_uid = u.uid
              LEFT JOIN (
                  SELECT pharmacy_uid, COUNT(*) AS active_shares
                  FROM pharmacy_rx_shares
                  WHERE status = 'active' AND (expires_at IS NULL OR expires_at > NOW()) AND pharmacy_uid IS NOT NULL
                  GROUP BY pharmacy_uid
              ) rx ON rx.pharmacy_uid = u.uid
              WHERE u.role = 'pharmacy'
              ORDER BY u.created_at DESC";
    $result = $conn->query($query);
    if (!$result) throw new Exception('Query failed.');
    $list = [];
    while ($r = $result->fetch_assoc()) {
        $list[] = merge_pharmacy_profile_fields($r, $r);
    }
    echo json_encode(['status' => 'success', 'data' => $list]);
} catch (Exception $e) {
    http_response_code(500);
    echo json_encode(['status' => 'error', 'message' => 'Database query error.']);
}
