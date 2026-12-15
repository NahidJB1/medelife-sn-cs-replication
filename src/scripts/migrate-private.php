<?php
// Run with the same protected environment as PHP. Dry-run unless --apply is given.
if (PHP_SAPI!=='cli') { http_response_code(404); exit; }
require_once __DIR__.'/../api/db_connect.php';
require_once __DIR__.'/../api/uploads.php';
$apply=in_array('--apply',$argv,true);
putenv('MEDELIFE_ALLOW_LEGACY_DECRYPT=1');
phi_key();
$storage=private_storage();
$root=realpath(__DIR__.'/../uploads');
$counts=['text'=>0,'files'=>0,'already_encrypted'=>0];
try {
    // Migrate reports text columns to context-bound v3 AEAD (with row_version)
    ensure_policy_integrity_schema();
    $last=0;
    do {
        $batch=rows('SELECT id,patient_id,report_type,privacy_level,uploaded_by,row_version,content,doctor_details FROM reports WHERE id>? ORDER BY id LIMIT 100',[$last]);
        foreach ($batch as $record) {
            $last=(int)$record['id'];
            $rType=(string)($record['report_type']??'');
            $rPriv=(string)($record['privacy_level']??'all');
            $rIssuer=(string)($record['uploaded_by']??'');
            $rVer=(int)($record['row_version']??1);
            foreach (['content','doctor_details'] as $column) {
                $old=$record[$column];
                if ($old===null || $old==='') continue;
                $ctx=phi_report_context($column,(string)$record['patient_id'],$rType,$rPriv,$rIssuer,$last,$rVer);
                $needsUpgrade=false;
                try {
                    $plain=decrypt_phi($old,$ctx);
                } catch (RuntimeException $e) {
                    if (!str_starts_with($old,'v3:')) throw $e;
                    // Upgrade pre-row_version or pre-r_id v3 ciphertext to full version-bound v3 AEAD.
                    $decodedOk = false;
                    foreach ([phi_report_context($column,(string)$record['patient_id'],$rType,$rPriv,$rIssuer,$last,null), phi_report_context($column,(string)$record['patient_id'],$rType,$rPriv,$rIssuer,null,null)] as $legacyCtx) {
                        try { $plain = decrypt_phi($old, $legacyCtx); $decodedOk = true; break; } catch (RuntimeException) {}
                    }
                    if (!$decodedOk) throw $e;
                    $needsUpgrade=true;
                }
                if (str_starts_with($old,'v3:') && !$needsUpgrade) { $counts['already_encrypted']++; continue; }
                $encrypted=encrypt_phi($plain,$ctx);
                if (!hash_equals(hash('sha256',$plain),hash('sha256',decrypt_phi($encrypted,$ctx)))) throw new RuntimeException('Encryption verification failed');
                if ($apply) db_query('UPDATE reports SET '.$column.'=? WHERE id=? AND BINARY '.$column.'=BINARY ?',[$encrypted,$last,$old]);
                $counts['text']++;
            }
        }
    } while (count($batch)===100);

    // Migrate messages text column to conversation-bound v3 AEAD
    $last=0;
    do {
        $batch=rows('SELECT id,conversation_id,message_text FROM messages WHERE id>? ORDER BY id LIMIT 100',[$last]);
        foreach ($batch as $record) {
            $last=(int)$record['id'];
            $old=$record['message_text'];
            if ($old===null || $old==='') continue;
            $ctx='messages:'.(int)$record['conversation_id'];
            $plain=decrypt_phi($old,$ctx);
            if (str_starts_with($old,'v3:')) { $counts['already_encrypted']++; continue; }
            $encrypted=encrypt_phi($plain,$ctx);
            if (!hash_equals(hash('sha256',$plain),hash('sha256',decrypt_phi($encrypted,$ctx)))) throw new RuntimeException('Encryption verification failed');
            if ($apply) db_query('UPDATE messages SET message_text=? WHERE id=? AND BINARY message_text=BINARY ?',[$encrypted,$last,$old]);
            $counts['text']++;
        }
    } while (count($batch)===100);

    // Migrate attachments to context-bound raw binary v3b AEAD (+32B overhead)
    foreach (['reports','verification_documents'] as $table) {
        $last=0;
        $cols = ($table==='reports') ? 'id,patient_id,report_type,privacy_level,uploaded_by,row_version,file_path' : 'id,uid,file_path';
        do {
            $batch=rows('SELECT '.$cols.' FROM '.$table.' WHERE id>? ORDER BY id LIMIT 100',[$last]);
            foreach ($batch as $record) {
                $last=(int)$record['id']; $old=$record['file_path'];
                if (!$old) continue;
                $rVer = ($table==='reports') ? (int)($record['row_version'] ?? 1) : null;
                if (str_starts_with($old,'private/')) {
                    if (!preg_match('~^private/[a-f0-9]+\.(pdf|jpg|png|webp)\.enc$~',$old)) throw new RuntimeException('Invalid private file reference');
                    $diskPath=$storage.'/'.basename($old);
                    $bytes=file_get_contents($diskPath);
                    if ($bytes===false || (!str_starts_with($bytes,'v2:') && !str_starts_with($bytes,'v3:') && !str_starts_with($bytes,'v3b:'))) throw new RuntimeException('Missing encrypted attachment');
                    $ctx=($table==='reports')
                        ? phi_file_context('reports',(string)$record['patient_id'],$old,(string)($record['report_type']??''),(string)($record['privacy_level']??'all'),(string)($record['uploaded_by']??''),'',$rVer)
                        : phi_file_context('verification',(string)$record['uid'],$old);
                    $needsVerUpgrade = false;
                    try {
                        $plain=decrypt_phi($bytes,$ctx);
                    } catch (RuntimeException $e) {
                        if ($table !== 'reports') throw $e;
                        $legacyCtx = phi_file_context('reports',(string)$record['patient_id'],$old,(string)($record['report_type']??''),(string)($record['privacy_level']??'all'),(string)($record['uploaded_by']??''),'',null);
                        $plain=decrypt_phi($bytes,$legacyCtx);
                        $needsVerUpgrade = true;
                    }
                    if (str_starts_with($bytes,'v3b:') && !$needsVerUpgrade) { $counts['already_encrypted']++; continue; }
                    $upgraded=encrypt_phi_bytes((string)$plain,$ctx);
                    if (!hash_equals(hash('sha256',(string)$plain),hash('sha256',(string)decrypt_phi($upgraded,$ctx)))) throw new RuntimeException('Attachment v3b verification failed');
                    if ($apply) {
                        if (file_put_contents($diskPath,$upgraded,LOCK_EX)===false) throw new RuntimeException('Cannot upgrade encrypted attachment');
                        chmod($diskPath,0600);
                    }
                    $counts['files']++;
                    continue;
                }
                $path=str_starts_with($old,'../uploads/')?substr($old,3):$old;
                if (!preg_match('~^uploads/[a-zA-Z0-9_./-]+$~',$path)) throw new RuntimeException('Unsupported legacy attachment path');
                $source=realpath(__DIR__.'/../'.$path);
                if (!$root || !$source || !is_file($source) || !str_starts_with(strtolower($source),strtolower($root.DIRECTORY_SEPARATOR))) throw new RuntimeException('Missing or unsafe legacy attachment');
                $plain=file_get_contents($source);
                if ($plain===false || strlen($plain)>32*1024*1024) throw new RuntimeException('Attachment unreadable or exceeds migration size limit');
                $mime=(new finfo(FILEINFO_MIME_TYPE))->buffer($plain);
                $ext=['application/pdf'=>'pdf','image/jpeg'=>'jpg','image/png'=>'png','image/webp'=>'webp'][$mime]??null;
                if (!$ext) throw new RuntimeException('Unsupported legacy attachment type');
                $name=bin2hex(random_bytes(20)).'.'.$ext.'.enc';
                $newRel='private/'.$name;
                $ctx=($table==='reports')
                    ? phi_file_context('reports',(string)$record['patient_id'],$newRel,(string)($record['report_type']??''),(string)($record['privacy_level']??'all'),(string)($record['uploaded_by']??''),'',$rVer)
                    : phi_file_context('verification',(string)$record['uid'],$newRel);
                $encrypted=encrypt_phi_bytes($plain,$ctx);
                if ($apply) {
                    $destination=$storage.'/'.$name;
                    if (file_put_contents($destination,$encrypted,LOCK_EX)===false) throw new RuntimeException('Cannot write encrypted attachment');
                    chmod($destination,0600);
                    if (!hash_equals(hash('sha256',$plain),hash('sha256',(string)decrypt_phi(file_get_contents($destination),$ctx)))) throw new RuntimeException('Attachment verification failed');
                    $encSha = hash('sha256', $encrypted);
                    if ($table === 'reports') {
                        db_query('UPDATE reports SET file_path=?, file_sha256=? WHERE id=? AND file_path=?',[$newRel,$encSha,$last,$old]);
                    } else {
                        db_query('UPDATE '.$table.' SET file_path=? WHERE id=? AND file_path=?',[$newRel,$last,$old]);
                    }
                }
                $counts['files']++;
            }
        } while (count($batch)===100);
    }
    echo ($apply?'Applied':'Dry run').': '.json_encode($counts).PHP_EOL;
    echo "Original files were retained. Verify the migrated records before retiring legacy copies and keys.\n";
} catch (Throwable $error) {
    // Do not print clinical contents or filenames into operator logs.
    fwrite(STDERR,"Migration stopped: ".$error->getMessage().". Completed rows are resumable; keep legacy keys and backups.\n");
    exit(1);
} finally {
    putenv('MEDELIFE_ALLOW_LEGACY_DECRYPT=');
}
