<?php
require __DIR__.'/environment.php';
require __DIR__.'/seed.php';
require __DIR__.'/../scripts/migrate.php';
ensure_policy_integrity_schema();
foreach(['patient_a','patient_b','doctor_a','doctor_pending','admin_a','patient_private','pharmacy_a'] as $fixtureUid) {
    db_query('UPDATE users SET community_enabled=1, community_policy_accepted_at=COALESCE(community_policy_accepted_at, NOW()) WHERE uid=?', [$fixtureUid]);
    refresh_blocked_doctors_mac($fixtureUid);
}
db_query(
    "UPDATE users SET time=? WHERE uid='doctor_a' AND (time IS NULL OR TRIM(time)='')",
    ['Mon: 09:00 AM - 05:00 PM | Tue: 09:00 AM - 05:00 PM | Wed: 09:00 AM - 05:00 PM | Thu: 09:00 AM - 05:00 PM | Fri: 09:00 AM - 05:00 PM | Sat: 09:00 AM - 05:00 PM | Sun: 09:00 AM - 05:00 PM']
);
db_query('DELETE FROM request_limits');
if (row("SHOW TABLES LIKE 'family_connections'")) {
    db_query("DELETE FROM family_connections WHERE guardian_uid IN ('patient_a','patient_b') OR member_uid IN ('patient_a','patient_b')");
}
if (row("SHOW TABLES LIKE 'emergency_access_grants'")) {
    db_query("DELETE FROM emergency_access_grants WHERE patient_uid IN ('patient_a','patient_b')");
}
if (row("SHOW TABLES LIKE 'docs_pin_grants'")) {
    db_query("DELETE FROM docs_pin_grants WHERE patient_uid IN ('patient_a','patient_b')");
}
if (row("SHOW TABLES LIKE 'used_qr_nonces'")) {
    db_query('DELETE FROM used_qr_nonces');
}
if (row("SHOW TABLES LIKE 'pharmacy_rx_shares'")) {
    db_query('DELETE FROM pharmacy_rx_shares');
}
if (row("SHOW TABLES LIKE 'ai_document_extracts'")) {
    db_query('DELETE FROM ai_document_extracts');
}
if (row("SHOW TABLES LIKE 'ai_summary_cache'")) {
    db_query('DELETE FROM ai_summary_cache');
}
ensure_docs_pin_schema();
ensure_vital_card_schema();
db_query("UPDATE users SET docs_pin_failed_attempts=0, docs_pin_locked_at=NULL WHERE uid IN ('patient_a','patient_b')");
$nowAppt = gmdate('Y-m-d H:i:s');
$firstAppt = row("SELECT id FROM appointments WHERE patient_id='patient_a' AND doctor_id='doctor_a' ORDER BY id ASC LIMIT 1");
if ($firstAppt) {
    $apptMac = policy_appointment_mac('patient_a', 'doctor_a', 'accepted', 1, $nowAppt);
    db_query("UPDATE appointments SET status='accepted', share_docs=1, access_request='none', request_date=?, appt_mac=? WHERE id=?", [$nowAppt, $apptMac, (int)$firstAppt['id']]);
}
