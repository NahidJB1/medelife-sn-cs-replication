<?php
/**
 * Cryptographic primitives with NIST SP 800-57 / RFC 5869 HKDF-SHA256 7-way subkey separation,
 * unambiguous length-prefixed context-bound AES-256-GCM AEAD (v3 text / v3b raw binary) with
 * row_version rollback protection, policy-row HMACs against database-write escalation,
 * domain-separated expiring & epoch-revocable HMAC-SHA256 QR credentials, and Layer 1
 * Emergency Vital-Card / ER lookup tokens.
 */

function phi_master_key(): string {
    $raw = env_value('MEDELIFE_AES_KEY');
    $key = base64_decode($raw, true);
    if ($key === false || strlen($key) !== 32) {
        throw new RuntimeException('A base64-encoded 32-byte encryption key is required.');
    }
    return $key;
}

/** Backward-compatible accessor for the 32-byte master key. */
function phi_key(): string {
    return phi_master_key();
}

/** Derives a distinct 256-bit subkey per cryptographic purpose via RFC 5869 HKDF-SHA256. */
function phi_derive_subkey(string $purpose): string {
    return hash_hkdf('sha256', phi_master_key(), 32, 'MEDeLIFE:v3:' . $purpose);
}

function phi_encryption_key(): string {
    return phi_derive_subkey('phi-aead-enc');
}

function qr_signing_key(): string {
    return phi_derive_subkey('qr-hmac-auth');
}

function rx_code_hmac_key(): string {
    return phi_derive_subkey('rx-code-hmac');
}

function audit_chain_key(): string {
    return phi_derive_subkey('audit-log-hmac');
}

function vital_card_key(): string {
    return phi_derive_subkey('vital-card-mac');
}

function policy_mac_key(): string {
    return phi_derive_subkey('policy-row-mac');
}

function pin_pepper_key(): string {
    return phi_derive_subkey('pin-pepper');
}

/** Unambiguous length-prefixed canonical encoding for AAD and MAC inputs (prevents delimiter injection). */
function phi_encode_fields(array $fields): string {
    $out = '';
    foreach ($fields as $f) {
        $s = (string)$f;
        $out .= strlen($s) . ':' . $s . ';';
    }
    return $out;
}

/** Derives canonical MIME type from an immutable encrypted private attachment filename. */
function phi_mime_from_path(string $relativePath): string {
    if (preg_match('/\.(pdf|jpg|jpeg|png|webp)\.enc$/i', $relativePath, $m)) {
        return match (strtolower($m[1])) {
            'pdf' => 'application/pdf',
            'jpg', 'jpeg' => 'image/jpeg',
            'png' => 'image/png',
            'webp' => 'image/webp',
            default => '',
        };
    }
    return '';
}

/** Canonical AAD context builder for reports table text columns (binds table, col, patient, type, privacy, issuer, row id, row version). */
function phi_report_context(
    string $column,
    string $patientId,
    string $reportType,
    string $privacyLevel = 'all',
    string $uploadedBy = '',
    ?int $recordId = null,
    ?int $rowVersion = null
): string {
    $priv = ($privacyLevel === 'doctors_only') ? 'doctors_only' : 'all';
    $fields = ['reports', $column, $patientId, $reportType, $priv];
    if ($uploadedBy !== '') {
        $fields[] = $uploadedBy;
    }
    if ($recordId !== null) {
        $fields[] = (string)$recordId;
    }
    if ($rowVersion !== null) {
        $fields[] = 'v' . $rowVersion;
    }
    return phi_encode_fields($fields);
}

