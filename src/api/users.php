<?php
require_once __DIR__.'/db_connect.php';
require_once __DIR__.'/uploads.php';
require_once __DIR__.'/pharmacy_guard.php';
require_once __DIR__.'/clinic_guard.php';
$actor=require_user(true); $uid=$actor['uid']; $action=$_POST['action']??$_GET['action']??'';
if (in_array($action,['sync','update_profile'],true)) {
    require_post(); $actor=require_user();
    if ($action==='sync') respond(['status'=>'success']); // Legacy sync cannot create accounts or alter roles.
    foreach (['role','is_verified','account_status','password','email'] as $protected) if (isset($_POST[$protected])) fail(422,'This field cannot be changed here.');
    if (isset($_POST['uid']) && $_POST['uid']!==$uid) fail(403,'You can only update your own profile.');
    $fields=['name'=>100,'phone'=>20,'address'=>2000,'chamber'=>500,'institute'=>255,'road'=>255,'area'=>255,'specialist'=>100,'degrees'=>100,'time'=>1000,'gender'=>20,'age'=>3,'bloodGroup'=>10,'height'=>10,'weight'=>10,'emName'=>100,'emPhone'=>20,'emRelation'=>100,'emEmail'=>100,'regNum'=>100];
    $map=['bloodGroup'=>'blood_group','emName'=>'em_name','emPhone'=>'em_phone','emRelation'=>'em_relation','emEmail'=>'em_email','regNum'=>'reg_num'];
    $sets=[]; $params=[];
    foreach ($fields as $key=>$max) if (array_key_exists($key,$_POST)) {
        $value=text_input($_POST[$key],$max,$key==='name');
        if ($key==='regNum' && !empty($actor['is_verified']) && !empty($actor['reg_num']) && $value!==$actor['reg_num']) fail(422,'Verified registration number cannot be modified.');
        if ($key==='age' && $value!=='' && (!ctype_digit($value) || (int)$value>130)) fail(422,'Invalid age.');
        $sets[]=($map[$key]??$key).'=?'; $params[]=$key==='age'&&$value===''?null:$value;
    }
    if (array_key_exists('latitude', $_POST)) {
        ensure_pharmacy_location_columns();
        $latVal = normalize_geo_coordinate($_POST['latitude'], -90.0, 90.0);
        if ($latVal === false) fail(422, 'Enter a valid latitude between -90 and 90.');
        $sets[] = 'latitude=?';
        $params[] = $latVal;
    }
    if (array_key_exists('longitude', $_POST)) {
        ensure_pharmacy_location_columns();
        $lngVal = normalize_geo_coordinate($_POST['longitude'], -180.0, 180.0);
        if ($lngVal === false) fail(422, 'Enter a valid longitude between -180 and 180.');
        $sets[] = 'longitude=?';
        $params[] = $lngVal;
    }
    $oldPic = $actor['profile_pic'] ?? null;
    $uploadedPic = null;
    if (isset($_FILES['profile_pic']) && $_FILES['profile_pic']['error']!==UPLOAD_ERR_NO_FILE) { $uploadedPic=save_upload($_FILES['profile_pic'],'avatars'); $sets[]='profile_pic=?'; $params[]=$uploadedPic; }
    if ($sets) {
        $params[]=$uid;
        db_query('UPDATE users SET '.implode(',',$sets).' WHERE uid=?',$params);
        if ($uploadedPic && $oldPic && $oldPic !== $uploadedPic && $oldPic !== ($actor['community_pic'] ?? null) && $oldPic !== ($actor['community_cover'] ?? null)) {
            delete_stored_file($oldPic);
        }
    }
    $pharmacyUpdated = false;
    if ($actor['role']==='pharmacy') {
        $pharmacyKeys = ['establishedYear','website','location','services','about','socialLinks','social_facebook','social_instagram','social_x','social_linkedin','social_whatsapp'];
        $hasPharmacyInput = false;
        foreach ($pharmacyKeys as $pk) if (array_key_exists($pk, $_POST)) { $hasPharmacyInput = true; break; }
        if ($hasPharmacyInput) {
            ensure_pharmacy_tables();
            $existingProfile = row('SELECT * FROM pharmacy_profiles WHERE user_uid=?', [$uid]) ?: [];
            $estYear = array_key_exists('establishedYear', $_POST)
                ? normalize_established_year($_POST['establishedYear'])
                : (isset($existingProfile['established_year']) && $existingProfile['established_year'] !== null ? (int)$existingProfile['established_year'] : null);
            if ($estYear === false) fail(422, 'Enter a valid 4-digit establishment year.');

            $website = array_key_exists('website', $_POST)
                ? normalize_safe_web_url($_POST['website'])
                : ($existingProfile['website'] ?? '');
            if ($website === null) fail(422, 'Enter a valid http:// or https:// website URL.');

            $location = array_key_exists('location', $_POST)
                ? text_input($_POST['location'], 255)
                : ($existingProfile['location'] ?? '');
            $services = array_key_exists('services', $_POST)
                ? text_input($_POST['services'], 1000)
                : ($existingProfile['services'] ?? '');
            $about = array_key_exists('about', $_POST)
                ? text_input($_POST['about'], 2000)
                : ($existingProfile['about'] ?? '');

            $socialRaw = null;
            if (array_key_exists('socialLinks', $_POST)) {
                $socialRaw = $_POST['socialLinks'];
            } else {
                $existingSocial = json_decode((string)($existingProfile['social_links'] ?? '{}'), true) ?: [];
                foreach (PHARMACY_SOCIAL_KEYS as $sk) {
                    $postKey = 'social_' . $sk;
                    if (array_key_exists($postKey, $_POST)) $existingSocial[$sk] = $_POST[$postKey];
                }
                $socialRaw = $existingSocial;
            }
            $socialLinks = normalize_pharmacy_social_links($socialRaw);
            if ($socialLinks === null) fail(422, 'Social links must be valid http:// or https:// URLs.');
            $socialJson = json_encode($socialLinks, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);

            db_query(
                'INSERT INTO pharmacy_profiles (user_uid, established_year, website, location, services, about, social_links)
                 VALUES (?, ?, ?, ?, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE
                   established_year=VALUES(established_year),
                   website=VALUES(website),
                   location=VALUES(location),
                   services=VALUES(services),
                   about=VALUES(about),
                   social_links=VALUES(social_links)',
                [$uid, $estYear, $website, $location, $services, $about, $socialJson]
            );
            $pharmacyUpdated = true;
        }
    }
    if ($sets || $pharmacyUpdated) {
        audit_record_access($actor,$uid,'profile_update');
    }
    respond(['status'=>'success']+($uploadedPic?['profile_pic'=>$uploadedPic]:[]));
}
if ($action==='set_docs_pin') {
    require_post(); $actor=require_user(); require_role($actor,['patient']);
    rate_limit('set-docs-pin:'.$actor['uid'], 15, 300);
    ensure_docs_pin_schema();
    require_once __DIR__ . '/crypto.php';
    $pin=validate_docs_pin((string)($_POST['pin']??''));
    if (array_key_exists('confirm_pin', $_POST)) {
        $confirm=trim((string)$_POST['confirm_pin']);
        if ($confirm !== $pin) fail(422, 'PIN and confirmation PIN do not match.');
    }
    $curRow = row('SELECT docs_pin_epoch FROM users WHERE uid=? LIMIT 1', [$actor['uid']]);
    $newEpoch = (int)($curRow['docs_pin_epoch'] ?? 0) + 1;
    $peppered = pin_pepper_input((string)$actor['uid'], $pin);
    $hash=password_hash($peppered, PASSWORD_ARGON2ID);
    $pinMac = policy_docs_pin_mac((string)$actor['uid'], $newEpoch, $hash);
    $nowUtc=(new DateTimeImmutable('now', new DateTimeZone('UTC')))->format('Y-m-d H:i:s');
    db_query(
        'UPDATE users SET docs_pin_hash=?, docs_pin_mac=?, docs_pin_updated_at=?, docs_pin_epoch=?, docs_pin_failed_attempts=0, docs_pin_locked_at=NULL WHERE uid=?',
        [$hash, $pinMac, $nowUtc, $newEpoch, $actor['uid']]
    );
    revoke_docs_pin_grants($actor['uid']);
    audit_record_access($actor, $actor['uid'], 'docs_pin_set', null, 'Mode3_PIN', 'ALLOW_200');
    respond(['status'=>'success', 'has_docs_pin'=>true, 'docs_pin_updated_at'=>$nowUtc]);
}
if ($action==='clear_docs_pin') {
    require_post(); $actor=require_user(); require_role($actor,['patient']);
    ensure_docs_pin_schema();
    db_query('UPDATE users SET docs_pin_hash=NULL, docs_pin_mac=NULL, docs_pin_updated_at=NULL, docs_pin_epoch=docs_pin_epoch+1, docs_pin_failed_attempts=0, docs_pin_locked_at=NULL WHERE uid=?', [$actor['uid']]);
    revoke_docs_pin_grants($actor['uid']);
    audit_record_access($actor, $actor['uid'], 'docs_pin_cleared', null, 'Mode3_PIN', 'ALLOW_200');
    respond(['status'=>'success', 'has_docs_pin'=>false, 'docs_pin_updated_at'=>null]);
}
if ($action==='unlock_with_pin') {
    require_post(); $actor=require_user(); require_role($actor, ['doctor'], true);
    require_feature($actor, 'report');
    $targetPatient=text_input($_POST['patient_id']??'', 100, true);
    $pin=validate_docs_pin((string)($_POST['pin']??''));
    // Enforce BOTH per-patient global throttle (prevents multi-doctor distributed guessing) and per-clinician throttle.
    rate_limit('docs-pin-patient:'.$targetPatient, 5, 900);
    rate_limit('docs-pin-unlock:'.$actor['uid'].':'.$targetPatient, 5, 900);
    ensure_docs_pin_schema();
    require_once __DIR__ . '/crypto.php';
    $patientUser=row("SELECT uid, role, account_status, docs_pin_hash, docs_pin_mac, docs_pin_epoch, docs_pin_failed_attempts, docs_pin_locked_at FROM users WHERE uid=? AND role='patient' AND account_status='active' LIMIT 1", [$targetPatient]);
    if (!$patientUser) fail(404, 'Patient unavailable.');
    if (is_doctor_blocked($targetPatient, (string)$actor['uid'])) {
        fail(403, 'The patient has blocked emergency access.');
    }
    if (empty($patientUser['docs_pin_hash'])) {
        fail(422, 'This patient has not enabled an emergency document PIN.');
    }
    if (!empty($patientUser['docs_pin_locked_at'])) {
        fail(423, 'This patient\'s Privacy PIN is locked after repeated failed attempts. Ask the patient to reset their PIN.');
    }
    $pinEpoch = (int)($patientUser['docs_pin_epoch'] ?? 0);
    $pinMac = (string)($patientUser['docs_pin_mac'] ?? '');
    if ($pinMac === '' || !hash_equals(policy_docs_pin_mac($targetPatient, $pinEpoch, (string)$patientUser['docs_pin_hash']), $pinMac)) {
        fail(403, 'Privacy PIN integrity verification failed.');
    }
    // Prevent a clinician who heard a static PIN from re-entering it after their 1-hour grant expired or was revoked.
    $priorGrant = row(
        'SELECT id, expires_at, revoked_at FROM docs_pin_grants WHERE patient_uid=? AND doctor_uid=? AND pin_epoch=? LIMIT 1',
        [$targetPatient, $actor['uid'], $pinEpoch]
    );
    if ($priorGrant && (!empty($priorGrant['revoked_at']) || strtotime((string)$priorGrant['expires_at']) <= time())) {
        fail(403, 'This Privacy PIN session has already expired or been revoked for your account. Ask the patient to issue a fresh PIN.');
    }
    if (!password_verify(pin_pepper_input($targetPatient, $pin), (string)$patientUser['docs_pin_hash'])) {
        $fails = (int)($patientUser['docs_pin_failed_attempts'] ?? 0) + 1;
        $nowUtcLock = gmdate('Y-m-d H:i:s');
        if ($fails >= 10) {
            db_query('UPDATE users SET docs_pin_failed_attempts=?, docs_pin_locked_at=? WHERE uid=?', [$fails, $nowUtcLock, $targetPatient]);
            revoke_docs_pin_grants($targetPatient);
            audit_record_access($actor, $targetPatient, 'docs_pin_locked', null, 'Mode3_PIN', 'DENY_423');
            fail(423, 'Privacy PIN locked after 10 consecutive failed attempts. The patient must reset their PIN.');
        }
        db_query('UPDATE users SET docs_pin_failed_attempts=? WHERE uid=?', [$fails, $targetPatient]);
        audit_record_access($actor, $targetPatient, 'docs_pin_failed', null, 'Mode3_PIN', 'DENY_403');
        fail(403, 'Incorrect PIN. Please ask the patient to confirm their 6-digit numeric PIN.');
    }
    db_query('UPDATE users SET docs_pin_failed_attempts=0, docs_pin_locked_at=NULL WHERE uid=?', [$targetPatient]);
    $nowTs = time();
    $grantedAt = gmdate('Y-m-d H:i:s', $nowTs);
    $expiresAt = gmdate('Y-m-d H:i:s', $nowTs + 3600);
    $grantMac = policy_pin_grant_mac($targetPatient, (string)$actor['uid'], $pinEpoch, $expiresAt);
    db_query(
        'INSERT INTO docs_pin_grants (patient_uid, doctor_uid, pin_epoch, granted_at, expires_at, revoked_at, grant_mac) VALUES (?, ?, ?, ?, ?, NULL, ?)
         ON DUPLICATE KEY UPDATE pin_epoch=VALUES(pin_epoch), granted_at=VALUES(granted_at), expires_at=VALUES(expires_at), revoked_at=NULL, grant_mac=VALUES(grant_mac)',
        [$targetPatient, $actor['uid'], $pinEpoch, $grantedAt, $expiresAt, $grantMac]
    );
    audit_record_access($actor, $targetPatient, 'docs_pin_unlocked', null, 'Mode3_PIN', 'ALLOW_200');
    respond(['status'=>'success', 'expires_in_hours'=>1]);
}
if ($action==='rotate_qr_code') {
    require_post(); $actor=require_user();
    if ($actor['role']==='guest') fail(403, 'Create an account to use this feature.');
    $scope = enum_input($_POST['scope'] ?? 'all', ['walkin', 'family', 'vital', 'all']);
    $out = ['status' => 'success', 'scope' => $scope];
    if ($scope === 'walkin' || $scope === 'all') {
        $out['qr_epoch'] = rotate_user_qr_epoch($actor['uid']);
    }
    if ($scope === 'family' || $scope === 'all') {
        $out['family_qr_epoch'] = rotate_user_family_qr_epoch($actor['uid']);
    }
    if ($scope === 'vital' || $scope === 'all') {
        $out['vital_card_epoch'] = rotate_user_vital_card_epoch($actor['uid']);
    }
    audit_record_access($actor, $actor['uid'], 'qr_epoch_rotated');
    respond($out);
}
if ($action==='sleep_account') {
    require_post(); $actor=require_user();
    if ($actor['role']==='guest') fail(403, 'Create an account to use this feature.');
    ensure_account_lifecycle_schema();
    $days=(int)($_POST['days']??0);
    if (!in_array($days, [3, 7, 15, 30], true)) {
        fail(422, 'Select a valid sleep period: 3, 7, 15, or 30 days.');
    }
    $until=(new DateTimeImmutable('now', new DateTimeZone('UTC')))->modify("+{$days} days")->format('Y-m-d H:i:s');
    db_query('UPDATE users SET sleep_until=? WHERE uid=?', [$until, $actor['uid']]);
    audit_record_access($actor, $actor['uid'], 'account_sleep_enabled');
    destroy_session();
    respond(['status'=>'success', 'sleep_until'=>$until, 'redirect'=>'login']);
}
if ($action==='delete_account') {
    require_post(); $actor=require_user();
    if ($actor['role']==='guest') fail(403, 'Create an account to use this feature.');
    ensure_account_lifecycle_schema();
    $password=(string)($_POST['password']??'');
    $confirm=trim((string)($_POST['confirm_text']??''));
    if (strcasecmp($confirm, 'DELETE') !== 0) {
        fail(422, 'Type Delete to confirm account deletion.');
    }
    if (!verify_user_password($password, $actor)) {
        fail(403, 'Incorrect password. Your account was not deleted.');
    }
    $nowUtc = new DateTimeImmutable('now', new DateTimeZone('UTC'));
    $scheduledFor = $nowUtc->modify('+14 days')->format('Y-m-d H:i:s');
    $retentionUntil = $nowUtc->modify('+6 years')->format('Y-m-d H:i:s');
    db_query('UPDATE users SET deletion_scheduled_for=?, data_retention_until=? WHERE uid=?', [$scheduledFor, $retentionUntil, $actor['uid']]);
    audit_record_access($actor, $actor['uid'], 'account_deletion_scheduled');
    destroy_session();
    respond(['status'=>'success', 'deletion_scheduled_for'=>$scheduledFor, 'data_retention_until'=>$retentionUntil, 'redirect'=>'login']);
}
if ($action==='get') {
    $target=text_input($_GET['uid']??$uid,100,true);
    if ($target===$uid) {
        if ($actor['role']==='guest') respond(public_user($actor));
        ensure_docs_pin_schema();
        $pinRow=row('SELECT docs_pin_hash, docs_pin_updated_at FROM users WHERE uid=?',[$uid]) ?: [];
        unset($actor['password'], $actor['docs_pin_hash']);
        $actor['has_docs_pin']=!empty($pinRow['docs_pin_hash']);
        $actor['docs_pin_updated_at']=$pinRow['docs_pin_updated_at']??null;
        if (!empty($actor['is_verified'])) {
            $actor['verification_status']='approved';
        } elseif (empty($actor['verification_status']) || $actor['verification_status']==='unverified') {
            $latestDoc=row('SELECT status,rejection_reason FROM verification_documents WHERE uid=? ORDER BY id DESC LIMIT 1',[$uid]);
            if ($latestDoc) {
                $actor['verification_status']=$latestDoc['status']??'pending';
                if (empty($actor['rejection_reason']) && !empty($latestDoc['rejection_reason'])) $actor['rejection_reason']=$latestDoc['rejection_reason'];
            } else {
                $actor['verification_status']='unverified';
            }
        }
        if ($actor['role']==='pharmacy') {
            ensure_pharmacy_tables();
            $pRow=row('SELECT * FROM pharmacy_profiles WHERE user_uid=?',[$uid]);
            $actor=merge_pharmacy_profile_fields($actor,$pRow);
        }
        if ($actor['role']==='doctor') {
            $docClinic = doctor_active_clinic($uid);
            $actor['clinic_uid'] = $docClinic['uid'] ?? null;
            $actor['clinic_name'] = $docClinic['name'] ?? null;
            $actor['clinic_address'] = $docClinic ? trim(implode(', ', array_filter([$docClinic['address'] ?? '', $docClinic['location'] ?? '']))) : null;
            $actor['clinic_verified'] = $docClinic ? (int)$docClinic['is_verified'] : 0;
        }
        respond($actor);
    }
    ensure_account_lifecycle_schema();
    finalize_due_account_deletions();
    $user=row('SELECT * FROM users WHERE uid=?',[$target]);
    if (!$user || in_array($user['account_status']??'',['banned','suspended'],true) || !empty($user['deleted_at']) || !empty($user['deletion_scheduled_for']) || is_account_sleeping($user)) fail(404,'User unavailable.');
    if ($user['role']==='doctor' && $user['is_verified'] && $user['account_status']==='active') {
        ensure_pharmacy_location_columns();
        ensure_clinic_tables();
        $docPublic = array_intersect_key($user,array_flip(['uid','name','role','is_verified','profile_pic','specialist','degrees','institute','chamber','address','phone','time','latitude','longitude']));
        $docClinic = doctor_active_clinic($user['uid']);
        $docPublic['clinic_uid'] = $docClinic['uid'] ?? null;
        $docPublic['clinic_name'] = $docClinic['name'] ?? null;
        $docPublic['clinic_address'] = $docClinic ? trim(implode(', ', array_filter([$docClinic['address'] ?? '', $docClinic['location'] ?? '']))) : null;
        $docPublic['clinic_verified'] = $docClinic ? (int)$docClinic['is_verified'] : 0;
        respond($docPublic);
    }
    if ($user['role']==='pharmacy' && $user['is_verified'] && $user['account_status']==='active') {
        ensure_pharmacy_tables();
        ensure_pharmacy_location_columns();
        $pRow=row('SELECT * FROM pharmacy_profiles WHERE user_uid=?',[$target]);
        $publicPharm=array_intersect_key($user,array_flip(['uid','name','role','is_verified','reg_num','phone','address','time','profile_pic','latitude','longitude']));
        respond(merge_pharmacy_profile_fields($publicPharm,$pRow));
    }
    if ($user['role']==='patient' && $actor['role']==='doctor' && is_user_verified_mac_valid($actor)) {
        if (is_doctor_blocked($target, $uid)) fail(403,'Patient access is not authorized.');
        ensure_docs_pin_schema();
        ensure_emergency_grants_schema();
        if (has_docs_pin_grant($target, $uid)) {
            audit_record_access($actor,$target,'profile_view_pin', null, 'Mode3_PIN', 'ALLOW_200');
            $unlocked=array_intersect_key($user,array_flip(['uid','name','role','profile_pic','is_verified','gender','age','blood_group','height','weight','em_name','em_phone','em_relation']));
            $unlocked['docs_unlocked_by_pin']=true;
            respond($unlocked);
        }
        if (has_emergency_access_grant($target, $uid)) {
            audit_record_access($actor,$target,'profile_view_emergency', null, 'Mode4_ER', 'ALLOW_200');
            $unlocked=array_intersect_key($user,array_flip(['uid','name','role','profile_pic','is_verified','gender','age','blood_group','height','weight','em_name','em_phone','em_relation']));
            $unlocked['docs_unlocked_by_emergency']=true;
            respond($unlocked);
        }
        $latestApt=row("SELECT id,patient_id,doctor_id,status,share_docs,request_date,appt_mac FROM appointments WHERE patient_id=? AND doctor_id=? ORDER BY request_date DESC, id DESC LIMIT 1",[$target,$uid]);
        if ($latestApt && (!appointment_mac_valid($latestApt) || ($latestApt['status'] ?? '') === 'declined')) fail(403,'Patient access is not authorized.');
        $cutoffSql = gmdate('Y-m-d H:i:s', time() - 30 * 86400);
        $appointment=row("SELECT id,patient_id,doctor_id,status,share_docs,request_date,appt_mac FROM appointments WHERE patient_id=? AND doctor_id=? AND status='accepted' AND request_date >= ? ORDER BY request_date DESC, id DESC LIMIT 1",[$target,$uid,$cutoffSql]);
        if (!$appointment || !appointment_mac_valid($appointment)) fail(403,'Patient access is not authorized.');
        if (!(int)$appointment['share_docs']) respond(public_user($user));
        require_patient_access($actor,$target);
        audit_record_access($actor,$target,'profile_view', null, 'Mode2_Routine', 'ALLOW_200');
        respond(array_intersect_key($user,array_flip(['uid','name','role','profile_pic','is_verified','gender','age','blood_group','height','weight','em_name','em_phone','em_relation'])));
    }
    fail(404,'User unavailable.');
}
if ($action==='search') {
    require_role($actor,['doctor','pharmacy'],true); require_feature($actor,'search');
    rate_limit('user-search:'.$actor['uid'],20,300);
    if ($actor['role']==='pharmacy') {
        ensure_pharmacy_tables();
        $q=text_input($_GET['q']??($_GET['email']??''),100,false);
        $code=normalize_rx_share_code(text_input($_GET['code']??'',30,false));
        if ($code==='' && strlen($q)<2) fail(422,'Enter a patient email/name (at least 2 characters) or an Rx access code.');
        if ($code!=='') {
            rate_limit('rx-code-lookup:'.$actor['uid'],15,300);
            $sql="SELECT u.uid, u.name, u.role, u.profile_pic,
                         MAX(CASE WHEN s.report_id IS NULL THEN 1 ELSE 0 END) AS has_full_scope,
                         MIN(s.expires_at) AS expires_at
                  FROM pharmacy_rx_shares s
                  JOIN users u ON u.uid=s.patient_uid
                  WHERE s.status='active' AND (s.expires_at IS NULL OR s.expires_at > NOW())
                    AND s.access_code_hash=? AND (s.pharmacy_uid IS NULL OR s.pharmacy_uid=?)
                    AND u.role='patient' AND u.account_status='active'";
            $params=[hash_rx_share_code($code), $actor['uid']];
        } else {
            $sql="SELECT u.uid, u.name, u.role, u.profile_pic,
                         MAX(CASE WHEN s.report_id IS NULL THEN 1 ELSE 0 END) AS has_full_scope,
                         MIN(s.expires_at) AS expires_at
                  FROM pharmacy_rx_shares s
                  JOIN users u ON u.uid=s.patient_uid
                  WHERE s.status='active' AND (s.expires_at IS NULL OR s.expires_at > NOW())
                    AND s.pharmacy_uid=?
                    AND u.role='patient' AND u.account_status='active'";
            $params=[$actor['uid']];
        }
        if ($q!=='') {
            $qLower=strtolower($q);
            if (str_contains($qLower,'@')) {
                $sql.=' AND LOWER(u.email)=?';
                $params[]=$qLower;
            } else {
                $escaped=str_replace(['\\','%','_'],['\\\\','\\%','\\_'],$q);
                $sql.=' AND (u.name LIKE ? OR LOWER(u.email)=?)';
                $params[]='%'.$escaped.'%';
                $params[]=$qLower;
            }
        }
        $sql.=' GROUP BY u.uid, u.name, u.role, u.profile_pic ORDER BY u.name ASC LIMIT 20';
        $matches=rows($sql,$params);
        foreach ($matches as &$m) {
            $m['share_scope']=!empty($m['has_full_scope'])?'all':'selected';
            unset($m['has_full_scope']);
        }
        respond($matches);
    }
    $raw=text_input($_GET['q']??($_GET['email']??''),100,true);
    if (strlen($raw)<2) fail(422,'Enter at least 2 characters, a user ID (e.g. u_4ba5f5a295), or an email address.');
    $qLower=strtolower($raw);
    $escaped=str_replace(['!','%','_'],['!!','!%','!_'],$raw);
    $docUid=$actor['uid'];
    ensure_docs_pin_schema();
    ensure_emergency_grants_schema();
    $accVis=account_visible_sql('u');
    $baseSelect="SELECT u.uid,u.name,u.role,u.is_verified,u.profile_pic,
        EXISTS(SELECT 1 FROM appointments a WHERE a.patient_id=u.uid AND a.doctor_id=? AND a.status='accepted') AS has_accepted_appointment,
        ((COALESCE((SELECT a1.share_docs FROM appointments a1 WHERE a1.patient_id=u.uid AND a1.doctor_id=? AND a1.status='accepted' AND a1.request_date >= DATE_SUB(NOW(), INTERVAL 30 DAY) ORDER BY a1.request_date DESC, a1.id DESC LIMIT 1),0)=1
          AND COALESCE((SELECT a2.status FROM appointments a2 WHERE a2.patient_id=u.uid AND a2.doctor_id=? ORDER BY a2.request_date DESC, a2.id DESC LIMIT 1),'')<>'declined')
          OR EXISTS(SELECT 1 FROM docs_pin_grants g WHERE g.patient_uid=u.uid AND g.doctor_uid=? AND g.expires_at > NOW())
          OR EXISTS(SELECT 1 FROM emergency_access_grants eg WHERE eg.patient_uid=u.uid AND eg.doctor_uid=? AND eg.revoked_at IS NULL AND eg.expires_at > NOW())) AS has_doc_access
      FROM users u
      WHERE u.role='patient' AND u.account_status='active' AND $accVis
        AND NOT EXISTS(SELECT 1 FROM blocked_doctors bd WHERE bd.patient_uid=u.uid AND bd.doctor_uid=?)";
    $params=[$docUid,$docUid,$docUid,$docUid,$docUid,$docUid];
    if (str_contains($qLower,'@')) {
        $sql=$baseSelect.' AND LOWER(u.email)=? ORDER BY u.name ASC LIMIT 20';
        $params[]=$qLower;
    } else {
        $sql=$baseSelect." AND (LOWER(u.uid)=? OR u.uid LIKE ? ESCAPE '!' OR u.name LIKE ? ESCAPE '!') ORDER BY (LOWER(u.uid)=?) DESC, has_doc_access DESC, u.name ASC LIMIT 20";
        $params[]=$qLower;
        $params[]=$escaped.'%';
        $params[]='%'.$escaped.'%';
        $params[]=$qLower;
    }
    $found=rows($sql,$params);
    foreach ($found as &$rowItem) {
        $rowItem['has_accepted_appointment']=(bool)$rowItem['has_accepted_appointment'];
        $rowItem['has_doc_access']=(bool)$rowItem['has_doc_access'];
    }
    respond($found);
}
if ($action==='get_doctors') respond(rows("SELECT u.uid,u.name,u.specialist,u.degrees,u.address,u.phone,u.time,u.profile_pic,u.is_verified FROM users u WHERE u.role='doctor' AND u.is_verified=1 AND u.account_status='active' AND " . account_visible_sql('u') . " LIMIT 200"));
fail(400,'Unknown action.');
