<?php
require_once __DIR__.'/family_guard.php';
// Authorization for the existing caregiver workflow; caller IDs are never trusted.
$actor=require_user(); $secure_uid=$actor['uid'];
$action=$_POST['action']??$_GET['action']??'';
$read=['search','get_lists','get_notifications','check_emergency'];
if (!in_array($action,$read,true)) { require_post(); rate_limit('angel:'.$secure_uid,30,60); }
$effective_uid=$secure_uid;
$familyMemberUid=text_input($_POST['family_member_uid']??$_GET['family_member_uid']??'',100,false);
if ($familyMemberUid!=='' && $familyMemberUid!==$secure_uid) {
    if (!in_array($action,['search','send_request','get_lists','accept','decline','remove'],true)) fail(403,'Family caregiver delegation is not permitted for this action.');
    require_family_permission($actor,$familyMemberUid,'angel');
    $effective_uid=$familyMemberUid;
}
$_GET['uid']=$effective_uid;
if ($action==='send_request') {
    require_role($actor,['patient']); $_POST['requester_uid']=$effective_uid;
    $target=text_input($_POST['target_uid']??'',100,true);
    if ($target===$effective_uid || !row("SELECT u.uid FROM users u WHERE u.uid=? AND u.role='patient' AND u.account_status='active' AND " . account_visible_sql('u'),[$target])) fail(422,'Invalid caregiver.');
}
if (in_array($action,['accept','decline','remove'],true)) {
    $c=row('SELECT * FROM angel_connections WHERE id=?',[(int)($_POST['connection_id']??0)]);
    if (!$c || !in_array($effective_uid,[$c['patient_uid'],$c['angel_uid']],true)) fail(404,'Connection unavailable.');
    if (in_array($action,['accept','decline'],true) && ($c['angel_uid']!==$effective_uid || $c['status']!=='pending')) fail(403,'Only the invited caregiver can respond.');
}
if ($action==='request_emergency') {
    require_role($actor,['doctor'],true);
    rate_limit('angel-emergency:'.$secure_uid,10,300);
    $lookupToken=text_input($_POST['emergency_lookup_token']??'',360,false);
    if ($lookupToken!=='') {
        require_once __DIR__.'/crypto.php';
        $resolvedPat=verify_emergency_lookup_token($lookupToken,$secure_uid);
        if (!$resolvedPat) fail(422,'Invalid or expired emergency lookup token.');
        $patient=$resolvedPat;
        $_POST['patient_uid']=$patient;
    } else {
        $patient=text_input($_POST['patient_uid']??'',100,true);
    }
    if (!row("SELECT u.uid FROM users u WHERE u.uid=? AND u.role='patient' AND u.account_status='active' AND " . account_visible_sql('u'),[$patient])) fail(404,'Patient account not found.');
    $_POST['doctor_uid']=$secure_uid; $_POST['doctor_name']=$actor['name'];
}
if ($action==='resolve_emergency') {
    require_role($actor,['patient']);
    $r=row("SELECT e.* FROM emergency_requests e JOIN angel_connections a ON a.patient_uid=e.patient_uid WHERE e.id=? AND e.status='pending' AND a.angel_uid=? AND a.status='accepted'",[(int)($_POST['req_id']??0),$secure_uid]);
    if (!$r) fail(403,'Only an authorized caregiver can resolve this request.');
    enum_input($_POST['status']??'',['approved','declined']);
    $_POST['doctor_uid']=$r['doctor_uid']; $_POST['patient_uid']=$r['patient_uid'];
}
if ($action==='block_doctor') {
    $patient=text_input($_POST['patient_uid']??'',100,true);
    if ($patient!==$secure_uid && !row("SELECT id FROM angel_connections WHERE patient_uid=? AND angel_uid=? AND status='accepted'",[$patient,$secure_uid])) fail(403,'Caregiver access required.');
    $blockedDoc = text_input($_POST['doctor_uid']??'',100,true);
    $appts = rows('SELECT id FROM appointments WHERE patient_id=? AND doctor_id=?', [$patient, $blockedDoc]);
    db_query('UPDATE appointments SET share_docs=0 WHERE patient_id=? AND doctor_id=?',[$patient,$blockedDoc]);
    foreach ($appts as $ap) {
        refresh_appointment_mac((int)$ap['id']);
    }
    revoke_docs_pin_grants($patient, $blockedDoc);
    revoke_emergency_access_grants($patient, $blockedDoc);
}
if ($action==='revoke_emergency') {
    $patient=text_input($_POST['patient_uid']??'',100,true);
    if ($patient!==$secure_uid && !row("SELECT id FROM angel_connections WHERE patient_uid=? AND angel_uid=? AND status='accepted'",[$patient,$secure_uid])) fail(403,'Caregiver access required.');
}
