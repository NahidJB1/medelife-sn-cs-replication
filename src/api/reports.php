<?php
require_once __DIR__.'/db_connect.php';
require_once __DIR__.'/uploads.php';
require_once __DIR__.'/family_guard.php';
require_once __DIR__.'/pharmacy_guard.php';
$actor=require_user(); $action=$_POST['action']??$_GET['action']??'';
ensure_policy_integrity_schema();
function authorize_patient_report(array $actor, string $patient, string $familyPerm): void {
    if ($actor['role']==='patient' && $actor['uid']!==$patient) {
        require_family_permission($actor,$patient,$familyPerm);
        return;
    }
    require_patient_access($actor,$patient);
}
if ($_SERVER['REQUEST_METHOD']==='GET') {
    $patient=text_input($_GET['patient_id']??$actor['uid'],100,true);
    if ($actor['role']==='pharmacy') {
        require_role($actor,['pharmacy'],true);
        $accessCode=normalize_rx_share_code(text_input($_GET['access_code']??'',30,false));
        if ($accessCode!=='') rate_limit('rx-code-view:'.$actor['uid'],20,300);
        $shares=pharmacy_active_shares_for_patient($actor['uid'],$patient,$accessCode!==''?$accessCode:null);
        if (!$shares) fail(403,'Patient authorization or a valid Rx access code is required to view prescriptions.');
        $sql="SELECT * FROM reports WHERE patient_id=? AND uploaded_by='doctor' AND report_type='Prescription' AND (privacy_level='all' OR privacy_level IS NULL)";
        $params=[$patient];
        $hasFullAccess=false; $allowedIds=[];
        foreach ($shares as $s) {
            if ($s['report_id']===null) { $hasFullAccess=true; break; }
            $allowedIds[(int)$s['report_id']]=true;
        }
        if (!$hasFullAccess) {
            $idList=array_keys($allowedIds);
            $placeholders=implode(',',array_fill(0,count($idList),'?'));
            $sql.=" AND id IN ($placeholders)";
            $params=array_merge($params,$idList);
        }
        $data=rows($sql.' ORDER BY timestamp DESC LIMIT 100',$params);
        foreach ($data as &$r) {
            $rType = (string)($r['report_type'] ?? 'Prescription');
            $rPriv = (string)($r['privacy_level'] ?? 'all');
            $rIssuer = (string)($r['uploaded_by'] ?? 'doctor');
            $rId = (int)$r['id'];
            $rVer = (int)($r['row_version'] ?? 1);
            $r['content']=decrypt_phi($r['content'], phi_report_context('content', (string)$r['patient_id'], $rType, $rPriv, $rIssuer, $rId, $rVer));
            $r['doctor_details']=decrypt_phi($r['doctor_details'], phi_report_context('doctor_details', (string)$r['patient_id'], $rType, $rPriv, $rIssuer, $rId, $rVer));
            $r['formatted_date']=date('M d, Y',strtotime($r['timestamp']));
            if ($r['file_path']) {
                $r['file_path']='api/file.php?path='.rawurlencode($r['file_path']).($accessCode!==''?'&access_code='.rawurlencode($accessCode):'');
            }
        }
        audit_record_access($actor,$patient,'pharmacy_prescription_view', null, 'Mode6_Pharm', 'ALLOW_200');
        respond($data);
    }
    authorize_patient_report($actor,$patient,'history');
    $sql='SELECT * FROM reports WHERE patient_id=?'; $params=[$patient];
    if ($actor['role']==='patient') $sql.=" AND (privacy_level='all' OR privacy_level IS NULL)";
    foreach (['type'=>'report_type','uploader'=>'uploaded_by'] as $key=>$column) if (!empty($_GET[$key])) { $sql.=" AND $column=?"; $params[]=text_input($_GET[$key],100); }
    $data=rows($sql.' ORDER BY timestamp DESC LIMIT 300',$params);
    $auditMode = $actor['role']==='doctor' ? 'Mode2_4_Doc' : ($actor['uid']===$patient ? 'Mode1_Self' : 'Mode5_Family');
    audit_record_access($actor,$patient,'report_list', null, $auditMode, 'ALLOW_200');
    foreach ($data as &$r) {
        $rType = (string)($r['report_type'] ?? '');
        $rPriv = (string)($r['privacy_level'] ?? 'all');
        $rIssuer = (string)($r['uploaded_by'] ?? '');
        $rId = (int)$r['id'];
        $rVer = (int)($r['row_version'] ?? 1);
        $r['content']=decrypt_phi($r['content'], phi_report_context('content', (string)$r['patient_id'], $rType, $rPriv, $rIssuer, $rId, $rVer));
        $r['doctor_details']=decrypt_phi($r['doctor_details'], phi_report_context('doctor_details', (string)$r['patient_id'], $rType, $rPriv, $rIssuer, $rId, $rVer));
        $r['formatted_date']=date('M d, Y',strtotime($r['timestamp']));
        if ($r['file_path']) $r['file_path']='api/file.php?path='.rawurlencode($r['file_path']);
    }
    respond($data);
}
require_post(); require_feature($actor,'report'); rate_limit('reports:'.$actor['uid'],20,60);
if ($action==='update_privacy') {
    require_role($actor,['doctor'],true);
    $id=(int)($_POST['report_id']??0); $r=row('SELECT * FROM reports WHERE id=?',[$id]);
    if (!$r || $r['doctor_id']!==$actor['uid']) fail(403,'Only the report author can change its visibility.');
    require_patient_access($actor,$r['patient_id']);
    $newPrivacy = enum_input($_POST['privacy_level']??'',['all','doctors_only']);
    $oldPrivacy = (string)($r['privacy_level'] ?? 'all');
    $rType = (string)($r['report_type'] ?? '');
    $rIssuer = (string)($r['uploaded_by'] ?? '');
    $oldVer = (int)($r['row_version'] ?? 1);
    $newVer = $oldVer + 1;
    $newContent = $r['content'];
    $newDetails = $r['doctor_details'];
    if ($newPrivacy !== $oldPrivacy) {
        if (!empty($r['content'])) {
            $plainC = decrypt_phi((string)$r['content'], phi_report_context('content', (string)$r['patient_id'], $rType, $oldPrivacy, $rIssuer, $id, $oldVer));
            $newContent = encrypt_phi($plainC, phi_report_context('content', (string)$r['patient_id'], $rType, $newPrivacy, $rIssuer, $id, $newVer));
        }
        if (!empty($r['doctor_details'])) {
            $plainD = decrypt_phi((string)$r['doctor_details'], phi_report_context('doctor_details', (string)$r['patient_id'], $rType, $oldPrivacy, $rIssuer, $id, $oldVer));
            $newDetails = encrypt_phi($plainD, phi_report_context('doctor_details', (string)$r['patient_id'], $rType, $newPrivacy, $rIssuer, $id, $newVer));
        }
        $fp = (string)($r['file_path'] ?? '');
        if (str_starts_with($fp, 'private/')) {
            $disk = private_storage() . '/' . basename($fp);
            if (is_file($disk)) {
                $plainBytes = decrypt_phi((string)file_get_contents($disk), phi_file_context('reports', (string)$r['patient_id'], $fp, $rType, $oldPrivacy, $rIssuer, '', $oldVer));
                $reEncBytes = encrypt_phi_bytes((string)$plainBytes, phi_file_context('reports', (string)$r['patient_id'], $fp, $rType, $newPrivacy, $rIssuer, '', $newVer));
                file_put_contents($disk, $reEncBytes, LOCK_EX);
            }
        }
        db_query('UPDATE reports SET privacy_level=?, content=?, doctor_details=?, row_version=? WHERE id=? AND row_version=?',[$newPrivacy, $newContent, $newDetails, $newVer, $id, $oldVer]);
    }
    audit_record_access($actor,$r['patient_id'],'report_privacy_update',$id,'Mode2_4_Doc','ALLOW_200');
    respond(['status'=>'success']);
}
if ($action==='delete_report') {
    $id=(int)($_POST['report_id']??0); $r=row('SELECT * FROM reports WHERE id=?',[$id]);
    if (!$r || $r['patient_id']!==$actor['uid'] || $r['uploaded_by']!=='patient') fail(403,'You can only delete your own uploaded reports.');
    $filePath = $r['file_path'] ?? '';
    db_query('DELETE FROM reports WHERE id=?',[$id]);
    if ($filePath) delete_stored_file($filePath);
    audit_record_access($actor,$actor['uid'],'patient_report_delete',$id,'Mode1_Self','ALLOW_200');
    respond(['status'=>'success']);
}
$patient=text_input($_POST['patientId']??'',100,true); authorize_patient_report($actor,$patient,$action==='upload'?'upload_report':'history');
$doctor=$actor['role']==='doctor'?$actor['uid']:null; $doctorName=$doctor?$actor['name']:null;
if ($action==='upload') {
    $type=enum_input($_POST['reportType']??'Patient Upload',['Prescription','Report','Patient Upload']);
    if ($type==='Prescription') require_role($actor,['doctor'],true);
    $category=text_input($_POST['docCategory']??$type,100,true);
    $path=save_upload($_FILES['file']??[],'reports',$patient,$type,'all',$actor['role'],1);
    $diskFile = str_starts_with($path, 'private/') ? (private_storage() . '/' . basename($path)) : '';
    $fileSha = ($diskFile !== '' && is_file($diskFile)) ? (hash_file('sha256', $diskFile) ?: null) : null;
    $stmt=db_query('INSERT INTO reports (patient_id,doctor_id,doctor_name,report_type,doc_category,file_path,file_sha256,uploaded_by,is_manual,row_version) VALUES (?,?,?,?,?,?,?,?,0,1)',[$patient,$doctor,$doctorName,$type,$category,$path,$fileSha,$actor['role']]);
    $uMode = $actor['role']==='doctor' ? 'Mode2_4_Doc' : ($actor['uid']===$patient ? 'Mode1_Self' : 'Mode5_Family');
    audit_record_access($actor,$patient,$actor['role']==='doctor'?'doctor_report_upload':'patient_report_upload',(int)$stmt->insert_id?:null,$uMode,'ALLOW_200');
} elseif ($action==='manual') {
    require_role($actor,['doctor'],true);
    $rawContent = text_input($_POST['content']??'',30000,true);
    $rawDetails = json_encode(['name'=>$actor['name'],'specialist'=>$actor['specialist'],'degrees'=>$actor['degrees'],'reg_num'=>$actor['reg_num'],'address'=>$actor['address']??'','phone'=>$actor['phone']??'','time'=>$actor['time']??'']);
    global $conn;
    $conn->begin_transaction();
    try {
        $stmt=db_query("INSERT INTO reports (patient_id,doctor_id,doctor_name,report_type,doc_category,file_path,uploaded_by,is_manual,row_version,content,doctor_details) VALUES (?,?,?,'Prescription','Prescription','','doctor',1,1,'','')",[$patient,$doctor,$doctorName]);
        $newId=(int)$stmt->insert_id;
        $content=encrypt_phi($rawContent, phi_report_context('content', $patient, 'Prescription', 'all', 'doctor', $newId, 1));
        $details=encrypt_phi($rawDetails, phi_report_context('doctor_details', $patient, 'Prescription', 'all', 'doctor', $newId, 1));
        db_query('UPDATE reports SET content=?, doctor_details=? WHERE id=?',[$content,$details,$newId]);
        $conn->commit();
    } catch (Throwable $e) {
        $conn->rollback();
        throw $e;
    }
    audit_record_access($actor,$patient,'prescription_created',$newId?:null,'Mode2_4_Doc','ALLOW_200');
} else fail(400,'Unknown action.');
respond(['status'=>'success']);
