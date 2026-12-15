<?php
require_once __DIR__.'/db_connect.php';
require_once __DIR__.'/family_guard.php';
$actor=require_user(); $uid=$actor['uid'];
require_role($actor,['patient','doctor']); if ($actor['role']==='doctor') require_role($actor,['doctor'],true);
$action=$_POST['action']??'';
function appointment_time($value): string {
    $value=text_input($value,100,true);
    $normalized=str_replace([' at ','T'],' ',$value);
    $date=DateTimeImmutable::createFromFormat('!Y-m-d H:i',$normalized);
    if (!$date || $date->format('Y-m-d H:i')!==$normalized || $date < new DateTimeImmutable()) fail(422,'Choose a valid future appointment date and time.');
    return $normalized;
}
function auto_decline_expired_appointments(): void {
    $pending = rows("SELECT id, patient_id, preferred_time FROM appointments WHERE status='pending' AND preferred_time IS NOT NULL AND preferred_time NOT LIKE 'QR Walk-in%'");
    if (empty($pending)) return;
    $now = new DateTimeImmutable('now', new DateTimeZone('UTC'));
    foreach ($pending as $appt) {
        $raw = (string)($appt['preferred_time'] ?? '');
        $norm = trim(str_replace([' at ', 'T'], ' ', $raw));
        $dt = DateTimeImmutable::createFromFormat('!Y-m-d H:i', $norm, new DateTimeZone('UTC'));
        if (!$dt && preg_match('/(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2})/', $norm, $m)) {
            $dt = DateTimeImmutable::createFromFormat('!Y-m-d H:i', $m[1], new DateTimeZone('UTC'));
        }
        if ($dt && $dt < $now) {
            $id = (int)$appt['id'];
            $updated = db_query("UPDATE appointments SET status='declined', share_docs=0 WHERE id=? AND status='pending'", [$id]);
            if ($updated->affected_rows > 0) {
                refresh_appointment_mac($id);
                $fullAppt = row('SELECT patient_id, doctor_id FROM appointments WHERE id=?', [$id]);
                if ($fullAppt) {
                    $cleared = rows('SELECT id FROM appointments WHERE patient_id=? AND doctor_id=? AND share_docs=1', [(string)$fullAppt['patient_id'], (string)$fullAppt['doctor_id']]);
                    db_query('UPDATE appointments SET share_docs=0 WHERE patient_id=? AND doctor_id=? AND share_docs=1', [(string)$fullAppt['patient_id'], (string)$fullAppt['doctor_id']]);
                    foreach ($cleared as $ca) {
                        refresh_appointment_mac((int)$ca['id']);
                    }
                }
                audit_record_access(['uid' => 'system'], (string)$appt['patient_id'], 'appointment_declined', $id, 'Mode2_Routine', 'DENY_403');
            }
        }
    }
}
auto_decline_expired_appointments();

