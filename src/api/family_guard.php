<?php
declare(strict_types=1);

const FAMILY_MAX_MEMBERS = 3;
const FAMILY_MAX_MEMBERS_VERIFIED = 6;

function family_max_members_for_user(array|string $userOrUid): int {
    if (is_array($userOrUid)) {
        return !empty($userOrUid['is_verified']) ? FAMILY_MAX_MEMBERS_VERIFIED : FAMILY_MAX_MEMBERS;
    }
    $u = row('SELECT is_verified FROM users WHERE uid = ? LIMIT 1', [$userOrUid]);
    return !empty($u['is_verified']) ? FAMILY_MAX_MEMBERS_VERIFIED : FAMILY_MAX_MEMBERS;
}

/** Ensures the family_connections table exists even on un-migrated environments. */
function ensure_family_table(): void {
    static $checked = false;
    if ($checked) return;
    $checked = true;
    if (!row("SHOW TABLES LIKE 'family_connections'")) {
        $sql = file_get_contents(__DIR__ . '/../migrations/005_family_connections.sql');
        if ($sql) db_query($sql);
    }
    if (!row("SHOW COLUMNS FROM family_connections LIKE 'pending_upgrade_perms'")) {
        db_query('ALTER TABLE family_connections ADD pending_upgrade_perms TEXT DEFAULT NULL');
    }
    if (!row("SHOW COLUMNS FROM family_connections LIKE 'upgrade_requested_at'")) {
        db_query('ALTER TABLE family_connections ADD upgrade_requested_at DATETIME DEFAULT NULL');
    }
    if (!row("SHOW COLUMNS FROM family_connections LIKE 'conn_mac'")) {
        db_query('ALTER TABLE family_connections ADD COLUMN conn_mac CHAR(64) DEFAULT NULL');
    }
}
function refresh_family_conn_mac(int $connectionId): void {
    ensure_family_table();
    require_once __DIR__ . '/crypto.php';
    $r = row('SELECT guardian_uid, member_uid, status, perm_appointment, perm_history, perm_upload_report, perm_view_log, perm_angel_protocol FROM family_connections WHERE id=? LIMIT 1', [$connectionId]);
    if (!$r) return;
    $mac = policy_family_conn_mac((string)$r['guardian_uid'], (string)$r['member_uid'], (string)$r['status'], $r);
    db_query('UPDATE family_connections SET conn_mac=? WHERE id=?', [$mac, $connectionId]);
}

/** Maps a logical family permission key to its table column name. */
function family_permission_column(string $perm): ?string {
    return match ($perm) {
        'appointment' => 'perm_appointment',
        'history' => 'perm_history',
        'upload_report' => 'perm_upload_report',
        'view_log' => 'perm_view_log',
        'angel' => 'perm_angel_protocol',
        default => null,
    };
}

/** Extracts normalized 0/1 permissions from a family_connections row. */
function family_permissions_payload(array $connRow): array {
    return [
        'perm_appointment' => (int)($connRow['perm_appointment'] ?? 0),
        'perm_history' => (int)($connRow['perm_history'] ?? 0),
        'perm_upload_report' => (int)($connRow['perm_upload_report'] ?? 0),
        'perm_view_log' => (int)($connRow['perm_view_log'] ?? 0),
        'perm_angel_protocol' => (int)($connRow['perm_angel_protocol'] ?? 0),
    ];
}

/** Checks if an approved family caregiver relationship grants the requested permission. */
function has_family_permission(string $guardianUid, string $memberUid, string $perm): bool {
    if ($guardianUid === '' || $memberUid === '' || $guardianUid === $memberUid) return false;
    $col = family_permission_column($perm);
    if ($col === null) return false;
    ensure_family_table();
    $gVis = account_visible_sql('g');
    $mVis = account_visible_sql('m');
    $found = row(
        "SELECT f.$col AS allowed, f.guardian_uid, f.member_uid, f.status,
                f.perm_appointment, f.perm_history, f.perm_upload_report, f.perm_view_log, f.perm_angel_protocol, f.conn_mac
         FROM family_connections f
         JOIN users g ON g.uid = f.guardian_uid
         JOIN users m ON m.uid = f.member_uid
         WHERE f.guardian_uid = ? AND f.member_uid = ? AND f.status = 'accepted'
           AND g.role = 'patient' AND g.account_status = 'active' AND $gVis
           AND m.role = 'patient' AND m.account_status = 'active' AND $mVis
         LIMIT 1",
        [$guardianUid, $memberUid]
    );
    if (!$found || (int)$found['allowed'] !== 1) return false;
    require_once __DIR__ . '/crypto.php';
    $cMac = (string)($found['conn_mac'] ?? '');
    if ($cMac === '' || !hash_equals(policy_family_conn_mac($guardianUid, $memberUid, 'accepted', $found), $cMac)) {
        return false;
    }
    return true;
}

/** Requires that a patient actor is approved to exercise a specific permission for a family member. */
function require_family_permission(array $actor, string $memberUid, string $perm): void {
    if (($actor['role'] ?? '') !== 'patient' || !has_family_permission((string)$actor['uid'], $memberUid, $perm)) {
        fail(403, 'You do not have family caregiver permission for this action.');
    }
}

/** Returns true if two patients share any pending or accepted family connection in either direction. */
function has_any_family_link(string $uidA, string $uidB): bool {
    if ($uidA === '' || $uidB === '' || $uidA === $uidB) return false;
    ensure_family_table();
    $gVis = account_visible_sql('g');
    $mVis = account_visible_sql('m');
    $found = row(
        "SELECT f.id FROM family_connections f
         JOIN users g ON g.uid = f.guardian_uid
         JOIN users m ON m.uid = f.member_uid
         WHERE f.status IN ('pending', 'accepted')
           AND g.account_status = 'active' AND $gVis
           AND m.account_status = 'active' AND $mVis
           AND ((f.guardian_uid = ? AND f.member_uid = ?) OR (f.guardian_uid = ? AND f.member_uid = ?))
         LIMIT 1",
        [$uidA, $uidB, $uidB, $uidA]
    );
    return (bool)$found;
}
