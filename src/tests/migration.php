<?php
if (PHP_SAPI!=='cli') { http_response_code(404); exit; }
require __DIR__.'/environment.php';
require __DIR__.'/../api/db_connect.php';
require __DIR__.'/../api/uploads.php';
function migrate_fixture(bool $apply): string {
    $argv=$apply?['migration','--apply']:['migration'];
    ob_start(); require __DIR__.'/../scripts/migrate-private.php'; return ob_get_clean();
}
$legacyKey='Disposable legacy fixture key';putenv('MEDELIFE_LEGACY_AES_KEY='.$legacyKey);
$iv=random_bytes(16);$text='Legacy medical migration fixture';
$legacy=base64_encode(openssl_encrypt($text,'aes-256-cbc',$legacyKey,0,$iv).'::'.base64_encode($iv));
$name='migration-fixture-'.bin2hex(random_bytes(8)).'.pdf';
$source=__DIR__.'/../uploads/'.$name;$path='uploads/'.$name;$pdf="%PDF-1.4\n%%EOF\n";
file_put_contents($source,$pdf);$id=null;$encryptedPath=null;
try {
    db_query("INSERT INTO reports (patient_id,report_type,file_path,uploaded_by,content,doctor_details) VALUES ('patient_a','Patient Upload',?,'patient',?,?)",[$path,$legacy,'Plaintext legacy metadata']);$id=$conn->insert_id;
    migrate_fixture(false);$r=row('SELECT * FROM reports WHERE id=?',[$id]);
    if ($r['file_path']!==$path || $r['content']!==$legacy) throw new RuntimeException('Dry run changed a record');
    migrate_fixture(true);$r=row('SELECT * FROM reports WHERE id=?',[$id]);$encryptedPath=$r['file_path'];
    $ctxC=phi_report_context('content','patient_a','Patient Upload','all','patient',(int)$id,1);
    $ctxD=phi_report_context('doctor_details','patient_a','Patient Upload','all','patient',(int)$id,1);
    $ctxF=phi_file_context('reports','patient_a',$encryptedPath,'Patient Upload','all','patient','',1);
    if (!str_starts_with($r['content'],'v3:') || decrypt_phi($r['content'],$ctxC)!==$text || decrypt_phi($r['doctor_details'],$ctxD)!=='Plaintext legacy metadata') throw new RuntimeException('Legacy text migration to context-bound v3 failed');
    $diskBytes=file_get_contents(private_storage().'/'.basename($encryptedPath));
    if (!str_starts_with($encryptedPath,'private/') || !str_starts_with((string)$diskBytes,'v3b:') || decrypt_phi($diskBytes,$ctxF)!==$pdf || !is_file($source)) throw new RuntimeException('Attachment migration to binary v3b failed');
    migrate_fixture(true);$again=row('SELECT * FROM reports WHERE id=?',[$id]);
    if ($again['file_path']!==$encryptedPath || $again['content']!==$r['content']) throw new RuntimeException('Migration is not idempotent');
    echo "Migration checks passed: dry run, CBC and plaintext conversion to v3/v3b, attachment round trip, source retention, rerun.\n";
} finally {
    if ($id) db_query('DELETE FROM reports WHERE id=?',[$id]);
    if (is_file($source)) unlink($source);
    if ($encryptedPath && preg_match('~^private/[a-f0-9]+\.pdf\.enc$~',$encryptedPath)) unlink(private_storage().'/'.basename($encryptedPath));
}
