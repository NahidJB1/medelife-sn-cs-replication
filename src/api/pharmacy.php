<?php
require_once __DIR__ . '/db_connect.php';
require_once __DIR__ . '/crypto.php';
require_once __DIR__ . '/pharmacy_guard.php';
header('Content-Type: application/json');

$actor = require_user(true);
ensure_pharmacy_tables();
$action = $_POST['action'] ?? $_GET['action'] ?? '';

if ($action === 'get_directory') {
    $page = max(1, (int)($_GET['page'] ?? 1));
    $limit = max(1, min(50, (int)($_GET['limit'] ?? 15)));
    $search = text_input($_GET['search'] ?? '', 100, false);
    $filter = text_input($_GET['filter'] ?? 'all', 60, false);
    $sort = text_input($_GET['sort'] ?? 'featured', 30, false);
    $offset = ($page - 1) * $limit;

    $sql = "SELECT u.uid, u.name, u.role, u.is_verified, u.reg_num, u.phone, u.address, u.time, u.profile_pic,
                   p.established_year, p.website, p.location, p.services, p.about, p.social_links
            FROM users u
            LEFT JOIN pharmacy_profiles p ON p.user_uid = u.uid
            WHERE u.role = 'pharmacy' AND u.is_verified = 1 AND u.account_status = 'active' AND " . account_visible_sql('u');
    $params = [];

    if ($search !== '') {
        $escaped = str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], $search);
        $like = '%' . $escaped . '%';
        $sql .= " AND (u.name LIKE ? OR COALESCE(u.address, '') LIKE ? OR COALESCE(p.location, '') LIKE ? OR COALESCE(p.services, '') LIKE ? OR COALESCE(u.reg_num, '') LIKE ?)";
        array_push($params, $like, $like, $like, $like, $like);
    }

    if ($filter !== '' && $filter !== 'all') {
        if ($filter === '24_7') {
            $sql .= " AND (LOWER(COALESCE(u.time, '')) LIKE '%24%' OR LOWER(COALESCE(p.services, '')) LIKE '%24/7%')";
        } else {
            $escapedFilter = str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], $filter);
            $fLike = '%' . $escapedFilter . '%';
            $sql .= " AND (COALESCE(p.services, '') LIKE ? OR COALESCE(p.location, '') LIKE ?)";
            array_push($params, $fLike, $fLike);
        }
    }

    $orderSql = match ($sort) {
        'name_asc' => ' ORDER BY u.name ASC',
        'oldest' => ' ORDER BY (p.established_year IS NULL) ASC, p.established_year ASC, u.name ASC',
        default => ' ORDER BY u.is_verified DESC, (p.established_year IS NULL) ASC, u.id DESC',
    };

    $sql .= $orderSql . ' LIMIT ? OFFSET ?';
    $params[] = $limit;
    $params[] = $offset;

    $rows = rows($sql, $params);
    $pharmacies = array_map(fn(array $r) => merge_pharmacy_profile_fields($r, $r), $rows);
    respond(['pharmacies' => $pharmacies, 'page' => $page]);
}

if ($action === 'get_public_profile') {
    $targetUid = text_input($_GET['uid'] ?? '', 100, true);
    $row = row(
        "SELECT u.uid, u.name, u.role, u.is_verified, u.account_status, u.reg_num, u.phone, u.address, u.time, u.profile_pic,
                u.sleep_until, u.deletion_scheduled_for, u.deleted_at,
                p.established_year, p.website, p.location, p.services, p.about, p.social_links
         FROM users u
         LEFT JOIN pharmacy_profiles p ON p.user_uid = u.uid
         WHERE u.uid = ? AND u.role = 'pharmacy'",
        [$targetUid]
    );
    $isOwnerOrAdmin = ($actor['uid'] === $targetUid || $actor['role'] === 'admin');
    $isHiddenLifecycle = $row && (!empty($row['deleted_at']) || !empty($row['deletion_scheduled_for']) || is_account_sleeping($row));
    if (!$row || ($row['account_status'] !== 'active') || $isHiddenLifecycle || (empty($row['is_verified']) && !$isOwnerOrAdmin)) {
        fail(404, 'Pharmacy profile unavailable.');
    }
    unset($row['account_status'], $row['sleep_until'], $row['deletion_scheduled_for'], $row['deleted_at']);
    $row['is_verified'] = (int)$row['is_verified'];
    respond(['status' => 'success', 'pharmacy' => merge_pharmacy_profile_fields($row, $row)]);
}

