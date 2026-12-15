<?php
declare(strict_types=1);

require_once __DIR__ . '/crypto.php';

const PHARMACY_SOCIAL_KEYS = ['facebook', 'instagram', 'x', 'linkedin', 'whatsapp'];
const RX_CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

/** Ensures pharmacy_profiles and pharmacy_rx_shares tables + single-dispense columns exist. */
function ensure_pharmacy_tables(): void {
    static $checked = false;
    if ($checked) return;
    $checked = true;
    if (!row("SHOW TABLES LIKE 'pharmacy_profiles'") || !row("SHOW TABLES LIKE 'pharmacy_rx_shares'")) {
        $sql = file_get_contents(__DIR__ . '/../migrations/006_pharmacy_profiles_and_rx_shares.sql');
        if ($sql) {
            foreach (explode(';', $sql) as $stmt) {
                $stmt = trim($stmt);
                if ($stmt !== '') db_query($stmt);
            }
        }
    }
    if (row("SHOW TABLES LIKE 'pharmacy_rx_shares'")) {
        $rxStatus = row("SHOW COLUMNS FROM pharmacy_rx_shares LIKE 'status'");
        if ($rxStatus && stripos((string)($rxStatus['Type'] ?? ''), "'dispensed'") === false) {
            db_query("ALTER TABLE pharmacy_rx_shares MODIFY COLUMN status ENUM('active','revoked','expired','dispensed') NOT NULL DEFAULT 'active'");
        }
        if (!row("SHOW COLUMNS FROM pharmacy_rx_shares LIKE 'dispensed_at'")) {
            db_query("ALTER TABLE pharmacy_rx_shares ADD COLUMN dispensed_at DATETIME DEFAULT NULL");
        }
        if (!row("SHOW COLUMNS FROM pharmacy_rx_shares LIKE 'dispensed_by_pharmacy_uid'")) {
            db_query("ALTER TABLE pharmacy_rx_shares ADD COLUMN dispensed_by_pharmacy_uid VARCHAR(50) DEFAULT NULL");
        }
        if (!row("SHOW COLUMNS FROM pharmacy_rx_shares LIKE 'share_mac'")) {
            db_query("ALTER TABLE pharmacy_rx_shares ADD COLUMN share_mac CHAR(64) DEFAULT NULL");
        }
    }
}
function refresh_rx_share_mac(int $shareId): void {
    ensure_pharmacy_tables();
    $s = row('SELECT patient_uid, pharmacy_uid, report_id, access_code_hash, status, expires_at FROM pharmacy_rx_shares WHERE id=? LIMIT 1', [$shareId]);
    if (!$s) return;
    $mac = policy_rx_share_mac(
        (string)$s['patient_uid'],
        $s['pharmacy_uid'] !== null ? (string)$s['pharmacy_uid'] : null,
        $s['report_id'] !== null ? (int)$s['report_id'] : null,
        $s['access_code_hash'] !== null ? (string)$s['access_code_hash'] : null,
        (string)$s['status'],
        $s['expires_at'] !== null ? (string)$s['expires_at'] : null
    );
    db_query('UPDATE pharmacy_rx_shares SET share_mac=? WHERE id=?', [$mac, $shareId]);
}
function rx_share_mac_valid(array $s): bool {
    $mac = (string)($s['share_mac'] ?? '');
    if ($mac === '') return false;
    $expected = policy_rx_share_mac(
        (string)$s['patient_uid'],
        $s['pharmacy_uid'] !== null ? (string)$s['pharmacy_uid'] : null,
        $s['report_id'] !== null ? (int)$s['report_id'] : null,
        $s['access_code_hash'] !== null ? (string)$s['access_code_hash'] : null,
        (string)$s['status'],
        $s['expires_at'] !== null ? (string)$s['expires_at'] : null
    );
    return hash_equals($expected, $mac);
}

/** Normalizes an optional established year; returns null on blank, false on invalid. */
function normalize_established_year(mixed $raw): int|null|false {
    if ($raw === null) return null;
    $str = trim((string)$raw);
    if ($str === '') return null;
    if (!preg_match('/^\d{4}$/', $str)) return false;
    $year = (int)$str;
    $maxYear = (int)date('Y') + 1;
    if ($year < 1850 || $year > $maxYear) return false;
    return $year;
}

