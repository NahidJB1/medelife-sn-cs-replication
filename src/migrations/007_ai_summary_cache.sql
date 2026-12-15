CREATE TABLE IF NOT EXISTS ai_document_extracts (
    id INT AUTO_INCREMENT PRIMARY KEY,
    report_id INT NOT NULL,
    patient_id VARCHAR(64) NOT NULL,
    content_hash CHAR(64) NOT NULL,
    extracted_json MEDIUMTEXT NOT NULL,
    model_name VARCHAR(80) DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uniq_report_extract (report_id),
    INDEX idx_ai_doc_patient (patient_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ai_summary_cache (
    id INT AUTO_INCREMENT PRIMARY KEY,
    patient_id VARCHAR(64) NOT NULL,
    viewer_role VARCHAR(20) NOT NULL,
    scope_hash CHAR(64) NOT NULL,
    mode VARCHAR(40) NOT NULL DEFAULT 'clinical_brief',
    mode_label VARCHAR(120) DEFAULT NULL,
    response_json MEDIUMTEXT NOT NULL,
    model_name VARCHAR(80) DEFAULT NULL,
    doc_count INT NOT NULL DEFAULT 0,
    hit_count INT NOT NULL DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    last_used_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uniq_patient_role_scope (patient_id, viewer_role, scope_hash),
    INDEX idx_ai_summary_patient_used (patient_id, last_used_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