if ($action === 'list_rx_shares') {
    $patient = require_user();
    require_role($patient, ['patient']);
    $items = rows(
        "SELECT s.id, s.patient_uid, s.pharmacy_uid, s.report_id, s.access_code_enc, s.status, s.expires_at, s.created_at, s.revoked_at,
                ph.name AS pharmacy_name, ph.address AS pharmacy_address, ph.is_verified AS pharmacy_verified,
                pp.location AS pharmacy_location,
                r.doc_category AS report_title, r.doctor_name AS report_doctor, r.timestamp AS report_date
         FROM pharmacy_rx_shares s
         LEFT JOIN users ph ON ph.uid = s.pharmacy_uid
         LEFT JOIN pharmacy_profiles pp ON pp.user_uid = s.pharmacy_uid
         LEFT JOIN reports r ON r.id = s.report_id
         WHERE s.patient_uid = ?
         ORDER BY (s.status = 'active') DESC, s.created_at DESC, s.id DESC
         LIMIT 50",
        [$patient['uid']]
    );
    $now = time();
    foreach ($items as &$item) {
        $item['id'] = (int)$item['id'];
        $item['report_id'] = $item['report_id'] !== null ? (int)$item['report_id'] : null;
        $item['pharmacy_verified'] = $item['pharmacy_verified'] !== null ? (int)$item['pharmacy_verified'] : null;
        $item['access_code'] = !empty($item['access_code_enc']) ? decrypt_phi($item['access_code_enc'], 'rx_share:' . $patient['uid']) : null;
        unset($item['access_code_enc']);
        $expTs = !empty($item['expires_at']) ? strtotime((string)$item['expires_at']) : null;
        $item['is_expired'] = $expTs !== null && $expTs <= $now;
        $item['effective_status'] = in_array($item['status'], ['revoked', 'dispensed'], true) ? $item['status'] : ($item['is_expired'] ? 'expired' : 'active');
    }
    respond(['status' => 'success', 'shares' => $items]);
}