if ($_SERVER['REQUEST_METHOD']==='GET') {
    $column=$actor['role']==='doctor'?'doctor_id':'patient_id';
    $requestedPatient=$actor['role']==='patient'?text_input($_GET['patient_id']??'',100,false):'';
    $scopeUid=$uid;
    if ($actor['role']==='patient' && $requestedPatient!=='' && $requestedPatient!==$uid) {
        require_family_permission($actor,$requestedPatient,'appointment');
        $scopeUid=$requestedPatient;
    }
    $sql="SELECT a.*,a.share_docs AS share_documents,(SELECT is_verified FROM users WHERE uid=a.patient_id) AS patient_verified,(SELECT is_verified FROM users WHERE uid=a.doctor_id) AS doctor_verified FROM appointments a WHERE a.$column=?";
    $params=[$scopeUid];
    foreach (['doctor_id','patient_id','status'] as $key) if (!empty($_GET[$key]) && !($actor['role']==='patient' && $key==='patient_id')) { $sql.=" AND a.$key=?"; $params[]=text_input($_GET[$key],100); }
    $data=rows($sql.' ORDER BY request_date DESC, id DESC LIMIT 300',$params);
    foreach ($data as &$r) $r['share_documents']=(bool)$r['share_documents'];
    respond($data);
}
require_post(); require_feature($actor,'appointment'); rate_limit('appointments:'.$uid,30,60);
if ($action==='book') {
    require_role($actor,['patient']);
    $requestedPatient=text_input($_POST['patientId']??'',100,false);
    $targetPatientUid=($requestedPatient!=='' && $requestedPatient!==$uid)?$requestedPatient:$uid;
    $targetPatientName=$actor['name'];
    $share=(int)filter_var($_POST['share']??false,FILTER_VALIDATE_BOOLEAN);
    if ($targetPatientUid!==$uid) {
        require_family_permission($actor,$targetPatientUid,'appointment');
        $memberRow=row("SELECT u.uid,u.name FROM users u WHERE u.uid=? AND u.role='patient' AND u.account_status='active' AND " . account_visible_sql('u') . " LIMIT 1",[$targetPatientUid]);
        if (!$memberRow) fail(404,'Family member account unavailable.');
        $targetPatientName=$memberRow['name'];
        if ($share && !has_family_permission($uid,$targetPatientUid,'history')) {
            fail(403,'Enable View History permission for this family member to share their medical records, or select Keep Private.');
        }
    }
    $did=text_input($_POST['doctorId']??'',100,true);
    $qrToken=text_input($_POST['qr_token']??'',260,false);
    if ($qrToken!=='') {
        require_once __DIR__.'/crypto.php';
        $verifiedDid=verify_doctor_qr_token($qrToken, user_qr_epoch($did));
        if (!$verifiedDid || $verifiedDid!==$did) fail(422,'Invalid, expired, or revoked MEDeLIFE doctor QR code.');
    }
    $doctor=row("SELECT u.uid,u.role,u.is_verified,u.verified_mac,u.name FROM users u WHERE u.uid=? AND u.role='doctor' AND u.is_verified=1 AND u.account_status='active' AND " . account_visible_sql('u'),[$did]);
    if (!$doctor || !is_user_verified_mac_valid($doctor) || is_doctor_blocked($targetPatientUid, $did)) fail(422,'Doctor unavailable.');
    $bookingMode=$_POST['booking_mode']??'scheduled';
    if ($bookingMode==='walkin') {
        if ($qrToken==='') fail(422,'Walk-in quick registration requires scanning the doctor\'s QR code.');
        $time='QR Walk-in ('.(new DateTimeImmutable())->format('Y-m-d H:i').' UTC)';
        if (row("SELECT id FROM appointments WHERE patient_id=? AND doctor_id=? AND preferred_time LIKE 'QR Walk-in%' AND status='pending'",[$targetPatientUid,$did])) fail(409,'You already have a pending QR walk-in request with this doctor.');
    } else {
        $time=appointment_time($_POST['time']??'');
        if (row("SELECT id FROM appointments WHERE patient_id=? AND doctor_id=? AND preferred_time=? AND status IN ('pending','accepted')",[$targetPatientUid,$did,$time])) fail(409,'You already have a request for this appointment time.');
    }
    ensure_policy_integrity_schema();
    $reqDate=gmdate('Y-m-d H:i:s');
    $apptMac=policy_appointment_mac($targetPatientUid,$did,'pending',$share,$reqDate);
    $stmt=db_query("INSERT INTO appointments (patient_id,patient_name,doctor_id,doctor_name,preferred_time,share_docs,status,request_date,appt_mac) VALUES (?,?,?,?,?,?,'pending',?,?)",[$targetPatientUid,$targetPatientName,$did,$doctor['name'],$time,$share,$reqDate,$apptMac]);
    audit_record_access($actor,$targetPatientUid,'appointment_booked',(int)$stmt->insert_id?:null);
    respond(['status'=>'success']);
}
$id=(int)($_POST['id']??0); $a=row('SELECT * FROM appointments WHERE id=?',[$id]);
$isDirectParticipant = $a && in_array($uid,[$a['patient_id'],$a['doctor_id']],true);
$isFamilyApptManager = $a && $actor['role']==='patient' && $a['patient_id']!==$uid && has_family_permission($uid,$a['patient_id'],'appointment');
if (!$a || (!$isDirectParticipant && !$isFamilyApptManager)) fail(404,'Appointment unavailable.');
if (in_array($action,['update_status','update_time','request_access'],true) && $a['doctor_id']!==$uid) fail(403,'Only the assigned doctor can do this.');
if ($action==='update_status') {
    $status=enum_input($_POST['status']??'',['accepted','declined']);
    if ($a['status']!=='pending') fail(409,'This appointment has already been resolved.');
    $conn->begin_transaction();
    $updated=db_query("UPDATE appointments SET status=?, share_docs=CASE WHEN ?='declined' THEN 0 ELSE share_docs END WHERE id=? AND status='pending'",[$status,$status,$id]);
    if (!$updated->affected_rows) { $conn->rollback(); fail(409,'This appointment has already been resolved.'); }
    refresh_appointment_mac($id);
    if ($status==='declined') {
        $toClear = rows("SELECT id FROM appointments WHERE patient_id=? AND doctor_id=? AND (share_docs=1 OR access_request='pending')",[$a['patient_id'],$uid]);
        db_query("UPDATE appointments SET share_docs=0, access_request='none' WHERE patient_id=? AND doctor_id=? AND (share_docs=1 OR access_request='pending')",[$a['patient_id'],$uid]);
        foreach ($toClear as $tc) {
            refresh_appointment_mac((int)$tc['id']);
        }
        revoke_docs_pin_grants((string)$a['patient_id'], (string)$uid);
    }
    $conn->commit();
    audit_record_access($actor,$a['patient_id'],$status==='accepted'?'appointment_accepted':'appointment_declined',$id,'Mode2_Routine',$status==='accepted'?'ALLOW_200':'DENY_403');
} elseif ($action==='update_time') {
    if ($a['status']!=='accepted') fail(409,'Only confirmed appointments can be scheduled.');
    $savedTime=appointment_time($_POST['time']??'');
    db_query('UPDATE appointments SET scheduled_time=? WHERE id=?',[$savedTime,$id]);
    audit_record_access($actor,$a['patient_id'],'appointment_scheduled',$id);
    respond(['status'=>'success','scheduled_time'=>$savedTime]);
}
elseif ($action==='request_access') {
    if ($a['status']!=='accepted') fail(409,'Accept the appointment before requesting access.');
    db_query("UPDATE appointments SET access_request='pending' WHERE id=?",[$id]);
    audit_record_access($actor,$a['patient_id'],'access_requested',$id);
} elseif ($action==='access_response') {
    $canGrantAsFamily = $isFamilyApptManager && has_family_permission($uid,$a['patient_id'],'history');
    if ($a['patient_id']!==$uid && !$canGrantAsFamily) fail(403,'Only the patient can grant access.');
    if ($a['status']!=='accepted' || $a['access_request']!=='pending') fail(409,'There is no active access request for this appointment.');
    $allow=(int)filter_var($_POST['allow']??false,FILTER_VALIDATE_BOOLEAN);
    $updated=db_query("UPDATE appointments SET access_request='resolved',share_docs=? WHERE id=? AND status='accepted' AND access_request='pending'",[$allow,$id]);
    if (!$updated->affected_rows) fail(409,'This access request has already been resolved.');
    refresh_appointment_mac($id);
    audit_record_access($actor,$a['patient_id'],$allow?'access_granted':'access_denied',$id);
} elseif (in_array($action,['delete','cancel'],true)) {
    if ($action==='cancel' && ((!$isDirectParticipant && !$isFamilyApptManager) || ($a['doctor_id']===$uid && $a['patient_id']!==$uid) || $a['status']!=='pending')) fail(409,'Only pending appointment requests can be cancelled.');
    db_query('DELETE FROM appointments WHERE id=?',[$id]);
    audit_record_access($actor,$a['patient_id'],'appointment_cancelled',$id);
}
else fail(400,'Unknown action.');
respond(['status'=>'success']);
