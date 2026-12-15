CREATE TABLE IF NOT EXISTS family_connections (
  id INT AUTO_INCREMENT PRIMARY KEY,
  guardian_uid VARCHAR(100) NOT NULL,
  member_uid VARCHAR(100) NOT NULL,
  perm_appointment TINYINT(1) NOT NULL DEFAULT 0,
  perm_history TINYINT(1) NOT NULL DEFAULT 0,
  perm_upload_report TINYINT(1) NOT NULL DEFAULT 0,
  perm_view_log TINYINT(1) NOT NULL DEFAULT 0,
  perm_angel_protocol TINYINT(1) NOT NULL DEFAULT 0,
  status ENUM('pending','accepted') NOT NULL DEFAULT 'pending',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  responded_at TIMESTAMP NULL DEFAULT NULL,
  UNIQUE KEY uniq_guardian_member (guardian_uid, member_uid),
  KEY idx_guardian_status (guardian_uid, status),
  KEY idx_member_status (member_uid, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