if ($action === 'create_rx_share') {
    require_post();
    $patient = require_user();
    require_role($patient, ['patient']);
    rate_limit('rx-share:' . $patient['uid'], 25, 300);

    $mode = enum_input($_POST['mode'] ?? 'code', ['code', 'direct']);
    $pharmacyUid = text_input($_POST['pharmacy_uid'] ?? '', 100, false);
    $reportIdRaw = trim((string)($_POST['report_id'] ?? ''));
    $reportId = null;
    if ($reportIdRaw !== '') {
        if (!ctype_digit($reportIdRaw) || (int)$reportIdRaw <= 0) fail(422, 'Invalid prescription selection.');
        $reportId = (int)$reportIdRaw;
        $report = row('SELECT id, patient_id, report_type, uploaded_by, privacy_level FROM reports WHERE id = ?', [$reportId]);
        if (!$report || $report['patient_id'] !== $patient['uid'] || $report['report_type'] !== 'Prescription' || ($report['uploaded_by'] ?? '') !== 'doctor' || ($report['privacy_level'] ?? 'all') === 'doctors_only') {
            fail(404, 'Selected prescription cannot be shared.');
        }
    }

    $ttlHours = (int)enum_input((string)($_POST['ttl_hours'] ?? ($mode === 'direct' ? '168' : '24')), ['24', '168', '720']);
    $expiresAt = gmdate('Y-m-d H:i:s', time() + ($ttlHours * 3600));

    $targetPharmacy = null;
    if ($mode === 'direct' || $pharmacyUid !== '') {
        if ($pharmacyUid === '') fail(422, 'Select a verified pharmacy to authorize.');
        $targetPharmacy = row("SELECT u.uid, u.name FROM users u WHERE u.uid = ? AND u.role = 'pharmacy' AND u.is_verified = 1 AND u.account_status = 'active' AND " . account_visible_sql('u'), [$pharmacyUid]);
        if (!$targetPharmacy) fail(404, 'Selected pharmacy is unavailable or not verified.');
    }

    if ($mode === 'direct') {
        $existing = $reportId === null
            ? row("SELECT id FROM pharmacy_rx_shares WHERE patient_uid=? AND pharmacy_uid=? AND report_id IS NULL AND access_code_hash IS NULL AND status='active' AND (expires_at IS NULL OR expires_at > NOW()) LIMIT 1", [$patient['uid'], $pharmacyUid])
            : row("SELECT id FROM pharmacy_rx_shares WHERE patient_uid=? AND pharmacy_uid=? AND report_id=? AND access_code_hash IS NULL AND status='active' AND (expires_at IS NULL OR expires_at > NOW()) LIMIT 1", [$patient['uid'], $pharmacyUid, $reportId]);
        if ($existing) {
            db_query('UPDATE pharmacy_rx_shares SET expires_at=? WHERE id=?', [$expiresAt, (int)$existing['id']]);
            refresh_rx_share_mac((int)$existing['id']);
            audit_record_access($patient, $patient['uid'], 'pharmacy_share_granted', (int)$existing['id'], 'Mode6_Pharm', 'ALLOW_200');
            respond([
                'status' => 'success',
                'share' => [
                    'id' => (int)$existing['id'],
                    'mode' => 'direct',
                    'pharmacy_uid' => $pharmacyUid,
                    'pharmacy_name' => $targetPharmacy['name'],
                    'report_id' => $reportId,
                    'access_code' => null,
                    'expires_at' => $expiresAt,
                ],
            ]);
        }
    }

    $plainCode = null;
    $codeHash = null;
    $codeEnc = null;
    if ($mode === 'code') {
        $plainCode = generate_rx_share_code();
        $codeHash = hash_rx_share_code($plainCode);
        $codeEnc = encrypt_phi($plainCode, 'rx_share:' . $patient['uid']);
    }

    $stmt = db_query(
        'INSERT INTO pharmacy_rx_shares (patient_uid, pharmacy_uid, report_id, access_code_hash, access_code_enc, status, expires_at) VALUES (?, ?, ?, ?, ?, \'active\', ?)',
        [$patient['uid'], $pharmacyUid !== '' ? $pharmacyUid : null, $reportId, $codeHash, $codeEnc, $expiresAt]
    );
    $shareId = (int)$stmt->insert_id;
    refresh_rx_share_mac($shareId);
    audit_record_access($patient, $patient['uid'], 'pharmacy_share_granted', $shareId ?: null, 'Mode6_Pharm', 'ALLOW_200');

    respond([
        'status' => 'success',
        'share' => [
            'id' => $shareId,
            'mode' => $mode,
            'pharmacy_uid' => $pharmacyUid !== '' ? $pharmacyUid : null,
            'pharmacy_name' => $targetPharmacy['name'] ?? null,
            'report_id' => $reportId,
            'access_code' => $plainCode,
            'expires_at' => $expiresAt,
        ],
    ]);
}

if ($action === 'revoke_rx_share') {
    require_post();
    $patient = require_user();
    require_role($patient, ['patient']);
    $shareId = (int)($_POST['share_id'] ?? 0);
    if ($shareId <= 0) fail(422, 'Share record is required.');
    $share = row("SELECT id, patient_uid, status FROM pharmacy_rx_shares WHERE id = ? AND patient_uid = ?", [$shareId, $patient['uid']]);
    if (!$share) fail(404, 'Prescription share not found.');
    if ($share['status'] !== 'revoked') {
        db_query("UPDATE pharmacy_rx_shares SET status = 'revoked', revoked_at = NOW() WHERE id = ? AND patient_uid = ?", [$shareId, $patient['uid']]);
        refresh_rx_share_mac($shareId);
        audit_record_access($patient, $patient['uid'], 'pharmacy_share_revoked', $shareId, 'Mode6_Pharm', 'DENY_404');
    }
    respond(['status' => 'success']);
}

