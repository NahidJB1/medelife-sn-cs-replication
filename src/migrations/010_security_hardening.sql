-- Migration 010: Security Hardening (Time-Bounded Angel Emergency Grants, QR Revocation Epoch,
-- Tamper-Evident HMAC Audit Chaining, and Pharmacy Single-Dispense Replay Protection)

CREATE TABLE IF NOT EXISTS emergency_access_grants (
    id INT AUTO_INCREMENT PRIMARY KEY,
    request_id INT DEFAULT NULL,
    patient_uid VARCHAR(50) NOT NULL,
    doctor_uid VARCHAR(50) NOT NULL,
    approved_by_angel_uid VARCHAR(50) NOT NULL,
    granted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at DATETIME NOT NULL,
    revoked_at DATETIME DEFAULT NULL,
    UNIQUE KEY uniq_emergency_patient_doctor (patient_uid, doctor_uid),
    INDEX idx_emergency_expires (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
