<?php
declare(strict_types=1);
require_once __DIR__ . '/db_connect.php';
require_once __DIR__ . '/crypto.php';
require_once __DIR__ . '/family_guard.php';

$actor = require_user();
require_role($actor, ['patient']);
ensure_family_table();

$uid = (string)$actor['uid'];
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$action = $_POST['action'] ?? $_GET['action'] ?? '';

function family_slot_counts(string $guardianUid, ?array $guardianUser = null): array {
    $mVis = account_visible_sql('m');
    $counts = row(
        "SELECT
            COALESCE(SUM(CASE WHEN f.status = 'accepted' THEN 1 ELSE 0 END), 0) AS active_count,
            COALESCE(SUM(CASE WHEN f.status = 'pending' THEN 1 ELSE 0 END), 0) AS pending_count,
            COUNT(*) AS total_count
         FROM family_connections f
         JOIN users m ON m.uid = f.member_uid
         WHERE f.guardian_uid = ? AND m.role = 'patient' AND m.account_status = 'active' AND $mVis",
        [$guardianUid]
    );
    $active = (int)($counts['active_count'] ?? 0);
    $pending = (int)($counts['pending_count'] ?? 0);
    $maxSlots = $guardianUser !== null ? family_max_members_for_user($guardianUser) : family_max_members_for_user($guardianUid);
    return [
        'active_managing' => $active,
        'pending_outgoing' => $pending,
        'used_slots' => $active + $pending,
        'max_slots' => $maxSlots,
    ];
}

function family_candidate_response(array $actor, array $target): array {
    $guardianUid = (string)$actor['uid'];
    if (!isset($_SESSION['family_lookup_uids']) || !is_array($_SESSION['family_lookup_uids'])) {
        $_SESSION['family_lookup_uids'] = [];
    }
    $_SESSION['family_lookup_uids'][(string)$target['uid']] = time() + 3600;
    $existing = row(
        'SELECT id, status FROM family_connections WHERE guardian_uid = ? AND member_uid = ? LIMIT 1',
        [$guardianUid, $target['uid']]
    );
    return [
        'status' => 'success',
        'member' => [
            'uid' => $target['uid'],
            'name' => $target['name'],
            'profile_pic' => $target['profile_pic'] ?? null,
            'is_verified' => (int)($target['is_verified'] ?? 0),
            'existing_status' => $existing['status'] ?? null,
        ],
        'counts' => family_slot_counts($guardianUid, $actor),
    ];
}

function family_mask_email(string $email): string {
    if (!str_contains($email, '@')) return '';
    [$local, $domain] = explode('@', $email, 2);
    $prefix = substr($local, 0, 1) . str_repeat('*', max(1, min(3, strlen($local) - 1)));
    return $prefix . '@' . $domain;
}

function family_parse_perm_inputs(array $src): array {
    $keys = ['perm_appointment', 'perm_history', 'perm_upload_report', 'perm_view_log', 'perm_angel_protocol'];
    $hasAny = false;
    $perms = [];
    foreach ($keys as $k) {
        if (array_key_exists($k, $src)) $hasAny = true;
        $perms[$k] = filter_var($src[$k] ?? false, FILTER_VALIDATE_BOOLEAN) ? 1 : 0;
    }
    return [$hasAny, $perms];
}

function family_decode_upgrade_perms(?string $json): ?array {
    if (!$json) return null;
    $decoded = json_decode($json, true);
    if (!is_array($decoded)) return null;
    $out = [];
    foreach (['perm_appointment', 'perm_history', 'perm_upload_report', 'perm_view_log', 'perm_angel_protocol'] as $k) {
        if (!empty($decoded[$k])) $out[$k] = 1;
    }
    return $out ?: null;
}