/** Canonical AAD context builder for private encrypted attachments on disk (binds scope, owner, path, type, privacy, issuer, MIME, optional row version). */
function phi_file_context(
    string $scope,
    string $ownerUid,
    string $relativePath,
    string $reportType = '',
    string $privacyLevel = 'all',
    string $uploadedBy = '',
    string $mimeType = '',
    ?int $rowVersion = null
): string {
    $resolvedMime = $mimeType !== '' ? $mimeType : phi_mime_from_path($relativePath);
    if ($scope === 'reports') {
        $priv = ($privacyLevel === 'doctors_only') ? 'doctors_only' : 'all';
        $fields = ['file', 'reports', $ownerUid, $reportType, $priv, $relativePath];
        if ($uploadedBy !== '') {
            $fields[] = $uploadedBy;
        }
        if ($resolvedMime !== '') {
            $fields[] = $resolvedMime;
        }
        if ($rowVersion !== null) {
            $fields[] = 'v' . $rowVersion;
        }
        return phi_encode_fields($fields);
    }
    $fields = ['file', $scope, $ownerUid, $relativePath];
    if ($resolvedMime !== '') {
        $fields[] = $resolvedMime;
    }
    return phi_encode_fields($fields);
}

function phi_aad_for_context(string $context): string {
    return phi_encode_fields(['MEDeLIFE:v3', $context !== '' ? $context : 'default']);
}

/** Encrypts UTF-8 clinical text with HKDF-derived AES-256-GCM key and length-prefixed context-bound AAD. */
function encrypt_phi(?string $plain, string $context = ''): ?string {
    if ($plain === null || $plain === '') return $plain;
    $iv = random_bytes(12);
    $tag = '';
    $aad = phi_aad_for_context($context);
    $cipher = openssl_encrypt($plain, 'aes-256-gcm', phi_encryption_key(), OPENSSL_RAW_DATA, $iv, $tag, $aad);
    if ($cipher === false) throw new RuntimeException('Encryption failed');
    return 'v3:' . base64_encode($iv . $tag . $cipher);
}

/** Encrypts binary attachments as raw AEAD bytes (v3b: + 12B IV + 16B tag + ciphertext = +32B constant overhead). */
function encrypt_phi_bytes(string $plain, string $context = ''): string {
    $iv = random_bytes(12);
    $tag = '';
    $aad = phi_aad_for_context($context);
    $cipher = openssl_encrypt($plain, 'aes-256-gcm', phi_encryption_key(), OPENSSL_RAW_DATA, $iv, $tag, $aad);
    if ($cipher === false) throw new RuntimeException('Encryption failed');
    return 'v3b:' . $iv . $tag . $cipher;
}

/** Decrypts v3b binary AEAD, v3 base64 AEAD, or transitional v2/CBC payloads with fail-closed authentication. */
function decrypt_phi(?string $payload, string $context = ''): ?string {
    if ($payload === null || $payload === '') return $payload;
    if (str_starts_with($payload, 'v3b:')) {
        $data = substr($payload, 4);
        if (strlen($data) < 28) throw new RuntimeException('Invalid encrypted binary payload');
        $aad = phi_aad_for_context($context);
        $plain = openssl_decrypt(substr($data, 28), 'aes-256-gcm', phi_encryption_key(), OPENSSL_RAW_DATA, substr($data, 0, 12), substr($data, 12, 16), $aad);
        if ($plain === false) throw new RuntimeException('Encrypted binary data failed authentication');
        return $plain;
    }
    if (str_starts_with($payload, 'v3:')) {
        $data = base64_decode(substr($payload, 3), true);
        if ($data === false || strlen($data) < 28) throw new RuntimeException('Invalid encrypted data');
        $aad = phi_aad_for_context($context);
        $plain = openssl_decrypt(substr($data, 28), 'aes-256-gcm', phi_encryption_key(), OPENSSL_RAW_DATA, substr($data, 0, 12), substr($data, 12, 16), $aad);
        if ($plain === false) throw new RuntimeException('Encrypted data failed authentication');
        return $plain;
    }
    if (env_value('MEDELIFE_ALLOW_LEGACY_DECRYPT') !== '1') {
        throw new RuntimeException('Legacy ciphertext version rejected under strict v3 policy');
    }
    if (str_starts_with($payload, 'v2:')) {
        $data = base64_decode(substr($payload, 3), true);
        if ($data === false || strlen($data) < 28) throw new RuntimeException('Invalid encrypted data');
        $plain = openssl_decrypt(substr($data, 28), 'aes-256-gcm', phi_master_key(), OPENSSL_RAW_DATA, substr($data, 0, 12), substr($data, 12, 16), 'MEDeLIFE:v2');
        if ($plain === false) throw new RuntimeException('Encrypted data failed authentication');
        return $plain;
    }
    $decoded = base64_decode($payload, true);
    if ($decoded !== false && str_contains($decoded, '::')) {
        [$cipher, $iv] = explode('::', $decoded, 2);
        $legacy = env_value('MEDELIFE_LEGACY_AES_KEY');
        if ($legacy === '') throw new RuntimeException('Legacy decryption key is required for migration');
        $plain = openssl_decrypt($cipher, 'aes-256-cbc', $legacy, 0, base64_decode($iv, true));
        if ($plain === false) throw new RuntimeException('Legacy decryption failed');
        return $plain;
    }
    return $payload;
}

