CREATE TABLE IF NOT EXISTS pharmacy_profiles (
  user_uid VARCHAR(100) PRIMARY KEY,
  established_year SMALLINT UNSIGNED DEFAULT NULL,
  website VARCHAR(255) DEFAULT NULL,
  location VARCHAR(255) DEFAULT NULL,
  services TEXT DEFAULT NULL,
  about TEXT DEFAULT NULL,
  social_links LONGTEXT DEFAULT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pharmacy_rx_shares (
  id INT AUTO_INCREMENT PRIMARY KEY,
  patient_uid VARCHAR(100) NOT NULL,
  pharmacy_uid VARCHAR(100) DEFAULT NULL,
  report_id INT DEFAULT NULL,
  access_code_hash CHAR(64) DEFAULT NULL,
  access_code_enc TEXT DEFAULT NULL,
  status ENUM('active','revoked') NOT NULL DEFAULT 'active',
  expires_at DATETIME NULL DEFAULT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  revoked_at TIMESTAMP NULL DEFAULT NULL,
  KEY idx_patient_status (patient_uid, status, expires_at),
  KEY idx_pharmacy_status (pharmacy_uid, status, expires_at),
  KEY idx_code_hash (access_code_hash, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
