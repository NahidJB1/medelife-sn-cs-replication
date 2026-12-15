<?php
require_once __DIR__.'/db_connect.php';
require_once __DIR__.'/crypto.php';
require_once __DIR__.'/community_domain.php';
$actor=require_user(); require_community_enabled($actor); $uid=$actor['uid']; $action=$_POST['action']??$_GET['action']??'';
$read=['get_conversations','get_messages','get_blocked_users'];
if (!in_array($action,$read,true)) { require_post(); require_feature($actor,'message'); rate_limit('messages:'.$uid,90,60); }
function safe_decrypt_message(?string $payload, int $convoId = 0): ?string {
    if ($payload === null || $payload === '') return $payload;
    try {
        return decrypt_phi($payload, $convoId > 0 ? ('messages:' . $convoId) : '');
    } catch (Throwable) {
        return '[Encrypted message unavailable]';
    }
}
function chat_clear_time(string $uid, int $convoId): ?string {
    $row = row('SELECT MAX(cleared_at) t FROM chat_clears WHERE user_id=? AND conversation_id=?', [$uid, $convoId]);
    return !empty($row['t']) ? $row['t'] : null;
}
function message_allowed(string $from,string $to): void {
    if (blocked_pair($from,$to) || row("SELECT id FROM message_blocks WHERE (blocker_id=? AND blocked_id=?) OR (blocker_id=? AND blocked_id=?)",[$from,$to,$to,$from])) fail(403,'Messaging is unavailable for this account.');
    $privacy=community_privacy($to);
    if (!audience_allows($privacy['message_permission']??'everyone',false,follows_user($from,$to))) fail(403,'This member is not accepting messages from you.');
}
function conversation(int $id): array {
    global $uid;
    $c=row('SELECT * FROM conversations WHERE id=? AND (sender_id=? OR recipient_id=?)',[$id,$uid,$uid]);
    if (!$c) fail(404,'Conversation unavailable.');
    $other=$c['sender_id']===$uid?$c['recipient_id']:$c['sender_id'];
    $commVis=community_visible_sql('u');
    if (!row("SELECT u.uid FROM users u WHERE u.uid=? AND u.account_status='active' AND u.community_enabled=1 AND $commVis",[$other]) || blocked_pair($uid,$other)
        || row('SELECT id FROM message_blocks WHERE (blocker_id=? AND blocked_id=?) OR (blocker_id=? AND blocked_id=?)',[$uid,$other,$other,$uid])) fail(403,'Conversation unavailable.');
    return $c;
}
if ($action==='initiate') {
    $target=text_input($_POST['target_uid']??'',100,true);
    $commVis=community_visible_sql('u');
    if ($target===$uid || !row("SELECT u.uid FROM users u WHERE u.uid=? AND u.account_status='active' AND u.community_enabled=1 AND $commVis",[$target])) fail(422,'Member unavailable.');
    message_allowed($uid,$target);
    $c=row('SELECT id FROM conversations WHERE (sender_id=? AND recipient_id=?) OR (sender_id=? AND recipient_id=?)',[$uid,$target,$target,$uid]);
    if (!$c) { db_query("INSERT INTO conversations (sender_id,recipient_id,status) VALUES (?,?,'pending')",[$uid,$target]); $c=['id'=>$conn->insert_id]; }
    respond(['status'=>'success','conversation_id'=>$c['id']]);
}
if ($action==='get_conversations') {
    $list=rows('SELECT * FROM conversations WHERE sender_id=? OR recipient_id=? ORDER BY last_updated DESC LIMIT 100',[$uid,$uid]);
    $out=[];
    $commVis=community_visible_sql('u');
    foreach ($list as $c) {
        $otherUid = $c['sender_id'] === $uid ? $c['recipient_id'] : $c['sender_id'];
        $otherUser = row("SELECT u.uid,u.name,u.role,u.community_pic,u.is_verified FROM users u WHERE u.uid=? AND u.account_status='active' AND u.community_enabled=1 AND $commVis",[$otherUid]);
        if (!$otherUser || blocked_pair($uid,$otherUid) || row("SELECT id FROM message_blocks WHERE (blocker_id=? AND blocked_id=?) OR (blocker_id=? AND blocked_id=?)",[$uid,$otherUid,$otherUid,$uid])) continue;
        $otherRole = (in_array($otherUser['role'],['doctor','pharmacy'],true) && empty($otherUser['is_verified'])) ? 'patient' : $otherUser['role'];
        $c['other_uid'] = $otherUser['uid'];
        $c['other_name'] = $otherUser['name'];
        $c['other_role'] = $otherRole;
        $c['other_verified'] = (int)($otherUser['is_verified'] ?? 0);
        $c['other_pic'] = $otherUser['community_pic'];
        $clear = chat_clear_time($uid, (int)$c['id']);
        $lastRow = row('SELECT sender_id,message_text,is_deleted,created_at FROM messages WHERE conversation_id=?' . ($clear ? ' AND created_at>?' : '') . ' ORDER BY id DESC LIMIT 1', $clear ? [(int)$c['id'], $clear] : [(int)$c['id']]);
        $c['last_message'] = !empty($lastRow['is_deleted']) ? 'Message deleted' : safe_decrypt_message($lastRow['message_text'] ?? '', (int)$c['id']);
        $c['last_sender_id'] = $lastRow['sender_id'] ?? null;
        $c['last_message_at'] = $lastRow['created_at'] ?? ($c['last_updated'] ?? null);
        $c['unread_count'] = (int)(row('SELECT COUNT(*) n FROM messages WHERE conversation_id=? AND sender_id<>? AND is_read=0' . ($clear ? ' AND created_at>?' : ''), $clear ? [(int)$c['id'], $uid, $clear] : [(int)$c['id'], $uid])['n'] ?? 0);
        $out[]=$c;
    }
    respond(['status'=>'success','data'=>$out]);
}
if ($action==='get_blocked_users') {
    $blocks = rows('SELECT id AS block_id, block_type, blocked_id FROM message_blocks WHERE blocker_id=?', [$uid]);
    $blockedList = [];
    $seenBlockedIds = [];
    foreach ($blocks as $b) {
        $seenBlockedIds[$b['blocked_id']] = true;
        $u = row('SELECT uid, name, community_pic FROM users WHERE uid=? AND community_enabled=1', [$b['blocked_id']]);
        if ($u) {
            $blockedList[] = ['block_id' => $b['block_id'], 'block_type' => $b['block_type'], 'uid' => $u['uid'], 'name' => $u['name'], 'profile_pic' => $u['community_pic']];
        }
    }
    $legacyConvos = rows("SELECT id AS convo_id, sender_id FROM conversations WHERE recipient_id=? AND status='ignored'", [$uid]);
    foreach ($legacyConvos as $lc) {
        if (isset($seenBlockedIds[$lc['sender_id']])) continue;
        $u = row('SELECT uid, name, community_pic FROM users WHERE uid=? AND community_enabled=1', [$lc['sender_id']]);
        if ($u) {
            $blockedList[] = ['block_id' => 0, 'convo_id' => $lc['convo_id'], 'block_type' => 'ignore', 'uid' => $u['uid'], 'name' => $u['name'], 'profile_pic' => $u['community_pic']];
        }
    }
    respond(['status'=>'success','data'=>['blocked'=>array_values(array_filter($blockedList,fn($b)=>$b['block_type']==='block')),'ignored'=>array_values(array_filter($blockedList,fn($b)=>$b['block_type']==='ignore'))]]);
}
if ($action==='block_user') {
    $target=text_input($_POST['blocked_uid']??'',100,true); $type=enum_input($_POST['type']??'block',['block','ignore']);
    if ($target===$uid || !row('SELECT uid FROM users WHERE uid=? AND community_enabled=1',[$target])) fail(422,'Invalid member.');
    db_query('DELETE FROM message_blocks WHERE blocker_id=? AND blocked_id=?',[$uid,$target]);
    db_query('INSERT INTO message_blocks (blocker_id,blocked_id,block_type) VALUES (?,?,?)',[$uid,$target,$type]);
    respond(['status'=>'success']);
}
if ($action==='unblock_user') {
    if (!empty($_POST['convo_id'])) {
        $ignored=row("SELECT * FROM conversations WHERE id=? AND recipient_id=? AND status='ignored'",[(int)$_POST['convo_id'],$uid]);
        if (!$ignored) fail(404,'Ignored request unavailable.');
        db_query("UPDATE conversations SET status='pending' WHERE id=? AND recipient_id=? AND status='ignored'",[(int)$ignored['id'],$uid]);
    } else {
        $block=row('SELECT * FROM message_blocks WHERE id=? AND blocker_id=?',[(int)($_POST['block_id']??0),$uid]);
        if (!$block) fail(404,'Message block unavailable.');
        $conn->begin_transaction();
        db_query('DELETE FROM message_blocks WHERE id=? AND blocker_id=?',[(int)$block['id'],$uid]);
        if ($block['block_type']==='ignore') db_query("UPDATE conversations SET status='pending' WHERE recipient_id=? AND sender_id=? AND status='ignored'",[$uid,$block['blocked_id']]);
        $conn->commit();
    }
    respond(['status'=>'success']);
}
if (in_array($action,['edit_message','delete_message','react_message'],true)) {
    $m=row('SELECT * FROM messages WHERE id=?',[(int)($_POST['msg_id']??0)]);
    if (!$m) fail(404,'Message unavailable.');
    $c=conversation((int)$m['conversation_id']);
    if ($action!=='react_message' && $m['sender_id']!==$uid) fail(403,'You can only change your own messages.');
    message_allowed($uid,$c['sender_id']===$uid?$c['recipient_id']:$c['sender_id']);
    if ($m['is_deleted']) fail(409,'Message has been deleted.');
    if ($action==='edit_message') db_query('UPDATE messages SET message_text=?,is_edited=1 WHERE id=?',[encrypt_phi(text_input($_POST['text']??'',5000,true), 'messages:' . (int)$m['conversation_id']),(int)$m['id']]);
    elseif ($action==='delete_message') db_query("UPDATE messages SET message_text='',is_deleted=1 WHERE id=?",[(int)$m['id']]);
    else db_query('UPDATE messages SET reaction=? WHERE id=?',[enum_input($_POST['reaction']??'',['','❤️','👍','😂','😮','😢','🙏']),(int)$m['id']]);
    respond(['status'=>'success']);
}
$id=(int)($_POST['convo_id']??$_GET['convo_id']??0); $c=conversation($id);
if ($action==='get_messages') {
    if (blocked_pair($uid,$c['sender_id']===$uid?$c['recipient_id']:$c['sender_id'])) fail(403,'Conversation unavailable.');
    $clear = chat_clear_time($uid, $id);
    $list=rows('SELECT m.*,r.message_text AS reply_to_text,r.is_deleted AS reply_is_deleted FROM messages m LEFT JOIN messages r ON r.id=m.reply_to_id AND r.conversation_id=m.conversation_id WHERE m.conversation_id=?' . ($clear ? ' AND m.created_at>?' : '') . ' ORDER BY m.id DESC LIMIT 300', $clear ? [$id, $clear] : [$id]);
    foreach ($list as &$m) { $m['message_text']=safe_decrypt_message($m['message_text'], $id); $m['reply_to_text']=safe_decrypt_message($m['reply_to_text'], $id); }
    $pendingSentCount = $c['status'] === 'pending'
        ? (int)(row('SELECT COUNT(*) n FROM messages WHERE conversation_id=? AND sender_id=?', [$id, $c['sender_id']])['n'] ?? 0)
        : 0;
    respond([
        'status'=>'success',
        'data'=>array_reverse($list),
        'convo_status'=>$c['status'],
        'is_recipient'=>$c['recipient_id']===$uid,
        'pending_sent_count'=>$pendingSentCount,
        'pending_max'=>3
    ]);
}
if ($action==='mark_read') db_query('UPDATE messages SET is_read=1 WHERE conversation_id=? AND sender_id<>?',[$id,$uid]);
elseif ($action==='send_message') {
    $target=$c['sender_id']===$uid?$c['recipient_id']:$c['sender_id']; message_allowed($uid,$target);
    $text=encrypt_phi(text_input($_POST['text']??'',5000,true), 'messages:' . $id);
    $conn->begin_transaction();
    $c=row('SELECT * FROM conversations WHERE id=? FOR UPDATE',[$id]);
    if ($c['status']==='ignored') fail(403,'This conversation is closed.');
    if ($c['status']==='pending') {
        if ($c['recipient_id']===$uid) {
            fail(403,'Accept the request before replying.');
        }
        $sentBeforeAccept = (int)(row('SELECT COUNT(*) n FROM messages WHERE conversation_id=? AND sender_id=?', [$id, $uid])['n'] ?? 0);
        if ($sentBeforeAccept >= 3) {
            fail(403,'You can send up to 3 text requests before this member accepts.');
        }
    }
    $reply=!empty($_POST['reply_to_id'])?(int)$_POST['reply_to_id']:null;
    if ($reply && !row('SELECT id FROM messages WHERE id=? AND conversation_id=? AND is_deleted=0',[$reply,$id])) fail(422,'Invalid reply.');
    db_query('INSERT INTO messages (conversation_id,sender_id,message_text,reply_to_id) VALUES (?,?,?,?)',[$id,$uid,$text,$reply]);
    db_query('UPDATE conversations SET last_updated=NOW() WHERE id=?',[$id]);
    $conn->commit();
} elseif ($action==='respond_request') {
    if ($c['recipient_id']!==$uid || $c['status']!=='pending') fail(403,'Only the recipient can resolve a pending request.');
    $status=enum_input($_POST['status']??'',['accepted','ignored']);
    $conn->begin_transaction();
    $resolved=db_query("UPDATE conversations SET status=? WHERE id=? AND status='pending'",[$status,$id]);
    if (!$resolved->affected_rows) fail(409,'This message request has already been resolved.');
    if ($status==='ignored') {
        db_query('DELETE FROM message_blocks WHERE blocker_id=? AND blocked_id=?',[$uid,$c['sender_id']]);
        db_query("INSERT INTO message_blocks (blocker_id,blocked_id,block_type) VALUES (?,?,'ignore')",[$uid,$c['sender_id']]);
    }
    $conn->commit();
} elseif ($action==='clear_chat') db_query('INSERT INTO chat_clears (user_id,conversation_id) VALUES (?,?)',[$uid,$id]);
else fail(400,'Unknown action.');
respond(['status'=>'success']);
