<?php
require_once __DIR__ . '/db_connect.php';
require_once __DIR__ . '/uploads.php';
require_once __DIR__ . '/clinic_guard.php';
header('Content-Type: application/json');

$actor = require_user(true);
ensure_clinic_tables();
$uid = $actor['uid'] ?? '';
$action = $_POST['action'] ?? $_GET['action'] ?? '';

function clinic_parse_time(string $value): string {
    $value = text_input($value, 100, true);
    $normalized = str_replace([' at ', 'T'], ' ', $value);
    $date = DateTimeImmutable::createFromFormat('!Y-m-d H:i', $normalized);
    if (!$date || $date->format('Y-m-d H:i') !== $normalized || $date < new DateTimeImmutable()) {
        fail(422, 'Choose a valid future appointment date and time.');
    }
    return $normalized;
}

function clinic_sanitize_input(array $src): array {
    $name = text_input($src['name'] ?? '', 150, true);
    $licenseNo = text_input($src['license_no'] ?? '', 100, true);
    $email = strtolower(text_input($src['email'] ?? '', 120, true));
    if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
        fail(422, 'Enter a valid clinic contact email address.');
    }
    $phone = text_input($src['phone'] ?? '', 30, true);
    $noWebsite = filter_var($src['no_website'] ?? false, FILTER_VALIDATE_BOOLEAN) ? 1 : 0;
    $websiteRaw = trim((string)($src['website'] ?? ''));
    $website = '';
    if (!$noWebsite) {
        if ($websiteRaw === '') {
            fail(422, 'Provide a clinic website URL or check "I don\'t have a website".');
        }
        $normalizedUrl = normalize_safe_web_url($websiteRaw);
        if ($normalizedUrl === null || $normalizedUrl === '') {
            fail(422, 'Enter a valid http:// or https:// clinic website URL.');
        }
        $website = $normalizedUrl;
    }
    $location = text_input($src['location'] ?? '', 255, true);
    $address = text_input($src['address'] ?? '', 500, true);
    $operatingHours = text_input($src['operating_hours'] ?? '', 255, true);
    $services = text_input($src['services'] ?? '', 1000);
    $about = text_input($src['about'] ?? '', 2000);

    $latRaw = trim((string)($src['latitude'] ?? ''));
    $lngRaw = trim((string)($src['longitude'] ?? ''));
    $lat = null;
    $lng = null;
    if ($latRaw !== '') {
        $latVal = normalize_geo_coordinate($latRaw, -90.0, 90.0);
        if ($latVal === false) fail(422, 'Enter a valid latitude between -90 and 90.');
        $lat = $latVal;
    }
    if ($lngRaw !== '') {
        $lngVal = normalize_geo_coordinate($lngRaw, -180.0, 180.0);
        if ($lngVal === false) fail(422, 'Enter a valid longitude between -180 and 180.');
        $lng = $lngVal;
    }

    return [
        'name' => $name,
        'license_no' => $licenseNo,
        'email' => $email,
        'phone' => $phone,
        'website' => $website,
        'no_website' => $noWebsite,
        'location' => $location,
        'address' => $address,
        'latitude' => $lat,
        'longitude' => $lng,
        'operating_hours' => $operatingHours,
        'services' => $services,
        'about' => $about,
    ];
}

function clinic_admin_required(string $doctorUid): array {
    $membership = doctor_active_clinic($doctorUid);
    if (!$membership) fail(404, 'You do not belong to an active clinic.');
    if ($membership['member_role'] !== 'admin') fail(403, 'Only clinic admins can perform this action.');
    return $membership;
}

if ($action === 'get_directory') {
    $search = text_input($_GET['search'] ?? '', 100, false);
    $page = max(1, (int)($_GET['page'] ?? 1));
    $limit = max(1, min(50, (int)($_GET['limit'] ?? 20)));
    $offset = ($page - 1) * $limit;

    $sql = "SELECT c.uid, c.name, c.license_no, c.email, c.phone, c.website, c.no_website,
                   c.location, c.address, c.latitude, c.longitude, c.operating_hours, c.services, c.about,
                   c.is_verified,
                   (SELECT COUNT(*) FROM clinic_members cm WHERE cm.clinic_uid = c.uid AND cm.status = 'active') AS member_count
            FROM clinics c
            WHERE c.is_verified = 1 AND c.account_status = 'active'";
    $params = [];
    if ($search !== '') {
        $escaped = str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], $search);
        $like = '%' . $escaped . '%';
        $sql .= ' AND (c.name LIKE ? OR c.location LIKE ? OR c.address LIKE ? OR c.services LIKE ?)';
        array_push($params, $like, $like, $like, $like);
    }
    $sql .= ' ORDER BY c.id DESC LIMIT ? OFFSET ?';
    array_push($params, $limit, $offset);

    $clinics = rows($sql, $params);
    foreach ($clinics as &$c) {
        $c['is_verified'] = (int)$c['is_verified'];
        $c['no_website'] = (int)$c['no_website'];
        $c['member_count'] = (int)$c['member_count'];
    }
    respond(['status' => 'success', 'clinics' => $clinics, 'page' => $page]);
}