/** Peppers a 6-digit Privacy PIN using dedicated HKDF subkey K_pin before slow password hashing. */
function pin_pepper_input(string $patientUid, string $pin): string {
    return hash_hmac('sha256', phi_encode_fields(['MEDELIFE-PIN-V1', $patientUid, $pin]), pin_pepper_key());
}

/** Server-keyed HMAC helpers under HKDF K_policy preventing database-write privilege escalation. */
function policy_verified_mac(string $uid, string $role, int $isVerified): string {
    return hash_hmac('sha256', phi_encode_fields(['MEDELIFE-POL:ver:v1', $uid, $role, (string)$isVerified]), policy_mac_key());
}

function policy_password_mac(string $uid, string $passwordHash): string {
    return hash_hmac('sha256', phi_encode_fields(['MEDELIFE-POL:pwd:v1', $uid, $passwordHash]), policy_mac_key());
}

function policy_docs_pin_mac(string $uid, int $pinEpoch, string $pinHash): string {
    return hash_hmac('sha256', phi_encode_fields(['MEDELIFE-POL:pin:v1', $uid, (string)$pinEpoch, $pinHash]), policy_mac_key());
}

function policy_blocked_doctors_mac(string $patientUid, array $doctorUids): string {
    $clean = array_values(array_unique(array_map('strval', $doctorUids)));
    sort($clean, SORT_STRING);
    return hash_hmac('sha256', phi_encode_fields(array_merge(['MEDELIFE-POL:blk:v1', $patientUid], $clean)), policy_mac_key());
}

function policy_emergency_grant_mac(string $patientUid, string $doctorUid, string $approvedByAngelUid, string $expiresAtSql): string {
    return hash_hmac('sha256', phi_encode_fields(['MEDELIFE-POL:er:v1', $patientUid, $doctorUid, $approvedByAngelUid, $expiresAtSql]), policy_mac_key());
}

function policy_pin_grant_mac(string $patientUid, string $doctorUid, int $pinEpoch, string $expiresAtSql): string {
    return hash_hmac('sha256', phi_encode_fields(['MEDELIFE-POL:pingrant:v1', $patientUid, $doctorUid, (string)$pinEpoch, $expiresAtSql]), policy_mac_key());
}

function policy_family_conn_mac(string $guardianUid, string $memberUid, string $status, array $perms): string {
    return hash_hmac('sha256', phi_encode_fields([
        'MEDELIFE-POL:fam:v1',
        $guardianUid,
        $memberUid,
        $status,
        (string)(int)($perms['perm_appointment'] ?? 0),
        (string)(int)($perms['perm_history'] ?? 0),
        (string)(int)($perms['perm_upload_report'] ?? 0),
        (string)(int)($perms['perm_view_log'] ?? 0),
        (string)(int)($perms['perm_angel_protocol'] ?? 0),
    ]), policy_mac_key());
}

