<?php
require_once __DIR__ . '/db_connect.php';
require_once __DIR__ . '/community_domain.php';
require_once __DIR__ . '/uploads.php';
$actor = require_user(true);
$action = $_GET['action'] ?? $_POST['action'] ?? '';
$body = $_POST;
if (str_contains($_SERVER['CONTENT_TYPE'] ?? '', 'application/json')) $body = object_input(json_decode(file_get_contents('php://input'),true));
$read = ['get_feed','get','get_single_post','get_comments','get_profile','get_privacy','get_preferences','get_notifications','get_user_answers','get_follow_list','search','get_topics','get_blocked_users'];
if (!in_array($action,$read,true)) {
    require_post(); $actor = require_user();
    if (!in_array($action,['delete_community_profile','sleep_community'],true)) {
        require_feature($actor,'community');
        if (!in_array($action,['enable_community','update_community_avatar','update_community_cover','update_profile','update_privacy','update_interests','block_user','unblock_user','not_interested','report_post','mark_notif_read'],true)) {
            require_feature($actor, in_array($action,['comment','edit_comment','like_comment'],true)?'comment':'post');
        }
    }
    rate_limit('community:'.$actor['uid'],120,60);
}
$uid = $actor['uid'];
function allowed_cover_presets(): array {
    return ['horizon-teal', 'pulse-crimson', 'dawn-amber', 'twilight-slate', 'botanical-mint'];
}
function delete_community_upload(?string $path, string $folder, ?string $keepPath = null): void {
    if (!$path || $path === $keepPath) return;
    if (preg_match('/^uploads\/' . preg_quote($folder, '/') . '\/[a-zA-Z0-9_-]+\.(jpg|png|webp)$/', $path)) {
        delete_stored_file($path);
    }
}
function copy_health_avatar(string $path): ?string {
    if (!preg_match('/^uploads\/avatars\/[a-zA-Z0-9_-]+\.(jpg|png|webp)$/', $path)) return null;
    $src = find_upload_file($path);
    if (!$src) return null;
    $ext = pathinfo($src, PATHINFO_EXTENSION);
    $relative = 'uploads/avatars/' . bin2hex(random_bytes(20)) . '.' . $ext;
    $dest = upload_target_path($relative);
    if (!copy($src, $dest)) fail(500, 'Could not copy your health profile image.');
    return $relative;
}
if ($action === 'enable_community') {
    $accepted = filter_var($body['accept_policy'] ?? false, FILTER_VALIDATE_BOOLEAN);
    if (!$accepted) fail(422, 'Please tick the acknowledgement of the Community Policy to continue.');
    db_query('UPDATE users SET community_enabled=1, community_policy_accepted_at=COALESCE(community_policy_accepted_at, NOW()) WHERE uid=?', [$uid]);
    $_SESSION['feeds'] = [];
    respond(['status' => 'success', 'community_enabled' => 1]);
}
require_community_enabled($actor);
if ($action === 'sleep_community') {
    $days = (int)($body['days'] ?? 0);
    if (!in_array($days, [3, 7, 15, 30], true)) {
        fail(422, 'Choose a valid sleep duration: 3, 7, 15, or 30 days.');
    }
    ensure_account_lifecycle_schema();
    $until = (new DateTimeImmutable('now', new DateTimeZone('UTC')))->modify("+{$days} days")->format('Y-m-d H:i:s');
    db_query('UPDATE users SET community_sleep_until=? WHERE uid=?', [$until, $uid]);
    $_SESSION['feeds'] = [];
    audit_record_access($actor, $uid, 'community_sleep_enabled');
    $dest = $actor['role'] === 'admin' ? 'admin/admin_dashboard.php' : $actor['role'] . '-dashboard';
    respond(['status' => 'success', 'community_sleep_until' => $until, 'redirect' => $dest]);
}
if ($action === 'delete_community_profile') {
    $confirm = text_input($body['confirm_text'] ?? '', 20, true);
    $password = $body['password'] ?? '';
    if ($confirm !== 'DELETE') fail(422, 'Type DELETE in uppercase to confirm.');
    if (!is_string($password) || $password === '' || !password_verify($password, $actor['password'])) fail(403, 'Incorrect password. Your community profile was not deleted.');
    $oldPic = $actor['community_pic'] ?? null;
    $oldCover = $actor['community_cover'] ?? null;
    $healthPic = $actor['profile_pic'] ?? null;
    $conn->begin_transaction();
    $commentPostIds = array_column(rows('SELECT DISTINCT post_id FROM comments WHERE user_id=?', [$uid]), 'post_id');
    $likePostIds = array_column(rows('SELECT DISTINCT post_id FROM likes WHERE user_id=?', [$uid]), 'post_id');
    $myCommentIds = array_column(rows('SELECT id FROM comments WHERE user_id=?', [$uid]), 'id');
    db_query('DELETE FROM comment_likes WHERE user_id=?', [$uid]);
    db_query('DELETE cl FROM comment_likes cl JOIN comments c ON c.id=cl.comment_id WHERE c.user_id=?', [$uid]);
    db_query('DELETE cl FROM comment_likes cl JOIN comments c ON c.id=cl.comment_id JOIN posts p ON p.id=c.post_id WHERE p.author_id=?', [$uid]);
    db_query('DELETE c FROM comments c JOIN posts p ON p.id=c.post_id WHERE p.author_id=?', [$uid]);
    if ($myCommentIds) {
        $ph = implode(',', array_fill(0, count($myCommentIds), '?'));
        db_query("UPDATE comments SET parent_id=NULL WHERE parent_id IN ($ph)", $myCommentIds);
    }
    db_query('DELETE FROM comments WHERE user_id=?', [$uid]);
    db_query('DELETE l FROM likes l JOIN posts p ON p.id=l.post_id WHERE p.author_id=?', [$uid]);
    db_query('DELETE FROM likes WHERE user_id=?', [$uid]);
    db_query('DELETE sp FROM saved_posts sp JOIN posts p ON p.id=sp.post_id WHERE p.author_id=?', [$uid]);
    db_query('DELETE FROM saved_posts WHERE user_id=?', [$uid]);
    db_query('DELETE pf FROM post_feedback pf JOIN posts p ON p.id=pf.post_id WHERE p.author_id=?', [$uid]);
    db_query('DELETE FROM post_feedback WHERE user_uid=?', [$uid]);
    db_query('DELETE cr FROM community_reports cr JOIN posts p ON p.id=cr.post_id WHERE p.author_id=?', [$uid]);
    db_query('DELETE FROM community_reports WHERE user_uid=?', [$uid]);
    db_query('DELETE FROM notifications WHERE recipient_uid=? OR sender_uid=?', [$uid, $uid]);
    $sharedIds = array_column(rows('SELECT id FROM posts WHERE author_id=?', [$uid]), 'id');
    if ($sharedIds) {
        $ph = implode(',', array_fill(0, count($sharedIds), '?'));
        db_query("DELETE FROM posts WHERE original_post_id IN ($ph)", $sharedIds);
    }
    db_query('DELETE FROM posts WHERE author_id=?', [$uid]);
    db_query('DELETE FROM follows WHERE follower_uid=? OR followed_uid=?', [$uid, $uid]);
    db_query('DELETE FROM blocked_users WHERE user_uid=? OR blocked_uid=?', [$uid, $uid]);
    db_query('DELETE FROM community_preferences WHERE user_uid=?', [$uid]);
    db_query('DELETE FROM user_profiles WHERE user_uid=?', [$uid]);
    db_query('DELETE m FROM messages m JOIN conversations cv ON cv.id=m.conversation_id WHERE cv.sender_id=? OR cv.recipient_id=?', [$uid, $uid]);
    db_query('DELETE cc FROM chat_clears cc JOIN conversations cv ON cv.id=cc.conversation_id WHERE cv.sender_id=? OR cv.recipient_id=?', [$uid, $uid]);
    db_query('DELETE FROM conversations WHERE sender_id=? OR recipient_id=?', [$uid, $uid]);
    db_query('DELETE FROM message_blocks WHERE blocker_id=? OR blocked_id=?', [$uid, $uid]);
    foreach (array_unique($commentPostIds) as $pid) db_query('UPDATE posts SET comments_count=(SELECT COUNT(*) FROM comments WHERE post_id=?) WHERE id=?', [(int)$pid, (int)$pid]);
    foreach (array_unique($likePostIds) as $pid) db_query('UPDATE posts SET likes_count=(SELECT COUNT(*) FROM likes WHERE post_id=?) WHERE id=?', [(int)$pid, (int)$pid]);
    $resetSql = has_community_cover_column()
        ? 'UPDATE users SET community_enabled=0, community_policy_accepted_at=NULL, community_pic=NULL, community_cover=NULL WHERE uid=?'
        : 'UPDATE users SET community_enabled=0, community_policy_accepted_at=NULL, community_pic=NULL WHERE uid=?';
    db_query($resetSql, [$uid]);
    $conn->commit();
    delete_community_upload($oldPic, 'avatars', $healthPic);
    delete_community_upload($oldCover, 'covers');
    $_SESSION['feeds'] = [];
    $dest = $actor['role'] === 'admin' ? 'admin/admin_dashboard.php' : $actor['role'] . '-dashboard';
    respond(['status' => 'success', 'redirect' => $dest]);
}
if ($action === 'update_community_avatar') {
    $oldPic = $actor['community_pic'] ?? null;
    $mode = (string)($body['mode'] ?? '');
    $newPic = null;
    if ($mode === 'remove' || !empty($body['remove'])) {
        db_query('UPDATE users SET community_pic=NULL WHERE uid=?', [$uid]);
        if ($oldPic !== ($actor['profile_pic'] ?? null) && $oldPic !== ($actor['community_cover'] ?? null)) {
            delete_stored_file($oldPic);
        }
        respond(['status' => 'success', 'community_pic' => null]);
    }
    if ($mode === 'use_health_photo' || !empty($body['use_health_photo'])) {
        $copied = copy_health_avatar((string)($actor['profile_pic'] ?? ''));
        if (!$copied) fail(422, 'Set a health profile photo first before importing it.');
        $newPic = $copied;
    } elseif (isset($_FILES['profile_pic']) && $_FILES['profile_pic']['error'] !== UPLOAD_ERR_NO_FILE) {
        $newPic = save_upload($_FILES['profile_pic'], 'avatars');
    } else {
        fail(422, 'Select a photo to save.');
    }
    db_query('UPDATE users SET community_pic=? WHERE uid=?', [$newPic, $uid]);
    if ($oldPic && $oldPic !== $newPic && $oldPic !== ($actor['profile_pic'] ?? null) && $oldPic !== ($actor['community_cover'] ?? null)) {
        delete_stored_file($oldPic);
    }
    respond(['status' => 'success', 'community_pic' => $newPic]);
}
if ($action === 'update_community_cover') {
    if (!has_community_cover_column()) fail(500, 'Cover customization is unavailable until database updates complete.');
    $oldCover = $actor['community_cover'] ?? null;
    $mode = (string)($body['mode'] ?? '');
    if ($mode === 'default' || $mode === 'remove' || !empty($body['remove'])) {
        db_query('UPDATE users SET community_cover=NULL WHERE uid=?', [$uid]);
        delete_community_upload($oldCover, 'covers');
        respond(['status' => 'success', 'community_cover' => null]);
    }
    if ($mode === 'preset') {
        $preset = enum_input($body['preset'] ?? '', allowed_cover_presets());
        $newCover = 'preset:' . $preset;
        db_query('UPDATE users SET community_cover=? WHERE uid=?', [$newCover, $uid]);
        delete_community_upload($oldCover, 'covers', $newCover);
        respond(['status' => 'success', 'community_cover' => $newCover]);
    }
    if (isset($_FILES['cover_pic']) && $_FILES['cover_pic']['error'] !== UPLOAD_ERR_NO_FILE) {
        $newCover = save_upload($_FILES['cover_pic'], 'covers');
        db_query('UPDATE users SET community_cover=? WHERE uid=?', [$newCover, $uid]);
        delete_community_upload($oldCover, 'covers', $newCover);
        respond(['status' => 'success', 'community_cover' => $newCover]);
    }
    fail(422, 'Select a cover theme or upload a photo to save.');
}
if (in_array($action,['get_feed','get'],true)) {
    $prefs = preferences($uid);
    $mode = enum_input($_GET['sort'] ?? 'foryou',['foryou','recent','trending']);
    $filter = enum_input($_GET['filter'] ?? 'all',['all','following','saved','wall','shared','questions','articles']);
    $profile = text_input($_GET['profileUid'] ?? '',100);
    $topic = normalized_topics([$_GET['topic'] ?? ''])[0] ?? '';
    $limit = max(1,min(30,(int)($_GET['limit'] ?? 15)));
    $signature = hash('sha256',json_encode([$mode,$filter,$profile,$topic,$prefs,$actor['role']??'',$actor['is_verified']??0]));
    $cursor = $_GET['cursor'] ?? '';
    $offset = 0; $snapshot = null;
    if ($cursor!=='') {
        if (!is_string($cursor) || !preg_match('/^([a-f0-9]{24}):([0-9]{1,5})$/',$cursor,$m)) fail(422,'Invalid feed cursor.');
        $snapshot = $_SESSION['feeds'][$m[1]] ?? null; $offset=(int)$m[2]; $key=$m[1];
        if (!$snapshot || $snapshot['signature']!==$signature || time()-$snapshot['time']>900) fail(409,'Your feed has changed. Refresh to continue.');
    }
    if (!$snapshot) {
        $extra=''; $params=[];
        if ($profile!=='') { $extra.=' AND p.author_id=?'; $params[]=$profile; if ($profile!==$uid) $extra.=' AND p.is_anonymous=0'; }
        if ($filter==='saved') { if ($actor['role']==='guest') fail(403,'Sign in to see saved posts.'); $extra.=' AND EXISTS(SELECT 1 FROM saved_posts sp WHERE sp.post_id=p.id AND sp.user_id=v.uid)'; }
        if ($filter==='following') $extra.=' AND EXISTS(SELECT 1 FROM follows ff WHERE ff.followed_uid=p.author_id AND ff.follower_uid=v.uid) AND p.is_anonymous=0';
        if ($filter==='wall') $extra.=" AND p.type IN ('article','question')";
        if ($filter==='shared') $extra.=" AND p.type='share'";
        if ($filter==='questions') $extra.=" AND p.type='question'";
        if ($filter==='articles') $extra.=" AND p.type='article'";
        $extra.=' AND NOT EXISTS(SELECT 1 FROM post_feedback pf WHERE pf.user_uid=v.uid AND pf.post_id=p.id AND pf.hidden=1)';
        // Exclude blocked topics before selecting a candidate window; match whole tags.
        foreach ($prefs['blocked_topics'] as $tag) { $extra.=" AND LOWER(COALESCE(p.tags,'')) NOT REGEXP ?"; $params[]='#'.preg_quote($tag,'/').'([^[:alnum:]_]|$)'; }
        if ($topic!=='') { $extra.=" AND LOWER(COALESCE(p.tags,'')) REGEXP ?"; $params[]='#'.preg_quote($topic,'/').'([^[:alnum:]_]|$)'; }
        $posts=post_query($extra.' ORDER BY p.created_at DESC,p.id DESC LIMIT 500',$params);
        $learned=json_decode(row('SELECT interest_profile FROM user_profiles WHERE user_uid=?',[$uid])['interest_profile']??'{}',true)?:[];
        if ($mode!=='recent') {
            foreach ($posts as &$p) $p['score']=feed_score($p,$prefs,$learned,time(),$mode,$actor);
            unset($p);
            usort($posts,fn($a,$b)=>($b['score']<=>$a['score']) ?: (strcmp($b['created_at'],$a['created_at'])) ?: ((int)$b['id']<=>(int)$a['id']));
            if ($mode==='foryou') $posts=diverse_feed($posts);
        }
        if ($profile!=='' && $filter==='wall') usort($posts,fn($a,$b)=>((int)$b['is_pinned']<=>(int)$a['is_pinned']) ?: (strcmp($b['created_at'],$a['created_at'])) ?: ((int)$b['id']<=>(int)$a['id']));
        $key=bin2hex(random_bytes(12)); $snapshot=['ids'=>array_column($posts,'id'),'signature'=>$signature,'time'=>time()];
        $_SESSION['feeds']=array_filter($_SESSION['feeds']??[],fn($s)=>time()-$s['time']<900);
        if (count($_SESSION['feeds'])>=8) array_shift($_SESSION['feeds']);
        $_SESSION['feeds'][$key]=$snapshot;
    }
    $out=[]; $ids=$snapshot['ids'];
    while (count($out)<$limit && $offset<count($ids)) {
        $id=(int)$ids[$offset++]; $p=post_query('AND p.id=?',[$id])[0]??null;
        if (!$p || row('SELECT post_id FROM post_feedback WHERE user_uid=? AND post_id=? AND hidden=1',[$uid,$id])) continue;
        if ($filter==='saved' && !row('SELECT id FROM saved_posts WHERE user_id=? AND post_id=?',[$uid,$id])) continue;
        if ($filter==='following' && !follows_user($uid,$p['author_id'])) continue;
        if ($topic!=='' && !in_array($topic,topic_tags($p['tags']??''),true)) continue;
        if (array_intersect(topic_tags($p['tags']??''),$prefs['blocked_topics'])) continue;
        if ($p['type']==='share') {
            $original=visible_post((int)$p['original_post_id']);
            if (array_intersect(topic_tags($original['tags']??''),$prefs['blocked_topics']) || row('SELECT post_id FROM post_feedback WHERE user_uid=? AND post_id=? AND hidden=1',[$uid,(int)$original['id']])) continue;
        }
        $out[]=safe_post($p);
    }
    if ($action==='get') respond($out);
    respond(['posts'=>$out,'next_cursor'=>$offset<count($ids)?$key.':'.$offset:null,'mode'=>$mode]);
}
if ($action==='get_single_post') respond(['status'=>'success','post'=>safe_post(visible_post((int)($_GET['postId']??0)))]);
if ($action==='get_preferences') { if ($actor['role']==='guest') fail(403,'Sign in to personalize your feed.'); respond(['status'=>'success','preferences'=>preferences($uid)]); }
if ($action==='get_privacy') respond(['status'=>'success','privacy'=>community_privacy($uid)]);
if ($action==='update_interests') {
    $follow=normalized_topics(object_input($body['interests']??'[]'));
    $blocked=normalized_topics(object_input($body['blocked_interests']??'[]'));
    if (count(object_input($body['interests']??'[]')) > 30 || count(object_input($body['blocked_interests']??'[]')) > 30) fail(422,'Choose up to 30 followed topics and 30 hidden topics.');
    $follow=array_values(array_diff($follow,$blocked));
    $learn=filter_var($body['learn_activity']??false,FILTER_VALIDATE_BOOLEAN);
    db_query('INSERT INTO community_preferences (user_uid,followed_topics,blocked_topics,learn_activity) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE followed_topics=VALUES(followed_topics),blocked_topics=VALUES(blocked_topics),learn_activity=VALUES(learn_activity)',[$uid,json_encode($follow),json_encode($blocked),(int)$learn]);
    if (!$learn) db_query('UPDATE user_profiles SET interest_profile=NULL WHERE user_uid=?',[$uid]);
    $_SESSION['feeds']=[]; respond(['status'=>'success']);
}
if ($action==='update_privacy') {
    $privacy=community_privacy($uid);
    // FormData encodes booleans as strings; accept only explicit boolean values.
    if (($body['key']??'')==='lock_profile' && is_string($body['value']??null)) {
        $body['value']=match($body['value']) {'true','1'=>true,'false','0'=>false,default=>null};
    }
    $privacy=array_merge($privacy,validate_privacy([$body['key']??''=>$body['value']??null]));
    db_query('INSERT INTO user_profiles (user_uid,privacy_settings) VALUES (?,?) ON DUPLICATE KEY UPDATE privacy_settings=VALUES(privacy_settings)',[$uid,json_encode($privacy)]);
    $_SESSION['feeds']=[]; respond(['status'=>'success']);
}
if ($action==='get_profile') {
    $target=text_input($_GET['targetUid']??$uid,100,true);
    $coverSelect=has_community_cover_column()?'community_cover':'NULL AS community_cover';
    $commVis=community_visible_sql('u');
    $user=row("SELECT u.uid,u.name,u.role,u.community_pic AS profile_pic,$coverSelect,u.profile_pic AS health_profile_pic,u.created_at,u.is_verified FROM users u WHERE u.uid=? AND u.account_status NOT IN ('banned','suspended') AND u.community_enabled=1 AND $commVis",[$target]);
    if (!$user || blocked_pair($uid,$target)) fail(404,'Profile unavailable.');
    $owner=$target===$uid; $following=follows_user($uid,$target); $privacy=community_privacy($target);
    $locked=!empty($privacy['lock_profile']) && !$owner && !$following;
    $p=row('SELECT bio,education,location,profession,languages,social_links FROM user_profiles WHERE user_uid=?',[$target])??[];
    foreach (['bio','education','location','profession','languages','social_links'] as $field) {
        if ($locked || !audience_allows($privacy[$field]??'public',$owner,$following)) $p[$field]=null;
    }
    $rawRole = (string)($user['role'] ?? 'patient');
    if (in_array($user['role'],['doctor','pharmacy'],true) && !$user['is_verified'] && !$owner) $user['role']='member';
    $badges = [];
    if (!$locked) {
        $qCount = (int)(row("SELECT COUNT(*) AS n FROM posts WHERE author_id=? AND type='question' AND moderation_status='visible'", [$target])['n'] ?? 0);
        $aCount = (int)(row("SELECT COUNT(*) AS n FROM posts WHERE author_id=? AND type='article' AND moderation_status='visible'", [$target])['n'] ?? 0);
        $rCount = (int)(row("SELECT COUNT(*) AS n FROM comments WHERE user_id=?", [$target])['n'] ?? 0);
        $badges = compute_community_badges($rawRole, $qCount, $aCount, $rCount, $owner);
    }
    $healthPic = $owner ? ($user['health_profile_pic'] ?? null) : null;
    unset($user['health_profile_pic']);
    $p=array_merge($user,$p,['is_owner'=>$owner,'locked'=>$locked,'followed_by_user'=>$following,
        'join_month_year'=>date('F Y',strtotime($user['created_at'] ?: 'now')),
        'followers_count'=>(int)row('SELECT COUNT(DISTINCT follower_uid) n FROM follows WHERE followed_uid=?',[$target])['n'],
        'following_count'=>(int)row('SELECT COUNT(DISTINCT followed_uid) n FROM follows WHERE follower_uid=?',[$target])['n'],
        'badges'=>$badges]);
    if ($owner) { $p['privacy_settings']=$privacy; $p['health_profile_pic']=$healthPic; }
    respond(['status'=>'success','profile'=>$p]);
}
if ($action==='update_profile') {
    $values=[];
    foreach (['bio','education','location','profession','languages'] as $f) $values[]=text_input($body[$f]??'',$f==='bio'?1500:255);
    $links=object_input($body['social_links']??'{}'); $clean=[];
    foreach ($links as $label=>$url) {
        $label=text_input((string)$label,30,true); $url=text_input($url,500);
        if ($url!=='' && (!filter_var($url,FILTER_VALIDATE_URL) || parse_url($url,PHP_URL_SCHEME)!=='https')) fail(422,'Social links must use HTTPS.');
        $clean[$label]=$url;
    }
    $privacy=array_merge(community_privacy($uid),validate_privacy(object_input($body['privacy_settings']??'{}')));
    $values[]=json_encode($clean); $values[]=json_encode($privacy); $values[]=$uid;
    $userFields=[]; $userValues=[];
    if (array_key_exists('name',$body)) { $userFields[]='name=?'; $userValues[]=text_input($body['name'],100,true); }
    if (!empty($body['use_health_photo'])) {
        $copied=copy_health_avatar((string)($actor['profile_pic']??''));
        if (!$copied) fail(422,'Set a health profile photo first before importing it.');
        $userFields[]='community_pic=?'; $userValues[]=$copied;
    } elseif (isset($_FILES['profile_pic']) && $_FILES['profile_pic']['error']!==UPLOAD_ERR_NO_FILE) { $userFields[]='community_pic=?'; $userValues[]=save_upload($_FILES['profile_pic'],'avatars'); }
    $conn->begin_transaction();
    db_query('INSERT INTO user_profiles (bio,education,location,profession,languages,social_links,privacy_settings,user_uid) VALUES (?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE bio=VALUES(bio),education=VALUES(education),location=VALUES(location),profession=VALUES(profession),languages=VALUES(languages),social_links=VALUES(social_links),privacy_settings=VALUES(privacy_settings)',$values);
    if ($userFields) { $userValues[]=$uid; db_query('UPDATE users SET '.implode(',',$userFields).' WHERE uid=?',$userValues); }
    $conn->commit();
    respond(['status'=>'success']);
}
if ($action==='get_follow_list') {
    $target=text_input($_GET['targetUid']??$uid,100,true); $privacy=community_privacy($target);
    if (blocked_pair($uid,$target) || (!empty($privacy['lock_profile']) && $target!==$uid && !follows_user($uid,$target))) fail(403,'This profile is locked.');
    $type=enum_input($_GET['type']??'followers',['followers','following']);
    $join=$type==='followers'?'f.follower_uid':'f.followed_uid'; $where=$type==='followers'?'f.followed_uid':'f.follower_uid';
    $commVis=community_visible_sql('u');
    $list=rows("SELECT DISTINCT u.uid,u.name,u.role,u.community_pic AS profile_pic,u.is_verified FROM follows f JOIN users u ON u.uid=$join WHERE $where=? AND u.account_status NOT IN ('banned','suspended') AND u.community_enabled=1 AND $commVis LIMIT 200",[$target]);
    $list=array_values(array_filter($list,fn($u)=>!blocked_pair($uid,$u['uid'])));
    foreach ($list as &$u) if (in_array($u['role'],['doctor','pharmacy'],true) && empty($u['is_verified'])) $u['role']='member';
    respond($list);
}
if ($action==='follow') {
    $target=text_input($body['followedUid']??'',100,true);
    $commVis=community_visible_sql('u');
    if ($target===$uid || !row("SELECT u.uid FROM users u WHERE u.uid=? AND u.account_status='active' AND u.community_enabled=1 AND $commVis",[$target]) || blocked_pair($uid,$target)) fail(422,'Cannot follow this account.');
    if (follows_user($uid,$target)) { db_query('DELETE FROM follows WHERE follower_uid=? AND followed_uid=?',[$uid,$target]); $status='unfollowed'; }
    else {
        // Locked profiles cannot be unlocked by unilaterally following them.
        if (!empty(community_privacy($target)['lock_profile'])) fail(403,'This profile is locked and is not accepting followers.');
        db_query('INSERT INTO follows (follower_uid,followed_uid) VALUES (?,?)',[$uid,$target]); $status='followed';
    }
    respond(['status'=>$status]);
}
if ($action==='get_blocked_users') respond(rows('SELECT u.uid,u.name FROM blocked_users b JOIN users u ON u.uid=b.blocked_uid WHERE b.user_uid=? AND u.community_enabled=1',[$uid]));
if (in_array($action,['block_user','unblock_user'],true)) {
    $target=text_input($body['targetUid']??'',100,true);
    if ($target===$uid || !row('SELECT uid FROM users WHERE uid=?'.($action==='block_user'?' AND community_enabled=1':''),[$target])) fail(422,'Invalid account.');
    if ($action==='block_user') {
        db_query('INSERT IGNORE INTO blocked_users (user_uid,blocked_uid) VALUES (?,?)',[$uid,$target]);
        db_query('DELETE FROM follows WHERE (follower_uid=? AND followed_uid=?) OR (follower_uid=? AND followed_uid=?)',[$uid,$target,$target,$uid]);
    } else db_query('DELETE FROM blocked_users WHERE user_uid=? AND blocked_uid=?',[$uid,$target]);
    respond(['status'=>'success']);
}
if ($action==='create_post' || $action==='post') {
    $type=enum_input($body['type']??'question',['question','article']);
    if ($type==='article') require_role($actor,['doctor'],true);
    $title=text_input($body['title']??'',255); $content=content_input($body['content']??'',1024,true);
    $tags=implode(' ',array_map(fn($t)=>'#'.$t,array_slice(topic_tags(text_input($body['tags']??'',255)),0,8)));
    $anon=filter_var($body['is_anonymous']??false,FILTER_VALIDATE_BOOLEAN); if ($type==='article') $anon=false;
    $nickname=text_input($body['anonymous_nickname']??'',100);
    $images=upload_images($_FILES['images']??null,$type==='article'?8:4);
    enforce_community_daily_limit($actor,'post');
    db_query('INSERT INTO posts (author_id,author_name,author_role,type,title,content,images,is_anonymous,anonymous_nickname,tags) VALUES (?,?,?,?,?,?,?,?,?,?)',[$uid,$actor['name'],$actor['role'],$type,$title,$content,json_encode($images),(int)$anon,$nickname,$tags]);
    respond(['status'=>'success','post_id'=>$conn->insert_id]);
}
if ($action==='search') {
    $q=text_input($_GET['q']??'',100);
    if (strlen($q)<2) respond(['users'=>[],'posts'=>[]]);
    $pattern='%'.str_replace(['!','%','_'],['!!','!%','!_'],$q).'%';
    $commVis=community_visible_sql('u');
    $people=rows("SELECT u.uid,u.name,u.role,u.community_pic AS profile_pic,u.is_verified FROM users u WHERE u.name LIKE ? ESCAPE '!' AND u.account_status NOT IN ('banned','suspended') AND u.community_enabled=1 AND $commVis LIMIT 20",[$pattern]);
    $people=array_values(array_filter($people,fn($p)=>!blocked_pair($uid,$p['uid'])));
    foreach ($people as &$p) if (in_array($p['role'],['doctor','pharmacy'],true) && empty($p['is_verified'])) $p['role']='member';
    $posts=post_query("AND (p.content LIKE ? ESCAPE '!' OR p.title LIKE ? ESCAPE '!') ORDER BY p.created_at DESC,p.id DESC LIMIT 30",[$pattern,$pattern]);
    respond(['users'=>$people,'posts'=>array_map('safe_post',$posts)]);
}
if ($action==='get_topics') {
    $posts=post_query("AND p.created_at>=DATE_SUB(NOW(),INTERVAL 14 DAY) ORDER BY p.created_at DESC LIMIT 500");
    $counts=[]; $prefs=preferences($uid);
    foreach ($posts as $p) foreach (topic_tags($p['tags']??'') as $tag) if (!in_array($tag,$prefs['blocked_topics'],true)) $counts[$tag]=($counts[$tag]??0)+1;
    arsort($counts); $out=[]; foreach (array_slice($counts,0,6,true) as $tag=>$count) $out[]=['tag'=>$tag,'count'=>$count];
    respond($out);
}
if ($action==='get_notifications') {
    $commVis=community_visible_sql('u');
    $list=rows("SELECT n.id,n.type,n.post_id,n.sender_uid,n.is_read,n.created_at,u.name AS sender_name,u.community_pic AS sender_pic,u.role AS sender_role,u.is_verified AS sender_verified FROM notifications n JOIN users u ON u.uid=n.sender_uid WHERE n.recipient_uid=? AND u.community_enabled=1 AND $commVis AND NOT EXISTS(SELECT 1 FROM blocked_users b WHERE (b.user_uid=n.recipient_uid AND b.blocked_uid=n.sender_uid) OR (b.blocked_uid=n.recipient_uid AND b.user_uid=n.sender_uid)) AND NOT (n.type IN ('comment','answer','reply') AND EXISTS(SELECT 1 FROM comments c WHERE c.user_id=n.sender_uid AND c.post_id=n.post_id AND c.is_anonymous=1)) ORDER BY n.created_at DESC,n.id DESC LIMIT 50",[$uid]);
    $out=[];
    foreach ($list as $n) {
        if ($n['post_id']) {
            $vp=post_query('AND p.id=?',[(int)$n['post_id']])[0]??null;
            if (!$vp) continue;
            $rawTitle=trim((string)($vp['title']??''));
            if ($rawTitle==='') $rawTitle=(string)($vp['content']??'');
            $rawTitle=trim(preg_replace('/\s+/',' ',strip_tags(html_entity_decode($rawTitle,ENT_QUOTES|ENT_HTML5,'UTF-8'))));
            $n['post_title']=function_exists('mb_substr')?mb_substr($rawTitle,0,100,'UTF-8'):substr($rawTitle,0,100);
        } else {
            $n['post_title']='';
        }
        if (in_array($n['sender_role'],['doctor','pharmacy'],true) && empty($n['sender_verified'])) $n['sender_role']='member';
        $n['created_at']=date('c',strtotime($n['created_at']));
        $out[]=$n;
    }
    respond($out);
}
if ($action==='mark_notif_read') {
    if (!empty($body['all'])) db_query('UPDATE notifications SET is_read=1 WHERE recipient_uid=?',[$uid]);
    else db_query('UPDATE notifications SET is_read=1 WHERE id=? AND recipient_uid=?',[(int)($body['notifId']??0),$uid]);
    respond(['status'=>'success']);
}
if ($action==='get_user_answers') {
    $target=text_input($_GET['targetUid']??$uid,100,true); $out=[];
    if (blocked_pair($uid,$target)) respond([]);
    $privacy=community_privacy($target);
    if (!audience_allows($privacy['comment_visibility']??'everyone',$target===$uid,follows_user($uid,$target)) || (!empty($privacy['lock_profile']) && $target!==$uid && !follows_user($uid,$target))) respond([]);
    foreach (rows("SELECT id,post_id,content,created_at FROM comments WHERE user_id=? AND type='answer' AND is_anonymous=0 ORDER BY created_at DESC LIMIT 100",[$target]) as $c) {
        $p=post_query('AND p.id=?',[(int)$c['post_id']])[0]??null;
        if ($p) { $c['post_title']=$p['title']; $out[]=$c; }
    }
    respond($out);
}
if (in_array($action,['like_comment','edit_comment','delete_comment'],true)) {
    $c=row('SELECT * FROM comments WHERE id=?',[(int)($body['commentId']??0)]);
    if (!$c) fail(404,'Comment unavailable.');
    $post=visible_post((int)$c['post_id']);
    if ($action!=='like_comment' && $c['user_id']!==$uid) fail(403,'You can only change your own comments.');
    if ($action==='edit_comment') db_query('UPDATE comments SET content=? WHERE id=?',[text_input($body['content']??'',5000,true),(int)$c['id']]);
    if ($action==='delete_comment') {
        $conn->begin_transaction();
        // Keep reply links valid, without retaining deleted content or author identity.
        db_query('DELETE FROM comment_likes WHERE comment_id=?',[(int)$c['id']]);
        db_query('UPDATE comments SET parent_id=NULL WHERE parent_id=?',[(int)$c['id']]);
        db_query('DELETE FROM comments WHERE id=?',[(int)$c['id']]);
        db_query('UPDATE posts SET comments_count=(SELECT COUNT(*) FROM comments WHERE post_id=?) WHERE id=?',[(int)$post['id'],(int)$post['id']]); $conn->commit();
    }
    if ($action==='like_comment') {
        if (!comment_visible($c,$uid)) fail(404,'Comment unavailable.');
        $exists = (bool)row('SELECT id FROM comment_likes WHERE comment_id=? AND user_id=?',[(int)$c['id'],$uid]);
        $hasDesired = array_key_exists('desired', $body);
        $wantLiked = $hasDesired ? filter_var($body['desired'], FILTER_VALIDATE_BOOLEAN) : !$exists;
        if ($wantLiked && !$exists) {
            db_query('INSERT IGNORE INTO comment_likes (comment_id,user_id) VALUES (?,?)',[(int)$c['id'],$uid]);
        } elseif (!$wantLiked && $exists) {
            db_query('DELETE FROM comment_likes WHERE comment_id=? AND user_id=?',[(int)$c['id'],$uid]);
        }
        $cnt = (int)(row('SELECT COUNT(*) n FROM comment_likes WHERE comment_id=?',[(int)$c['id']])['n'] ?? 0);
        respond(['status'=>$wantLiked?'liked':'unliked','likes_count'=>$cnt]);
    }
    respond(['status'=>'success']);
}
// All remaining post operations start with the same object-level visibility check.
$postActions=['get_comments','comment','like','toggle_save','pin_post','delete_post','edit_post','share','not_interested','log_dwell','report_post'];
if (!in_array($action,$postActions,true)) fail(400,'Unknown action.');
$post=visible_post((int)($body['postId']??$body['originalPostId']??$body['id']??$_GET['postId']??0));
$id=(int)$post['id'];
if ($action==='get_comments') {
    $commVis=community_visible_sql('u');
    $comments=rows("SELECT c.*,u.name AS author_name,u.role AS author_role,u.is_verified AS author_verified,u.community_pic AS profile_pic,(SELECT COUNT(*) FROM comment_likes cl WHERE cl.comment_id=c.id) AS likes_count, EXISTS(SELECT 1 FROM comment_likes cl WHERE cl.comment_id=c.id AND cl.user_id=?) AS liked_by_user FROM comments c JOIN users u ON u.uid=c.user_id WHERE c.post_id=? AND u.account_status NOT IN ('banned','suspended') AND u.community_enabled=1 AND $commVis ORDER BY c.created_at,c.id LIMIT 300",[$uid,$id]);
    $out=[];
    foreach ($comments as $c) {
        $owner=$c['user_id']===$uid; $privacy=community_privacy($c['user_id']);
        if (!comment_visible($c,$uid)) continue;
        $c['is_owner']=$owner;
        if ($c['is_anonymous']) { $c['user_id']=null; $c['author_name']=$c['anonymous_nickname']?:'Anonymous member'; $c['profile_pic']=null; $c['author_role']='member'; $c['author_verified']=0; }
        elseif (!$c['author_verified'] && $c['author_role']!=='patient') $c['author_role']='member';
        $out[]=$c;
    }
    respond(rank_comments($out));
}
if (in_array($action,['pin_post','delete_post','edit_post'],true) && $post['author_id']!==$uid) fail(403,'You can only change your own posts.');
if ($action==='edit_post') {
    $existingImages=json_decode($post['images']??'[]',true)?:[];
    $maxImages=($post['type']==='article')?8:4;
    $remaining=max(0,$maxImages-count($existingImages));
    $addedImages=!empty($_FILES['images']['name'][0])?upload_images($_FILES['images'],$remaining):[];
    $mergedImages=array_values(array_merge($existingImages,$addedImages));
    db_query('UPDATE posts SET content=?,title=?,images=? WHERE id=?',[content_input($body['content']??'',1024,true),text_input($body['title']??'',255),json_encode($mergedImages),$id]);
}
elseif ($action==='pin_post') db_query('UPDATE posts SET is_pinned=1-is_pinned WHERE id=?',[$id]);
elseif ($action==='delete_post') {
    $postImages = json_decode($post['images'] ?? '[]', true) ?: [];
    $conn->begin_transaction();
    db_query('UPDATE posts SET original_post_id=NULL WHERE original_post_id=?',[$id]);
    db_query('DELETE cl FROM comment_likes cl JOIN comments c ON c.id=cl.comment_id WHERE c.post_id=?',[$id]);
    foreach (['comments','likes','saved_posts','notifications','post_feedback','community_reports'] as $table) db_query("DELETE FROM $table WHERE post_id=?",[$id]);
    db_query('DELETE FROM posts WHERE id=?',[$id]); $conn->commit();
    foreach ($postImages as $img) delete_stored_file(is_string($img) ? $img : null);
}
elseif ($action==='comment') {
    $type=enum_input($body['type']??'comment',['comment','answer']);
    if ($type==='answer') require_role($actor,['doctor'],true);
    $parent=!empty($body['parentId'])?(int)$body['parentId']:null;
    if ($parent) {
        $commVis=community_visible_sql('u');
        $parentComment=row("SELECT c.* FROM comments c JOIN users u ON u.uid=c.user_id WHERE c.id=? AND c.post_id=? AND u.account_status NOT IN ('banned','suspended') AND u.community_enabled=1 AND $commVis",[$parent,$id]);
        if (!$parentComment || !comment_visible($parentComment,$uid)) fail(422,'Reply unavailable in this conversation.');
    }
    $anon=filter_var($body['is_anonymous']??false,FILTER_VALIDATE_BOOLEAN);
    $commentContent=text_input($body['content']??$body['text']??'',5000,true);
    $commentNickname=text_input($body['anonymous_nickname']??'',100);
    enforce_community_daily_limit($actor,'comment');
    db_query('INSERT INTO comments (post_id,parent_id,user_id,author_name,author_role,content,type,is_anonymous,anonymous_nickname) VALUES (?,?,?,?,?,?,?,?,?)',[$id,$parent,$uid,$actor['name'],$actor['role']==='admin'?'patient':$actor['role'],$commentContent,$type,(int)$anon,$commentNickname]);
    db_query('UPDATE posts SET comments_count=(SELECT COUNT(*) FROM comments WHERE post_id=?) WHERE id=?',[$id,$id]);
    notify_post($post,$type,$anon);
    teach_interest_profile($uid,$post['tags']??'',3.0);
}
elseif (in_array($action,['like','toggle_save'],true)) {
    $table=$action==='like'?'likes':'saved_posts'; $yes=$action==='like'?'liked':'saved'; $no=$action==='like'?'unliked':'unsaved';
    $exists = (bool)row("SELECT id FROM $table WHERE post_id=? AND user_id=?",[$id,$uid]);
    $hasDesired = $action==='like' && array_key_exists('desired', $body);
    $wantYes = $hasDesired ? filter_var($body['desired'], FILTER_VALIDATE_BOOLEAN) : !$exists;
    if ($wantYes && !$exists) {
        db_query("INSERT IGNORE INTO $table (post_id,user_id) VALUES (?,?)",[$id,$uid]);
        $status=$yes;
        if ($action==='like') notify_post($post,'like');
        teach_interest_profile($uid,$post['tags']??'',$action==='like'?2.0:3.0);
    } elseif (!$wantYes && $exists) {
        db_query("DELETE FROM $table WHERE post_id=? AND user_id=?",[$id,$uid]);
        $status=$no;
        teach_interest_profile($uid,$post['tags']??'',$action==='like'?-2.0:-3.0);
    } else {
        $status = $wantYes ? $yes : $no;
    }
    db_query('UPDATE posts SET likes_count=(SELECT COUNT(*) FROM likes WHERE post_id=?) WHERE id=?',[$id,$id]);
    $likesCount = (int)(row('SELECT likes_count FROM posts WHERE id=?',[$id])['likes_count'] ?? 0);
    respond(['status'=>$status,'likes_count'=>$likesCount]);
}
elseif ($action==='share') {
    if ($post['type']==='share') { $post=visible_post((int)$post['original_post_id']); $id=(int)$post['id']; }
    $caption=text_input($body['caption']??'',2000);
    enforce_community_daily_limit($actor,'post');
    db_query("INSERT INTO posts (author_id,author_name,author_role,type,content,original_post_id,tags) VALUES (?,?,?,'share',?,?,?)",[$uid,$actor['name'],$actor['role'],$caption,$id,$post['tags']]);
    db_query("UPDATE posts SET shares_count=shares_count+1 WHERE id=?",[$id]);
    notify_post($post,'share');
    teach_interest_profile($uid,$post['tags']??'',3.0);
}
elseif ($action==='not_interested') {
    db_query('INSERT INTO post_feedback (user_uid,post_id,hidden) VALUES (?,?,1) ON DUPLICATE KEY UPDATE hidden=1',[$uid,$id]);
    teach_interest_profile($uid,$post['tags']??'',-4.0);
}
elseif ($action==='log_dwell') {
    $prefs=preferences($uid);
    if ($prefs['learn_activity'] && (int)($body['duration']??0)>=5 && $post['author_id']!==$uid) {
        $conn->begin_transaction();
        db_query('INSERT IGNORE INTO post_feedback (user_uid,post_id) VALUES (?,?)',[$uid,$id]);
        $feedback=row('SELECT * FROM post_feedback WHERE user_uid=? AND post_id=? FOR UPDATE',[$uid,$id]);
        if ($feedback['dwell_day']!==date('Y-m-d') && !$feedback['hidden']) {
            teach_interest_profile($uid,$post['tags']??'',1.0);
            db_query('UPDATE post_feedback SET dwell_day=CURDATE() WHERE user_uid=? AND post_id=?',[$uid,$id]);
            db_query('UPDATE posts SET views_count=views_count+1 WHERE id=?',[$id]);
        }
        $conn->commit();
    }
}
elseif ($action==='report_post') db_query('INSERT INTO community_reports (user_uid,post_id,reason) VALUES (?,?,?) ON DUPLICATE KEY UPDATE reason=VALUES(reason),status=\'pending\'',[$uid,$id,text_input($body['reason']??'',1000,true)]);
respond(['status'=>'success']);