if ($action === 'get_public_profile') {
    $clinicUid = text_input($_GET['uid'] ?? '', 64, true);
    $clinic = row(
        "SELECT uid, name, license_no, email, phone, website, no_website, location, address, latitude, longitude, operating_hours, services, about, is_verified, created_at
         FROM clinics
         WHERE uid = ? AND is_verified = 1 AND account_status = 'active'",
        [$clinicUid]
    );
    if (!$clinic) fail(404, 'Verified clinic not found.');

    $accVisDoc = account_visible_sql('u');
    $doctors = rows(
        "SELECT u.uid, u.name, u.specialist, u.degrees, u.profile_pic, u.is_verified, cm.member_role
         FROM clinic_members cm
         JOIN users u ON u.uid = cm.doctor_uid
         WHERE cm.clinic_uid = ? AND cm.status = 'active' AND u.role = 'doctor' AND u.account_status = 'active' AND $accVisDoc
         ORDER BY (cm.member_role = 'admin') DESC, u.name ASC",
        [$clinicUid]
    );
    foreach ($doctors as &$doc) {
        $doc['is_verified'] = (int)$doc['is_verified'];
    }
    unset($doc);

    $clinic['is_verified'] = (int)$clinic['is_verified'];
    $clinic['no_website'] = (int)$clinic['no_website'];
    respond(['status' => 'success', 'clinic' => $clinic, 'doctors' => $doctors]);
}

if ($action === 'get_patient_bookings') {
    $patient = require_user();
    require_role($patient, ['patient']);
    $items = rows(
        "SELECT ca.*, c.name AS clinic_name, c.location AS clinic_location, c.address AS clinic_address, c.phone AS clinic_phone, c.is_verified AS clinic_verified
         FROM clinic_appointments ca
         JOIN clinics c ON c.uid = ca.clinic_uid
         WHERE ca.patient_id = ?
         ORDER BY ca.request_date DESC, ca.id DESC
         LIMIT 100",
        [$patient['uid']]
    );
    foreach ($items as &$it) {
        $it['id'] = (int)$it['id'];
        $it['clinic_verified'] = (int)$it['clinic_verified'];
    }
    respond(['status' => 'success', 'bookings' => $items]);
}