if ($action === 'get_nearby') {
    ensure_pharmacy_tables();
    ensure_pharmacy_location_columns();
    $typeRaw = strtolower(text_input($_GET['type'] ?? 'all', 20, false));
    $type = in_array($typeRaw, ['pharmacy', 'pharmacies'], true) ? 'pharmacy'
        : (in_array($typeRaw, ['clinic', 'clinics', 'doctor', 'doctors'], true) ? 'clinic' : 'all');

    $rawLat = $_GET['lat'] ?? '';
    $rawLng = $_GET['lng'] ?? '';
    $refLat = normalize_geo_coordinate($rawLat, -90.0, 90.0);
    $refLng = normalize_geo_coordinate($rawLng, -180.0, 180.0);
    if ($refLat === false || $refLng === false || (($refLat === null) !== ($refLng === null))) {
        fail(422, 'Provide valid latitude and longitude coordinates.');
    }

    $explicitLocation = text_input($_GET['location'] ?? ($_GET['q'] ?? ''), 120, false);
    $locationQuery = $explicitLocation;
    $refSource = 'directory';

    if ($refLat !== null && $refLng !== null) {
        $refSource = 'browser_gps';
    } elseif ($actor['role'] !== 'guest' && $actor['latitude'] !== null && $actor['longitude'] !== null) {
        $refLat = (float)$actor['latitude'];
        $refLng = (float)$actor['longitude'];
        $refSource = 'profile_gps';
    }

    if ($explicitLocation !== '') {
        $refSource = ($refSource === 'browser_gps') ? 'gps_and_query' : 'query';
    } elseif ($actor['role'] !== 'guest') {
        $profileArea = trim(implode(' ', array_filter([
            $actor['area'] ?? '',
            $actor['road'] ?? '',
            $actor['address'] ?? '',
        ])));
        if ($profileArea !== '') {
            $locationQuery = $profileArea;
            if ($refSource === 'directory') $refSource = 'profile_address';
        }
    }

    $allItems = [];
    if ($type === 'all' || $type === 'pharmacy') {
        $pharmRows = rows(
            "SELECT u.uid, u.name, u.reg_num, u.phone, u.address, u.time, u.profile_pic, u.is_verified,
                    u.latitude, u.longitude, p.established_year, p.website, p.location, p.services, p.about, p.social_links
             FROM users u
             LEFT JOIN pharmacy_profiles p ON p.user_uid = u.uid
             WHERE u.role='pharmacy' AND u.is_verified=1 AND u.account_status='active' AND " . account_visible_sql('u') . "
             LIMIT 200"
        );
        foreach ($pharmRows as $pr) {
            $merged = merge_pharmacy_profile_fields($pr, $pr);
            $pLat = $pr['latitude'] !== null ? (float)$pr['latitude'] : null;
            $pLng = $pr['longitude'] !== null ? (float)$pr['longitude'] : null;
            $distKm = ($refLat !== null && $refLng !== null && $pLat !== null && $pLng !== null)
                ? haversine_distance_km($refLat, $refLng, $pLat, $pLng)
                : null;
            $score = $locationQuery !== ''
                ? location_match_score($locationQuery, [$merged['location'] ?? '', $merged['address'] ?? '', $merged['name'] ?? ''])
                : 0;
            $isNearby = ($distKm !== null && $distKm <= 50.0) || $score > 0;
            $allItems[] = $merged + [
                'entity_type' => 'pharmacy',
                'display_address' => ($merged['location'] ?: ($merged['address'] ?? '')),
                'latitude' => $pLat,
                'longitude' => $pLng,
                'distance_km' => $distKm,
                'location_score' => $score,
                'is_nearby' => $isNearby,
            ];
        }
    }

    if ($type === 'all' || $type === 'clinic') {
        require_once __DIR__ . '/clinic_guard.php';
        ensure_clinic_tables();
        $clinicRows = rows(
            "SELECT c.uid, c.name, c.phone, c.address, c.location, c.operating_hours, c.services,
                    c.is_verified, c.latitude, c.longitude
             FROM clinics c
             WHERE c.is_verified = 1 AND c.account_status = 'active'
             LIMIT 200"
        );
        foreach ($clinicRows as $cr) {
            $cLat = $cr['latitude'] !== null ? (float)$cr['latitude'] : null;
            $cLng = $cr['longitude'] !== null ? (float)$cr['longitude'] : null;
            $displayAddr = trim(implode(', ', array_filter([$cr['address'] ?? '', $cr['location'] ?? ''])));
            $distKm = ($refLat !== null && $refLng !== null && $cLat !== null && $cLng !== null)
                ? haversine_distance_km($refLat, $refLng, $cLat, $cLng)
                : null;
            $score = $locationQuery !== ''
                ? location_match_score($locationQuery, [
                    $cr['name'] ?? '',
                    $cr['location'] ?? '',
                    $cr['address'] ?? '',
                    $cr['services'] ?? '',
                ])
                : 0;
            $isNearby = ($distKm !== null && $distKm <= 50.0) || $score > 0;
            $allItems[] = [
                'entity_type' => 'clinic',
                'uid' => $cr['uid'],
                'name' => $cr['name'],
                'is_verified' => (int)$cr['is_verified'],
                'profile_pic' => null,
                'phone' => $cr['phone'] ?? '',
                'time' => $cr['operating_hours'] ?? '',
                'services' => $cr['services'] ?? '',
                'address' => $cr['address'] ?? '',
                'area' => $cr['location'] ?? '',
                'location' => $displayAddr,
                'display_address' => $displayAddr,
                'latitude' => $cLat,
                'longitude' => $cLng,
                'distance_km' => $distKm,
                'location_score' => $score,
                'is_nearby' => $isNearby,
            ];
        }
    }

    usort($allItems, function (array $a, array $b): int {
        if ($a['is_nearby'] !== $b['is_nearby']) {
            return $a['is_nearby'] ? -1 : 1;
        }
        if ($a['distance_km'] !== null && $b['distance_km'] !== null && $a['distance_km'] !== $b['distance_km']) {
            return $a['distance_km'] <=> $b['distance_km'];
        }
        if (($a['distance_km'] !== null) !== ($b['distance_km'] !== null)) {
            return $a['distance_km'] !== null ? -1 : 1;
        }
        if ($a['location_score'] !== $b['location_score']) {
            return $b['location_score'] <=> $a['location_score'];
        }
        return strcasecmp((string)($a['name'] ?? ''), (string)($b['name'] ?? ''));
    });

    $matched = array_values(array_filter($allItems, fn($it) => !empty($it['is_nearby'])));
    $fallback = [];
    $resultItems = $allItems;
    if ($explicitLocation !== '') {
        $resultItems = $matched;
        if (!$resultItems) {
            $fallback = array_slice($allItems, 0, 12);
        }
    }

    respond([
        'status' => 'success',
        'reference' => [
            'lat' => $refLat,
            'lng' => $refLng,
            'location' => $locationQuery,
            'source' => $refSource,
        ],
        'matched_count' => count($matched),
        'items' => $resultItems,
        'fallback_items' => $fallback,
    ]);
}