function policy_rx_share_mac(string $patientUid, ?string $pharmacyUid, ?int $reportId, ?string $codeHash, string $status, ?string $expiresAtSql): string {
    return hash_hmac('sha256', phi_encode_fields([
        'MEDELIFE-POL:rx:v1',
        $patientUid,
        $pharmacyUid ?? '',
        $reportId === null ? '' : (string)$reportId,
        $codeHash ?? '',
        $status,
        $expiresAtSql ?? '',
    ]), policy_mac_key());
}

function policy_appointment_mac(string $patientId, string $doctorId, string $status, int $shareDocs, string $requestDate): string {
    return hash_hmac('sha256', phi_encode_fields([
        'MEDELIFE-POL:appt:v1',
        $patientId,
        $doctorId,
        $status,
        (string)$shareDocs,
        $requestDate,
    ]), policy_mac_key());
}

/**
 * Generates a domain-separated, time-bounded, epoch-revocable HMAC-SHA256 QR token
 * with optional 128-bit single-use nonce (jti) and length-prefixed MAC input.
 */
function signed_uid_token(
    string $domain,
    string $uid,
    int $ttlSeconds = 86400,
    int $epoch = 0,
    ?int $now = null,
    ?string $jti = null,
    ?string $macKey = null
): string {
    $exp = ($now ?? time()) + max(60, $ttlSeconds);
    $fields = [$uid, (string)$exp, (string)$epoch];
    if ($jti !== null && $jti !== '') {
        $fields[] = $jti;
    }
    $body = phi_encode_fields($fields);
    $payload = rtrim(strtr(base64_encode($body), '+/', '-_'), '=');
    $key = $macKey ?? qr_signing_key();
    $mac = hash_hmac('sha256', phi_encode_fields([$domain, $body]), $key, true);
    $sig = rtrim(strtr(base64_encode(substr($mac, 0, 16)), '+/', '-_'), '=');
    return $payload . '.' . $sig;
}

/** Parses a length-prefixed field list created by phi_encode_fields(). */
function phi_decode_fields(string $encoded): ?array {
    $pos = 0;
    $total = strlen($encoded);
    $out = [];
    while ($pos < $total) {
        $colon = strpos($encoded, ':', $pos);
        if ($colon === false) return null;
        $lenRaw = substr($encoded, $pos, $colon - $pos);
        if ($lenRaw === '' || !ctype_digit($lenRaw)) return null;
        $len = (int)$lenRaw;
        $start = $colon + 1;
        if ($start + $len >= $total || $encoded[$start + $len] !== ';') return null;
        $out[] = substr($encoded, $start, $len);
        $pos = $start + $len + 1;
        if (count($out) > 12) return null;
    }
    return $out ?: null;
}

/**
 * Verifies a domain-separated token and returns full verified metadata ['uid', 'exp', 'epoch', 'jti'] or null.
 */
function verify_signed_uid_token_meta(
    string $domain,
    string $token,
    ?int $expectedEpoch = null,
    ?int $now = null,
    ?string $macKey = null
): ?array {
    $token = trim($token);
    if ($token === '' || strlen($token) > 320) return null;
    $parts = explode('.', $token, 3);
    if (count($parts) !== 2 || $parts[0] === '' || $parts[1] === '') return null;
    $b64 = strtr($parts[0], '-_', '+/');
    $pad = strlen($b64) % 4;
    if ($pad) $b64 .= str_repeat('=', 4 - $pad);
    $body = base64_decode($b64, true);
    if (!is_string($body) || $body === '' || strlen($body) > 220) return null;
    $segments = phi_decode_fields($body);
    if ($segments === null || !in_array(count($segments), [3, 4], true)) return null;
    $uid = $segments[0];
    $expRaw = $segments[1];
    $epochRaw = $segments[2];
    $jti = $segments[3] ?? null;
    if ($uid === '' || strlen($uid) > 100 || !ctype_digit($expRaw) || !ctype_digit($epochRaw)) return null;
    if ($jti !== null && !preg_match('/^[a-f0-9]{16,32}$/', $jti)) return null;
    $exp = (int)$expRaw;
    $epoch = (int)$epochRaw;
    if ($exp < ($now ?? time())) return null;
    if ($expectedEpoch !== null && $epoch !== $expectedEpoch) return null;
    $key = $macKey ?? qr_signing_key();
    $expectedMac = hash_hmac('sha256', phi_encode_fields([$domain, $body]), $key, true);
    $expectedSig = rtrim(strtr(base64_encode(substr($expectedMac, 0, 16)), '+/', '-_'), '=');
    if (!hash_equals($expectedSig, $parts[1])) return null;
    return ['uid' => $uid, 'exp' => $exp, 'epoch' => $epoch, 'jti' => $jti];
}

