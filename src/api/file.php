<?php
require_once __DIR__.'/db_connect.php';
require_once __DIR__.'/uploads.php';
require_once __DIR__.'/community_domain.php';
require_once __DIR__.'/family_guard.php';
require_once __DIR__.'/pharmacy_guard.php';
require_once __DIR__.'/clinic_guard.php';
$actor=require_user(true);
$path=text_input($_GET['path']??'',400,true);
if (!preg_match('~^(uploads/(?:community/|avatars/|covers/|verifications/)?[a-zA-Z0-9_.-]+|private/[a-f0-9]+\.(?:pdf|jpg|png|webp)\.enc)$~',$path)) fail(404,'File unavailable.');
$report=row('SELECT * FROM reports WHERE file_path=?',[$path]);
$doc=row('SELECT * FROM verification_documents WHERE file_path=? OR file_path=?',[$path,'../'.$path]);
$private=false;
if ($report) {
    if ($actor['role']==='pharmacy') {
        $accessCode=normalize_rx_share_code(text_input($_GET['access_code']??'',30,false));
        if (($report['uploaded_by']??'')!=='doctor' || ($report['report_type']??'')!=='Prescription' || ($report['privacy_level']??'all')==='doctors_only' || !pharmacy_report_access_allowed($actor,$report['patient_id'],(int)$report['id'],$accessCode!==''?$accessCode:null)) {
            fail(403,'File unavailable.');
        }
        $private=true;
        audit_record_access($actor,$report['patient_id'],'pharmacy_prescription_download',(int)$report['id']);
    } else {
        if ($actor['role']==='patient' && $actor['uid']!==$report['patient_id']) require_family_permission($actor,$report['patient_id'],'history');
        else require_patient_access($actor,$report['patient_id']);
        $private=true;
        if ($actor['role']==='patient' && $report['privacy_level']==='doctors_only') fail(403,'File unavailable.');
        audit_record_access($actor,$report['patient_id'],'report_download',(int)$report['id'],$actor['role']==='doctor'?'Mode2_4_Doc':($actor['uid']===$report['patient_id']?'Mode1_Self':'Mode5_Family'),'ALLOW_200');
    }
} elseif ($doc) {
    $isClinicAdminDocOwner = ($doc['role'] ?? '') === 'clinic'
        && ($actor['role'] ?? '') === 'doctor'
        && ($ac = doctor_active_clinic($actor['uid']))
        && $ac['uid'] === $doc['uid']
        && $ac['member_role'] === 'admin';
    if ($doc['uid']!==$actor['uid'] && !$isClinicAdminDocOwner) require_role($actor,['admin']); $private=true;
} elseif ($communityMedia = (has_community_cover_column() ? row("SELECT u.uid FROM users u WHERE (u.community_pic=? OR u.community_cover=?) AND u.community_enabled=1 AND u.account_status NOT IN ('banned','suspended') AND " . community_visible_sql('u'),[$path,$path]) : row("SELECT u.uid FROM users u WHERE u.community_pic=? AND u.community_enabled=1 AND u.account_status NOT IN ('banned','suspended') AND " . community_visible_sql('u'),[$path]))) {
    if ($actor['role']!=='admin' && $communityMedia['uid']!==$actor['uid'] && row('SELECT id FROM blocked_users WHERE (user_uid=? AND blocked_uid=?) OR (user_uid=? AND blocked_uid=?)',[$actor['uid'],$communityMedia['uid'],$communityMedia['uid'],$actor['uid']])) fail(404,'File unavailable.');
} elseif ($avatarOwner = row("SELECT u.uid,u.role,u.is_verified,u.account_status FROM users u WHERE u.profile_pic=? AND (" . account_visible_sql('u') . " OR u.uid=?)",[$path,$actor['uid']])) {
    $pharmacyAccessCode = $actor['role'] === 'pharmacy'
        ? normalize_rx_share_code(text_input($_GET['access_code'] ?? '', 30, false))
        : '';
    $allowed = $avatarOwner['uid']===$actor['uid'] || $actor['role']==='admin'
        || (in_array($avatarOwner['role'], ['doctor', 'pharmacy'], true) && !empty($avatarOwner['is_verified']) && ($avatarOwner['account_status']??'')==='active')
        || ($actor['role']==='doctor' && is_user_verified_mac_valid($actor) && !is_doctor_blocked($avatarOwner['uid'], $actor['uid']) && (row("SELECT id FROM appointments WHERE patient_id=? AND doctor_id=? AND status='accepted' LIMIT 1",[$avatarOwner['uid'],$actor['uid']]) || has_emergency_access_grant($avatarOwner['uid'], $actor['uid']) || has_docs_pin_grant($avatarOwner['uid'], $actor['uid'])))
        || ($actor['role']==='pharmacy' && !empty($actor['is_verified']) && !empty(pharmacy_active_shares_for_patient($actor['uid'], $avatarOwner['uid'], $pharmacyAccessCode !== '' ? $pharmacyAccessCode : null)))
        || ($actor['role']==='patient' && (
            row("SELECT id FROM angel_connections WHERE ((patient_uid=? AND angel_uid=?) OR (patient_uid=? AND angel_uid=?)) AND status='accepted' LIMIT 1",[$actor['uid'],$avatarOwner['uid'],$avatarOwner['uid'],$actor['uid']])
            || has_any_family_link($actor['uid'],$avatarOwner['uid'])
            || (!empty($_SESSION['family_lookup_uids'][$avatarOwner['uid']]) && (int)$_SESSION['family_lookup_uids'][$avatarOwner['uid']] >= time())
        ));
    if (!$allowed) fail(404,'File unavailable.');
} else {
    // Match decoded JSON strings, including older arrays with escaped slashes.
    // JSON_SEARCH uses LIKE patterns, so escape wildcard characters in filenames.
    $pattern=str_replace(['!','%','_'],['!!','!%','!_'],$path);
    $posts=post_query("AND JSON_SEARCH(p.images,'one',?,'!','$[*]') IS NOT NULL",[$pattern]);
    if (!$posts) fail(404,'File unavailable.');
}
if (str_starts_with($path,'private/')) {
    $file=private_storage().'/'.basename($path);
    if (!is_file($file)) fail(404,'File unavailable.');
    $fileContext = '';
    if ($report) {
        $rVer = (int)($report['row_version'] ?? 1);
        $fileContext = phi_file_context('reports', (string)$report['patient_id'], $path, (string)($report['report_type'] ?? ''), (string)($report['privacy_level'] ?? 'all'), (string)($report['uploaded_by'] ?? ''), '', $rVer);
    } elseif ($doc) {
        $fileContext = phi_file_context('verification', (string)$doc['uid'], $path);
    }
    $data=decrypt_phi((string)file_get_contents($file), $fileContext);
} else {
    $file=find_upload_file($path);
    if (!$file) fail(404,'File unavailable.');
    $data=file_get_contents($file);
}
$mime=(new finfo(FILEINFO_MIME_TYPE))->buffer($data);
if (!in_array($mime,['application/pdf','image/jpeg','image/png','image/webp'],true)) fail(404,'File unavailable.');
$expectedMime = str_starts_with($path, 'private/') ? phi_mime_from_path($path) : '';
if ($expectedMime !== '' && $mime !== $expectedMime) fail(404,'File unavailable.');
header('Content-Type: '.$mime); header('Content-Length: '.strlen($data));
header('Content-Security-Policy: sandbox');
$inlinePreview=($private && ($_GET['inline']??'')==='1');
header('Content-Disposition: '.($private && !$inlinePreview?'attachment':'inline').'; filename="'.basename(str_replace('.enc','',$path)).'"');
echo $data;
