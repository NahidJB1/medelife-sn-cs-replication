<?php
declare(strict_types=1);
/**
 * Layer 1 Emergency Vital-Card & Unconscious-Patient Discovery Endpoint.
 *
 * Provides an opt-in, revocable, opaque QR token (AEAD-encrypted under HKDF vital_card_key())
 * that exposes ONLY patient-selected life-saving essentials (blood group, critical allergies,
 * critical medications, emergency contact) without leaking full clinical history or internal UID.
 * For authenticated verified doctors, also mints a short-lived (15 min) doctor-bound opaque
 * emergency_lookup_token allowing them to submit a Mode 4 caregiver emergency request without
 * guessing or enumerating patient UIDs.
 */
require_once __DIR__ . '/db_connect.php';
require_once __DIR__ . '/crypto.php';
header('Content-Type: application/json; charset=utf-8');

ensure_vital_card_schema();
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$action = $_POST['action'] ?? $_GET['action'] ?? '';

if ($method === 'GET' && $action === 'resolve') {
    $ip = (string)($_SERVER['REMOTE_ADDR'] ?? 'unknown');
    rate_limit('vital-card-resolve:' . $ip, 30, 300);
    $token = text_input($_GET['token'] ?? '', 360, true);
    $parsed = verify_vital_card_token($token);
    if (!$parsed) {
        fail(422, 'Invalid Emergency Vital-Card token.');
    }
    $patUid = $parsed['uid'];
    $tokenEpoch = $parsed['epoch'];

    $patient = row(
        "SELECT uid, name, blood_group, vital_card_enabled, vital_card_epoch,
                emergency_allergies, emergency_medications, emergency_notice,
                em_name, em_phone, em_relation, account_status, deletion_scheduled_for, deleted_at
         FROM users
         WHERE uid=? AND role='patient' AND account_status='active' AND deletion_scheduled_for IS NULL AND deleted_at IS NULL
         LIMIT 1",
        [$patUid]
    );
    if (!$patient || (int)($patient['vital_card_epoch'] ?? 0) !== $tokenEpoch) {
        fail(422, 'This Emergency Vital-Card has been revoked.');
    }
    if ((int)($patient['vital_card_enabled'] ?? 0) !== 1) {
        fail(403, 'Patient has disabled their Emergency Vital-Card.');
    }

    // Optional authenticated verified clinician receives a 15-min doctor-bound lookup token for Mode 4 emergency request.
    $viewer = (!empty($_SESSION['is_logged_in']) && !empty($_SESSION['user_uid']))
        ? row('SELECT uid, role, is_verified, verified_mac, account_status FROM users WHERE uid=? LIMIT 1', [$_SESSION['user_uid']])
        : null;
    $erLookupToken = null;
    $auditActor = ['uid' => 'vital_card_public'];
    if ($viewer && ($viewer['role'] ?? '') === 'doctor' && is_user_verified_mac_valid($viewer) && ($viewer['account_status'] ?? '') === 'active') {
        $auditActor = $viewer;
        $isBlocked = is_doctor_blocked($patUid, (string)$viewer['uid']);
        if (!$isBlocked) {
            $erLookupToken = emergency_lookup_token($patUid, (string)$viewer['uid'], 900);
        }
    }

    audit_record_access($auditActor, $patUid, 'vital_card_resolved', null, 'Mode4_L1_Vital', 'ALLOW_200');

    respond([
        'status' => 'success',
        'scope' => 'vital_card_essentials_only',
        'vital_card' => [
            'blood_group' => (string)($patient['blood_group'] ?? ''),
            'emergency_allergies' => (string)($patient['emergency_allergies'] ?? ''),
            'emergency_medications' => (string)($patient['emergency_medications'] ?? ''),
            'emergency_notice' => (string)($patient['emergency_notice'] ?? ''),
            'emergency_contact_name' => (string)($patient['em_name'] ?? ''),
            'emergency_contact_phone' => (string)($patient['em_phone'] ?? ''),
            'emergency_contact_relation' => (string)($patient['em_relation'] ?? ''),
        ],
        'emergency_lookup_token' => $erLookupToken,
        'emergency_lookup_ttl_seconds' => $erLookupToken !== null ? 900 : null,
    ]);
}

$actor = require_user();
require_role($actor, ['patient']);
$uid = (string)$actor['uid'];

if ($method === 'GET' && $action === 'get_my_card') {
    $u = row(
        'SELECT blood_group, vital_card_enabled, vital_card_epoch, emergency_allergies, emergency_medications, emergency_notice, em_name, em_phone, em_relation FROM users WHERE uid=? LIMIT 1',
        [$uid]
    ) ?: [];
    $epoch = (int)($u['vital_card_epoch'] ?? 0);
    $token = vital_card_token($uid, $epoch);
    respond([
        'status' => 'success',
        'vital_card_enabled' => (int)($u['vital_card_enabled'] ?? 0) === 1,
        'vital_card_epoch' => $epoch,
        'vital_card_token' => $token,
        'vital_card' => [
            'blood_group' => (string)($u['blood_group'] ?? ''),
            'emergency_allergies' => (string)($u['emergency_allergies'] ?? ''),
            'emergency_medications' => (string)($u['emergency_medications'] ?? ''),
            'emergency_notice' => (string)($u['emergency_notice'] ?? ''),
            'emergency_contact_name' => (string)($u['em_name'] ?? ''),
            'emergency_contact_phone' => (string)($u['em_phone'] ?? ''),
            'emergency_contact_relation' => (string)($u['em_relation'] ?? ''),
        ],
    ]);
}

require_post();
rate_limit('vital-card-write:' . $uid, 20, 300);

if ($action === 'update_vital_card') {
    $enabled = filter_var($_POST['enabled'] ?? true, FILTER_VALIDATE_BOOLEAN) ? 1 : 0;
    $allergies = text_input($_POST['emergency_allergies'] ?? '', 500, false);
    $meds = text_input($_POST['emergency_medications'] ?? '', 500, false);
    $notice = text_input($_POST['emergency_notice'] ?? '', 500, false);
    db_query(
        'UPDATE users SET vital_card_enabled=?, emergency_allergies=?, emergency_medications=?, emergency_notice=? WHERE uid=?',
        [$enabled, $allergies, $meds, $notice, $uid]
    );
    audit_record_access($actor, $uid, 'vital_card_updated');
    $epoch = user_vital_card_epoch($uid);
    respond([
        'status' => 'success',
        'vital_card_enabled' => ($enabled === 1),
        'vital_card_epoch' => $epoch,
        'vital_card_token' => vital_card_token($uid, $epoch),
    ]);
}

if ($action === 'rotate_card') {
    $newEpoch = rotate_user_vital_card_epoch($uid);
    audit_record_access($actor, $uid, 'vital_card_rotated');
    respond([
        'status' => 'success',
        'vital_card_epoch' => $newEpoch,
        'vital_card_token' => vital_card_token($uid, $newEpoch),
    ]);
}

fail(400, 'Unknown action.');
