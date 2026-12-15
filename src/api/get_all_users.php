<?php
require_once __DIR__ . '/db_connect.php';
$actor = require_user();
require_role($actor, ['admin']);
if ($_SERVER['REQUEST_METHOD'] !== 'GET') require_post();
header('Content-Type: application/json');

try {
    $sql = "SELECT uid, name, email, role,
            IFNULL(is_verified, 0) AS is_verified,
            verification_status, account_status, status_reason,
            penalty_expiration, restricted_features, reg_num, specialist,
            IFNULL(community_enabled, 0) AS community_enabled,
            created_at
            FROM users
            ORDER BY created_at DESC";
    $result = $conn->query($sql);
    if ($result) {
        respond(['status' => 'success', 'data' => $result->fetch_all(MYSQLI_ASSOC)]);
    }
    fail(500, 'Failed to retrieve user directory.');
} catch (Exception $e) {
    fail(500, 'A server error occurred.');
}
