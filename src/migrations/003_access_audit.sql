CREATE TABLE IF NOT EXISTS clinical_access_logs (
 id BIGINT AUTO_INCREMENT PRIMARY KEY, viewer_uid VARCHAR(100) NOT NULL,
 patient_uid VARCHAR(100) NOT NULL, resource VARCHAR(40) NOT NULL, record_id INT NULL,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, KEY patient_history (patient_uid,created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
