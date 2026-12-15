<?php
declare(strict_types=1);

require_once __DIR__ . '/db_connect.php';
require_once __DIR__ . '/family_guard.php';
require_once __DIR__ . '/pharmacy_guard.php';

$actor = require_user();
require_role($actor, ['admin']);

ensure_family_table();
ensure_pharmacy_tables();
ensure_pharmacy_location_columns();

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$action = $method === 'POST' ? (string)($_POST['action'] ?? '') : (string)($_GET['action'] ?? '');

/** Records an administrative mutation inside admin_audit_logs. */
function log_admin_event(array $actor, string $actionType, int $targetUserId, array $details): void {
    db_query(
        'INSERT INTO admin_audit_logs (admin_id, action_type, target_user_id, action_details, ip_address) VALUES (?, ?, ?, ?, ?)',
        [(int)$actor['id'], $actionType, $targetUserId, json_encode($details, JSON_INVALID_UTF8_SUBSTITUTE), (string)($_SERVER['REMOTE_ADDR'] ?? '')]
    );
}

/** Wraps an integer user lookup by UID and fails cleanly if unavailable. */
function require_target_user_id(string $uid): int {
    if ($uid === '') return 0;
    $u = row('SELECT id FROM users WHERE uid = ?', [$uid]);
    return $u ? (int)$u['id'] : 0;
}