if ($method === 'GET') {
    if ($action === 'get_my_qr') {
        $token = family_qr_token($uid, user_family_qr_epoch($uid));
        respond([
            'status' => 'success',
            'qr_token' => $token,
            'qr_path' => 'patient-dashboard?family_qr=' . $token,
            'member' => [
                'uid' => $uid,
                'name' => $actor['name'],
                'profile_pic' => $actor['profile_pic'] ?? null,
                'is_verified' => (int)($actor['is_verified'] ?? 0),
            ],
        ]);
    }

    if ($action === 'resolve_qr') {
        rate_limit('family-qr:' . $uid, 40, 60);
        $token = text_input($_GET['token'] ?? '', 320, true);
        $meta = verify_family_qr_token_meta($token);
        if (!$meta) fail(422, 'Invalid or expired MEDeLIFE family QR code.');
        $targetUid = $meta['uid'];
        if (verify_family_qr_token_meta($token, user_family_qr_epoch($targetUid)) === null) fail(422, 'This family QR code has been revoked. Please request a fresh code.');
        if (!empty($meta['jti']) && row('SELECT jti FROM used_qr_nonces WHERE jti=? LIMIT 1', [$meta['jti']])) {
            fail(422, 'This single-use family QR code has already been redeemed.');
        }
        if ($targetUid === $uid) fail(422, 'You cannot add your own account as a family member.');

        $target = row(
            "SELECT u.uid, u.name, u.profile_pic, u.is_verified FROM users u WHERE u.uid = ? AND u.role = 'patient' AND u.account_status = 'active' AND " . account_visible_sql('u') . " LIMIT 1",
            [$targetUid]
        );
        if (!$target) fail(404, 'Family member account is unavailable.');
        respond(family_candidate_response($actor, $target));
    }

    if ($action === 'search_email') {
        rate_limit('family-search:' . $uid, 25, 300);
        $email = strtolower(text_input($_GET['email'] ?? '', 100, true));
        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) fail(422, 'Enter a valid email address.');
        if ($email === strtolower((string)($actor['email'] ?? ''))) {
            fail(422, 'You cannot add yourself as a family member.');
        }

        $target = row(
            "SELECT u.uid, u.name, u.email, u.profile_pic, u.is_verified FROM users u WHERE LOWER(u.email) = LOWER(?) AND u.role = 'patient' AND u.account_status = 'active' AND " . account_visible_sql('u') . " AND u.uid != ? LIMIT 1",
            [$email, $uid]
        );
        if (!$target) fail(404, 'No active patient account found with that email address.');

        $payload = family_candidate_response($actor, $target);
        $payload['member']['email_hint'] = family_mask_email((string)$target['email']);
        respond($payload);
    }

    if ($action === 'get_overview') {
        $uVis = account_visible_sql('u');
        $managingRows = rows(
            "SELECT f.*, u.name, u.email, u.profile_pic, u.is_verified
             FROM family_connections f
             JOIN users u ON u.uid = f.member_uid
             WHERE f.guardian_uid = ? AND f.status = 'accepted'
               AND u.role = 'patient' AND u.account_status = 'active' AND $uVis
             ORDER BY COALESCE(f.responded_at, f.created_at) DESC, f.id DESC",
            [$uid]
        );
        $managing = array_map(static function (array $r): array {
            return [
                'id' => (int)$r['id'],
                'member_uid' => $r['member_uid'],
                'name' => $r['name'],
                'email_hint' => family_mask_email((string)$r['email']),
                'profile_pic' => $r['profile_pic'] ?? null,
                'is_verified' => (int)($r['is_verified'] ?? 0),
                'permissions' => family_permissions_payload($r),
                'pending_upgrade_perms' => family_decode_upgrade_perms($r['pending_upgrade_perms'] ?? null),
                'upgrade_requested_at' => $r['upgrade_requested_at'] ?? null,
                'created_at' => $r['created_at'],
                'responded_at' => $r['responded_at'],
            ];
        }, $managingRows);

        $watcherRows = rows(
            "SELECT f.*, u.name, u.email, u.profile_pic, u.is_verified
             FROM family_connections f
             JOIN users u ON u.uid = f.guardian_uid
             WHERE f.member_uid = ? AND f.status = 'accepted'
               AND u.role = 'patient' AND u.account_status = 'active' AND $uVis
             ORDER BY COALESCE(f.responded_at, f.created_at) DESC, f.id DESC",
            [$uid]
        );
        $watchers = array_map(static function (array $r): array {
            return [
                'id' => (int)$r['id'],
                'guardian_uid' => $r['guardian_uid'],
                'name' => $r['name'],
                'email_hint' => family_mask_email((string)$r['email']),
                'profile_pic' => $r['profile_pic'] ?? null,
                'is_verified' => (int)($r['is_verified'] ?? 0),
                'permissions' => family_permissions_payload($r),
                'pending_upgrade_perms' => family_decode_upgrade_perms($r['pending_upgrade_perms'] ?? null),
                'upgrade_requested_at' => $r['upgrade_requested_at'] ?? null,
                'created_at' => $r['created_at'],
                'responded_at' => $r['responded_at'],
            ];
        }, $watcherRows);

        $incomingRows = rows(
            "SELECT f.*, u.name, u.profile_pic, u.is_verified
             FROM family_connections f
             JOIN users u ON u.uid = f.guardian_uid
             WHERE f.member_uid = ? AND f.status = 'pending'
               AND u.role = 'patient' AND u.account_status = 'active' AND $uVis
             ORDER BY f.created_at DESC, f.id DESC",
            [$uid]
        );
        $pendingIncoming = array_map(static function (array $r): array {
            return [
                'id' => (int)$r['id'],
                'direction' => 'incoming',
                'guardian_uid' => $r['guardian_uid'],
                'name' => $r['name'],
                'profile_pic' => $r['profile_pic'] ?? null,
                'is_verified' => (int)($r['is_verified'] ?? 0),
                'permissions' => family_permissions_payload($r),
                'created_at' => $r['created_at'],
            ];
        }, $incomingRows);

        $outgoingRows = rows(
            "SELECT f.*, u.name, u.profile_pic, u.is_verified
             FROM family_connections f
             JOIN users u ON u.uid = f.member_uid
             WHERE f.guardian_uid = ? AND f.status = 'pending'
               AND u.role = 'patient' AND u.account_status = 'active' AND $uVis
             ORDER BY f.created_at DESC, f.id DESC",
            [$uid]
        );
        $pendingOutgoing = array_map(static function (array $r): array {
            return [
                'id' => (int)$r['id'],
                'direction' => 'outgoing',
                'member_uid' => $r['member_uid'],
                'name' => $r['name'],
                'profile_pic' => $r['profile_pic'] ?? null,
                'is_verified' => (int)($r['is_verified'] ?? 0),
                'permissions' => family_permissions_payload($r),
                'created_at' => $r['created_at'],
            ];
        }, $outgoingRows);

        $pendingUpgrades = array_values(array_filter($watchers, static fn(array $w) => !empty($w['pending_upgrade_perms'])));
        $activeCount = count($managing);
        $pendingOutCount = count($pendingOutgoing);
        $maxSlots = family_max_members_for_user($actor);
        respond([
            'status' => 'success',
            'managing' => $managing,
            'watchers' => $watchers,
            'pending_incoming' => $pendingIncoming,
            'pending_outgoing' => $pendingOutgoing,
            'pending_upgrades' => $pendingUpgrades,
            'counts' => [
                'active_managing' => $activeCount,
                'pending_outgoing' => $pendingOutCount,
                'pending_incoming' => count($pendingIncoming) + count($pendingUpgrades),
                'pending_upgrades' => count($pendingUpgrades),
                'used_slots' => $activeCount + $pendingOutCount,
                'max_slots' => $maxSlots,
            ],
        ]);
    }

    if ($action === 'get_member_context') {
        $memberUid = text_input($_GET['member_uid'] ?? '', 100, true);
        $uVis = account_visible_sql('u');
        $ctx = row(
            "SELECT f.*, u.name, u.profile_pic, u.is_verified
             FROM family_connections f
             JOIN users u ON u.uid = f.member_uid
             WHERE f.guardian_uid = ? AND f.member_uid = ? AND f.status = 'accepted'
               AND u.role = 'patient' AND u.account_status = 'active' AND $uVis
             LIMIT 1",
            [$uid, $memberUid]
        );
        if (!$ctx) fail(403, 'Family member access unavailable.');
        respond([
            'status' => 'success',
            'member' => [
                'id' => (int)$ctx['id'],
                'uid' => $ctx['member_uid'],
                'name' => $ctx['name'],
                'profile_pic' => $ctx['profile_pic'] ?? null,
                'is_verified' => (int)($ctx['is_verified'] ?? 0),
                'permissions' => family_permissions_payload($ctx),
            ],
        ]);
    }

    if ($action === 'get_notifications') {
        $incoming = rows(
            "SELECT f.id, f.guardian_uid, f.perm_appointment, f.perm_history, f.perm_upload_report, f.perm_view_log, f.perm_angel_protocol,
                    f.created_at AS request_date, 'pending' AS status, 'family_request' AS type, u.name AS requester_name
             FROM family_connections f
             JOIN users u ON u.uid = f.guardian_uid
             WHERE f.member_uid = ? AND f.status = 'pending' AND u.role = 'patient' AND u.account_status = 'active'",
            [$uid]
        );
        $accepted = rows(
            "SELECT f.id, f.member_uid, f.perm_appointment, f.perm_history, f.perm_upload_report, f.perm_view_log, f.perm_angel_protocol,
                    COALESCE(f.responded_at, f.created_at) AS request_date, 'accepted' AS status, 'family_accepted' AS type, u.name AS member_name
             FROM family_connections f
             JOIN users u ON u.uid = f.member_uid
             WHERE f.guardian_uid = ? AND f.status = 'accepted' AND u.role = 'patient' AND u.account_status = 'active'",
            [$uid]
        );
        respond(array_merge($incoming, $accepted));
    }

    fail(400, 'Unknown action.');
}