/** Validates and normalizes an optional HTTP/HTTPS URL; returns '' if blank, null if invalid. */
function normalize_safe_web_url(mixed $raw): ?string {
    $url = trim((string)($raw ?? ''));
    if ($url === '') return '';
    if (preg_match('/[\s<>"\'`]/', $url)) return null;
    if (!preg_match('~^https?://~i', $url)) {
        if (str_contains($url, ':')) return null;
        $url = 'https://' . $url;
    }
    if (!filter_var($url, FILTER_VALIDATE_URL)) return null;
    $parts = parse_url($url);
    $scheme = strtolower((string)($parts['scheme'] ?? ''));
    $host = (string)($parts['host'] ?? '');
    if (!in_array($scheme, ['http', 'https'], true) || $host === '' || !str_contains($host, '.')) return null;
    if (strlen($url) > 255) return null;
    return $url;
}

/** Normalizes pharmacy social links map; returns associative array or null when an entry is invalid. */
function normalize_pharmacy_social_links(mixed $raw): ?array {
    if ($raw === null || $raw === '' || $raw === '[]' || $raw === '{}') return [];
    $decoded = is_string($raw) ? json_decode($raw, true) : $raw;
    if (!is_array($decoded)) return null;
    $clean = [];
    foreach (PHARMACY_SOCIAL_KEYS as $key) {
        if (!array_key_exists($key, $decoded)) continue;
        $val = trim((string)$decoded[$key]);
        if ($val === '') continue;
        if ($key === 'whatsapp' && preg_match('/^\+?[0-9\s\-()]{6,20}$/', $val)) {
            $digits = preg_replace('/\D+/', '', $val);
            if ($digits === '' || strlen($digits) < 6) return null;
            $clean[$key] = 'https://wa.me/' . $digits;
            continue;
        }
        $normalized = normalize_safe_web_url($val);
        if ($normalized === null || $normalized === '') return null;
        $clean[$key] = $normalized;
    }
    return $clean;
}

/** Normalizes a patient Rx share code by stripping formatting separators and uppercasing. */
function normalize_rx_share_code(string $code): string {
    $cleaned = strtoupper(preg_replace('/[^A-Z0-9]/i', '', trim($code)));
    return substr($cleaned, 0, 24);
}

/** Generates a high-entropy 14-character Rx access code prefixed with RX (12 random base32 chars = 60 bits). */
function generate_rx_share_code(): string {
    $alphabet = RX_CODE_ALPHABET;
    $len = strlen($alphabet);
    $code = 'RX';
    for ($i = 0; $i < 12; $i++) {
        $code .= $alphabet[random_int(0, $len - 1)];
    }
    return $code;
}

/** Computes a domain-separated HMAC-SHA256 digest of a normalized Rx share code using the dedicated HKDF subkey. */
function hash_rx_share_code(string $normalizedCode): string {
    return hash_hmac('sha256', 'MEDELIFE-RX-SHARE-V2|' . $normalizedCode, rx_code_hmac_key());
}

/** Formats decoded pharmacy establishment fields merged onto a user row. */
function merge_pharmacy_profile_fields(array $userRow, ?array $profileRow): array {
    $social = [];
    if (!empty($profileRow['social_links'])) {
        $parsed = json_decode((string)$profileRow['social_links'], true);
        if (is_array($parsed)) {
            foreach (PHARMACY_SOCIAL_KEYS as $k) {
                if (!empty($parsed[$k]) && is_string($parsed[$k])) $social[$k] = $parsed[$k];
            }
        }
    }
    $userRow['established_year'] = isset($profileRow['established_year']) && $profileRow['established_year'] !== null
        ? (int)$profileRow['established_year']
        : null;
    $userRow['website'] = $profileRow['website'] ?? '';
    $userRow['location'] = $profileRow['location'] ?? '';
    $userRow['services'] = $profileRow['services'] ?? '';
    $userRow['about'] = $profileRow['about'] ?? '';
    $userRow['social_links'] = $social;
    return $userRow;
}

