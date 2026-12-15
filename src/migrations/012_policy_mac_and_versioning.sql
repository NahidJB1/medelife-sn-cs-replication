-- Migration 012: Policy Row MACs, Ciphertext Row Versioning, Mode/Decision Audit Binding, and Audit Index
-- Adds 7-way HKDF-backed policy row MAC columns across critical authorization tables,
-- monotonic row_version and file_sha256 on reports, mode/decision binding + index on clinical_access_logs.

ALTER TABLE users
    ADD COLUMN IF NOT EXISTS verified_mac CHAR(64) DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS password_mac CHAR(64) DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS docs_pin_mac CHAR(64) DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS blocked_doctors_mac CHAR(64) DEFAULT NULL;

ALTER TABLE reports
    ADD COLUMN IF NOT EXISTS row_version INT NOT NULL DEFAULT 1,
    ADD COLUMN IF NOT EXISTS file_sha256 CHAR(64) DEFAULT NULL;

ALTER TABLE clinical_access_logs
    ADD COLUMN IF NOT EXISTS audit_mode VARCHAR(32) NOT NULL DEFAULT 'Runtime',
    ADD COLUMN IF NOT EXISTS audit_decision VARCHAR(16) NOT NULL DEFAULT 'ALLOW_200',
    ADD INDEX IF NOT EXISTS idx_audit_seq_id (seq_no, id);

ALTER TABLE appointments
    ADD COLUMN IF NOT EXISTS appt_mac CHAR(64) DEFAULT NULL;

CREATE TABLE IF NOT EXISTS docs_pin_grants (
    id INT AUTO_INCREMENT PRIMARY KEY,
    patient_uid VARCHAR(50) NOT NULL,
    doctor_uid VARCHAR(50) NOT NULL,
    pin_epoch INT NOT NULL DEFAULT 0,
    granted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at DATETIME NOT NULL,
    revoked_at DATETIME DEFAULT NULL,
    grant_mac CHAR(64) DEFAULT NULL,
    UNIQUE KEY uniq_patient_doctor (patient_uid, doctor_uid),
    INDEX idx_expires (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS emergency_access_grants (
    id INT AUTO_INCREMENT PRIMARY KEY,
    request_id INT DEFAULT NULL,
    patient_uid VARCHAR(50) NOT NULL,
    doctor_uid VARCHAR(50) NOT NULL,
    approved_by_angel_uid VARCHAR(50) NOT NULL,
    granted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at DATETIME NOT NULL,
    revoked_at DATETIME DEFAULT NULL,
    grant_mac CHAR(64) DEFAULT NULL,
    UNIQUE KEY uniq_emergency_patient_doctor (patient_uid, doctor_uid),
    INDEX idx_emergency_expires (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