/** Verifies a domain-separated QR token and returns UID or null. */
function verify_signed_uid_token(string $domain, string $token, ?int $expectedEpoch = null, ?int $now = null): ?string {
    $meta = verify_signed_uid_token_meta($domain, $token, $expectedEpoch, $now);
    return $meta ? $meta['uid'] : null;
}

/** Generates an expiring, epoch-revocable HMAC-signed doctor walk-in clinic desk QR token (24h default). */
function doctor_qr_token(string $uid, int $epoch = 0, int $ttlSeconds = 86400, ?int $now = null): string {
    return signed_uid_token('MEDELIFE-DOC-QR-V3', $uid, $ttlSeconds, $epoch, $now);
}

/** Verifies a doctor walk-in QR token and returns the doctor UID or null. */
function verify_doctor_qr_token(string $token, ?int $expectedEpoch = null, ?int $now = null): ?string {
    return verify_signed_uid_token('MEDELIFE-DOC-QR-V3', $token, $expectedEpoch, $now);
}

/** Generates an expiring, epoch-revocable, single-use nonce (jti) HMAC-signed Family Care QR token (72h default). */
function family_qr_token(string $uid, int $epoch = 0, int $ttlSeconds = 259200, ?int $now = null, ?string $jti = null): string {
    $nonce = $jti ?? bin2hex(random_bytes(16));
    return signed_uid_token('MEDELIFE-FAMILY-QR-V3', $uid, $ttlSeconds, $epoch, $now, $nonce);
}

/** Verifies a Family Care QR token and returns metadata ['uid','exp','epoch','jti'] or null. */
function verify_family_qr_token_meta(string $token, ?int $expectedEpoch = null, ?int $now = null): ?array {
    return verify_signed_uid_token_meta('MEDELIFE-FAMILY-QR-V3', $token, $expectedEpoch, $now);
}

/** Verifies a Family Care QR token and returns the member UID or null. */
function verify_family_qr_token(string $token, ?int $expectedEpoch = null, ?int $now = null): ?string {
    $meta = verify_family_qr_token_meta($token, $expectedEpoch, $now);
    return $meta ? $meta['uid'] : null;
}

/**
 * Generates an opaque, revocable Layer 1 Emergency Vital-Card QR token keyed by HKDF vital_card_key().
 * Encodes AES-256-GCM encrypted patient_uid + epoch so internal UID is never exposed in cleartext on a lock-screen QR.
 */
function vital_card_token(string $patientUid, int $epoch = 0): string {
    $iv = random_bytes(12);
    $tag = '';
    $plain = phi_encode_fields([$patientUid, (string)$epoch]);
    $aad = phi_encode_fields(['MEDELIFE-VITAL-CARD-V1', (string)$epoch]);
    $ct = openssl_encrypt($plain, 'aes-256-gcm', vital_card_key(), OPENSSL_RAW_DATA, $iv, $tag, $aad);
    if ($ct === false) throw new RuntimeException('Vital card token generation failed');
    $payload = rtrim(strtr(base64_encode($iv . $tag . $ct), '+/', '-_'), '=');
    return 'VC1.' . $epoch . '.' . $payload;
}

