<?php
require_once __DIR__.'/db_connect.php';
require_once __DIR__.'/family_guard.php';
$actor=require_user(); require_role($actor,['patient','doctor','pharmacy']);
if ($actor['role']==='pharmacy') respond([]);
$targetPatient=$actor['uid'];
if ($actor['role']==='patient') {
    $requestedPatient=text_input($_GET['patient_uid']??'',100,false);
    if ($requestedPatient!=='' && $requestedPatient!==$actor['uid']) {
        require_family_permission($actor,$requestedPatient,'view_log');
        $targetPatient=$requestedPatient;
    }
}
if ($actor['role']==='doctor') {
    $logs=rows("
        SELECT l.id,l.viewer_uid,l.patient_uid,l.record_id,l.created_at,l.created_at AS viewed_at,l.resource,
               u.name AS doctor_name,u.name AS patient_name,
               v.name AS actor_name,v.role AS actor_role,
               'Private' AS ip_address
        FROM clinical_access_logs l
        JOIN users u ON u.uid=l.patient_uid
        JOIN users v ON v.uid=l.viewer_uid
        WHERE l.viewer_uid=? OR l.patient_uid=?
        ORDER BY l.created_at DESC, l.id DESC
        LIMIT 150
    ",[$actor['uid'],$actor['uid']]);
} else {
    $logs=rows("
        SELECT l.id,l.viewer_uid,l.patient_uid,l.record_id,l.created_at,l.created_at AS viewed_at,l.resource,
               v.name AS doctor_name,u.name AS patient_name,
               v.name AS actor_name,v.role AS actor_role,
               'Private' AS ip_address
        FROM clinical_access_logs l
        JOIN users u ON u.uid=l.patient_uid
        JOIN users v ON v.uid=l.viewer_uid
        WHERE (l.patient_uid=? OR l.viewer_uid=?)
          AND NOT (l.viewer_uid=? AND l.resource IN ('report_list','record_overview'))
        ORDER BY l.created_at DESC, l.id DESC
        LIMIT 150
    ",[$targetPatient,$targetPatient,$targetPatient]);
}
foreach ($logs as &$log) {
    $log['is_self']=($log['viewer_uid']===$actor['uid']);
    $log['is_subject_self']=($log['viewer_uid']===$targetPatient);
    $log['formatted_time']=date('M d, Y H:i',strtotime($log['created_at'])).' UTC';
    $log['event_category']=match($log['resource']) {
        'report_download','report_list','record_overview','profile_view','access_requested','access_granted','access_denied','pharmacy_prescription_view','pharmacy_prescription_download' => 'access',
        'prescription_created','doctor_report_upload','patient_report_upload','patient_report_delete','report_privacy_update' => 'document',
        'appointment_booked','appointment_accepted','appointment_declined','appointment_scheduled','appointment_cancelled' => 'appointment',
        'emergency_requested','emergency_approved','emergency_declined','doctor_blocked','angel_request_sent','angel_accepted','angel_removed' => 'angel',
        'profile_update','verification_submitted','family_request_sent','family_accepted','family_declined','family_removed','pharmacy_share_granted','pharmacy_share_revoked' => 'account',
        default => 'access'
    };
    $log['accessed_documents']=match($log['resource']) {
        'report_download'       => 'Medical attachment downloaded',
        'report_list'           => 'Medical record list viewed',
        'record_overview'       => 'AI clinical summary viewed',
        'profile_view'          => 'Patient clinical profile viewed',
        'profile_update'        => 'Profile details updated',
        'prescription_created'  => 'Written prescription issued',
        'doctor_report_upload'  => 'Clinical report uploaded by doctor',
        'patient_report_upload' => 'Health document uploaded',
        'patient_report_delete' => 'Uploaded health document deleted',
        'report_privacy_update' => 'Report visibility settings updated',
        'emergency_requested'   => 'Emergency record access requested',
        'emergency_approved'    => 'Emergency access approved by Angel',
        'emergency_declined'    => 'Emergency access declined by Angel',
        'doctor_blocked'        => 'Doctor access revoked and blocked',
        'angel_request_sent'    => 'Angel caregiver invitation sent',
        'angel_accepted'        => 'Angel caregiver connection accepted',
        'angel_removed'         => 'Angel caregiver connection removed',
        'family_request_sent'   => 'Family care request sent',
        'family_accepted'       => 'Family care permissions approved',
        'family_declined'       => 'Family care request declined',
        'family_removed'        => 'Family care connection removed',
        'appointment_booked'    => 'Consultation appointment requested',
        'appointment_accepted'  => 'Consultation appointment accepted',
        'appointment_declined'  => 'Consultation appointment declined',
        'appointment_scheduled' => 'Appointment schedule time updated',
        'appointment_cancelled' => 'Appointment cancelled or removed',
        'access_requested'      => 'Medical record sharing requested',
        'access_granted'        => 'Medical record sharing granted',
        'access_denied'         => 'Medical record sharing declined',
        'pharmacy_share_granted'=> 'Pharmacy prescription access granted',
        'pharmacy_share_revoked'=> 'Pharmacy prescription access revoked',
        'pharmacy_prescription_view'=> 'Prescription viewed by verified pharmacy',
        'pharmacy_prescription_download'=> 'Prescription file viewed by pharmacy',
        'verification_submitted'=> 'Verification credentials submitted',
        default                 => 'Medical records'
    };
}
if ($actor['role']==='patient' && ($_GET['bundle']??'')==='1') {
    $appts=rows("SELECT id,patient_id,doctor_id,patient_name,doctor_name,preferred_time,scheduled_time,status,request_date,share_docs FROM appointments WHERE patient_id=? ORDER BY request_date DESC LIMIT 150",[$targetPatient]);
    foreach ($appts as &$a) $a['share_documents']=(bool)$a['share_docs'];
    $uploads=rows("SELECT id,doctor_name,report_type,doc_category,uploaded_by,is_manual,timestamp FROM reports WHERE patient_id=? AND (privacy_level='all' OR privacy_level IS NULL) ORDER BY timestamp DESC LIMIT 150",[$targetPatient]);
    foreach ($uploads as &$u) $u['formatted_date']=date('M d, Y',strtotime($u['timestamp']));
    respond(['audit'=>$logs,'appointments'=>$appts,'uploads'=>$uploads]);
}
respond($logs);
