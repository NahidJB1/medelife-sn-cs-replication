<?php
declare(strict_types=1);
date_default_timezone_set('UTC');
ini_set('display_errors', '0');
error_reporting(E_ALL);
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, private');
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: same-origin');
header('X-Frame-Options: DENY');
set_exception_handler(function (Throwable $e): void {
    error_log('MEDeLIFE request failure: ' . $e->getMessage());
    fail(500, 'The request could not be completed. Please try again.');
});
function fail(int $status, string $message): never {
    if (PHP_SAPI === 'cli' && (env_value('MEDELIFE_THROW_ON_FAIL') === '1' || defined('MEDELIFE_THROW_ON_FAIL'))) {
        throw new RuntimeException($message, $status);
    }
    if (PHP_SAPI==='cli') { fwrite(STDERR,$message.PHP_EOL); exit(1); }
    http_response_code($status);
    echo json_encode(['status' => 'error', 'message' => $message]); exit;
}
function respond(mixed $data): never { echo json_encode($data, JSON_INVALID_UTF8_SUBSTITUTE); exit; }
function env_value(string $key, string $default = ''): string {
    static $env_loaded = false;
    if (!$env_loaded) {
        $env_loaded = true;
        $env_file = __DIR__ . '/../.env';
        if (file_exists($env_file)) {
            $lines = file($env_file, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
            foreach ($lines as $line) {
                $line = trim($line);
                if ($line === '' || strpos($line, '#') === 0) continue;
                if (strpos($line, '=') !== false) {
                    list($name, $val) = explode('=', $line, 2);
                    $name = trim($name); $val = trim($val);
                    if (preg_match('/^(["\'])(.*)\1$/', $val, $m)) $val = $m[2];
                    $already_set = getenv($name) !== false || isset($_SERVER[$name]) || isset($_ENV[$name]);
                    if (!$already_set) {
                        $_SERVER[$name] = $val;
                        $_ENV[$name] = $val;
                        putenv("$name=$val");
                    }
                }
            }
        }
    }
    $val = getenv($key);
    if ($val !== false) return (string)$val;
    return (string)($_SERVER[$key] ?? ($_ENV[$key] ?? $default));
}
function session_boot(): void {
    if (session_status() === PHP_SESSION_ACTIVE) return;
    ini_set('session.use_strict_mode', '1'); ini_set('session.use_only_cookies', '1'); ini_set('session.gc_maxlifetime', '7200');
    session_set_cookie_params(['lifetime' => 0, 'path' => '/', 'httponly' => true,
        'secure' => (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || env_value('MEDELIFE_HTTPS') === '1', 'samesite' => 'Lax']);
    session_start();
    if (!isset($_SESSION['csrf_token'])) $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
}
session_boot();
function require_post(): void {
    if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'POST') { header('Allow: POST'); fail(405, 'Use POST for this action.'); }
    $token = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '';
    if (!is_string($token) || !hash_equals($_SESSION['csrf_token'], $token)) fail(403, 'Invalid security token. Refresh and try again.');
    if (($_SERVER['HTTP_SEC_FETCH_SITE'] ?? '') === 'cross-site') fail(403, 'Cross-site request refused.');
}
function db_query(string $sql, array $params = []): mysqli_stmt {
    global $conn;
    $stmt = $conn->prepare($sql);
    if ($params) {
        $types = implode('', array_map(fn($v) => is_int($v) ? 'i' : (is_float($v) ? 'd' : 's'), $params));
        $stmt->bind_param($types, ...$params);
    }
    $stmt->execute(); return $stmt;
}
function rows(string $sql, array $params = []): array { return db_query($sql, $params)->get_result()->fetch_all(MYSQLI_ASSOC); }
function row(string $sql, array $params = []): ?array { return db_query($sql, $params)->get_result()->fetch_assoc(); }
function count_multilingual_words(string $text): int {
    $text = trim($text);
    if ($text === '') return 0;
    // Count CJK ideographs/characters (each character represents roughly ~1 word / morpheme in Chinese/Japanese/Korean)
    $cjkCount = preg_match_all('/[\x{4e00}-\x{9fff}\x{3400}-\x{4dbf}\x{f900}-\x{faff}\x{3040}-\x{309f}\x{30a0}-\x{30ff}\x{ac00}-\x{d7af}]/u', $text);
    // Strip CJK characters and count space-separated words for all other languages (Latin, Arabic, Indic, Cyrillic, etc.)
    $nonCjkText = preg_replace('/[\x{4e00}-\x{9fff}\x{3400}-\x{4dbf}\x{f900}-\x{faff}\x{3040}-\x{309f}\x{30a0}-\x{30ff}\x{ac00}-\x{d7af}]/u', ' ', $text);
    $words = preg_split('/\s+/u', trim($nonCjkText), -1, PREG_SPLIT_NO_EMPTY);
    $cjkEquivalentWords = (int)ceil($cjkCount / 1.6);
    return count($words) + $cjkEquivalentWords;
}
function text_input(mixed $value, int $max = 1000, bool $required = false): string {
    if (!is_string($value)) fail(422, 'Invalid or oversized text.');
    $charLen = function_exists('mb_strlen') ? mb_strlen($value, 'UTF-8') : strlen($value);
    if ($charLen > $max) fail(422, 'Invalid or oversized text.');
    if (strlen($value) > ($max * 4)) fail(422, 'Invalid or oversized text.');
    $value = trim($value);
    if ($required && $value === '') fail(422, 'Please fill in the required fields.'); return $value;
}
function content_input(mixed $value, int $maxWords = 1024, bool $required = true): string {
    if (!is_string($value)) fail(422, 'Invalid content.');
    // 48KB byte ceiling accommodates 1024 words in any multibyte UTF-8 script safely within MySQL TEXT (64KB)
    if (strlen($value) > 49152) fail(422, 'Content exceeds the maximum byte limit.');
    $value = trim($value);
    if ($required && $value === '') fail(422, 'Please fill in the required fields.');
    $words = count_multilingual_words($value);
    if ($words > $maxWords) {
        fail(422, "Content exceeds the {$maxWords}-word limit (or language equivalent). Current: {$words} words.");
    }
    return $value;
}
function enum_input(mixed $value, array $allowed): string {
    if (!is_string($value) || !in_array($value, $allowed, true)) fail(422, 'Invalid option.'); return $value;
}
function object_input(mixed $value): array {
    if (is_string($value)) $value = json_decode($value, true);
    if (!is_array($value) || count($value) > 100) fail(422, 'Invalid settings.'); return $value;
}
function destroy_session(): void {
    $_SESSION = [];
    if (PHP_SAPI !== 'cli' && ini_get('session.use_cookies')) {
        $params = session_get_cookie_params();
        setcookie(session_name(), '', [
            'expires' => time() - 3600,
            'path' => $params['path'],
            'domain' => $params['domain'] ?? '',
            'secure' => $params['secure'],
            'httponly' => true,
            'samesite' => $params['samesite'] ?? 'Lax',
        ]);
    }
    if (session_status() === PHP_SESSION_ACTIVE) {
        session_destroy();
    }
}
function ensure_account_lifecycle_schema(): void {
    static $done = false;
    if ($done) return;
    $done = true;
    foreach ([
        'sleep_until' => 'DATETIME DEFAULT NULL',
        'deletion_scheduled_for' => 'DATETIME DEFAULT NULL',
        'deleted_at' => 'DATETIME DEFAULT NULL',
        'data_retention_until' => 'DATETIME DEFAULT NULL',
        'community_sleep_until' => 'DATETIME DEFAULT NULL',
    ] as $col => $def) {
        if (!row("SHOW COLUMNS FROM users LIKE '$col'")) {
            db_query("ALTER TABLE users ADD $col $def");
        }
    }
}
function account_visible_sql(string $alias = 'u'): string {
    ensure_account_lifecycle_schema();
    return "($alias.sleep_until IS NULL OR $alias.sleep_until <= NOW()) AND $alias.deletion_scheduled_for IS NULL AND $alias.deleted_at IS NULL";
}
function community_visible_sql(string $alias = 'u'): string {
    return account_visible_sql($alias) . " AND ($alias.community_sleep_until IS NULL OR $alias.community_sleep_until <= NOW())";
}
function is_account_sleeping(array $user): bool {
    return !empty($user['sleep_until']) && strtotime((string)$user['sleep_until']) > time();
}
function is_community_sleeping(array $user): bool {
    return is_account_sleeping($user) || (!empty($user['community_sleep_until']) && strtotime((string)$user['community_sleep_until']) > time());
}
function finalize_due_account_deletions(): void {
    ensure_account_lifecycle_schema();
    static $checked = false;
    if ($checked) return;
    $checked = true;
    $due = rows('SELECT uid, name, email, phone, national_id, address, road, area, em_name, em_phone, em_email, profile_pic, community_pic, community_cover FROM users WHERE deletion_scheduled_for IS NOT NULL AND deletion_scheduled_for <= NOW() AND deleted_at IS NULL LIMIT 20');
    if (!$due) return;
    global $conn;
    require_once __DIR__ . '/crypto.php';
    if (!function_exists('strip_pii_for_ai') && is_file(__DIR__ . '/ai_summary.php')) {
        if (!defined('MEDELIFE_AI_HELPERS_ONLY')) define('MEDELIFE_AI_HELPERS_ONLY', true);
        require_once __DIR__ . '/ai_summary.php';
    }
    foreach ($due as $u) {
        $dUid = (string)$u['uid'];
        $piiTokens = [];
        foreach (['name', 'email', 'phone', 'national_id', 'address', 'road', 'area', 'em_name', 'em_phone', 'em_email'] as $fKey) {
            $v = trim((string)($u[$fKey] ?? ''));
            if ($v !== '') {
                $piiTokens[] = $v;
                if (in_array($fKey, ['name', 'em_name'], true)) {
                    foreach (preg_split('/\s+/', $v) ?: [] as $part) {
                        if (strlen($part) >= 2) $piiTokens[] = $part;
                    }
                }
            }
        }
        $conn->begin_transaction();
        try {
            // Anonymize & deactivate non-clinical profile/community presence while scrubbing retained clinical records for 6-year retention.
            db_query('DELETE cl FROM comment_likes cl JOIN comments c ON c.id=cl.comment_id WHERE c.user_id=?', [$dUid]);
            db_query('DELETE FROM comment_likes WHERE user_id=?', [$dUid]);
            db_query('DELETE FROM likes WHERE user_id=?', [$dUid]);
            db_query('DELETE FROM saved_posts WHERE user_id=?', [$dUid]);
            db_query('DELETE FROM post_feedback WHERE user_uid=?', [$dUid]);
            db_query('DELETE FROM notifications WHERE recipient_uid=? OR sender_uid=?', [$dUid, $dUid]);
            db_query('DELETE FROM follows WHERE follower_uid=? OR followed_uid=?', [$dUid, $dUid]);
            db_query('DELETE FROM blocked_users WHERE user_uid=? OR blocked_uid=?', [$dUid, $dUid]);
            db_query('DELETE FROM community_preferences WHERE user_uid=?', [$dUid]);
            db_query('DELETE FROM user_profiles WHERE user_uid=?', [$dUid]);
            db_query('DELETE FROM comments WHERE user_id=?', [$dUid]);
            db_query('DELETE FROM posts WHERE author_id=?', [$dUid]);
            db_query('DELETE FROM messages WHERE sender_id=?', [$dUid]);
            db_query('DELETE FROM conversations WHERE sender_id=? OR recipient_id=?', [$dUid, $dUid]);
            db_query('DELETE FROM angel_connections WHERE patient_uid=? OR angel_uid=?', [$dUid, $dUid]);
            db_query('DELETE FROM emergency_requests WHERE patient_uid=? OR doctor_uid=?', [$dUid, $dUid]);
            if (row("SHOW TABLES LIKE 'family_connections'")) {
                db_query('DELETE FROM family_connections WHERE guardian_uid=? OR member_uid=?', [$dUid, $dUid]);
            }
            if (row("SHOW TABLES LIKE 'docs_pin_grants'")) {
                db_query('DELETE FROM docs_pin_grants WHERE patient_uid=? OR doctor_uid=?', [$dUid, $dUid]);
            }
            if (row("SHOW TABLES LIKE 'emergency_access_grants'")) {
                db_query('DELETE FROM emergency_access_grants WHERE patient_uid=? OR doctor_uid=?', [$dUid, $dUid]);
            }
            if (row("SHOW TABLES LIKE 'ai_document_extracts'")) {
                db_query('DELETE FROM ai_document_extracts WHERE patient_id=?', [$dUid]);
            }
            if (row("SHOW TABLES LIKE 'ai_summary_cache'")) {
                db_query('DELETE FROM ai_summary_cache WHERE patient_id=?', [$dUid]);
            }
            if (row("SHOW TABLES LIKE 'pharmacy_rx_shares'")) {
                db_query("UPDATE pharmacy_rx_shares SET status='revoked' WHERE patient_uid=? OR pharmacy_uid=?", [$dUid, $dUid]);
            }
            if (function_exists('strip_pii_for_ai')) {
                ensure_policy_integrity_schema();
                $patReports = rows('SELECT id, report_type, privacy_level, uploaded_by, row_version, content, doctor_details FROM reports WHERE patient_id=?', [$dUid]);
                foreach ($patReports as $pr) {
                    $rType = (string)($pr['report_type'] ?? '');
                    $rPriv = (string)($pr['privacy_level'] ?? 'all');
                    $rIssuer = (string)($pr['uploaded_by'] ?? '');
                    $newC = $pr['content'];
                    $newD = $pr['doctor_details'];
                    $prId = (int)$pr['id'];
                    $oldVer = (int)($pr['row_version'] ?? 1);
                    $newVer = $oldVer + 1;
                    $changedRow = false;
                    if (!empty($pr['content'])) {
                        try {
                            $plainC = decrypt_phi((string)$pr['content'], phi_report_context('content', $dUid, $rType, $rPriv, $rIssuer, $prId, $oldVer));
                            $newC = encrypt_phi(strip_pii_for_ai((string)$plainC, $piiTokens), phi_report_context('content', $dUid, $rType, $rPriv, $rIssuer, $prId, $newVer));
                            $changedRow = true;
                        } catch (Throwable) {}
                    }
                    if (!empty($pr['doctor_details'])) {
                        try {
                            $plainD = decrypt_phi((string)$pr['doctor_details'], phi_report_context('doctor_details', $dUid, $rType, $rPriv, $rIssuer, $prId, $oldVer));
                            $newD = encrypt_phi(strip_pii_for_ai((string)$plainD, $piiTokens), phi_report_context('doctor_details', $dUid, $rType, $rPriv, $rIssuer, $prId, $newVer));
                            $changedRow = true;
                        } catch (Throwable) {}
                    }
                    if ($changedRow) {
                        db_query('UPDATE reports SET content=?, doctor_details=?, row_version=? WHERE id=?', [$newC, $newD, $newVer, $prId]);
                    }
                }
            }
            $declinedAppts = rows("SELECT id FROM appointments WHERE (patient_id=? OR doctor_id=?)", [$dUid, $dUid]);
            db_query("UPDATE appointments SET status='declined', share_docs=0 WHERE (patient_id=? OR doctor_id=?) AND status='pending'", [$dUid, $dUid]);
            db_query('UPDATE appointments SET share_docs=0 WHERE patient_id=? OR doctor_id=?', [$dUid, $dUid]);
            foreach ($declinedAppts as $da) {
                refresh_appointment_mac((int)$da['id']);
            }
            db_query(
                "UPDATE users SET
                    name='Deleted Account',
                    email=?,
                    password='',
                    password_mac=NULL,
                    verified_mac=NULL,
                    account_status='banned',
                    profile_pic=NULL,
                    community_pic=NULL,
                    community_cover=NULL,
                    community_enabled=0,
                    sleep_until=NULL,
                    community_sleep_until=NULL,
                    deletion_scheduled_for=NULL,
                    deleted_at=NOW(),
                    data_retention_until=COALESCE(data_retention_until, DATE_ADD(NOW(), INTERVAL 6 YEAR)),
                    phone=NULL,
                    national_id=NULL,
                    address=NULL,
                    road=NULL,
                    area=NULL,
                    em_name=NULL,
                    em_phone=NULL,
                    em_email=NULL
                 WHERE uid=?",
                ['deleted_' . $dUid . '@deleted.local', $dUid]
            );
            $conn->commit();
        } catch (Throwable $e) {
            $conn->rollback();
            continue;
        }
        foreach (['profile_pic', 'community_pic', 'community_cover'] as $picCol) {
            $pPath = (string)($u[$picCol] ?? '');
            if ($pPath !== '') {
                if (!function_exists('delete_stored_file') && is_file(__DIR__ . '/uploads.php')) {
                    require_once __DIR__ . '/uploads.php';
                }
                if (function_exists('delete_stored_file')) delete_stored_file($pPath);
            }
        }
    }
}
function refresh_account_penalty(array $user): array {
    ensure_account_lifecycle_schema();
    finalize_due_account_deletions();
    if (in_array($user['account_status'] ?? '', ['suspended', 'restricted'], true) && !empty($user['penalty_expiration']) && strtotime($user['penalty_expiration']) <= time()) {
        db_query("UPDATE users SET account_status='active', status_reason=NULL, penalty_expiration=NULL, restricted_features=NULL WHERE uid=?", [$user['uid']]);
        $user['account_status'] = 'active';
        $user['status_reason'] = null;
        $user['penalty_expiration'] = null;
        $user['restricted_features'] = null;
    }
    if (!empty($user['sleep_until']) && strtotime((string)$user['sleep_until']) <= time()) {
        db_query('UPDATE users SET sleep_until=NULL WHERE uid=?', [$user['uid']]);
        $user['sleep_until'] = null;
    }
    if (!empty($user['community_sleep_until']) && strtotime((string)$user['community_sleep_until']) <= time()) {
        db_query('UPDATE users SET community_sleep_until=NULL WHERE uid=?', [$user['uid']]);
        $user['community_sleep_until'] = null;
    }
    return $user;
}
function verify_user_password(string $password, ?array $user): bool {
    static $dummyArgon = '$argon2id$v=19$m=65536,t=4,p=1$ZnB0LmlkUE5WZjhBSWRHRw$CKupNbkywkz/zvig+2mVusWZCHifg7srFRjDmYfiDV8';
    $hasHash = $user && is_string($user['password'] ?? null) && $user['password'] !== '';
    $hash = $hasHash ? $user['password'] : $dummyArgon;
    $valid = password_verify($password, $hash);
    if (!$user || !$hasHash || !$valid) {
        return false;
    }
    require_once __DIR__ . '/crypto.php';
    $mac = (string)($user['password_mac'] ?? '');
    if ($mac === '' || !hash_equals(policy_password_mac((string)$user['uid'], (string)$user['password']), $mac)) {
        return false;
    }
    return true;
}
function login_user(array $user): void {
    session_regenerate_id(true);
    $_SESSION = ['is_logged_in' => true, 'user_uid' => $user['uid'], 'user_role' => $user['role'],
        'user_name' => $user['name'], 'created' => time(), 'last_seen' => time(),
        'password_stamp' => hash('sha256', $user['password'] ?? ''), 'csrf_token' => bin2hex(random_bytes(32))];
}
function require_user(bool $guest = false): array {
    if (empty($_SESSION['is_logged_in']) || empty($_SESSION['user_uid'])) fail(401, 'Please sign in.');
    if (time() - ($_SESSION['last_seen'] ?? 0) > 7200 || time() - ($_SESSION['created'] ?? 0) > 43200) { destroy_session(); fail(401, 'Your session expired. Please sign in.'); }
    $_SESSION['last_seen'] = time();
    if (($_SESSION['user_role'] ?? '') === 'guest') {
        if (!$guest) fail(403, 'Create an account to use this feature.');
        return ['uid' => $_SESSION['user_uid'], 'role' => 'guest', 'name' => 'Guest Visitor', 'is_verified' => 0, 'profile_pic' => null, 'community_pic' => null, 'community_cover' => null, 'community_enabled' => 1];
    }
    $user = row('SELECT * FROM users WHERE uid = ?', [$_SESSION['user_uid']]);
    if (!$user || !hash_equals($_SESSION['password_stamp'] ?? '', hash('sha256', $user['password']))) { destroy_session(); fail(401, 'Please sign in again.'); }
    $user = refresh_account_penalty($user);
    if (!empty($user['deleted_at']) || !empty($user['deletion_scheduled_for'])) { destroy_session(); fail(403, 'This account is deactivated or deleted.'); }
    if (is_account_sleeping($user)) { destroy_session(); fail(403, 'Your account is currently in Sleep Mode until ' . $user['sleep_until'] . ' UTC.'); }
    if (in_array($user['account_status'], ['banned', 'suspended'], true)) { destroy_session(); fail(403, 'This account is not active. Contact support.'); }
    $_SESSION['user_role'] = $user['role']; $_SESSION['user_name'] = $user['name'];
    $GLOBALS['actor'] = $user; return $user;
}
function ensure_policy_integrity_schema(): void {
    static $done = false;
    if ($done) return;
    $done = true;
    require_once __DIR__ . '/crypto.php';
    if (row("SHOW TABLES LIKE 'users'")) {
        foreach (['verified_mac', 'password_mac', 'docs_pin_mac', 'blocked_doctors_mac'] as $col) {
            if (!row("SHOW COLUMNS FROM users LIKE '$col'")) {
                db_query("ALTER TABLE users ADD COLUMN $col CHAR(64) DEFAULT NULL");
            }
        }
    }
    if (row("SHOW TABLES LIKE 'reports'")) {
        if (!row("SHOW COLUMNS FROM reports LIKE 'row_version'")) {
            db_query('ALTER TABLE reports ADD COLUMN row_version INT NOT NULL DEFAULT 1');
        }
        if (!row("SHOW COLUMNS FROM reports LIKE 'file_sha256'")) {
            db_query('ALTER TABLE reports ADD COLUMN file_sha256 CHAR(64) DEFAULT NULL');
        }
    }
    if (row("SHOW TABLES LIKE 'appointments'") && !row("SHOW COLUMNS FROM appointments LIKE 'appt_mac'")) {
        db_query('ALTER TABLE appointments ADD COLUMN appt_mac CHAR(64) DEFAULT NULL');
    }
    if (row("SHOW TABLES LIKE 'angel_connections'") && !row("SHOW COLUMNS FROM angel_connections LIKE 'conn_mac'")) {
        db_query('ALTER TABLE angel_connections ADD COLUMN conn_mac CHAR(64) DEFAULT NULL');
    }
}
function require_role(array $user, array $roles, bool $verified = false): void {
    if (!in_array($user['role'], $roles, true)) {
        fail(403, 'You do not have permission to use this feature.');
    }
    if ($verified) {
        if (empty($user['is_verified'])) {
            fail(403, 'You do not have permission to use this feature.');
        }
        ensure_policy_integrity_schema();
        $vMac = (string)($user['verified_mac'] ?? '');
        if ($vMac === '' || !hash_equals(policy_verified_mac((string)$user['uid'], (string)$user['role'], 1), $vMac)) {
            fail(403, 'You do not have permission to use this feature.');
        }
    }
}
function is_user_verified_mac_valid(array $u): bool {
    if (empty($u['is_verified'])) return false;
    $vMac = (string)($u['verified_mac'] ?? '');
    if ($vMac === '') return false;
    require_once __DIR__ . '/crypto.php';
    return hash_equals(policy_verified_mac((string)$u['uid'], (string)$u['role'], 1), $vMac);
}
function refresh_blocked_doctors_mac(string $patientUid): string {
    ensure_policy_integrity_schema();
    $rowsList = rows('SELECT doctor_uid FROM blocked_doctors WHERE patient_uid=?', [$patientUid]);
    $uids = array_map(static fn(array $r): string => (string)$r['doctor_uid'], $rowsList);
    $mac = policy_blocked_doctors_mac($patientUid, $uids);
    db_query('UPDATE users SET blocked_doctors_mac=? WHERE uid=?', [$mac, $patientUid]);
    return $mac;
}
function is_doctor_blocked(string $patientUid, string $doctorUid): bool {
    ensure_policy_integrity_schema();
    $patRow = row('SELECT blocked_doctors_mac FROM users WHERE uid=? LIMIT 1', [$patientUid]);
    $rowsList = rows('SELECT doctor_uid FROM blocked_doctors WHERE patient_uid=?', [$patientUid]);
    $uids = array_map(static fn(array $r): string => (string)$r['doctor_uid'], $rowsList);
    $storedMac = (string)($patRow['blocked_doctors_mac'] ?? '');
    $expectedMac = policy_blocked_doctors_mac($patientUid, $uids);
    if ($storedMac === '' || !hash_equals($expectedMac, $storedMac)) {
        // Fail closed on tampered or missing blocked-doctors list MAC.
        return true;
    }
    return in_array($doctorUid, $uids, true);
}
function refresh_appointment_mac(int $apptId): void {
    ensure_policy_integrity_schema();
    $a = row('SELECT patient_id, doctor_id, status, share_docs, request_date FROM appointments WHERE id=? LIMIT 1', [$apptId]);
    if (!$a) return;
    $mac = policy_appointment_mac(
        (string)$a['patient_id'],
        (string)$a['doctor_id'],
        (string)$a['status'],
        (int)$a['share_docs'],
        (string)$a['request_date']
    );
    db_query('UPDATE appointments SET appt_mac=? WHERE id=?', [$mac, $apptId]);
}
function appointment_mac_valid(array $appt): bool {
    $mac = (string)($appt['appt_mac'] ?? '');
    if ($mac === '') return false;
    require_once __DIR__ . '/crypto.php';
    return hash_equals(
        policy_appointment_mac(
            (string)$appt['patient_id'],
            (string)$appt['doctor_id'],
            (string)$appt['status'],
            (int)$appt['share_docs'],
            (string)$appt['request_date']
        ),
        $mac
    );
}
function refresh_angel_conn_mac(int $connId): void {
    ensure_policy_integrity_schema();
    $c = row('SELECT patient_uid, angel_uid, status FROM angel_connections WHERE id=? LIMIT 1', [$connId]);
    if (!$c) return;
    $mac = hash_hmac('sha256', phi_encode_fields(['MEDELIFE-POL:ang:v1', (string)$c['patient_uid'], (string)$c['angel_uid'], (string)$c['status']]), policy_mac_key());
    db_query('UPDATE angel_connections SET conn_mac=? WHERE id=?', [$mac, $connId]);
}
function angel_conn_mac_valid(array $c): bool {
    $mac = (string)($c['conn_mac'] ?? '');
    if ($mac === '') return false;
    require_once __DIR__ . '/crypto.php';
    $expected = hash_hmac('sha256', phi_encode_fields(['MEDELIFE-POL:ang:v1', (string)$c['patient_uid'], (string)$c['angel_uid'], (string)$c['status']]), policy_mac_key());
    return hash_equals($expected, $mac);
}
function require_feature(array $user, string $feature): void {
    $restricted = json_decode($user['restricted_features'] ?? '[]', true) ?: [];
    if (($user['account_status'] ?? '') === 'restricted' && (in_array($feature, $restricted, true) || !empty($restricted[$feature]) || in_array('all', $restricted, true))) fail(403, 'This feature is restricted for your account.');
}
function ensure_docs_pin_schema(): void {
    static $ready = false;
    if ($ready) return;
    $ready = true;
    foreach ([
        'docs_pin_hash' => 'VARCHAR(255) DEFAULT NULL',
        'docs_pin_updated_at' => 'DATETIME DEFAULT NULL',
        'docs_pin_epoch' => 'INT NOT NULL DEFAULT 0',
        'docs_pin_failed_attempts' => 'INT NOT NULL DEFAULT 0',
        'docs_pin_locked_at' => 'DATETIME DEFAULT NULL',
    ] as $col => $def) {
        if (!row("SHOW COLUMNS FROM users LIKE '$col'")) {
            db_query("ALTER TABLE users ADD $col $def");
        }
    }
    if (!row("SHOW TABLES LIKE 'docs_pin_grants'")) {
        db_query('CREATE TABLE IF NOT EXISTS docs_pin_grants (id INT AUTO_INCREMENT PRIMARY KEY, patient_uid VARCHAR(50) NOT NULL, doctor_uid VARCHAR(50) NOT NULL, pin_epoch INT NOT NULL DEFAULT 0, granted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, expires_at DATETIME NOT NULL, revoked_at DATETIME DEFAULT NULL, UNIQUE KEY uniq_patient_doctor (patient_uid, doctor_uid), INDEX idx_expires (expires_at)) ENGINE=InnoDB');
    } else {
        if (!row("SHOW COLUMNS FROM docs_pin_grants LIKE 'pin_epoch'")) {
            db_query('ALTER TABLE docs_pin_grants ADD COLUMN pin_epoch INT NOT NULL DEFAULT 0');
        }
        if (!row("SHOW COLUMNS FROM docs_pin_grants LIKE 'revoked_at'")) {
            db_query('ALTER TABLE docs_pin_grants ADD COLUMN revoked_at DATETIME DEFAULT NULL');
        }
        if (!row("SHOW COLUMNS FROM docs_pin_grants LIKE 'grant_mac'")) {
            db_query('ALTER TABLE docs_pin_grants ADD COLUMN grant_mac CHAR(64) DEFAULT NULL');
        }
    }
    ensure_policy_integrity_schema();
}
function validate_docs_pin(string $pin): string {
    $pin = trim($pin);
    if (!preg_match('/^\d{6}$/', $pin)) {
        fail(422, 'Emergency Privacy PIN must be exactly 6 numeric digits (e.g. 787898).');
    }
    return $pin;
}
function has_docs_pin_grant(string $patientUid, string $doctorUid): bool {
    ensure_docs_pin_schema();
    if (is_doctor_blocked($patientUid, $doctorUid)) {
        return false;
    }
    $nowSql = gmdate('Y-m-d H:i:s');
    $grant = row(
        'SELECT id, pin_epoch, expires_at, grant_mac FROM docs_pin_grants WHERE patient_uid=? AND doctor_uid=? AND revoked_at IS NULL AND expires_at > ? LIMIT 1',
        [$patientUid, $doctorUid, $nowSql]
    );
    if (!$grant) return false;
    $gMac = (string)($grant['grant_mac'] ?? '');
    if ($gMac === '' || !hash_equals(policy_pin_grant_mac($patientUid, $doctorUid, (int)$grant['pin_epoch'], (string)$grant['expires_at']), $gMac)) {
        return false;
    }
    $u = row('SELECT docs_pin_hash, docs_pin_epoch, docs_pin_mac, docs_pin_locked_at FROM users WHERE uid=? LIMIT 1', [$patientUid]);
    if (!$u || empty($u['docs_pin_hash']) || !empty($u['docs_pin_locked_at'])) return false;
    $uPinEpoch = (int)($u['docs_pin_epoch'] ?? 0);
    $uPinMac = (string)($u['docs_pin_mac'] ?? '');
    if ($uPinMac === '' || !hash_equals(policy_docs_pin_mac($patientUid, $uPinEpoch, (string)$u['docs_pin_hash']), $uPinMac)) {
        return false;
    }
    return (int)$grant['pin_epoch'] === $uPinEpoch;
}
function revoke_docs_pin_grants(string $patientUid, ?string $doctorUid = null): void {
    ensure_docs_pin_schema();
    if ($doctorUid !== null && $doctorUid !== '') {
        db_query('UPDATE docs_pin_grants SET revoked_at=NOW() WHERE patient_uid=? AND doctor_uid=? AND revoked_at IS NULL', [$patientUid, $doctorUid]);
    } else {
        db_query('UPDATE docs_pin_grants SET revoked_at=NOW() WHERE patient_uid=? AND revoked_at IS NULL', [$patientUid]);
    }
}
function ensure_qr_epoch_schema(): void {
    static $done = false;
    if ($done) return;
    $done = true;
    foreach ([
        'qr_epoch' => 'INT NOT NULL DEFAULT 0',
        'family_qr_epoch' => 'INT NOT NULL DEFAULT 0',
        'vital_card_epoch' => 'INT NOT NULL DEFAULT 0',
    ] as $col => $def) {
        if (!row("SHOW COLUMNS FROM users LIKE '$col'")) {
            db_query("ALTER TABLE users ADD COLUMN $col $def");
        }
    }
    if (!row("SHOW TABLES LIKE 'used_qr_nonces'")) {
        db_query('CREATE TABLE IF NOT EXISTS used_qr_nonces (jti CHAR(32) PRIMARY KEY, domain VARCHAR(40) NOT NULL, expires_at DATETIME NOT NULL, consumed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, INDEX idx_used_qr_exp (expires_at)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4');
    }
}
function user_qr_epoch(string $uid): int {
    ensure_qr_epoch_schema();
    $r = row('SELECT qr_epoch FROM users WHERE uid=? LIMIT 1', [$uid]);
    return (int)($r['qr_epoch'] ?? 0);
}
function rotate_user_qr_epoch(string $uid): int {
    ensure_qr_epoch_schema();
    db_query('UPDATE users SET qr_epoch = qr_epoch + 1 WHERE uid=?', [$uid]);
    return user_qr_epoch($uid);
}
function user_family_qr_epoch(string $uid): int {
    ensure_qr_epoch_schema();
    $r = row('SELECT family_qr_epoch FROM users WHERE uid=? LIMIT 1', [$uid]);
    return (int)($r['family_qr_epoch'] ?? 0);
}
function rotate_user_family_qr_epoch(string $uid): int {
    ensure_qr_epoch_schema();
    db_query('UPDATE users SET family_qr_epoch = family_qr_epoch + 1 WHERE uid=?', [$uid]);
    return user_family_qr_epoch($uid);
}
function ensure_vital_card_schema(): void {
    static $done = false;
    if ($done) return;
    $done = true;
    ensure_qr_epoch_schema();
    foreach ([
        'vital_card_enabled' => 'TINYINT(1) NOT NULL DEFAULT 0',
        'emergency_allergies' => 'VARCHAR(500) DEFAULT NULL',
        'emergency_medications' => 'VARCHAR(500) DEFAULT NULL',
        'emergency_notice' => 'VARCHAR(500) DEFAULT NULL',
    ] as $col => $def) {
        if (!row("SHOW COLUMNS FROM users LIKE '$col'")) {
            db_query("ALTER TABLE users ADD COLUMN $col $def");
        }
    }
}
function user_vital_card_epoch(string $uid): int {
    ensure_vital_card_schema();
    $r = row('SELECT vital_card_epoch FROM users WHERE uid=? LIMIT 1', [$uid]);
    return (int)($r['vital_card_epoch'] ?? 0);
}
function rotate_user_vital_card_epoch(string $uid): int {
    ensure_vital_card_schema();
    db_query('UPDATE users SET vital_card_epoch = vital_card_epoch + 1 WHERE uid=?', [$uid]);
    return user_vital_card_epoch($uid);
}
function consume_qr_nonce(string $jti, string $domain, int $expUnix): bool {
    ensure_qr_epoch_schema();
    if (!preg_match('/^[a-f0-9]{16,32}$/', $jti)) return false;
    $expSql = gmdate('Y-m-d H:i:s', max(time() + 60, $expUnix));
    $stmt = db_query('INSERT IGNORE INTO used_qr_nonces (jti, domain, expires_at) VALUES (?, ?, ?)', [$jti, $domain, $expSql]);
    return $stmt->affected_rows === 1;
}
function ensure_emergency_grants_schema(): void {
    static $ready = false;
    if ($ready) return;
    $ready = true;
    ensure_policy_integrity_schema();
    if (!row("SHOW TABLES LIKE 'emergency_access_grants'")) {
        db_query('CREATE TABLE IF NOT EXISTS emergency_access_grants (id INT AUTO_INCREMENT PRIMARY KEY, request_id INT DEFAULT NULL, patient_uid VARCHAR(50) NOT NULL, doctor_uid VARCHAR(50) NOT NULL, approved_by_angel_uid VARCHAR(50) NOT NULL, granted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, expires_at DATETIME NOT NULL, revoked_at DATETIME DEFAULT NULL, grant_mac CHAR(64) DEFAULT NULL, UNIQUE KEY uniq_emergency_patient_doctor (patient_uid, doctor_uid), INDEX idx_emergency_expires (expires_at)) ENGINE=InnoDB');
    } elseif (!row("SHOW COLUMNS FROM emergency_access_grants LIKE 'grant_mac'")) {
        db_query('ALTER TABLE emergency_access_grants ADD COLUMN grant_mac CHAR(64) DEFAULT NULL');
    }
}
function has_emergency_access_grant(string $patientUid, string $doctorUid): bool {
    ensure_emergency_grants_schema();
    if (is_doctor_blocked($patientUid, $doctorUid)) {
        return false;
    }
    $nowSql = gmdate('Y-m-d H:i:s');
    $grant = row(
        'SELECT id, approved_by_angel_uid, expires_at, grant_mac FROM emergency_access_grants WHERE patient_uid=? AND doctor_uid=? AND revoked_at IS NULL AND expires_at > ? LIMIT 1',
        [$patientUid, $doctorUid, $nowSql]
    );
    if (!$grant || empty($grant['approved_by_angel_uid'])) return false;
    $gMac = (string)($grant['grant_mac'] ?? '');
    if ($gMac === '' || !hash_equals(policy_emergency_grant_mac($patientUid, $doctorUid, (string)$grant['approved_by_angel_uid'], (string)$grant['expires_at']), $gMac)) {
        return false;
    }
    $ang = row(
        "SELECT id, patient_uid, angel_uid, status, conn_mac FROM angel_connections WHERE patient_uid=? AND angel_uid=? AND status='accepted' LIMIT 1",
        [$patientUid, (string)$grant['approved_by_angel_uid']]
    );
    return (bool)$ang && angel_conn_mac_valid($ang);
}
function revoke_emergency_access_grants(string $patientUid, ?string $doctorUid = null, ?string $approvedByAngelUid = null): void {
    ensure_emergency_grants_schema();
    if ($approvedByAngelUid !== null && $approvedByAngelUid !== '') {
        db_query('UPDATE emergency_access_grants SET revoked_at=NOW() WHERE patient_uid=? AND approved_by_angel_uid=? AND revoked_at IS NULL', [$patientUid, $approvedByAngelUid]);
    } elseif ($doctorUid !== null && $doctorUid !== '') {
        db_query('UPDATE emergency_access_grants SET revoked_at=NOW() WHERE patient_uid=? AND doctor_uid=? AND revoked_at IS NULL', [$patientUid, $doctorUid]);
    } else {
        db_query('UPDATE emergency_access_grants SET revoked_at=NOW() WHERE patient_uid=? AND revoked_at IS NULL', [$patientUid]);
    }
}
function require_patient_access(array $user, string $patient): void {
    if ($user['uid'] === $patient && $user['role'] === 'patient') return;
    require_role($user, ['doctor'], true);
    if (is_doctor_blocked($patient, (string)$user['uid'])) fail(403, 'The patient has not granted access to these records.');
    if (has_docs_pin_grant($patient, (string)$user['uid'])) return;
    if (has_emergency_access_grant($patient, (string)$user['uid'])) return;
    $latest = row('SELECT id, patient_id, doctor_id, status, share_docs, request_date, appt_mac FROM appointments WHERE patient_id=? AND doctor_id=? ORDER BY request_date DESC, id DESC LIMIT 1', [$patient, $user['uid']]);
    if ($latest && (!appointment_mac_valid($latest) || ($latest['status'] ?? '') === 'declined')) fail(403, 'The patient has not granted access to these records.');
    $cutoffSql = gmdate('Y-m-d H:i:s', time() - 30 * 86400);
    $latestAccepted = row("SELECT id, patient_id, doctor_id, status, share_docs, request_date, appt_mac FROM appointments WHERE patient_id=? AND doctor_id=? AND status='accepted' AND request_date >= ? ORDER BY request_date DESC, id DESC LIMIT 1", [$patient, $user['uid'], $cutoffSql]);
    if (!$latestAccepted || !appointment_mac_valid($latestAccepted) || (int)$latestAccepted['share_docs'] !== 1) fail(403, 'The patient has not granted access to these records.');
}
function ensure_rate_limit_table(): void {
    $exists = row("SHOW TABLES LIKE 'request_limits'");
    if (!$exists) {
        db_query('CREATE TABLE IF NOT EXISTS request_limits (bucket CHAR(64) PRIMARY KEY, window_id BIGINT NOT NULL, hits INT NOT NULL) ENGINE=InnoDB');
    }
}
function rate_limit(string $bucket, int $limit, int $seconds): void {
    ensure_rate_limit_table();
    $key = hash('sha256', $bucket); $window = intdiv(time(), $seconds);
    db_query('INSERT INTO request_limits (bucket, window_id, hits) VALUES (?, ?, 1) ON DUPLICATE KEY UPDATE hits=IF(window_id=VALUES(window_id),hits+1,1), window_id=VALUES(window_id)', [$key, $window]);
    $count = row('SELECT hits FROM request_limits WHERE bucket=?', [$key]);
    if ((int)$count['hits'] > $limit) { header('Retry-After: ' . $seconds); fail(429, 'Too many requests. Please try again later.'); }
}
function public_user(array $u): array {
    $data = array_intersect_key($u, array_flip(['uid','name','role','profile_pic','community_pic','community_cover','community_enabled','community_sleep_until','is_verified','specialist','degrees','created_at']));
    if (isset($data['community_enabled'])) $data['community_enabled'] = (int)$data['community_enabled'];
    return $data;
}
function ensure_audit_chain_schema(): void {
    static $checked = false;
    if ($checked) return;
    $checked = true;
    if (!row("SHOW TABLES LIKE 'clinical_access_logs'")) return;
    if (!row("SHOW COLUMNS FROM clinical_access_logs LIKE 'seq_no'")) {
        db_query('ALTER TABLE clinical_access_logs ADD COLUMN seq_no BIGINT DEFAULT NULL');
    }
    if (!row("SHOW COLUMNS FROM clinical_access_logs LIKE 'prev_hash'")) {
        db_query('ALTER TABLE clinical_access_logs ADD COLUMN prev_hash CHAR(64) DEFAULT NULL');
    }
    if (!row("SHOW COLUMNS FROM clinical_access_logs LIKE 'entry_hmac'")) {
        db_query('ALTER TABLE clinical_access_logs ADD COLUMN entry_hmac CHAR(64) DEFAULT NULL');
    }
    if (!row("SHOW COLUMNS FROM clinical_access_logs LIKE 'audit_mode'")) {
        db_query("ALTER TABLE clinical_access_logs ADD COLUMN audit_mode VARCHAR(32) NOT NULL DEFAULT 'Runtime'");
    }
    if (!row("SHOW COLUMNS FROM clinical_access_logs LIKE 'audit_decision'")) {
        db_query("ALTER TABLE clinical_access_logs ADD COLUMN audit_decision VARCHAR(16) NOT NULL DEFAULT 'ALLOW_200'");
    }
    if (!row("SHOW INDEX FROM clinical_access_logs WHERE Key_name = 'idx_audit_seq_id'")) {
        db_query('ALTER TABLE clinical_access_logs ADD INDEX idx_audit_seq_id (seq_no, id)');
    }
}
function audit_checkpoint_file(): ?string {
    $dir = trim((string)env_value('MEDELIFE_PRIVATE_DIR', ''));
    if ($dir === '' || !is_dir($dir)) return null;
    $dbName = preg_replace('/[^a-zA-Z0-9_]/', '', (string)env_value('MEDELIFE_DB_NAME', 'default')) ?: 'default';
    return rtrim($dir, '/\\') . '/audit_chain_head_' . $dbName . '.json';
}
function audit_write_head_checkpoint(int $seqNo, int $rowId, string $headHmac): void {
    $path = audit_checkpoint_file();
    if ($path === null) return;
    $payload = json_encode([
        'seq_no' => $seqNo,
        'last_id' => $rowId,
        'head_hmac' => $headHmac,
        'updated_utc' => gmdate('Y-m-d\TH:i:s\Z'),
    ], JSON_UNESCAPED_SLASHES);
    if (!is_string($payload)) {
        throw new RuntimeException('Audit checkpoint serialization failed');
    }
    $tmp = $path . '.tmp.' . getmypid() . '.' . bin2hex(random_bytes(4));
    if (file_put_contents($tmp, $payload, LOCK_EX) === false || !rename($tmp, $path)) {
        @unlink($tmp);
        throw new RuntimeException('Audit checkpoint persistence failed');
    }
}
function compute_audit_entry_hmac(
    string $prevHash,
    int $id,
    string $viewerUid,
    string $patientUid,
    string $resource,
    ?int $recordId,
    string $createdAt,
    int $seqNo = 0,
    string $auditMode = 'Runtime',
    string $auditDecision = 'ALLOW_200'
): string {
    require_once __DIR__ . '/crypto.php';
    $payload = phi_encode_fields([
        'MEDeLIFE:audit:v2',
        $prevHash,
        (string)$seqNo,
        (string)$id,
        $viewerUid,
        $patientUid,
        $resource,
        $recordId === null ? '' : (string)$recordId,
        $auditMode,
        $auditDecision,
        $createdAt,
    ]);
    return hash_hmac('sha256', $payload, audit_chain_key());
}
function audit_record_access(
    array $user,
    string $patient,
    string $resource,
    ?int $id = null,
    string $auditMode = 'Runtime',
    string $auditDecision = 'ALLOW_200'
): void {
    global $conn;
    ensure_audit_chain_schema();
    $lockName = 'medelife_audit_chain_' . (preg_replace('/[^a-zA-Z0-9_]/', '', (string)env_value('MEDELIFE_DB_NAME', 'default')) ?: 'default');
    $gotLock = false;
    $inTx = false;
    try {
        $lr = row('SELECT GET_LOCK(?, 5) AS acquired', [$lockName]);
        $gotLock = ((int)($lr['acquired'] ?? 0) === 1);
        if (!$gotLock) {
            fail(503, 'Audit serialization lock timeout. Please retry.');
        }
        $conn->begin_transaction();
        $inTx = true;
        $prev = row('SELECT seq_no, entry_hmac FROM clinical_access_logs WHERE entry_hmac IS NOT NULL ORDER BY seq_no DESC, id DESC LIMIT 1');
        $prevHash = ($prev && is_string($prev['entry_hmac'] ?? null) && strlen($prev['entry_hmac']) === 64)
            ? $prev['entry_hmac']
            : str_repeat('0', 64);
        $nextSeq = ($prev && $prev['seq_no'] !== null) ? ((int)$prev['seq_no'] + 1) : 1;
        $createdAt = gmdate('Y-m-d H:i:s');
        $stmt = db_query(
            'INSERT INTO clinical_access_logs (seq_no,viewer_uid,patient_uid,resource,record_id,audit_mode,audit_decision,created_at,prev_hash) VALUES (?,?,?,?,?,?,?,?,?)',
            [$nextSeq, $user['uid'], $patient, $resource, $id, $auditMode, $auditDecision, $createdAt, $prevHash]
        );
        $rowId = (int)$stmt->insert_id;
        if ($rowId <= 0) {
            throw new RuntimeException('Audit log insert returned invalid row ID');
        }
        $hmac = compute_audit_entry_hmac($prevHash, $rowId, (string)$user['uid'], $patient, $resource, $id, $createdAt, $nextSeq, $auditMode, $auditDecision);
        db_query('UPDATE clinical_access_logs SET entry_hmac=? WHERE id=?', [$hmac, $rowId]);
        audit_write_head_checkpoint($nextSeq, $rowId, $hmac);
        $conn->commit();
        $inTx = false;
    } catch (Throwable $e) {
        if ($inTx) {
            try { $conn->rollback(); } catch (Throwable) {}
        }
        error_log('MEDeLIFE audit chain failure: ' . $e->getMessage());
        fail(503, 'Audit persistence unavailable. Request aborted.');
    } finally {
        if ($gotLock) {
            try { row('SELECT RELEASE_LOCK(?)', [$lockName]); } catch (Throwable) {}
        }
    }
}
function verify_clinical_audit_chain(bool $checkExternalHead = true): array {
    ensure_audit_chain_schema();
    $all = rows('SELECT id, seq_no, viewer_uid, patient_uid, resource, record_id, audit_mode, audit_decision, created_at, prev_hash, entry_hmac FROM clinical_access_logs WHERE entry_hmac IS NOT NULL ORDER BY seq_no ASC, id ASC');
    $expectedPrev = str_repeat('0', 64);
    $expectedSeq = 1;
    $checked = 0;
    $lastId = null;
    foreach ($all as $r) {
        $checked++;
        $seqNo = (int)($r['seq_no'] ?? 0);
        if ($seqNo !== $expectedSeq) {
            return ['valid' => false, 'checked' => $checked, 'broken_id' => (int)$r['id'], 'reason' => 'seq_no_gap_or_fork'];
        }
        if (!hash_equals($expectedPrev, (string)($r['prev_hash'] ?? ''))) {
            return ['valid' => false, 'checked' => $checked, 'broken_id' => (int)$r['id'], 'reason' => 'prev_hash_mismatch'];
        }
        $calc = compute_audit_entry_hmac(
            $expectedPrev,
            (int)$r['id'],
            (string)$r['viewer_uid'],
            (string)$r['patient_uid'],
            (string)$r['resource'],
            $r['record_id'] === null ? null : (int)$r['record_id'],
            (string)$r['created_at'],
            $seqNo,
            (string)($r['audit_mode'] ?? 'Runtime'),
            (string)($r['audit_decision'] ?? 'ALLOW_200')
        );
        if (!hash_equals($calc, (string)$r['entry_hmac'])) {
            return ['valid' => false, 'checked' => $checked, 'broken_id' => (int)$r['id'], 'reason' => 'entry_hmac_mismatch'];
        }
        $expectedPrev = (string)$r['entry_hmac'];
        $lastId = (int)$r['id'];
        $expectedSeq++;
    }
    if ($checkExternalHead) {
        $cpPath = audit_checkpoint_file();
        if ($cpPath !== null && is_file($cpPath)) {
            $cp = json_decode((string)@file_get_contents($cpPath), true);
            if (is_array($cp) && isset($cp['seq_no'], $cp['head_hmac'])) {
                $cpSeq = (int)$cp['seq_no'];
                if ($checked === $cpSeq - 1) {
                    return ['valid' => false, 'checked' => $checked, 'broken_id' => $lastId, 'reason' => 'checkpoint_ahead_uncommitted_crash'];
                }
                if ($checked < $cpSeq || ($checked === $cpSeq && !hash_equals((string)$cp['head_hmac'], $expectedPrev))) {
                    return ['valid' => false, 'checked' => $checked, 'broken_id' => $lastId, 'reason' => 'tail_truncation_detected'];
                }
            }
        }
    }
    return ['valid' => true, 'checked' => $checked, 'broken_id' => null, 'reason' => null, 'head_hmac' => $expectedPrev, 'last_seq' => $checked];
}