if ($action === 'get_or_create_rx_barcode') {
    require_post();
    require_role($actor, ['patient']);
    ensure_pharmacy_tables();
    $patientUid = $actor['uid'];
    $regenerate = (($_POST['regenerate'] ?? '') === '1');
    $rxRow = row(
        "SELECT COUNT(*) AS cnt FROM reports
         WHERE patient_id=? AND uploaded_by='doctor' AND report_type='Prescription'
           AND (privacy_level='all' OR privacy_level IS NULL)",
        [$patientUid]
    );
    $rxCount = (int)($rxRow['cnt'] ?? 0);

    if (!$regenerate) {
        $existing = row(
            "SELECT id, access_code_enc, expires_at
             FROM pharmacy_rx_shares
             WHERE patient_uid=? AND pharmacy_uid IS NULL AND report_id IS NULL
               AND status='active' AND (expires_at IS NULL OR expires_at > NOW())
               AND access_code_enc IS NOT NULL
             ORDER BY id DESC LIMIT 1",
            [$patientUid]
        );
        if ($existing) {
            try {
                $plain = decrypt_phi($existing['access_code_enc'], 'rx_share:' . $patientUid);
                if ($plain !== '') {
                    respond([
                        'status' => 'success',
                        'reused' => true,
                        'share_id' => (int)$existing['id'],
                        'access_code' => $plain,
                        'expires_at' => $existing['expires_at'],
                        'rx_count' => $rxCount,
                        'scope' => 'doctor_prescriptions_only',
                    ]);
                }
            } catch (Throwable $e) {
                // Issue a fresh barcode if existing ciphertext cannot be decrypted.
            }
        }
    } else {
        $toRev = rows("SELECT id FROM pharmacy_rx_shares WHERE patient_uid=? AND pharmacy_uid IS NULL AND report_id IS NULL AND status='active'", [$patientUid]);
        db_query(
            "UPDATE pharmacy_rx_shares SET status='revoked', revoked_at=NOW()
             WHERE patient_uid=? AND pharmacy_uid IS NULL AND report_id IS NULL AND status='active'",
            [$patientUid]
        );
        foreach ($toRev as $tr) refresh_rx_share_mac((int)$tr['id']);
    }

    $code = generate_rx_share_code();
    $hash = hash_rx_share_code($code);
    $enc = encrypt_phi($code, 'rx_share:' . $patientUid);
    $expBarcode = gmdate('Y-m-d H:i:s', time() + 86400);
    db_query(
        "INSERT INTO pharmacy_rx_shares (patient_uid, pharmacy_uid, report_id, access_code_hash, access_code_enc, status, expires_at)
         VALUES (?, NULL, NULL, ?, ?, 'active', ?)",
        [$patientUid, $hash, $enc, $expBarcode]
    );
    $created = row(
        "SELECT id, expires_at FROM pharmacy_rx_shares WHERE patient_uid=? AND access_code_hash=? ORDER BY id DESC LIMIT 1",
        [$patientUid, $hash]
    );
    if ($created) refresh_rx_share_mac((int)$created['id']);
    audit_record_access($actor, $patientUid, 'pharmacy_barcode_created', $created ? (int)$created['id'] : null, 'Mode6_Pharm', 'ALLOW_200');
    respond([
        'status' => 'success',
        'reused' => false,
        'share_id' => $created ? (int)$created['id'] : 0,
        'access_code' => $code,
        'expires_at' => $created['expires_at'] ?? null,
        'rx_count' => $rxCount,
        'scope' => 'doctor_prescriptions_only',
    ]);
}