if ($action === 'get_my_status') {
    $doctor = require_user();
    require_role($doctor, ['doctor']);
    $clinic = doctor_active_clinic($doctor['uid']);

    $members = [];
    $pendingInvitesOut = [];
    $docs = [];
    $bookings = [];
    if ($clinic) {
        $members = rows(
            "SELECT cm.id, cm.doctor_uid, cm.member_role, cm.can_manage_schedule, cm.status, cm.responded_at,
                    u.name, u.email, u.specialist, u.degrees, u.profile_pic, u.is_verified
             FROM clinic_members cm
             JOIN users u ON u.uid = cm.doctor_uid
             WHERE cm.clinic_uid = ? AND cm.status = 'active' AND u.account_status = 'active'
             ORDER BY (cm.member_role = 'admin') DESC, u.name ASC",
            [$clinic['uid']]
        );
        foreach ($members as &$m) {
            $m['id'] = (int)$m['id'];
            $m['is_verified'] = (int)$m['is_verified'];
            $m['can_manage_schedule'] = (int)$m['can_manage_schedule'];
        }
        unset($m);

        if ($clinic['member_role'] === 'admin') {
            $pendingInvitesOut = rows(
                "SELECT cm.id, cm.doctor_uid, cm.member_role, cm.created_at,
                        u.name, u.email, u.specialist, u.profile_pic, u.is_verified
                 FROM clinic_members cm
                 JOIN users u ON u.uid = cm.doctor_uid
                 WHERE cm.clinic_uid = ? AND cm.status = 'pending' AND u.account_status = 'active'
                 ORDER BY cm.created_at DESC",
                [$clinic['uid']]
            );
            foreach ($pendingInvitesOut as &$inv) {
                $inv['id'] = (int)$inv['id'];
                $inv['is_verified'] = (int)$inv['is_verified'];
            }
            unset($inv);
        }

        if ($clinic['member_role'] === 'admin') {
            $docs = rows(
                "SELECT id, document_type, file_path, status, rejection_reason, submitted_at
                 FROM verification_documents
                 WHERE uid = ? AND role = 'clinic'
                 ORDER BY id DESC",
                [$clinic['uid']]
            );
        }

        if ($clinic['is_verified']) {
            $accVisPat = account_visible_sql('p');
            $sqlB = "SELECT ca.*, p.is_verified AS patient_verified
                     FROM clinic_appointments ca
                     LEFT JOIN users p ON p.uid = ca.patient_id
                     WHERE ca.clinic_uid = ? AND (p.uid IS NULL OR ($accVisPat AND p.account_status = 'active'))";
            $paramsB = [$clinic['uid']];
            if (!$clinic['can_manage_clinic']) {
                $sqlB .= ' AND ca.assigned_doctor_uid = ?';
                $paramsB[] = $doctor['uid'];
            }
            $sqlB .= " ORDER BY (ca.status = 'pending') DESC, ca.request_date DESC, ca.id DESC LIMIT 200";
            $bookings = rows($sqlB, $paramsB);
            foreach ($bookings as &$b) {
                $b['id'] = (int)$b['id'];
                $b['patient_verified'] = (int)($b['patient_verified'] ?? 0);
            }
            unset($b);
        }
    }

    $incomingInvites = rows(
        "SELECT cm.id, cm.clinic_uid, cm.member_role, cm.created_at, cm.invited_by_uid,
                c.name AS clinic_name, c.license_no, c.location, c.address, c.phone, c.is_verified AS clinic_verified,
                inv.name AS invited_by_name, inv.is_verified AS invited_by_verified
         FROM clinic_members cm
         JOIN clinics c ON c.uid = cm.clinic_uid
         LEFT JOIN users inv ON inv.uid = cm.invited_by_uid
         WHERE cm.doctor_uid = ? AND cm.status = 'pending' AND c.account_status = 'active'
         ORDER BY cm.created_at DESC",
        [$doctor['uid']]
    );
    foreach ($incomingInvites as &$ci) {
        $ci['id'] = (int)$ci['id'];
        $ci['clinic_verified'] = (int)$ci['clinic_verified'];
        $ci['invited_by_verified'] = (int)($ci['invited_by_verified'] ?? 0);
    }

    respond([
        'status' => 'success',
        'doctor_verified' => (int)($doctor['is_verified'] ?? 0),
        'clinic' => $clinic,
        'members' => $members,
        'pending_invites_out' => $pendingInvitesOut,
        'verification_docs' => $docs,
        'bookings' => $bookings,
        'incoming_invites' => $incomingInvites,
    ]);
}

if ($action === 'search_doctors') {
    $doctor = require_user();
    require_role($doctor, ['doctor']);
    $clinic = clinic_admin_required($doctor['uid']);
    if (!$clinic['is_verified']) fail(403, 'Complete clinic verification before inviting doctors.');

    $q = text_input($_GET['q'] ?? '', 100, true);
    if (strlen($q) < 2) fail(422, 'Enter at least 2 characters (name, email, or user ID).');

    $escaped = str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], $q);
    $like = '%' . $escaped . '%';
    $qLower = strtolower($q);
    $accVis = account_visible_sql('u');
    $matches = rows(
        "SELECT u.uid, u.name, u.email, u.specialist, u.degrees, u.profile_pic, u.is_verified
         FROM users u
         WHERE u.role = 'doctor' AND u.is_verified = 1 AND u.account_status = 'active' AND $accVis
           AND u.uid != ?
           AND (LOWER(u.uid) = ? OR LOWER(u.email) = ? OR u.name LIKE ? OR u.email LIKE ?)
         ORDER BY u.name ASC
         LIMIT 20",
        [$doctor['uid'], $qLower, $qLower, $like, $like]
    );

    foreach ($matches as &$m) {
        $activeOther = doctor_active_clinic($m['uid']);
        $m['is_verified'] = (int)$m['is_verified'];
        $m['already_in_clinic'] = $activeOther !== null;
        $m['in_this_clinic'] = $activeOther && $activeOther['uid'] === $clinic['uid'];
        $pendingRow = row("SELECT id FROM clinic_members WHERE clinic_uid = ? AND doctor_uid = ? AND status = 'pending'", [$clinic['uid'], $m['uid']]);
        $m['already_invited'] = (bool)$pendingRow;
    }

    respond(['status' => 'success', 'doctors' => $matches]);
}

