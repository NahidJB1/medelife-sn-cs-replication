<?php
header('Content-Type: application/json');

require_once '../api/db_connect.php';
require_once '../api/family_guard.php';
require_once '../api/pharmacy_guard.php';
require_once '../api/clinic_guard.php';

$actor = require_user();
require_role($actor, ['admin']);
if ($_SERVER['REQUEST_METHOD'] !== 'GET') require_post();

ensure_family_table();
ensure_pharmacy_tables();
ensure_clinic_tables();

if (!isset($conn) || $conn->connect_error) {
    http_response_code(500);
    echo json_encode(['status' => 'error', 'message' => 'Database connection failed.']);
    exit();
}

try {
    $response = [
        'status' => 'success',
        'data' => [],
    ];

    $resultAppt = $conn->query("
        SELECT
            COUNT(id) AS total_booked,
            SUM(CASE WHEN status = 'accepted' THEN 1 ELSE 0 END) AS total_accepted,
            SUM(CASE WHEN status = 'declined' THEN 1 ELSE 0 END) AS total_declined,
            SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS total_pending
        FROM appointments
        WHERE DATE(request_date) = CURDATE()
    ");
    $response['data']['appointments_today'] = $resultAppt->fetch_assoc();

    $resultDocs = $conn->query("
        SELECT doc_category, COUNT(id) AS total_uploads
        FROM reports
        GROUP BY doc_category
        ORDER BY total_uploads DESC
    ");
    $response['data']['documents'] = $resultDocs->fetch_all(MYSQLI_ASSOC);

    $resultEmerg = $conn->query("
        SELECT status, COUNT(id) AS total_requests
        FROM emergency_requests
        GROUP BY status
    ");
    $response['data']['emergencies'] = $resultEmerg->fetch_all(MYSQLI_ASSOC);

    $resultUsers = $conn->query("SELECT role, COUNT(id) AS total_users FROM users GROUP BY role");
    $response['data']['user_growth'] = $resultUsers->fetch_all(MYSQLI_ASSOC);

    $resultSocial = $conn->query("
        SELECT
            (SELECT COUNT(id) FROM posts) AS total_posts,
            (SELECT COUNT(id) FROM comments) AS total_comments,
            (SELECT COUNT(id) FROM likes) AS total_likes
    ");
    $response['data']['social_engagement'] = $resultSocial->fetch_assoc();

    $resultSecurity = $conn->query("
        SELECT
            (SELECT COUNT(id) FROM reports WHERE blockchain_hash IS NOT NULL AND blockchain_hash != '') AS secured_documents,
            (SELECT COUNT(id) FROM blocked_doctors) AS total_blocks_issued
    ");
    $response['data']['security_metrics'] = $resultSecurity->fetch_assoc();

    $ext = $conn->query("
        SELECT
            (SELECT COUNT(id) FROM appointments) AS total_appointments,
            (SELECT COUNT(id) FROM appointments WHERE preferred_time LIKE 'QR Walk-in%') AS total_qr_walkins,
            ((SELECT COUNT(DISTINCT u.uid) FROM users u JOIN verification_documents v ON v.uid = u.uid WHERE u.is_verified = 0 AND v.status = 'pending')
             + (SELECT COUNT(DISTINCT c.uid) FROM clinics c JOIN verification_documents v ON v.uid = c.uid AND v.role = 'clinic' WHERE c.is_verified = 0 AND v.status = 'pending')) AS pending_verifications,
            (SELECT COUNT(id) FROM clinics WHERE is_verified = 1) AS verified_clinics,
            (SELECT COUNT(id) FROM community_reports WHERE status = 'pending') AS pending_community_reports,
            (SELECT COUNT(id) FROM posts WHERE moderation_status = 'removed') AS removed_posts,
            (SELECT COUNT(id) FROM family_connections WHERE status = 'accepted') AS active_family_links,
            (SELECT COUNT(id) FROM family_connections WHERE status = 'pending') AS pending_family_links,
            (SELECT COUNT(id) FROM angel_connections WHERE status = 'accepted') AS active_angel_links,
            (SELECT COUNT(id) FROM pharmacy_rx_shares WHERE status = 'active' AND (expires_at IS NULL OR expires_at > NOW())) AS active_rx_shares,
            (SELECT COUNT(id) FROM users WHERE role = 'doctor' AND is_verified = 1) AS verified_doctors,
            (SELECT COUNT(id) FROM users WHERE role = 'pharmacy' AND is_verified = 1) AS verified_pharmacies,
            (SELECT COUNT(id) FROM clinical_access_logs) AS clinical_access_total,
            (SELECT COUNT(log_id) FROM admin_audit_logs) AS admin_audit_total
    ");
    $response['data']['platform_summary'] = $ext ? $ext->fetch_assoc() : [];

    echo json_encode($response);
} catch (Exception $e) {
    http_response_code(500);
    echo json_encode([
        'status' => 'error',
        'message' => 'Database query error.',
    ]);
}