if ($action === 'revoke_rx_barcode') {
    require_post();
    require_role($actor, ['patient']);
    ensure_pharmacy_tables();
    $patientUid = $actor['uid'];
    $toRevB = rows("SELECT id FROM pharmacy_rx_shares WHERE patient_uid=? AND pharmacy_uid IS NULL AND report_id IS NULL AND status='active'", [$patientUid]);
    db_query(
        "UPDATE pharmacy_rx_shares SET status='revoked', revoked_at=NOW()
         WHERE patient_uid=? AND pharmacy_uid IS NULL AND report_id IS NULL AND status='active'",
        [$patientUid]
    );
    foreach ($toRevB as $tr) refresh_rx_share_mac((int)$tr['id']);
    audit_record_access($actor, $patientUid, 'pharmacy_barcode_revoked', null, 'Mode6_Pharm', 'DENY_404');
    respond(['status' => 'success']);
}

if ($action === 'resolve_barcode') {
    require_post();
    require_role($actor, ['pharmacy'], true);
    ensure_pharmacy_tables();
    rate_limit('rx-barcode-scan:' . $actor['uid'], 20, 300);

    $code = normalize_rx_share_code(text_input($_POST['code'] ?? '', 40, true));
    if ($code === '') fail(422, 'Scan or enter a valid prescription barcode.');

    $nowSql = gmdate('Y-m-d H:i:s');
    $match = row(
        "SELECT s.*, u.uid, u.name, u.profile_pic
         FROM pharmacy_rx_shares s
         JOIN users u ON u.uid = s.patient_uid
         WHERE s.status='active'
           AND (s.expires_at IS NULL OR s.expires_at > ?)
           AND s.access_code_hash=?
           AND (s.pharmacy_uid IS NULL OR s.pharmacy_uid=?)
           AND u.role='patient' AND u.account_status='active'
         ORDER BY s.id DESC LIMIT 1",
        [$nowSql, hash_rx_share_code($code), $actor['uid']]
    );
    if (!$match || !rx_share_mac_valid($match)) {
        fail(404, 'Prescription barcode is invalid, revoked, or expired.');
    }

    $rxSql = "SELECT id, patient_id, doctor_id, doctor_name, doctor_details, doc_category,
                     report_type, uploaded_by, privacy_level, file_path, is_manual, row_version, content,
                     timestamp
              FROM reports
              WHERE patient_id=?
                AND uploaded_by='doctor'
                AND report_type='Prescription'
                AND (privacy_level='all' OR privacy_level IS NULL)";
    $rxParams = [$match['uid']];
    if (!empty($match['report_id'])) {
        $rxSql .= ' AND id=?';
        $rxParams[] = (int)$match['report_id'];
    }
    $rxSql .= ' ORDER BY timestamp DESC, id DESC';
    $prescriptions = rows($rxSql, $rxParams);
    foreach ($prescriptions as &$rx) {
        $rx['formatted_date'] = !empty($rx['timestamp']) ? date('M j, Y', strtotime((string)$rx['timestamp'])) : 'Recent';
        $rType = (string)($rx['report_type'] ?? 'Prescription');
        $rPriv = (string)($rx['privacy_level'] ?? 'all');
        $rIssuer = (string)($rx['uploaded_by'] ?? 'doctor');
        $rxId = (int)$rx['id'];
        $rxVer = (int)($rx['row_version'] ?? 1);
        if (!empty($rx['content'])) {
            $rx['content'] = decrypt_phi((string)$rx['content'], phi_report_context('content', (string)$rx['patient_id'], $rType, $rPriv, $rIssuer, $rxId, $rxVer));
        }
        if (!empty($rx['doctor_details'])) {
            $rx['doctor_details'] = decrypt_phi((string)$rx['doctor_details'], phi_report_context('doctor_details', (string)$rx['patient_id'], $rType, $rPriv, $rIssuer, $rxId, $rxVer));
        }
        if (!empty($rx['file_path']) && !str_starts_with((string)$rx['file_path'], 'api/file.php')) {
            $rx['file_path'] = 'api/file.php?path=' . rawurlencode((string)$rx['file_path']);
        }
    }
    unset($rx);

    audit_record_access($actor, $match['uid'], 'pharmacy_barcode_scan', !empty($match['report_id']) ? (int)$match['report_id'] : null, 'Mode6_Pharm', 'ALLOW_200');
    respond([
        'status' => 'success',
        'scope' => 'doctor_prescriptions_only',
        'patient' => [
            'uid' => $match['uid'],
            'name' => $match['name'],
            'profile_pic' => $match['profile_pic'] ?? null,
        ],
        'share' => [
            'id' => (int)$match['id'],
            'expires_at' => $match['expires_at'],
            'report_id' => !empty($match['report_id']) ? (int)$match['report_id'] : null,
        ],
        'prescriptions' => $prescriptions,
    ]);
}