require_post();

if ($action === 'create_clinic') {
    $doctor = require_user();
    require_role($doctor, ['doctor'], true);
    if (doctor_has_active_clinic($doctor['uid'])) {
        fail(409, 'You are already a member of a clinic. A doctor cannot join or create more than one clinic.');
    }

    $fields = clinic_sanitize_input($_POST);
    if (!clinic_profile_is_complete($fields)) {
        fail(422, 'Please complete 100% of required clinic profile details before creating a clinic account.');
    }

    $clinicUid = 'clinic_' . bin2hex(random_bytes(8));
    $conn->begin_transaction();
    db_query(
        "INSERT INTO clinics (uid, created_by_uid, name, license_no, email, phone, website, no_website, location, address, latitude, longitude, operating_hours, services, about, profile_completed, is_verified, verification_status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, 'unverified')",
        [
            $clinicUid,
            $doctor['uid'],
            $fields['name'],
            $fields['license_no'],
            $fields['email'],
            $fields['phone'],
            $fields['website'],
            $fields['no_website'],
            $fields['location'],
            $fields['address'],
            $fields['latitude'],
            $fields['longitude'],
            $fields['operating_hours'],
            $fields['services'],
            $fields['about'],
        ]
    );
    db_query(
        "INSERT INTO clinic_members (clinic_uid, doctor_uid, member_role, can_manage_schedule, status, invited_by_uid, responded_at)
         VALUES (?, ?, 'admin', 1, 'active', ?, NOW())",
        [$clinicUid, $doctor['uid'], $doctor['uid']]
    );
    $conn->commit();

    respond(['status' => 'success', 'clinic_uid' => $clinicUid]);
}

if ($action === 'update_clinic_profile') {
    $doctor = require_user();
    require_role($doctor, ['doctor'], true);
    $clinic = clinic_admin_required($doctor['uid']);
    $fields = clinic_sanitize_input($_POST);
    if (!clinic_profile_is_complete($fields)) {
        fail(422, 'Complete 100% of required clinic profile details.');
    }

    db_query(
        "UPDATE clinics SET name=?, license_no=?, email=?, phone=?, website=?, no_website=?, location=?, address=?, latitude=?, longitude=?, operating_hours=?, services=?, about=?, profile_completed=1
         WHERE uid=?",
        [
            $fields['name'],
            $fields['license_no'],
            $fields['email'],
            $fields['phone'],
            $fields['website'],
            $fields['no_website'],
            $fields['location'],
            $fields['address'],
            $fields['latitude'],
            $fields['longitude'],
            $fields['operating_hours'],
            $fields['services'],
            $fields['about'],
            $clinic['uid'],
        ]
    );
    respond(['status' => 'success']);
}

