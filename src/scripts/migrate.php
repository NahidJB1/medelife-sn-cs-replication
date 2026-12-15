<?php
if (PHP_SAPI!=='cli') { http_response_code(404); exit; }
require_once __DIR__.'/../api/db_connect.php';
require_once __DIR__ . '/../api/family_guard.php';
require_once __DIR__ . '/../api/pharmacy_guard.php';
$conn->query('CREATE TABLE IF NOT EXISTS schema_migrations (version VARCHAR(100) PRIMARY KEY, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)');
$version='001_security_community';
if (!row('SELECT version FROM schema_migrations WHERE version=?',[$version])) {
$sql=file_get_contents(__DIR__.'/../migrations/001_security_community.sql');
$conn->multi_query($sql);
do { if ($result=$conn->store_result()) $result->free(); } while ($conn->more_results() && $conn->next_result());
if (!row("SHOW COLUMNS FROM appointments LIKE 'access_request'")) $conn->query("ALTER TABLE appointments ADD access_request VARCHAR(20) DEFAULT NULL");
// Deduplicate before adding constraints so repeat interactions remain idempotent.
$conn->query('DELETE a FROM follows a JOIN follows b ON a.follower_uid=b.follower_uid AND a.followed_uid=b.followed_uid AND a.id>b.id');
if (!row("SHOW INDEX FROM follows WHERE Key_name='unique_follow'")) $conn->query('ALTER TABLE follows ADD UNIQUE KEY unique_follow (follower_uid,followed_uid)');
if (!row("SHOW INDEX FROM posts WHERE Key_name='feed_created'")) $conn->query('ALTER TABLE posts ADD KEY feed_created (created_at,id), ADD KEY author_created (author_id,created_at)');
if (!row("SHOW INDEX FROM comments WHERE Key_name='comment_author'")) $conn->query('ALTER TABLE comments ADD KEY comment_author (user_id,created_at)');
db_query('INSERT INTO schema_migrations (version) VALUES (?)',[$version]);
echo "Security and community migration applied.\n";
}
require __DIR__.'/migrate-moderation.php';
$conn->query(file_get_contents(__DIR__.'/../migrations/003_access_audit.sql'));
$conn->query(file_get_contents(__DIR__.'/../migrations/005_family_connections.sql'));
foreach (explode(';', file_get_contents(__DIR__.'/../migrations/006_pharmacy_profiles_and_rx_shares.sql')) as $stmt) {
    $stmt = trim($stmt);
    if ($stmt !== '') $conn->query($stmt);
}
foreach (explode(';', file_get_contents(__DIR__.'/../migrations/007_ai_summary_cache.sql')) as $stmt) {
    $stmt = trim($stmt);
    if ($stmt !== '') $conn->query($stmt);
}
if (!row("SHOW COLUMNS FROM users LIKE 'verification_status'")) $conn->query("ALTER TABLE users ADD verification_status ENUM('unverified','pending','approved','rejected') NOT NULL DEFAULT 'unverified'");
if (!row("SHOW COLUMNS FROM users LIKE 'rejection_reason'")) $conn->query("ALTER TABLE users ADD rejection_reason TEXT DEFAULT NULL");
if (!row("SHOW COLUMNS FROM verification_documents LIKE 'rejection_reason'")) $conn->query("ALTER TABLE verification_documents ADD rejection_reason TEXT DEFAULT NULL");
$conn->query("UPDATE users SET verification_status='approved' WHERE is_verified=1");
$conn->query("UPDATE users u SET verification_status='pending' WHERE u.is_verified=0 AND EXISTS (SELECT 1 FROM verification_documents v WHERE v.uid=u.uid AND v.status='pending')");
$conn->query("UPDATE users u SET verification_status='rejected' WHERE u.is_verified=0 AND u.verification_status='unverified' AND EXISTS (SELECT 1 FROM verification_documents v WHERE v.uid=u.uid AND v.status='rejected')");
if (!row("SHOW COLUMNS FROM users LIKE 'community_enabled'")) {
    $conn->query("ALTER TABLE users ADD community_enabled TINYINT(1) NOT NULL DEFAULT 0");
    $conn->query("ALTER TABLE users ADD community_policy_accepted_at DATETIME DEFAULT NULL");
    $conn->query("ALTER TABLE users ADD community_pic VARCHAR(255) DEFAULT NULL");
    $conn->query("ALTER TABLE users ADD community_cover VARCHAR(255) DEFAULT NULL");
    // Preserve access and current avatar for accounts that already participated before opt-in existed.
    $conn->query("UPDATE users SET community_enabled=1, community_policy_accepted_at=COALESCE(created_at, NOW()) WHERE uid IN (SELECT DISTINCT author_id FROM posts WHERE author_id IS NOT NULL UNION SELECT DISTINCT user_uid FROM user_profiles UNION SELECT DISTINCT user_id FROM comments WHERE user_id IS NOT NULL UNION SELECT DISTINCT sender_id FROM conversations UNION SELECT DISTINCT recipient_id FROM conversations)");
    $conn->query("UPDATE users SET community_pic=profile_pic WHERE community_enabled=1 AND profile_pic IS NOT NULL AND community_pic IS NULL");
} else {
    if (!row("SHOW COLUMNS FROM users LIKE 'community_policy_accepted_at'")) $conn->query("ALTER TABLE users ADD community_policy_accepted_at DATETIME DEFAULT NULL");
    if (!row("SHOW COLUMNS FROM users LIKE 'community_pic'")) $conn->query("ALTER TABLE users ADD community_pic VARCHAR(255) DEFAULT NULL");
    if (!row("SHOW COLUMNS FROM users LIKE 'community_cover'")) $conn->query("ALTER TABLE users ADD community_cover VARCHAR(255) DEFAULT NULL");
}
if (!row("SHOW COLUMNS FROM users LIKE 'latitude'")) $conn->query("ALTER TABLE users ADD latitude DECIMAL(10,7) DEFAULT NULL");
if (!row("SHOW COLUMNS FROM users LIKE 'longitude'")) $conn->query("ALTER TABLE users ADD longitude DECIMAL(10,7) DEFAULT NULL");
if (!row("SHOW COLUMNS FROM users LIKE 'docs_pin_hash'")) $conn->query("ALTER TABLE users ADD docs_pin_hash VARCHAR(255) DEFAULT NULL");
if (!row("SHOW COLUMNS FROM users LIKE 'docs_pin_updated_at'")) $conn->query("ALTER TABLE users ADD docs_pin_updated_at DATETIME DEFAULT NULL");
if (!row("SHOW COLUMNS FROM users LIKE 'sleep_until'")) $conn->query("ALTER TABLE users ADD sleep_until DATETIME DEFAULT NULL");
if (!row("SHOW COLUMNS FROM users LIKE 'deletion_scheduled_for'")) $conn->query("ALTER TABLE users ADD deletion_scheduled_for DATETIME DEFAULT NULL");
if (!row("SHOW COLUMNS FROM users LIKE 'deleted_at'")) $conn->query("ALTER TABLE users ADD deleted_at DATETIME DEFAULT NULL");
if (!row("SHOW COLUMNS FROM users LIKE 'data_retention_until'")) $conn->query("ALTER TABLE users ADD data_retention_until DATETIME DEFAULT NULL");
if (!row("SHOW COLUMNS FROM users LIKE 'community_sleep_until'")) $conn->query("ALTER TABLE users ADD community_sleep_until DATETIME DEFAULT NULL");
if (row("SHOW TABLES LIKE 'family_connections'")) {
    if (!row("SHOW COLUMNS FROM family_connections LIKE 'pending_upgrade_perms'")) $conn->query("ALTER TABLE family_connections ADD pending_upgrade_perms TEXT DEFAULT NULL");
    if (!row("SHOW COLUMNS FROM family_connections LIKE 'upgrade_requested_at'")) $conn->query("ALTER TABLE family_connections ADD upgrade_requested_at DATETIME DEFAULT NULL");
}
$conn->query('CREATE TABLE IF NOT EXISTS docs_pin_grants (id INT AUTO_INCREMENT PRIMARY KEY, patient_uid VARCHAR(50) NOT NULL, doctor_uid VARCHAR(50) NOT NULL, granted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, expires_at DATETIME NOT NULL, UNIQUE KEY uniq_patient_doctor (patient_uid, doctor_uid), INDEX idx_expires (expires_at)) ENGINE=InnoDB');
if (!row("SHOW COLUMNS FROM users LIKE 'chamber'")) $conn->query("ALTER TABLE users ADD chamber VARCHAR(500) NOT NULL DEFAULT ''");
foreach (explode(';', file_get_contents(__DIR__.'/../migrations/009_clinics.sql')) as $stmt) {
    $stmt = trim($stmt);
    if ($stmt !== '') $conn->query($stmt);
}
if (!row("SHOW COLUMNS FROM clinic_appointments LIKE 'service_requested'")) $conn->query("ALTER TABLE clinic_appointments ADD COLUMN service_requested VARCHAR(150) NOT NULL DEFAULT '' AFTER notes");
if (!row("SHOW COLUMNS FROM clinic_appointments LIKE 'visit_notes'")) $conn->query("ALTER TABLE clinic_appointments ADD COLUMN visit_notes VARCHAR(1000) NOT NULL DEFAULT '' AFTER service_requested");
$caStatus = row("SHOW COLUMNS FROM clinic_appointments LIKE 'status'");
if ($caStatus && stripos((string)($caStatus['Type'] ?? ''), "'completed'") === false) {
    $conn->query("ALTER TABLE clinic_appointments MODIFY COLUMN status ENUM('pending','accepted','declined','cancelled','completed') NOT NULL DEFAULT 'pending'");
}
// Migration 010: Security hardening (emergency TTL grants, QR epoch, audit HMAC chain, pharmacy dispense state)
foreach (explode(';', file_get_contents(__DIR__.'/../migrations/010_security_hardening.sql')) as $stmt) {
    $stmt = trim($stmt);
    if ($stmt !== '') $conn->query($stmt);
}
if (!row("SHOW COLUMNS FROM users LIKE 'qr_epoch'")) {
    $conn->query("ALTER TABLE users ADD COLUMN qr_epoch INT NOT NULL DEFAULT 0");
}
if (row("SHOW TABLES LIKE 'clinical_access_logs'")) {
    if (!row("SHOW COLUMNS FROM clinical_access_logs LIKE 'prev_hash'")) {
        $conn->query("ALTER TABLE clinical_access_logs ADD COLUMN prev_hash CHAR(64) DEFAULT NULL");
    }
    if (!row("SHOW COLUMNS FROM clinical_access_logs LIKE 'entry_hmac'")) {
        $conn->query("ALTER TABLE clinical_access_logs ADD COLUMN entry_hmac CHAR(64) DEFAULT NULL");
    }
}
if (row("SHOW TABLES LIKE 'pharmacy_rx_shares'")) {
    $rxStatus = row("SHOW COLUMNS FROM pharmacy_rx_shares LIKE 'status'");
    if ($rxStatus && stripos((string)($rxStatus['Type'] ?? ''), "'dispensed'") === false) {
        $conn->query("ALTER TABLE pharmacy_rx_shares MODIFY COLUMN status ENUM('active','revoked','expired','dispensed') NOT NULL DEFAULT 'active'");
    }
    if (!row("SHOW COLUMNS FROM pharmacy_rx_shares LIKE 'dispensed_at'")) {
        $conn->query("ALTER TABLE pharmacy_rx_shares ADD COLUMN dispensed_at DATETIME DEFAULT NULL");
    }
    if (!row("SHOW COLUMNS FROM pharmacy_rx_shares LIKE 'dispensed_by_pharmacy_uid'")) {
        $conn->query("ALTER TABLE pharmacy_rx_shares ADD COLUMN dispensed_by_pharmacy_uid VARCHAR(50) DEFAULT NULL");
    }
}
ensure_policy_integrity_schema();
ensure_audit_chain_schema();
ensure_docs_pin_schema();
ensure_emergency_grants_schema();
ensure_qr_epoch_schema();
ensure_vital_card_schema();
ensure_family_table();
ensure_pharmacy_tables();
echo "Access audit and verification schema ready.\n";
