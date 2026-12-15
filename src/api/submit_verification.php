<?php
require_once __DIR__.'/db_connect.php'; require_once __DIR__.'/uploads.php';
$actor=require_user(); require_post(); rate_limit('verification:'.$actor['uid'],10,3600);
if (!empty($actor['is_verified'])) fail(409,'Your account is already verified. Contact support to update credentials.');
$docs=[];
foreach (['doc_id','doc_degree','doc_council','doc_apc','doc_license'] as $key) if (isset($_FILES[$key]) && $_FILES[$key]['error']!==UPLOAD_ERR_NO_FILE) { validate_upload($_FILES[$key],true); $docs[$key]=$_FILES[$key]; }
if (!$docs) fail(422,'Choose verification documents.');
foreach ($docs as $key=>$file) {
    $stale = rows("SELECT id, file_path FROM verification_documents WHERE uid=? AND document_type=? AND status='pending'",[$actor['uid'],$key]);
    $newPath = save_upload($file,'verification',$actor['uid']);
    db_query('INSERT INTO verification_documents (uid,role,document_type,file_path) VALUES (?,?,?,?)',[$actor['uid'],$actor['role'],$key,$newPath]);
    foreach ($stale as $oldDoc) {
        db_query('DELETE FROM verification_documents WHERE id=?',[(int)$oldDoc['id']]);
        delete_stored_file($oldDoc['file_path'] ?? '');
    }
}
db_query("UPDATE users SET verification_status='pending', rejection_reason=NULL WHERE uid=?",[$actor['uid']]);
audit_record_access($actor,$actor['uid'],'verification_submitted');
respond(['status'=>'success','message'=>'Documents submitted for review.']);