require_post();
require_feature($actor, 'family');
rate_limit('family-write:' . $uid, 30, 60);

if ($action === 'send_request') {
    $memberUid = text_input($_POST['member_uid'] ?? '', 100, true);
    if ($memberUid === $uid) fail(422, 'You cannot add yourself as a family member.');
    $famQrToken = text_input($_POST['qr_token'] ?? '', 320, false);
    if ($famQrToken !== '') {
        $qMeta = verify_family_qr_token_meta($famQrToken, user_family_qr_epoch($memberUid));
        if (!$qMeta || $qMeta['uid'] !== $memberUid) {
            fail(422, 'Invalid, expired, or revoked MEDeLIFE family QR code.');
        }
        if (!empty($qMeta['jti']) && !consume_qr_nonce($qMeta['jti'], 'MEDELIFE-FAMILY-QR-V3', (int)$qMeta['exp'])) {
            fail(422, 'This single-use family QR code has already been redeemed.');
        }
    }

    $target = row(
        "SELECT u.uid, u.name FROM users u WHERE u.uid = ? AND u.role = 'patient' AND u.account_status = 'active' AND " . account_visible_sql('u') . " LIMIT 1",
        [$memberUid]
    );
    if (!$target) fail(404, 'Family member account is unavailable.');

    $pAppt = filter_var($_POST['perm_appointment'] ?? false, FILTER_VALIDATE_BOOLEAN) ? 1 : 0;
    $pHist = filter_var($_POST['perm_history'] ?? false, FILTER_VALIDATE_BOOLEAN) ? 1 : 0;
    $pUpload = filter_var($_POST['perm_upload_report'] ?? false, FILTER_VALIDATE_BOOLEAN) ? 1 : 0;
    $pLog = filter_var($_POST['perm_view_log'] ?? false, FILTER_VALIDATE_BOOLEAN) ? 1 : 0;
    $pAngel = filter_var($_POST['perm_angel_protocol'] ?? false, FILTER_VALIDATE_BOOLEAN) ? 1 : 0;

    if (($pAppt + $pHist + $pUpload + $pLog + $pAngel) === 0) {
        fail(422, 'Toggle on at least one permission before sending a family request.');
    }

    if (row('SELECT id FROM family_connections WHERE guardian_uid = ? AND member_uid = ? LIMIT 1', [$uid, $memberUid])) {
        fail(409, 'You already have a pending or active family connection with this member.');
    }

    $counts = family_slot_counts($uid, $actor);
    $maxSlots = $counts['max_slots'];
    if ($counts['active_managing'] >= $maxSlots) {
        fail(422, "You can maintain a maximum of {$maxSlots} other family member accounts.");
    }
    if ($counts['used_slots'] >= $maxSlots) {
        fail(422, "You already have {$maxSlots} active or pending family member requests. Cancel a pending request or remove a member first.");
    }

    $stmt = db_query(
        "INSERT INTO family_connections
            (guardian_uid, member_uid, perm_appointment, perm_history, perm_upload_report, perm_view_log, perm_angel_protocol, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')",
        [$uid, $memberUid, $pAppt, $pHist, $pUpload, $pLog, $pAngel]
    );
    $newId = (int)$stmt->insert_id ?: null;
    if ($newId !== null) refresh_family_conn_mac($newId);
    audit_record_access($actor, $memberUid, 'family_request_sent', $newId, 'Mode5_Family', 'ALLOW_200');
    respond(['status' => 'success', 'id' => $newId]);
}

$connectionId = (int)($_POST['connection_id'] ?? 0);
$connRow = row('SELECT * FROM family_connections WHERE id = ? LIMIT 1', [$connectionId]);
if (!$connRow) fail(404, 'Family connection unavailable.');

if ($action === 'accept') {
    if ($connRow['member_uid'] !== $uid || $connRow['status'] !== 'pending') {
        fail(403, 'Only the invited family member can approve this request.');
    }
    $guardian = row("SELECT u.uid, u.is_verified FROM users u WHERE u.uid = ? AND u.role = 'patient' AND u.account_status = 'active' AND " . account_visible_sql('u') . " LIMIT 1", [$connRow['guardian_uid']]);
    if (!$guardian) fail(404, 'Requester account is unavailable.');
    $guardianMax = family_max_members_for_user($guardian);

    [$hasCustomPerms, $customPerms] = family_parse_perm_inputs($_POST);
    if ($hasCustomPerms && array_sum($customPerms) === 0) {
        fail(422, 'Keep at least one permission enabled to approve, or decline this request.');
    }

    $conn->begin_transaction();
    try {
        $cntRow = row(
            "SELECT COUNT(*) AS cnt FROM family_connections WHERE guardian_uid = ? AND status = 'accepted' FOR UPDATE",
            [$connRow['guardian_uid']]
        );
        if ((int)($cntRow['cnt'] ?? 0) >= $guardianMax) {
            $conn->rollback();
            fail(422, "This requester has already reached the maximum of {$guardianMax} maintained family member accounts.");
        }
        if ($hasCustomPerms) {
            $upd = db_query(
                "UPDATE family_connections SET status = 'accepted', responded_at = NOW(),
                 perm_appointment = ?, perm_history = ?, perm_upload_report = ?, perm_view_log = ?, perm_angel_protocol = ?
                 WHERE id = ? AND member_uid = ? AND status = 'pending'",
                [
                    $customPerms['perm_appointment'],
                    $customPerms['perm_history'],
                    $customPerms['perm_upload_report'],
                    $customPerms['perm_view_log'],
                    $customPerms['perm_angel_protocol'],
                    $connectionId,
                    $uid,
                ]
            );
        } else {
            $upd = db_query(
                "UPDATE family_connections SET status = 'accepted', responded_at = NOW() WHERE id = ? AND member_uid = ? AND status = 'pending'",
                [$connectionId, $uid]
            );
        }
        if (!$upd->affected_rows) {
            $conn->rollback();
            fail(409, 'This request has already been resolved.');
        }
        $conn->commit();
    } catch (Throwable $e) {
        $conn->rollback();
        throw $e;
    }

    refresh_family_conn_mac($connectionId);
    audit_record_access($actor, $uid, 'family_accepted', $connectionId, 'Mode5_Family', 'ALLOW_200');
    respond(['status' => 'success']);
}

if ($action === 'update_permissions') {
    if ($connRow['member_uid'] !== $uid || $connRow['status'] !== 'accepted') {
        fail(403, 'Only the family member account owner can customize permissions.');
    }
    [$hasPerms, $newPerms] = family_parse_perm_inputs($_POST);
    if (!$hasPerms || array_sum($newPerms) === 0) {
        fail(422, 'Keep at least one permission enabled, or remove this caregiver from Watch.');
    }
    db_query(
        "UPDATE family_connections SET
            perm_appointment = ?, perm_history = ?, perm_upload_report = ?, perm_view_log = ?, perm_angel_protocol = ?,
            pending_upgrade_perms = NULL, upgrade_requested_at = NULL
         WHERE id = ? AND member_uid = ? AND status = 'accepted'",
        [
            $newPerms['perm_appointment'],
            $newPerms['perm_history'],
            $newPerms['perm_upload_report'],
            $newPerms['perm_view_log'],
            $newPerms['perm_angel_protocol'],
            $connectionId,
            $uid,
        ]
    );
    refresh_family_conn_mac($connectionId);
    audit_record_access($actor, $uid, 'family_permissions_updated', $connectionId, 'Mode5_Family', 'ALLOW_200');
    respond(['status' => 'success', 'permissions' => $newPerms]);
}

if ($action === 'request_more_access') {
    if ($connRow['guardian_uid'] !== $uid || $connRow['status'] !== 'accepted') {
        fail(403, 'Only the maintaining caregiver can request additional permissions.');
    }
    [$hasPerms, $reqPerms] = family_parse_perm_inputs($_POST);
    $currentPerms = family_permissions_payload($connRow);
    $newlyRequested = [];
    foreach ($reqPerms as $k => $v) {
        if ($v === 1 && (int)($currentPerms[$k] ?? 0) === 0) {
            $newlyRequested[$k] = 1;
        }
    }
    if (!$hasPerms || !$newlyRequested) {
        fail(422, 'Select at least one additional permission you do not already have.');
    }
    db_query(
        'UPDATE family_connections SET pending_upgrade_perms = ?, upgrade_requested_at = NOW() WHERE id = ? AND guardian_uid = ? AND status = \'accepted\'',
        [json_encode($newlyRequested), $connectionId, $uid]
    );
    audit_record_access($actor, $connRow['member_uid'], 'family_upgrade_requested', $connectionId);
    respond(['status' => 'success', 'pending_upgrade_perms' => $newlyRequested]);
}

if ($action === 'respond_upgrade') {
    if ($connRow['member_uid'] !== $uid || $connRow['status'] !== 'accepted') {
        fail(403, 'Only the family member can respond to this access request.');
    }
    $requestedMap = family_decode_upgrade_perms($connRow['pending_upgrade_perms'] ?? null);
    if (!$requestedMap) {
        fail(409, 'No pending additional access request found for this caregiver.');
    }
    $decision = enum_input($_POST['decision'] ?? '', ['accept', 'decline']);
    if ($decision === 'decline') {
        db_query('UPDATE family_connections SET pending_upgrade_perms = NULL, upgrade_requested_at = NULL WHERE id = ? AND member_uid = ?', [$connectionId, $uid]);
        audit_record_access($actor, $uid, 'family_upgrade_declined', $connectionId);
        respond(['status' => 'success']);
    }

    [$hasCustom, $customPerms] = family_parse_perm_inputs($_POST);
    if ($hasCustom) {
        if (array_sum($customPerms) === 0) {
            fail(422, 'Keep at least one permission enabled, or decline this request.');
        }
        $finalPerms = $customPerms;
    } else {
        $finalPerms = family_permissions_payload($connRow);
        foreach ($requestedMap as $k => $v) {
            if ($v) $finalPerms[$k] = 1;
        }
    }
    db_query(
        "UPDATE family_connections SET
            perm_appointment = ?, perm_history = ?, perm_upload_report = ?, perm_view_log = ?, perm_angel_protocol = ?,
            pending_upgrade_perms = NULL, upgrade_requested_at = NULL
         WHERE id = ? AND member_uid = ?",
        [
            $finalPerms['perm_appointment'],
            $finalPerms['perm_history'],
            $finalPerms['perm_upload_report'],
            $finalPerms['perm_view_log'],
            $finalPerms['perm_angel_protocol'],
            $connectionId,
            $uid,
        ]
    );
    refresh_family_conn_mac($connectionId);
    audit_record_access($actor, $uid, 'family_upgrade_accepted', $connectionId, 'Mode5_Family', 'ALLOW_200');
    respond(['status' => 'success', 'permissions' => $finalPerms]);
}

if ($action === 'decline') {
    if ($connRow['member_uid'] !== $uid || $connRow['status'] !== 'pending') {
        fail(403, 'Only the invited family member can decline this request.');
    }
    db_query("DELETE FROM family_connections WHERE id = ? AND member_uid = ? AND status = 'pending'", [$connectionId, $uid]);
    audit_record_access($actor, $uid, 'family_declined', $connectionId);
    respond(['status' => 'success']);
}

if ($action === 'remove') {
    if (!in_array($uid, [$connRow['guardian_uid'], $connRow['member_uid']], true)) {
        fail(404, 'Family connection unavailable.');
    }
    db_query('DELETE FROM family_connections WHERE id = ?', [$connectionId]);
    audit_record_access($actor, $connRow['member_uid'], 'family_removed', $connectionId);
    respond(['status' => 'success']);
}

fail(400, 'Unknown action.');