/** Verifies an opaque Layer 1 Emergency Vital-Card token and returns ['uid' => string, 'epoch' => int] or null. */
function verify_vital_card_token(string $token, ?int $expectedEpoch = null): ?array {
    $token = trim($token);
    if ($token === '' || strlen($token) > 360) return null;
    $parts = explode('.', $token, 4);
    if (count($parts) !== 3 || $parts[0] !== 'VC1' || !ctype_digit($parts[1]) || $parts[2] === '') return null;
    $epoch = (int)$parts[1];
    if ($expectedEpoch !== null && $epoch !== $expectedEpoch) return null;
    $b64 = strtr($parts[2], '-_', '+/');
    $pad = strlen($b64) % 4;
    if ($pad) $b64 .= str_repeat('=', 4 - $pad);
    $raw = base64_decode($b64, true);
    if (!is_string($raw) || strlen($raw) < 29) return null;
    $aad = phi_encode_fields(['MEDELIFE-VITAL-CARD-V1', (string)$epoch]);
    $plain = openssl_decrypt(substr($raw, 28), 'aes-256-gcm', vital_card_key(), OPENSSL_RAW_DATA, substr($raw, 0, 12), substr($raw, 12, 16), $aad);
    if ($plain === false) return null;
    $fields = phi_decode_fields($plain);
    if ($fields === null || count($fields) !== 2 || $fields[0] === '' || (int)$fields[1] !== $epoch) return null;
    return ['uid' => $fields[0], 'epoch' => $epoch];
}

/**
 * Generates a short-lived (15 min) doctor-bound opaque emergency-lookup token from a scanned Vital-Card,
 * allowing an ER clinician to initiate a caregiver emergency request without learning or enumerating raw patient UIDs.
 */
function emergency_lookup_token(string $patientUid, string $doctorUid, int $ttlSeconds = 900, ?int $now = null): string {
    $exp = ($now ?? time()) + max(60, min(1800, $ttlSeconds));
    $iv = random_bytes(12);
    $tag = '';
    $plain = phi_encode_fields([$patientUid, $doctorUid, (string)$exp]);
    $aad = phi_encode_fields(['MEDELIFE-ER-LOOKUP-V1', $doctorUid]);
    $ct = openssl_encrypt($plain, 'aes-256-gcm', vital_card_key(), OPENSSL_RAW_DATA, $iv, $tag, $aad);
    if ($ct === false) throw new RuntimeException('Emergency lookup token generation failed');
    return 'ER1.' . rtrim(strtr(base64_encode($iv . $tag . $ct), '+/', '-_'), '=');
}

/** Verifies a doctor-bound opaque emergency-lookup token and returns patient UID or null. */
function verify_emergency_lookup_token(string $token, string $expectedDoctorUid, ?int $now = null): ?string {
    $token = trim($token);
    if ($token === '' || strlen($token) > 360 || !str_starts_with($token, 'ER1.')) return null;
    $b64 = strtr(substr($token, 4), '-_', '+/');
    $pad = strlen($b64) % 4;
    if ($pad) $b64 .= str_repeat('=', 4 - $pad);
    $raw = base64_decode($b64, true);
    if (!is_string($raw) || strlen($raw) < 29) return null;
    $aad = phi_encode_fields(['MEDELIFE-ER-LOOKUP-V1', $expectedDoctorUid]);
    $plain = openssl_decrypt(substr($raw, 28), 'aes-256-gcm', vital_card_key(), OPENSSL_RAW_DATA, substr($raw, 0, 12), substr($raw, 12, 16), $aad);
    if ($plain === false) return null;
    $fields = phi_decode_fields($plain);
    if ($fields === null || count($fields) !== 3) return null;
    [$patUid, $docUid, $expRaw] = $fields;
    if ($patUid === '' || $docUid !== $expectedDoctorUid || !ctype_digit($expRaw)) return null;
    if ((int)$expRaw < ($now ?? time())) return null;
    return $patUid;
}