if ($action === 'mark_dispensed') {
    require_post();
    require_role($actor, ['pharmacy'], true);
    ensure_pharmacy_tables();
    rate_limit('rx-dispense:' . $actor['uid'], 30, 300);

    $code = normalize_rx_share_code(text_input($_POST['code'] ?? '', 40, false));
    $shareId = (int)($_POST['share_id'] ?? 0);
    if ($code === '' && $shareId <= 0) {
        fail(422, 'Provide a valid prescription share ID or barcode to confirm dispensing.');
    }

    $nowSql = gmdate('Y-m-d H:i:s');
    if ($code !== '') {
        $share = row(
            "SELECT * FROM pharmacy_rx_shares
             WHERE access_code_hash=? AND (pharmacy_uid IS NULL OR pharmacy_uid=?)
               AND status='active' AND (expires_at IS NULL OR expires_at > ?)
             ORDER BY id DESC LIMIT 1",
            [hash_rx_share_code($code), $actor['uid'], $nowSql]
        );
    } else {
        $share = row(
            "SELECT * FROM pharmacy_rx_shares
             WHERE id=? AND pharmacy_uid=? AND status='active' AND (expires_at IS NULL OR expires_at > ?) LIMIT 1",
            [$shareId, $actor['uid'], $nowSql]
        );
    }
    if (!$share || !rx_share_mac_valid($share)) {
        fail(409, 'Prescription share has already been dispensed, revoked, or expired.');
    }

    $upd = db_query(
        "UPDATE pharmacy_rx_shares SET status='dispensed', dispensed_at=?, dispensed_by_pharmacy_uid=?
         WHERE id=? AND status='active' AND (expires_at IS NULL OR expires_at > ?)",
        [$nowSql, $actor['uid'], (int)$share['id'], $nowSql]
    );
    if ($upd->affected_rows < 1) {
        fail(409, 'Prescription share was already dispensed.');
    }
    refresh_rx_share_mac((int)$share['id']);
    audit_record_access($actor, (string)$share['patient_uid'], 'pharmacy_prescription_dispensed', $share['report_id'] !== null ? (int)$share['report_id'] : null, 'Mode6_Pharm', 'ALLOW_200');
    respond(['status' => 'success', 'share_id' => (int)$share['id'], 'dispensed_by' => $actor['uid']]);
}

fail(400, 'Unknown action.');