/** Returns all active, non-expired pharmacy_rx_shares authorizing a verified pharmacy for a patient. */
function pharmacy_active_shares_for_patient(string $pharmacyUid, string $patientUid, ?string $accessCode = null): array {
    if ($pharmacyUid === '' || $patientUid === '') return [];
    ensure_pharmacy_tables();
    $nowSql = gmdate('Y-m-d H:i:s');
    $normalizedCode = $accessCode !== null ? normalize_rx_share_code($accessCode) : '';
    if ($normalizedCode !== '') {
        $hash = hash_rx_share_code($normalizedCode);
        $list = rows(
            "SELECT * FROM pharmacy_rx_shares
             WHERE patient_uid=? AND status='active' AND (expires_at IS NULL OR expires_at > ?)
               AND (
                 (access_code_hash=? AND (pharmacy_uid IS NULL OR pharmacy_uid=?))
                 OR (pharmacy_uid=?)
               )
             ORDER BY report_id IS NULL DESC, created_at DESC",
            [$patientUid, $nowSql, $hash, $pharmacyUid, $pharmacyUid]
        );
    } else {
        $list = rows(
            "SELECT * FROM pharmacy_rx_shares
             WHERE patient_uid=? AND pharmacy_uid=? AND status='active' AND (expires_at IS NULL OR expires_at > ?)
             ORDER BY report_id IS NULL DESC, created_at DESC",
            [$patientUid, $pharmacyUid, $nowSql]
        );
    }
    return array_values(array_filter($list, 'rx_share_mac_valid'));
}
function pharmacy_report_access_allowed(array $actor, string $patientUid, ?int $reportId = null, ?string $accessCode = null): bool {
    if (($actor['role'] ?? '') !== 'pharmacy' || !is_user_verified_mac_valid($actor)) return false;
    $shares = pharmacy_active_shares_for_patient($actor['uid'], $patientUid, $accessCode);
    if (!$shares) return false;
    if ($reportId === null) return true;
    foreach ($shares as $s) {
        if ($s['report_id'] === null || (int)$s['report_id'] === $reportId) return true;
    }
    return false;
}

/** Lazily ensures optional latitude/longitude columns exist on users for nearby discovery. */
function ensure_pharmacy_location_columns(): void {
    global $conn;
    static $checked = false;
    if ($checked) return;
    $checked = true;
    if (!row("SHOW COLUMNS FROM users LIKE 'latitude'")) {
        $conn->query("ALTER TABLE users ADD latitude DECIMAL(10,7) DEFAULT NULL");
    }
    if (!row("SHOW COLUMNS FROM users LIKE 'longitude'")) {
        $conn->query("ALTER TABLE users ADD longitude DECIMAL(10,7) DEFAULT NULL");
    }
}

/** Validates and rounds a latitude or longitude string to 7 decimal places. */
function normalize_geo_coordinate($val, float $min, float $max) {
    $raw = trim((string)($val ?? ''));
    if ($raw === '') return null;
    if (!is_numeric($raw)) return false;
    $num = (float)$raw;
    if (!is_finite($num) || $num < $min || $num > $max) return false;
    return round($num, 7);
}

/** Computes Haversine great-circle distance in kilometers between two coordinates. */
function haversine_distance_km(float $lat1, float $lng1, float $lat2, float $lng2): float {
    $earthKm = 6371.0;
    $dLat = deg2rad($lat2 - $lat1);
    $dLng = deg2rad($lng2 - $lng1);
    $a = sin($dLat / 2) * sin($dLat / 2)
        + cos(deg2rad($lat1)) * cos(deg2rad($lat2)) * sin($dLng / 2) * sin($dLng / 2);
    $c = 2 * atan2(sqrt($a), sqrt(max(0.0, 1.0 - $a)));
    return round($earthKm * $c, 2);
}

/** Scores text similarity between a user location query and provider address fields. */
function location_match_score(string $needle, array $haystackParts): int {
    $q = strtolower(trim(preg_replace('/\s+/', ' ', $needle)));
    if ($q === '') return 0;
    $combined = strtolower(trim(implode(' ', array_filter(array_map('strval', $haystackParts)))));
    if ($combined === '') return 0;

    $score = 0;
    if (str_contains($combined, $q)) {
        $score += 10;
    }
    $tokens = preg_split('/[\s,|\/;-]+/', $q) ?: [];
    $seen = [];
    foreach ($tokens as $tok) {
        if (strlen($tok) < 2 || isset($seen[$tok])) continue;
        $seen[$tok] = true;
        if (str_contains($combined, $tok)) {
            $score += 3;
        }
    }
    return $score;
}
