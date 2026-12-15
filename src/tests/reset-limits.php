<?php
// Keep independent local tests from exhausting each other's quotas.
if (PHP_SAPI!=='cli') { http_response_code(404); exit; }
require __DIR__.'/environment.php';
require __DIR__.'/../api/db_connect.php';
if (env_value('MEDELIFE_DB_NAME')!=='medelife_test' || env_value('MEDELIFE_DB_HOST')!=='127.0.0.1' || !in_array(env_value('MEDELIFE_DB_PORT'),['3306','3308'],true)) throw new RuntimeException('Only the isolated test database may be reset.');
db_query('DELETE FROM request_limits');
db_query("DELETE FROM appointments WHERE patient_id='patient_b'");
db_query("DELETE FROM reports WHERE patient_id='patient_b'");
db_query('DELETE FROM angel_connections');
db_query('DELETE FROM emergency_requests');
db_query('DELETE FROM blocked_doctors');
foreach (['patient_a', 'patient_b'] as $pUid) {
    refresh_blocked_doctors_mac($pUid);
}
db_query("UPDATE appointments SET status='accepted', share_docs=1, access_request='none' WHERE id=1");
refresh_appointment_mac(1);
