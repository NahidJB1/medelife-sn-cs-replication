<?php
declare(strict_types=1);

require_once __DIR__ . '/pharmacy_guard.php';

/** Ensures clinic, clinic_members, clinic_appointments tables and users.chamber column exist. */
function ensure_clinic_tables(): void {
    static $checked = false;
    if ($checked) return;
    $checked = true;

    if (!row("SHOW COLUMNS FROM users LIKE 'chamber'")) {
        db_query("ALTER TABLE users ADD chamber VARCHAR(500) NOT NULL DEFAULT ''");
    }

    if (
        row("SHOW TABLES LIKE 'clinics'") &&
        row("SHOW TABLES LIKE 'clinic_members'") &&
        row("SHOW TABLES LIKE 'clinic_appointments'")
    ) {
        if (!row("SHOW COLUMNS FROM clinic_appointments LIKE 'service_requested'")) {
            db_query("ALTER TABLE clinic_appointments ADD COLUMN service_requested VARCHAR(150) NOT NULL DEFAULT '' AFTER notes");
        }
        if (!row("SHOW COLUMNS FROM clinic_appointments LIKE 'visit_notes'")) {
            db_query("ALTER TABLE clinic_appointments ADD COLUMN visit_notes VARCHAR(1000) NOT NULL DEFAULT '' AFTER service_requested");
        }
        $statusCol = row("SHOW COLUMNS FROM clinic_appointments LIKE 'status'");
        if ($statusCol && stripos((string)($statusCol['Type'] ?? ''), "'completed'") === false) {
            db_query("ALTER TABLE clinic_appointments MODIFY COLUMN status ENUM('pending','accepted','declined','cancelled','completed') NOT NULL DEFAULT 'pending'");
        }
        return;
    }

    $sql = file_get_contents(__DIR__ . '/../migrations/009_clinics.sql');
    if (!$sql) return;
    foreach (explode(';', $sql) as $stmt) {
        $stmt = trim($stmt);
        if ($stmt !== '') db_query($stmt);
    }
    if (!row("SHOW COLUMNS FROM clinic_appointments LIKE 'service_requested'")) {
        db_query("ALTER TABLE clinic_appointments ADD COLUMN service_requested VARCHAR(150) NOT NULL DEFAULT '' AFTER notes");
    }
    if (!row("SHOW COLUMNS FROM clinic_appointments LIKE 'visit_notes'")) {
        db_query("ALTER TABLE clinic_appointments ADD COLUMN visit_notes VARCHAR(1000) NOT NULL DEFAULT '' AFTER service_requested");
    }
    db_query("ALTER TABLE clinic_appointments MODIFY COLUMN status ENUM('pending','accepted','declined','cancelled','completed') NOT NULL DEFAULT 'pending'");
}

/** Validates whether a clinic record satisfies 100% required profile completion rules. */
function clinic_profile_is_complete(array $c): bool {
    $required = ['name', 'license_no', 'email', 'phone', 'location', 'address', 'operating_hours'];
    foreach ($required as $key) {
        if (trim((string)($c[$key] ?? '')) === '') return false;
    }
    if (!filter_var((string)$c['email'], FILTER_VALIDATE_EMAIL)) return false;
    $noWeb = !empty($c['no_website']);
    $website = trim((string)($c['website'] ?? ''));
    if (!$noWeb && $website === '') return false;
    return true;
}

/** Returns active clinic membership + clinic row for a doctor, or null if unaffiliated. */
function doctor_active_clinic(string $doctorUid): ?array {
    ensure_clinic_tables();
    if ($doctorUid === '') return null;
    $row = row(
        "SELECT c.*, cm.id AS membership_id, cm.member_role, cm.can_manage_schedule, cm.status AS membership_status, cm.responded_at AS joined_at
         FROM clinic_members cm
         JOIN clinics c ON c.uid = cm.clinic_uid
         WHERE cm.doctor_uid = ? AND cm.status = 'active' AND c.account_status = 'active'
         LIMIT 1",
        [$doctorUid]
    );
    if (!$row) return null;
    $row['id'] = (int)$row['id'];
    $row['membership_id'] = (int)$row['membership_id'];
    $row['no_website'] = (int)$row['no_website'];
    $row['profile_completed'] = (int)$row['profile_completed'];
    $row['is_verified'] = (int)$row['is_verified'];
    $row['can_manage_schedule'] = (int)$row['can_manage_schedule'];
    $row['can_manage_clinic'] = $row['member_role'] === 'admin' || $row['can_manage_schedule'] === 1;
    return $row;
}

/** Checks whether a doctor has active membership in ANY clinic. */
function doctor_has_active_clinic(string $doctorUid): bool {
    return doctor_active_clinic($doctorUid) !== null;
}
