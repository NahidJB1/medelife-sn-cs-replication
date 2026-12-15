-- Migration 011: Round 3 Security Hardening
-- Adds separate family/vital QR revocation epochs, Privacy PIN epoch & NIST SP 800-63B-4 lockout tracking,
-- monotonic audit sequence numbers, single-use family QR nonces, and opt-in Layer 1 Emergency Vital-Card fields.

CREATE TABLE IF NOT EXISTS used_qr_nonces (
    jti CHAR(32) PRIMARY KEY,
    domain VARCHAR(40) NOT NULL,
    expires_at DATETIME NOT NULL,
    consumed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_used_qr_exp (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