if ($action === 'submit_verification') {
    $doctor = require_user();
    require_role($doctor, ['doctor'], true);
    $clinic = clinic_admin_required($doctor['uid']);
    if (!empty($clinic['is_verified'])) {
        fail(409, 'This clinic is already verified.');
    }
    if (($clinic['verification_status'] ?? '') === 'pending') {
        fail(409, 'Your clinic registration documents are already pending administrator review.');
    }
    if (!$clinic['profile_completed'] || !clinic_profile_is_complete($clinic)) {
        fail(422, 'Complete 100% of your clinic profile details before submitting verification documents.');
    }
    rate_limit('clinic_verify:' . $clinic['uid'], 10, 3600);

    $files = [];
    foreach (['doc_clinic_license', 'doc_clinic_premises'] as $docType) {
        if (!empty($_FILES[$docType]['name']) && ($_FILES[$docType]['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_NO_FILE) {
            validate_upload($_FILES[$docType], true);
            $files[$docType] = $_FILES[$docType];
        }
    }
    if (count($files) < 2) {
        fail(422, 'Please upload both Clinic Trade / Medical License and Clinic Premises Registration proof.');
    }

    $uploaded = [];
    foreach ($files as $docType => $file) {
        $path = save_upload($file, 'verify', $clinic['uid']);
        db_query(
            "INSERT INTO verification_documents (uid, role, document_type, file_path, status) VALUES (?, 'clinic', ?, ?, 'pending')",
            [$clinic['uid'], $docType, $path]
        );
        $uploaded[] = $docType;
    }

    db_query("UPDATE clinics SET verification_status = 'pending', rejection_reason = NULL WHERE uid = ?", [$clinic['uid']]);
    respond(['status' => 'success', 'uploaded' => $uploaded]);
}

if ($action === 'invite_doctor') {
    $doctor = require_user();
    require_role($doctor, ['doctor'], true);
    $clinic = clinic_admin_required($doctor['uid']);
    if (!$clinic['is_verified']) {
        fail(403, 'Complete clinic verification before inviting doctors.');
    }

    $targetDocUid = text_input($_POST['doctor_uid'] ?? '', 100, true);
    $targetDoc = row(
        "SELECT uid, name, role, is_verified, account_status FROM users WHERE uid = ? AND role = 'doctor' AND is_verified = 1 AND account_status = 'active'",
        [$targetDocUid]
    );
    if (!$targetDoc) fail(404, 'Verified doctor account not found.');
    if (doctor_has_active_clinic($targetDocUid)) {
        fail(409, 'This doctor is already a member of a clinic. A doctor cannot join two clinics.');
    }

    db_query(
        "INSERT INTO clinic_members (clinic_uid, doctor_uid, member_role, can_manage_schedule, status, invited_by_uid, responded_at)
         VALUES (?, ?, 'doctor', 0, 'pending', ?, NULL)
         ON DUPLICATE KEY UPDATE status = IF(status = 'active', 'active', 'pending'), member_role = 'doctor', can_manage_schedule = 0, invited_by_uid = VALUES(invited_by_uid), responded_at = NULL",
        [$clinic['uid'], $targetDocUid, $doctor['uid']]
    );
    respond(['status' => 'success']);
}

if ($action === 'respond_invite') {
    $doctor = require_user();
    require_role($doctor, ['doctor'], true);
    $inviteId = (int)($_POST['invite_id'] ?? 0);
    $decision = enum_input($_POST['decision'] ?? '', ['accept', 'decline']);

    $conn->begin_transaction();
    $inv = row("SELECT * FROM clinic_members WHERE id = ? AND doctor_uid = ? AND status = 'pending' FOR UPDATE", [$inviteId, $doctor['uid']]);
    if (!$inv) {
        $conn->rollback();
        fail(404, 'Clinic invitation is no longer available.');
    }

    if ($decision === 'decline') {
        db_query("UPDATE clinic_members SET status = 'declined', responded_at = NOW() WHERE id = ?", [$inviteId]);
        $conn->commit();
        respond(['status' => 'success', 'decision' => 'declined']);
    }

    $existingActive = row("SELECT id, clinic_uid FROM clinic_members WHERE doctor_uid = ? AND status = 'active' LIMIT 1", [$doctor['uid']]);
    if ($existingActive) {
        $conn->rollback();
        fail(409, 'You are already a member of a clinic. A doctor cannot be a member of 2 clinics.');
    }

    db_query("UPDATE clinic_members SET status = 'active', responded_at = NOW() WHERE id = ?", [$inviteId]);
    $conn->commit();
    respond(['status' => 'success', 'decision' => 'accepted', 'clinic_uid' => $inv['clinic_uid']]);
}

if ($action === 'update_member_role') {
    $doctor = require_user();
    require_role($doctor, ['doctor'], true);
    $clinic = clinic_admin_required($doctor['uid']);
    if (!$clinic['is_verified']) fail(403, 'Clinic must be verified first.');

    $memberId = (int)($_POST['member_id'] ?? 0);
    $newRole = enum_input($_POST['member_role'] ?? 'doctor', ['admin', 'doctor']);
    $canSched = $newRole === 'admin' ? 1 : (filter_var($_POST['can_manage_schedule'] ?? false, FILTER_VALIDATE_BOOLEAN) ? 1 : 0);

    $target = row("SELECT * FROM clinic_members WHERE id = ? AND clinic_uid = ? AND status = 'active'", [$memberId, $clinic['uid']]);
    if (!$target) fail(404, 'Clinic member not found.');

    if ($target['member_role'] === 'admin' && $newRole === 'doctor') {
        $adminCount = (int)(row("SELECT COUNT(*) n FROM clinic_members WHERE clinic_uid = ? AND status = 'active' AND member_role = 'admin'", [$clinic['uid']])['n'] ?? 0);
        if ($adminCount <= 1) fail(422, 'Promote another doctor to Admin before stepping down as the sole Admin.');
    }

    db_query('UPDATE clinic_members SET member_role = ?, can_manage_schedule = ? WHERE id = ?', [$newRole, $canSched, $memberId]);
    respond(['status' => 'success']);
}

if ($action === 'remove_member') {
    $doctor = require_user();
    require_role($doctor, ['doctor'], true);
    $clinic = doctor_active_clinic($doctor['uid']);
    if (!$clinic) fail(404, 'Clinic membership not found.');

    $memberId = (int)($_POST['member_id'] ?? 0);
    $target = row("SELECT * FROM clinic_members WHERE id = ? AND clinic_uid = ? AND status IN ('active','pending')", [$memberId, $clinic['uid']]);
    if (!$target) fail(404, 'Member or invite not found.');

    $isSelf = $target['doctor_uid'] === $doctor['uid'];
    if (!$isSelf && $clinic['member_role'] !== 'admin') {
        fail(403, 'Only a clinic admin can remove other members.');
    }

    if ($target['status'] === 'active' && $target['member_role'] === 'admin') {
        $adminCount = (int)(row("SELECT COUNT(*) n FROM clinic_members WHERE clinic_uid = ? AND status = 'active' AND member_role = 'admin'", [$clinic['uid']])['n'] ?? 0);
        $totalActive = (int)(row("SELECT COUNT(*) n FROM clinic_members WHERE clinic_uid = ? AND status = 'active'", [$clinic['uid']])['n'] ?? 0);
        if ($adminCount <= 1 && $totalActive > 1) {
            fail(422, 'Promote another member to Admin before removing the sole Admin.');
        }
    }

    db_query("UPDATE clinic_members SET status = 'removed', responded_at = NOW() WHERE id = ?", [$memberId]);
    respond(['status' => 'success']);
}

if ($action === 'book_clinic') {
    $patient = require_user();
    require_role($patient, ['patient']);
    rate_limit('clinic-book:' . $patient['uid'], 25, 300);

    $clinicUid = text_input($_POST['clinic_uid'] ?? '', 64, true);
    $clinic = row("SELECT * FROM clinics WHERE uid = ? AND is_verified = 1 AND account_status = 'active'", [$clinicUid]);
    if (!$clinic) fail(404, 'Verified clinic unavailable.');

    $time = clinic_parse_time((string)($_POST['preferred_time'] ?? $_POST['time'] ?? ''));
    $notes = text_input($_POST['notes'] ?? '', 500);
    $serviceRequested = text_input($_POST['service_requested'] ?? '', 150);
    $prefDocUid = text_input($_POST['preferred_doctor_uid'] ?? '', 50);
    $prefDocName = null;
    if ($prefDocUid !== '') {
        $docRow = row(
            "SELECT u.uid, u.name FROM clinic_members cm JOIN users u ON u.uid = cm.doctor_uid WHERE cm.clinic_uid = ? AND cm.doctor_uid = ? AND cm.status = 'active' AND u.account_status = 'active'",
            [$clinicUid, $prefDocUid]
        );
        if (!$docRow) fail(422, 'Preferred doctor is not currently active in this clinic.');
        $prefDocName = $docRow['name'];
    } else {
        $prefDocUid = null;
    }

    if (row("SELECT id FROM clinic_appointments WHERE clinic_uid = ? AND patient_id = ? AND preferred_time = ? AND status IN ('pending','accepted')", [$clinicUid, $patient['uid'], $time])) {
        fail(409, 'You already have an appointment request with this clinic at that time.');
    }

    db_query(
        "INSERT INTO clinic_appointments (clinic_uid, patient_id, patient_name, assigned_doctor_uid, assigned_doctor_name, preferred_time, notes, service_requested, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending')",
        [$clinicUid, $patient['uid'], $patient['name'], $prefDocUid, $prefDocName, $time, $notes, $serviceRequested]
    );
    respond(['status' => 'success', 'booking_id' => (int)$conn->insert_id]);
}

if ($action === 'cancel_booking') {
    $patient = require_user();
    require_role($patient, ['patient']);
    $bookingId = (int)($_POST['booking_id'] ?? 0);
    $booking = row('SELECT * FROM clinic_appointments WHERE id = ? AND patient_id = ?', [$bookingId, $patient['uid']]);
    if (!$booking) fail(404, 'Clinic appointment not found.');
    if ($booking['status'] !== 'pending') fail(409, 'Only pending clinic requests can be cancelled.');
    db_query("UPDATE clinic_appointments SET status = 'cancelled' WHERE id = ?", [$bookingId]);
    respond(['status' => 'success']);
}

if ($action === 'update_booking') {
    $doctor = require_user();
    require_role($doctor, ['doctor'], true);
    $clinic = doctor_active_clinic($doctor['uid']);
    if (!$clinic || !$clinic['is_verified']) {
        fail(403, 'Verified clinic membership required.');
    }

    $bookingId = (int)($_POST['booking_id'] ?? 0);
    $booking = row('SELECT * FROM clinic_appointments WHERE id = ? AND clinic_uid = ?', [$bookingId, $clinic['uid']]);
    if (!$booking) fail(404, 'Clinic appointment not found.');

    $mode = enum_input($_POST['decision'] ?? '', ['accept', 'decline', 'schedule', 'complete']);
    $isAssignedDoctor = ($booking['assigned_doctor_uid'] ?? '') === $doctor['uid'];
    if (!$clinic['can_manage_clinic'] && !($mode === 'complete' && $isAssignedDoctor)) {
        fail(403, 'You are not authorized to manage clinic schedules.');
    }

    $assignedDocUid = text_input($_POST['assigned_doctor_uid'] ?? '', 50);
    $assignedDocName = null;
    if ($assignedDocUid !== '') {
        $docRow = row(
            "SELECT u.uid, u.name FROM clinic_members cm JOIN users u ON u.uid = cm.doctor_uid WHERE cm.clinic_uid = ? AND cm.doctor_uid = ? AND cm.status = 'active'",
            [$clinic['uid'], $assignedDocUid]
        );
        if (!$docRow) fail(422, 'Selected doctor is not an active member of this clinic.');
        $assignedDocName = $docRow['name'];
    }

    if ($mode === 'decline') {
        db_query(
            "UPDATE clinic_appointments SET status = 'declined', handled_by_uid = ? WHERE id = ?",
            [$doctor['uid'], $bookingId]
        );
    } elseif ($mode === 'accept') {
        $sched = trim((string)($_POST['scheduled_time'] ?? ''));
        $savedTime = $sched !== '' ? clinic_parse_time($sched) : $booking['preferred_time'];
        db_query(
            "UPDATE clinic_appointments SET status = 'accepted', scheduled_time = ?, assigned_doctor_uid = COALESCE(?, assigned_doctor_uid), assigned_doctor_name = COALESCE(?, assigned_doctor_name), handled_by_uid = ? WHERE id = ?",
            [$savedTime, $assignedDocUid !== '' ? $assignedDocUid : null, $assignedDocName, $doctor['uid'], $bookingId]
        );
    } elseif ($mode === 'complete') {
        if ($booking['status'] !== 'accepted') fail(409, 'Confirm the appointment before marking it completed.');
        $visitNotes = text_input($_POST['visit_notes'] ?? '', 1000);
        db_query(
            "UPDATE clinic_appointments SET status = 'completed', visit_notes = COALESCE(NULLIF(?, ''), visit_notes), handled_by_uid = ? WHERE id = ?",
            [$visitNotes, $doctor['uid'], $bookingId]
        );
    } else {
        if ($booking['status'] !== 'accepted') fail(409, 'Accept the clinic booking before rescheduling.');
        $savedTime = clinic_parse_time((string)($_POST['scheduled_time'] ?? ''));
        db_query(
            "UPDATE clinic_appointments SET scheduled_time = ?, assigned_doctor_uid = COALESCE(?, assigned_doctor_uid), assigned_doctor_name = COALESCE(?, assigned_doctor_name), handled_by_uid = ? WHERE id = ?",
            [$savedTime, $assignedDocUid !== '' ? $assignedDocUid : null, $assignedDocName, $doctor['uid'], $bookingId]
        );
    }
    respond(['status' => 'success']);
}

fail(400, 'Unknown clinic action.');