if ($method === 'GET') {
    if ($action === 'user_detail') {
        $uid = text_input($_GET['uid'] ?? '', 100, true);
        $user = row(
            'SELECT id, uid, name, email, role, is_verified, verification_status, rejection_reason,
                    account_status, status_reason, penalty_expiration, restricted_features,
                    specialist, degrees, reg_num, institute, phone, road, area, address, time,
                    latitude, longitude, community_enabled, created_at
             FROM users WHERE uid = ?',
            [$uid]
        );
        if (!$user) fail(404, 'User account not found.');

        if ($user['role'] === 'pharmacy') {
            $pProfile = row('SELECT established_year, website, location, services, about, social_links, updated_at FROM pharmacy_profiles WHERE user_uid = ?', [$uid]);
            $user = merge_pharmacy_profile_fields($user, $pProfile);
        }

        $stats = [
            'appointments_as_patient' => (int)(row('SELECT COUNT(*) AS c FROM appointments WHERE patient_id = ?', [$uid])['c'] ?? 0),
            'appointments_as_doctor' => (int)(row('SELECT COUNT(*) AS c FROM appointments WHERE doctor_id = ?', [$uid])['c'] ?? 0),
            'family_links' => (int)(row('SELECT COUNT(*) AS c FROM family_connections WHERE guardian_uid = ? OR member_uid = ?', [$uid, $uid])['c'] ?? 0),
            'angel_links' => (int)(row('SELECT COUNT(*) AS c FROM angel_connections WHERE patient_uid = ? OR angel_uid = ?', [$uid, $uid])['c'] ?? 0),
            'rx_shares' => (int)(row('SELECT COUNT(*) AS c FROM pharmacy_rx_shares WHERE patient_uid = ? OR pharmacy_uid = ?', [$uid, $uid])['c'] ?? 0),
            'reports_count' => (int)(row('SELECT COUNT(*) AS c FROM reports WHERE patient_id = ? OR doctor_id = ?', [$uid, $uid])['c'] ?? 0),
            'community_posts' => (int)(row('SELECT COUNT(*) AS c FROM posts WHERE author_id = ?', [$uid])['c'] ?? 0),
        ];

        $user['stats'] = $stats;
        respond(['status' => 'success', 'data' => $user]);
    }

    if ($action === 'appointments') {
        $statusFilter = enum_input($_GET['status'] ?? 'all', ['all', 'pending', 'accepted', 'declined']);
        $channel = enum_input($_GET['channel'] ?? 'all', ['all', 'qr', 'standard']);
        $q = trim((string)($_GET['q'] ?? ''));

        $where = ['1=1'];
        $params = [];
        if ($statusFilter !== 'all') {
            $where[] = 'a.status = ?';
            $params[] = $statusFilter;
        }
        if ($channel === 'qr') {
            $where[] = "a.preferred_time LIKE 'QR Walk-in%'";
        } elseif ($channel === 'standard') {
            $where[] = "(a.preferred_time IS NULL OR a.preferred_time NOT LIKE 'QR Walk-in%')";
        }
        if ($q !== '') {
            $like = '%' . $q . '%';
            $where[] = '(a.patient_name LIKE ? OR p.name LIKE ? OR p.email LIKE ? OR a.doctor_name LIKE ? OR d.name LIKE ? OR d.email LIKE ?)';
            array_push($params, $like, $like, $like, $like, $like, $like);
        }

        $sql = 'SELECT a.id, a.patient_id, a.doctor_id, COALESCE(p.name, a.patient_name) AS patient_name, p.email AS patient_email,
                       COALESCE(d.name, a.doctor_name) AS doctor_name, d.email AS doctor_email, d.specialist AS doctor_specialist,
                       a.preferred_time, a.scheduled_time, a.status, a.share_docs, a.access_request, a.request_date,
                       CASE WHEN a.preferred_time LIKE \'QR Walk-in%\' THEN 1 ELSE 0 END AS is_qr_walkin
                FROM appointments a
                LEFT JOIN users p ON p.uid = a.patient_id
                LEFT JOIN users d ON d.uid = a.doctor_id
                WHERE ' . implode(' AND ', $where) . '
                ORDER BY a.request_date DESC, a.id DESC
                LIMIT 250';
        $list = rows($sql, $params);
        $summary = row(
            "SELECT COUNT(*) AS total,
                    SUM(CASE WHEN status='pending' THEN 1 ELSE 0 END) AS pending,
                    SUM(CASE WHEN status='accepted' THEN 1 ELSE 0 END) AS accepted,
                    SUM(CASE WHEN status='declined' THEN 1 ELSE 0 END) AS declined,
                    SUM(CASE WHEN preferred_time LIKE 'QR Walk-in%' THEN 1 ELSE 0 END) AS qr_walkin
             FROM appointments"
        ) ?: [];
        respond(['status' => 'success', 'data' => $list, 'summary' => $summary]);
    }

    if ($action === 'family_angel') {
        $q = trim((string)($_GET['q'] ?? ''));
        $like = '%' . $q . '%';

        $familyWhere = $q !== '' ? 'WHERE g.name LIKE ? OR g.email LIKE ? OR m.name LIKE ? OR m.email LIKE ?' : '';
        $familyParams = $q !== '' ? [$like, $like, $like, $like] : [];
        $familyRows = rows(
            "SELECT f.id, f.guardian_uid, f.member_uid, f.perm_appointment, f.perm_history,
                    f.perm_upload_report, f.perm_view_log, f.perm_angel_protocol,
                    f.status, f.created_at, f.responded_at,
                    g.name AS guardian_name, g.email AS guardian_email,
                    m.name AS member_name, m.email AS member_email
             FROM family_connections f
             LEFT JOIN users g ON g.uid = f.guardian_uid
             LEFT JOIN users m ON m.uid = f.member_uid
             $familyWhere
             ORDER BY f.created_at DESC, f.id DESC
             LIMIT 200",
            $familyParams
        );

        $angelWhere = $q !== '' ? 'WHERE p.name LIKE ? OR p.email LIKE ? OR a.name LIKE ? OR a.email LIKE ?' : '';
        $angelParams = $q !== '' ? [$like, $like, $like, $like] : [];
        $angelRows = rows(
            "SELECT ac.id, ac.patient_uid, ac.angel_uid, ac.relationship, ac.phone_number, ac.status, ac.request_date AS created_at,
                    p.name AS patient_name, p.email AS patient_email,
                    a.name AS angel_name, a.email AS angel_email
             FROM angel_connections ac
             LEFT JOIN users p ON p.uid = ac.patient_uid
             LEFT JOIN users a ON a.uid = ac.angel_uid
             $angelWhere
             ORDER BY ac.request_date DESC, ac.id DESC
             LIMIT 200",
            $angelParams
        );

        $emergWhere = $q !== '' ? 'WHERE p.name LIKE ? OR p.email LIKE ? OR er.doctor_name LIKE ? OR d.email LIKE ?' : '';
        $emergParams = $q !== '' ? [$like, $like, $like, $like] : [];
        $emergencyRows = rows(
            "SELECT er.id, er.patient_uid, er.doctor_uid, COALESCE(d.name, er.doctor_name) AS doctor_name,
                    d.email AS doctor_email, p.name AS patient_name, p.email AS patient_email,
                    er.status, er.request_date
             FROM emergency_requests er
             LEFT JOIN users p ON p.uid = er.patient_uid
             LEFT JOIN users d ON d.uid = er.doctor_uid
             $emergWhere
             ORDER BY er.request_date DESC, er.id DESC
             LIMIT 200",
            $emergParams
        );

        respond([
            'status' => 'success',
            'data' => [
                'family_connections' => $familyRows,
                'angel_connections' => $angelRows,
                'emergency_requests' => $emergencyRows,
            ],
        ]);
    }

    if ($action === 'rx_shares') {
        $statusFilter = enum_input($_GET['status'] ?? 'all', ['all', 'active', 'revoked']);
        $q = trim((string)($_GET['q'] ?? ''));
        $where = ['1=1'];
        $params = [];
        if ($statusFilter !== 'all') {
            $where[] = 's.status = ?';
            $params[] = $statusFilter;
        }
        if ($q !== '') {
            $like = '%' . $q . '%';
            $where[] = '(p.name LIKE ? OR p.email LIKE ? OR ph.name LIKE ? OR ph.email LIKE ?)';
            array_push($params, $like, $like, $like, $like);
        }
        $shares = rows(
            'SELECT s.id, s.patient_uid, s.pharmacy_uid, s.report_id, s.status, s.expires_at, s.created_at, s.revoked_at,
                    p.name AS patient_name, p.email AS patient_email,
                    ph.name AS pharmacy_name, ph.email AS pharmacy_email,
                    r.report_type, r.doc_category
             FROM pharmacy_rx_shares s
             LEFT JOIN users p ON p.uid = s.patient_uid
             LEFT JOIN users ph ON ph.uid = s.pharmacy_uid
             LEFT JOIN reports r ON r.id = s.report_id
             WHERE ' . implode(' AND ', $where) . '
             ORDER BY s.created_at DESC, s.id DESC
             LIMIT 200',
            $params
        );
        respond(['status' => 'success', 'data' => $shares]);
    }

    if ($action === 'audit_logs') {
        $logType = enum_input($_GET['type'] ?? 'admin', ['admin', 'clinical']);
        $q = trim((string)($_GET['q'] ?? ''));
        $like = '%' . $q . '%';

        if ($logType === 'admin') {
            $where = $q !== '' ? 'WHERE l.action_type LIKE ? OR l.action_details LIKE ? OR adm.name LIKE ? OR tgt.name LIKE ? OR tgt.email LIKE ?' : '';
            $params = $q !== '' ? [$like, $like, $like, $like, $like] : [];
            $logs = rows(
                "SELECT l.log_id, l.action_type, l.action_details, l.ip_address, l.created_at,
                        adm.name AS admin_name, adm.uid AS admin_uid,
                        tgt.name AS target_name, tgt.uid AS target_uid, tgt.email AS target_email, tgt.role AS target_role
                 FROM admin_audit_logs l
                 LEFT JOIN users adm ON adm.id = l.admin_id
                 LEFT JOIN users tgt ON tgt.id = l.target_user_id
                 $where
                 ORDER BY l.created_at DESC, l.log_id DESC
                 LIMIT 250",
                $params
            );
            respond(['status' => 'success', 'data' => $logs]);
        }

        $where = $q !== '' ? 'WHERE c.resource LIKE ? OR v.name LIKE ? OR v.email LIKE ? OR p.name LIKE ? OR p.email LIKE ?' : '';
        $params = $q !== '' ? [$like, $like, $like, $like, $like] : [];
        $clinical = rows(
            "SELECT c.id, c.viewer_uid, c.patient_uid, c.resource, c.record_id, c.created_at,
                    v.name AS viewer_name, v.role AS viewer_role, v.email AS viewer_email,
                    p.name AS patient_name, p.email AS patient_email
             FROM clinical_access_logs c
             LEFT JOIN users v ON v.uid = c.viewer_uid
             LEFT JOIN users p ON p.uid = c.patient_uid
             $where
             ORDER BY c.created_at DESC, c.id DESC
             LIMIT 250",
            $params
        );
        respond(['status' => 'success', 'data' => $clinical]);
    }

    fail(400, 'Unknown admin query action.');
}

