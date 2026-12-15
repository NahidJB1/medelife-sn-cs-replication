<?php
require_once __DIR__ . '/db_connect.php';
require_once __DIR__ . '/crypto.php';
require_once __DIR__ . '/clinic_guard.php';
header('Content-Type: application/json');
$actor = require_user(true);
ensure_clinic_tables();

$action = $_GET['action'] ?? '';

if ($action === 'get_my_qr') {
    $verifiedDoctor = require_user();
    require_role($verifiedDoctor, ['doctor'], true);
    $token = doctor_qr_token($verifiedDoctor['uid'], user_qr_epoch($verifiedDoctor['uid']));
    respond([
        'status' => 'success',
        'qr_token' => $token,
        'qr_path' => 'find-doctors?qr=' . $token,
        'doctor' => [
            'uid' => $verifiedDoctor['uid'],
            'name' => $verifiedDoctor['name'],
            'specialist' => $verifiedDoctor['specialist'] ?? null,
            'degrees' => $verifiedDoctor['degrees'] ?? null,
            'address' => $verifiedDoctor['address'] ?? null,
            'time' => $verifiedDoctor['time'] ?? null,
            'profile_pic' => $verifiedDoctor['profile_pic'] ?? null,
            'is_verified' => (int)$verifiedDoctor['is_verified'],
        ],
    ]);
}

if ($action === 'resolve_qr') {
    rate_limit('qr-resolve:' . $actor['uid'], 40, 60);
    $token = text_input($_GET['token'] ?? '', 260, true);
    $docUid = verify_doctor_qr_token($token);
    if (!$docUid) fail(422, 'Invalid or expired MEDeLIFE doctor QR code.');
    if (verify_doctor_qr_token($token, user_qr_epoch($docUid)) === null) fail(422, 'This doctor QR code has been revoked. Please scan the current code.');
    $doctor = row(
        "SELECT u.uid, u.name, u.role, u.is_verified, u.verified_mac, u.profile_pic, u.specialist, u.degrees, u.institute, u.address, u.phone, u.time FROM users u WHERE u.uid=? AND u.role='doctor' AND u.is_verified=1 AND u.account_status='active' AND " . account_visible_sql('u'),
        [$docUid]
    );
    if (!$doctor || !is_user_verified_mac_valid($doctor)) fail(404, 'Doctor is currently unavailable.');
    if ($actor['role'] === 'patient' && is_doctor_blocked((string)$actor['uid'], $docUid)) {
        fail(422, 'Doctor unavailable.');
    }
    $doctor['is_verified'] = (int)$doctor['is_verified'];
    respond([
        'status' => 'success',
        'qr_token' => $token,
        'doctor' => $doctor,
    ]);
}

if ($action === 'get_directory') {
    $page = isset($_GET['page']) ? max(1,(int)$_GET['page']) : 1;
    $limit = isset($_GET['limit']) ? max(1,min(50,(int)$_GET['limit'])) : 15;
    $search = isset($_GET['search']) ? $conn->real_escape_string($_GET['search']) : '';
    $category = isset($_GET['category']) ? $conn->real_escape_string($_GET['category']) : 'all';
    $sort = isset($_GET['sort']) ? $conn->real_escape_string($_GET['sort']) : 'availability';
    $offset = ($page - 1) * $limit;

    $sql = "SELECT u.uid, u.name, u.specialist, u.chamber, u.address, u.time, u.profile_pic, u.is_verified FROM users u WHERE u.role = 'doctor' AND u.is_verified=1 AND u.account_status='active' AND " . account_visible_sql('u');
    $params = [];
    $types = "";

    if (!empty($search)) {
        $sql .= " AND (u.name LIKE ? OR u.specialist LIKE ? OR u.address LIKE ? OR COALESCE(u.chamber,'') LIKE ?)";
        $searchParam = "%{$search}%";
        $params[] = $searchParam;
        $params[] = $searchParam;
        $params[] = $searchParam;
        $params[] = $searchParam;
        $types .= "ssss";
    }

    if ($category !== 'all' && !empty($category)) {
        $sql .= " AND u.specialist LIKE ?";
        $catParam = "%{$category}%";
        $params[] = $catParam;
        $types .= "s";
    }

    if ($sort === 'name_asc') {
        $sql .= " ORDER BY u.name ASC";
    } else {
        $sql .= " ORDER BY u.uid DESC";
    }

    $sql .= " LIMIT ? OFFSET ?";
    $params[] = $limit;
    $params[] = $offset;
    $types .= "ii";

    $stmt = $conn->prepare($sql);
    if (!empty($params)) {
        $stmt->bind_param($types, ...$params);
    }
    $stmt->execute();
    $result = $stmt->get_result();
    $doctors = [];
    
    if ($result) {
        while($row = $result->fetch_assoc()) {
            $activeClinic = doctor_active_clinic($row['uid']);
            $row['chamber'] = trim((string)($row['chamber'] ?? '')) !== '' ? $row['chamber'] : ($row['address'] ?? '');
            $row['clinic_name'] = $activeClinic ? ($activeClinic['name'] ?? '') : '';
            $row['clinic_address'] = $activeClinic ? trim(implode(', ', array_filter([$activeClinic['address'] ?? '', $activeClinic['location'] ?? '']))) : '';
            $row['clinic_verified'] = $activeClinic ? (int)$activeClinic['is_verified'] : 0;
            $doctors[] = $row;
        }
    }

    // Return exactly the JSON format the JS file is expecting
    echo json_encode(["doctors" => $doctors]);
    exit;
}

fail(400, 'Unknown action.');