if ($method === 'POST') {
    require_post();

    if ($action === 'update_appointment_status') {
        $id = (int)($_POST['id'] ?? 0);
        $newStatus = enum_input($_POST['status'] ?? '', ['declined', 'pending']);
        $reason = text_input($_POST['reason'] ?? '', 500, true);
        $appt = row('SELECT id, patient_id, doctor_id, status FROM appointments WHERE id = ?', [$id]);
        if (!$appt) fail(404, 'Appointment not found.');

        $targetId = require_target_user_id((string)$appt['patient_id']) ?: require_target_user_id((string)$appt['doctor_id']);
        $conn->begin_transaction();
        db_query('UPDATE appointments SET status = ? WHERE id = ?', [$newStatus, $id]);
        refresh_appointment_mac($id);
        log_admin_event($actor, 'appointment_' . $newStatus, $targetId, [
            'appointment_id' => $id,
            'previous_status' => $appt['status'],
            'reason' => $reason,
        ]);
        $conn->commit();
        respond(['status' => 'success']);
    }

    if ($action === 'revoke_family_link') {
        $id = (int)($_POST['id'] ?? 0);
        $reason = text_input($_POST['reason'] ?? '', 500, true);
        $link = row('SELECT id, guardian_uid, member_uid, status FROM family_connections WHERE id = ?', [$id]);
        if (!$link) fail(404, 'Family connection not found.');

        $targetId = require_target_user_id((string)$link['guardian_uid']) ?: require_target_user_id((string)$link['member_uid']);
        $conn->begin_transaction();
        db_query('DELETE FROM family_connections WHERE id = ?', [$id]);
        log_admin_event($actor, 'family_revoke', $targetId, [
            'connection_id' => $id,
            'guardian_uid' => $link['guardian_uid'],
            'member_uid' => $link['member_uid'],
            'reason' => $reason,
        ]);
        $conn->commit();
        respond(['status' => 'success']);
    }

    if ($action === 'revoke_angel_link') {
        $id = (int)($_POST['id'] ?? 0);
        $reason = text_input($_POST['reason'] ?? '', 500, true);
        $link = row('SELECT id, patient_uid, angel_uid, status FROM angel_connections WHERE id = ?', [$id]);
        if (!$link) fail(404, 'Angel connection not found.');

        $targetId = require_target_user_id((string)$link['patient_uid']) ?: require_target_user_id((string)$link['angel_uid']);
        $conn->begin_transaction();
        db_query('DELETE FROM angel_connections WHERE id = ?', [$id]);
        log_admin_event($actor, 'angel_revoke', $targetId, [
            'connection_id' => $id,
            'patient_uid' => $link['patient_uid'],
            'angel_uid' => $link['angel_uid'],
            'reason' => $reason,
        ]);
        $conn->commit();
        respond(['status' => 'success']);
    }

    if ($action === 'resolve_emergency') {
        $id = (int)($_POST['id'] ?? 0);
        $status = enum_input($_POST['status'] ?? '', ['approved', 'declined']);
        $reason = text_input($_POST['reason'] ?? '', 500, true);
        $req = row('SELECT id, patient_uid, doctor_uid, status FROM emergency_requests WHERE id = ?', [$id]);
        if (!$req) fail(404, 'Emergency request not found.');

        $targetId = require_target_user_id((string)$req['patient_uid']) ?: require_target_user_id((string)$req['doctor_uid']);
        $conn->begin_transaction();
        db_query('UPDATE emergency_requests SET status = ? WHERE id = ?', [$status, $id]);
        log_admin_event($actor, 'emergency_' . $status, $targetId, [
            'emergency_request_id' => $id,
            'doctor_uid' => $req['doctor_uid'],
            'reason' => $reason,
        ]);
        $conn->commit();
        respond(['status' => 'success']);
    }

    if ($action === 'revoke_rx_share') {
        $id = (int)($_POST['id'] ?? 0);
        $reason = text_input($_POST['reason'] ?? '', 500, true);
        $share = row('SELECT id, patient_uid, pharmacy_uid, status FROM pharmacy_rx_shares WHERE id = ?', [$id]);
        if (!$share) fail(404, 'Rx share not found.');

        $targetId = require_target_user_id((string)$share['patient_uid']) ?: require_target_user_id((string)$share['pharmacy_uid']);
        $conn->begin_transaction();
        db_query("UPDATE pharmacy_rx_shares SET status = 'revoked', revoked_at = NOW() WHERE id = ?", [$id]);
        log_admin_event($actor, 'rx_share_revoke', $targetId, [
            'share_id' => $id,
            'patient_uid' => $share['patient_uid'],
            'pharmacy_uid' => $share['pharmacy_uid'],
            'reason' => $reason,
        ]);
        $conn->commit();
        respond(['status' => 'success']);
    }

    fail(400, 'Unknown admin mutation action.');
}

fail(405, 'Method not allowed.');
