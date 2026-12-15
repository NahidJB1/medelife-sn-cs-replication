<?php
// Feed scoring, ranking, and visibility helpers.
function topic_tags(string $text): array {
    preg_match_all('/#([\p{L}\p{M}\p{N}_]{1,40})/u', $text, $matches);
    $lower = array_map(fn($t) => function_exists('mb_strtolower') ? mb_strtolower($t, 'UTF-8') : strtolower($t), $matches[1]);
    return array_values(array_unique($lower));
}
function normalized_topics(array $topics): array {
    $result = [];
    foreach ($topics as $topic) {
        if (!is_string($topic)) continue;
        $topic = function_exists('mb_strtolower') ? mb_strtolower($topic, 'UTF-8') : strtolower($topic);
        $topic = preg_replace('/[^\p{L}\p{M}\p{N}_]/u', '', $topic);
        $len = function_exists('mb_strlen') ? mb_strlen($topic, 'UTF-8') : strlen($topic);
        if ($topic !== '' && $len <= 60) $result[] = $topic;
    }
    return array_slice(array_values(array_unique($result)), 0, 30);
}
function teach_interest_profile(string $uid, string $tags, float $delta): void {
    if ($delta == 0.0) return;
    $prefs = preferences($uid);
    if (empty($prefs['learn_activity'])) return;
    $postTags = topic_tags($tags);
    if (empty($postTags)) return;
    db_query('INSERT IGNORE INTO user_profiles (user_uid) VALUES (?)', [$uid]);
    $p = row('SELECT interest_profile FROM user_profiles WHERE user_uid=?', [$uid]);
    $learned = json_decode($p['interest_profile'] ?? '{}', true) ?: [];
    foreach ($postTags as $tag) {
        if (in_array($tag, $prefs['blocked_topics'] ?? [], true)) continue;
        $current = (float)($learned[$tag] ?? 0.0);
        $updated = max(-20.0, min(20.0, $current + $delta));
        if ($updated == 0.0) unset($learned[$tag]);
        else $learned[$tag] = round($updated, 2);
    }
    arsort($learned);
    $learned = array_slice($learned, 0, 100, true);
    db_query('UPDATE user_profiles SET interest_profile=? WHERE user_uid=?', [json_encode($learned), $uid]);
}
function feed_score(array $p, array $prefs, array $learned, int $now, string $mode, array $viewer = []): float {
    $age = max(0, ($now - strtotime($p['created_at'] ?? 'now')) / 3600);
    $likes = min(200, max(0, (int)($p['likes_count'] ?? 0)));
    $comments = min(100, max(0, (int)($p['comments_count'] ?? 0)));
    $saves = min(100, max(0, (int)($p['saves_count'] ?? 0)));
    $shares = min(100, max(0, (int)($p['shares_count'] ?? 0)));
    $engagement = log(1 + $likes + 2 * $comments + 3 * $saves + 3 * $shares);
    $recentLikes = min(100, max(0, (int)($p['recent_likes_24h'] ?? 0)));
    $recentComments = min(50, max(0, (int)($p['recent_comments_24h'] ?? 0)));
    $velocity24h = log(1 + $recentLikes + 2 * $recentComments);
    $isDoctorArticle = ($p['type'] ?? '') === 'article' && !empty($p['author_verified']) && ($p['author_role'] ?? '') === 'doctor';
    $doctorAnswers = max(0, (int)($p['doctor_answers_count'] ?? 0));

    // Freshness half-life: 72h for doctor articles (evergreen clinical value), 24h for questions, 18h default
    $halfLife = $isDoctorArticle ? 72.0 : (($p['type'] ?? '') === 'question' ? 24.0 : 18.0);

    // Pending report penalty: downweight unreviewed reported content
    $pendingReports = max(0, (int)($p['pending_reports_count'] ?? 0));
    $reportPenalty = $pendingReports >= 2 ? 0.2 : ($pendingReports === 1 ? 0.5 : 1.0);

    if ($mode === 'trending') {
        $expertBoost = ($isDoctorArticle ? 1.0 : 0.0) + ($doctorAnswers > 0 ? 0.75 : 0.0);
        return $reportPenalty * (1 + $engagement + 1.5 * $velocity24h + 1.2 * $expertBoost) / pow($age + 2, 1.15);
    }
    $affinity = 0.0;
    $matchedFollowed = 0;
    foreach (topic_tags($p['tags'] ?? '') as $tag) {
        if (in_array($tag, $prefs['followed_topics'] ?? [], true)) {
            $affinity += ($matchedFollowed === 0 ? 2.5 : 1.25);
            $matchedFollowed++;
        }
        if (!empty($prefs['learn_activity'])) {
            // Learned weights support both positive and negative signals [-20, 20], scaled to [-1.0, 1.5]
            $weight = max(-20.0, min(20.0, (float)($learned[$tag] ?? 0.0)));
            $affinity += max(-1.0, min(1.5, ($weight / 20.0) * 1.5));
        }
    }
    $socialBoost = !empty($p['followed_by_user']) ? 2.5 : 0.0;
    $qualityBoost = ($isDoctorArticle ? 1.8 : 0.0) + ($doctorAnswers > 0 ? 1.5 : 0.0);
    $contentLen = function_exists('mb_strlen') ? mb_strlen(trim((string)($p['content'] ?? '')), 'UTF-8') : strlen(trim((string)($p['content'] ?? '')));
    if ($contentLen >= 250) $qualityBoost += 0.4;
    $viewerIsVerifiedDoctor = ($viewer['role'] ?? '') === 'doctor' && !empty($viewer['is_verified']);
    $doctorRoutingBoost = 0.0;
    if ($viewerIsVerifiedDoctor && ($p['type'] ?? 'question') === 'question' && $doctorAnswers === 0) {
        $doctorRoutingBoost = 2.0 + ($matchedFollowed > 0 ? 1.0 : 0.0);
    }
    $seenPenalty = !empty($p['seen_today']) ? 0.35 : (!empty($p['liked_by_user']) ? 0.65 : 1.0);

    // Cold-start exploration bonus for new posts (<24h) with few interactions (<4)
    $explorationBonus = 0.0;
    if ($age <= 24.0 && ($likes + $comments) < 4) {
        $explorationBonus = 0.8 * (1.0 - ($likes + $comments) / 4.0);
    }

    $penalties = $seenPenalty * $reportPenalty;
    return $penalties * (2 + min(6.0, $affinity) + $socialBoost + $qualityBoost + $doctorRoutingBoost + $explorationBonus + $engagement * 0.6 + $velocity24h * 0.3) / pow(1 + $age / $halfLife, 0.8);
}
function feed_reason(array $p, array $prefs, array $learned = [], array $viewer = []): string {
    $viewerIsVerifiedDoctor = ($viewer['role'] ?? '') === 'doctor' && !empty($viewer['is_verified']);
    $doctorAnswers = max(0, (int)($p['doctor_answers_count'] ?? 0));
    if ($viewerIsVerifiedDoctor && ($p['type'] ?? 'question') === 'question' && $doctorAnswers === 0) {
        return 'Unanswered question · Needs a doctor’s perspective';
    }
    if (!empty($p['followed_by_user'])) return 'From a member you follow';
    foreach (topic_tags($p['tags'] ?? '') as $tag) {
        if (in_array($tag, $prefs['followed_topics'] ?? [], true)) return 'Because you follow #' . $tag;
    }
    if (!empty($prefs['learn_activity'])) {
        foreach (topic_tags($p['tags'] ?? '') as $tag) {
            if ((float)($learned[$tag] ?? 0) > 0) return 'Based on your reading in #' . $tag;
        }
    }
    if ($doctorAnswers > 0) return 'Answered by a verified doctor';
    if (($p['type'] ?? '') === 'article' && !empty($p['author_verified']) && ($p['author_role'] ?? '') === 'doctor') {
        return 'Clinical perspective from a verified doctor';
    }
    if (((int)($p['likes_count'] ?? 0) + (int)($p['comments_count'] ?? 0)) >= 3) return 'Popular in the community';
    $age = max(0, (time() - strtotime($p['created_at'] ?? 'now')) / 3600);
    if ($age <= 24.0) return 'Fresh conversation in the community';
    return '';
}
function diverse_feed(array $posts): array {
    // At most two consecutive posts from an author or identical primary topic when alternatives exist.
    $result = [];
    while ($posts) {
        $index = 0; $n = count($result);
        if ($n >= 2 && $result[$n-1]['author_id'] === $result[$n-2]['author_id']) {
            foreach ($posts as $i => $p) if ($p['author_id'] !== $result[$n-1]['author_id']) { $index = $i; break; }
        } elseif ($n >= 2) {
            $t1 = topic_tags($result[$n-1]['tags'] ?? '')[0] ?? '';
            $t2 = topic_tags($result[$n-2]['tags'] ?? '')[0] ?? '';
            if ($t1 !== '' && $t1 === $t2) {
                foreach ($posts as $i => $p) {
                    $tp = topic_tags($p['tags'] ?? '')[0] ?? '';
                    if ($tp !== $t1 && ($p['author_id'] ?? '') !== ($result[$n-1]['author_id'] ?? null)) { $index = $i; break; }
                }
            }
        }
        $result[] = $posts[$index]; array_splice($posts, $index, 1);
    }
    return $result;
}
function rank_comments(array $comments): array {
    // Rank top-level verified doctor answers first, then by likes, keeping replies chronological.
    $byId = [];
    foreach ($comments as $c) $byId[(int)$c['id']] = $c;
    $topLevel = [];
    $children = [];
    foreach ($comments as $c) {
        $pid = !empty($c['parent_id']) && isset($byId[(int)$c['parent_id']]) ? (int)$c['parent_id'] : 0;
        if ($pid === 0) $topLevel[] = $c;
        else $children[$pid][] = $c;
    }
    usort($topLevel, function (array $a, array $b): int {
        $aDoc = (($a['type'] ?? '') === 'answer' && !empty($a['author_verified'])) ? 1 : 0;
        $bDoc = (($b['type'] ?? '') === 'answer' && !empty($b['author_verified'])) ? 1 : 0;
        if ($aDoc !== $bDoc) return $bDoc <=> $aDoc;
        $aLikes = (int)($a['likes_count'] ?? 0);
        $bLikes = (int)($b['likes_count'] ?? 0);
        if ($aLikes !== $bLikes) return $bLikes <=> $aLikes;
        $cmp = strcmp((string)($a['created_at'] ?? ''), (string)($b['created_at'] ?? ''));
        return $cmp !== 0 ? $cmp : ((int)($a['id'] ?? 0) <=> (int)($b['id'] ?? 0));
    });
    foreach ($children as &$list) {
        usort($list, fn(array $a, array $b): int => strcmp((string)($a['created_at'] ?? ''), (string)($b['created_at'] ?? '')) ?: ((int)($a['id'] ?? 0) <=> (int)($b['id'] ?? 0)));
    }
    unset($list);
    $ordered = [];
    $appendThread = function (array $node) use (&$appendThread, &$ordered, &$children): void {
        $ordered[] = $node;
        foreach ($children[(int)$node['id']] ?? [] as $child) {
            $appendThread($child);
        }
    };
    foreach ($topLevel as $root) $appendThread($root);
    return $ordered;
}
function community_privacy(string $uid): array {
    return json_decode(row('SELECT privacy_settings FROM user_profiles WHERE user_uid=?', [$uid])['privacy_settings'] ?? '{}', true) ?: [];
}
function follows_user(string $viewer, string $target): bool { return (bool)row('SELECT id FROM follows WHERE follower_uid=? AND followed_uid=?', [$viewer,$target]); }
function blocked_pair(string $a, string $b): bool {
    return (bool)row('SELECT id FROM blocked_users WHERE (user_uid=? AND blocked_uid=?) OR (user_uid=? AND blocked_uid=?)', [$a,$b,$b,$a]);
}
function audience_allows(string $audience, bool $owner, bool $following): bool {
    return $owner || in_array($audience, ['public','everyone'], true) || ($audience === 'followers' && $following);
}
function comment_visible(array $comment, string $viewer): bool {
    $author=$comment['user_id'];
    if (blocked_pair($viewer,$author)) return false;
    $owner=$author===$viewer; $following=follows_user($viewer,$author); $privacy=community_privacy($author);
    return ($owner || empty($privacy['lock_profile']) || $following)
        && audience_allows($privacy['comment_visibility']??'everyone',$owner,$following);
}
function require_community_enabled(array $user): void {
    if (($user['role'] ?? '') === 'guest') return;
    if (empty($user['community_enabled'])) fail(403, 'Enable Community access and accept the Community Policy to continue.');
    if (is_community_sleeping($user)) {
        fail(403, 'Your Community profile is in Sleep Mode until ' . $user['community_sleep_until'] . ' UTC and will wake up automatically then.');
    }
}
function visibility_sql(string $p = 'p', string $u = 'u', string $pr = 'pr'): string {
    $setting = "COALESCE(JSON_UNQUOTE(JSON_EXTRACT($pr.privacy_settings, '$.post_visibility')), 'everyone')";
    $locked = "COALESCE(JSON_UNQUOTE(JSON_EXTRACT($pr.privacy_settings, '$.lock_profile')), 'false')";
    $following = "EXISTS (SELECT 1 FROM follows f WHERE f.follower_uid=v.uid AND f.followed_uid=$p.author_id)";
    $commVis = community_visible_sql($u);
    return "$p.moderation_status='visible' AND $u.account_status NOT IN ('banned','suspended') AND $u.community_enabled=1 AND $commVis AND NOT EXISTS (SELECT 1 FROM blocked_users b WHERE (b.user_uid=v.uid AND b.blocked_uid=$p.author_id) OR (b.blocked_uid=v.uid AND b.user_uid=$p.author_id)) AND ($p.author_id=v.uid OR (($locked NOT IN ('true','1') OR $following) AND ($setting IN ('public','everyone') OR ($setting='followers' AND $following))))";
}
function post_query(string $extra = '', array $params = []): array {
    global $actor;
    $visibility = visibility_sql(); $originalVisibility = visibility_sql('op','ou','opr');
    $docVis = community_visible_sql('dau');
    return rows("SELECT p.*, u.name AS author_name, u.role AS author_role, u.community_pic AS author_pic, u.is_verified AS author_verified,
        (SELECT COUNT(*) FROM likes l WHERE l.post_id=p.id) AS likes_count,
        (SELECT COUNT(*) FROM comments c WHERE c.post_id=p.id) AS comments_count,
        (SELECT COUNT(*) FROM saved_posts sv WHERE sv.post_id=p.id) AS saves_count,
        (SELECT COUNT(*) FROM posts sp WHERE sp.original_post_id=p.id AND sp.type='share') AS shares_count,
        (SELECT COUNT(*) FROM comments da JOIN users dau ON dau.uid=da.user_id WHERE da.post_id=p.id AND da.type='answer' AND da.is_anonymous=0 AND dau.role='doctor' AND dau.is_verified=1 AND dau.account_status NOT IN ('banned','suspended') AND dau.community_enabled=1 AND $docVis) AS doctor_answers_count,
        (SELECT COUNT(*) FROM likes rl WHERE rl.post_id=p.id AND rl.created_at>=DATE_SUB(NOW(),INTERVAL 24 HOUR)) AS recent_likes_24h,
        (SELECT COUNT(*) FROM comments rc WHERE rc.post_id=p.id AND rc.created_at>=DATE_SUB(NOW(),INTERVAL 24 HOUR)) AS recent_comments_24h,
        (SELECT COUNT(*) FROM community_reports cr WHERE cr.post_id=p.id AND cr.status='pending') AS pending_reports_count,
        EXISTS(SELECT 1 FROM post_feedback pf WHERE pf.post_id=p.id AND pf.user_uid=v.uid AND pf.dwell_day=CURDATE()) AS seen_today,
        EXISTS(SELECT 1 FROM likes l WHERE l.post_id=p.id AND l.user_id=v.uid) AS liked_by_user,
        EXISTS(SELECT 1 FROM saved_posts s WHERE s.post_id=p.id AND s.user_id=v.uid) AS saved_by_user,
        EXISTS(SELECT 1 FROM follows f WHERE f.follower_uid=v.uid AND f.followed_uid=p.author_id) AS followed_by_user
        FROM posts p JOIN users u ON u.uid=p.author_id LEFT JOIN user_profiles pr ON pr.user_uid=p.author_id
        CROSS JOIN (SELECT ? AS uid) v WHERE $visibility
        AND (p.type<>'share' OR EXISTS(SELECT 1 FROM posts op JOIN users ou ON ou.uid=op.author_id LEFT JOIN user_profiles opr ON opr.user_uid=op.author_id WHERE op.id=p.original_post_id AND op.type<>'share' AND $originalVisibility)) $extra", array_merge([$actor['uid']],$params));
}
function visible_post(int $id): array {
    $p = post_query('AND p.id=?', [$id])[0] ?? null;
    if (!$p) fail(404,'This post is unavailable.'); return $p;
}
function top_doctor_answer(int $postId, string $viewerUid): ?array {
    $commVis = community_visible_sql('u');
    $candidates = rows("SELECT c.*, u.name AS author_name, u.role AS author_role, u.is_verified AS author_verified, u.community_pic AS profile_pic,
        (SELECT COUNT(*) FROM comment_likes cl WHERE cl.comment_id=c.id) AS likes_count
        FROM comments c JOIN users u ON u.uid=c.user_id
        WHERE c.post_id=? AND c.type='answer' AND c.is_anonymous=0 AND u.role='doctor' AND u.is_verified=1 AND u.account_status NOT IN ('banned','suspended') AND u.community_enabled=1 AND $commVis
        ORDER BY likes_count DESC, c.created_at ASC, c.id ASC LIMIT 10", [$postId]);
    foreach ($candidates as $c) {
        if (!comment_visible($c, $viewerUid)) continue;
        return [
            'id' => (int)$c['id'],
            'author_id' => $c['user_id'],
            'author_name' => $c['author_name'],
            'author_pic' => $c['profile_pic'],
            'author_verified' => true,
            'content' => $c['content'],
            'likes_count' => (int)$c['likes_count'],
            'created_at' => date('c', strtotime($c['created_at'])),
        ];
    }
    return null;
}
function safe_post(array $p, bool $includeOriginal = true): array {
    global $actor;
    $p['is_owner'] = $p['author_id'] === $actor['uid'];
    $p['images'] = json_decode($p['images'] ?? '[]',true) ?: [];
    $p['created_at'] = date('c',strtotime($p['created_at']));
    foreach (['liked_by_user','saved_by_user','followed_by_user','is_anonymous','is_pinned','seen_today'] as $k) $p[$k] = (bool)($p[$k] ?? false);
    if ($p['is_anonymous']) {
        $p['author_id'] = null; $p['author_name'] = $p['anonymous_nickname'] ?: 'Anonymous member';
        $p['author_pic'] = null; $p['author_role'] = 'member'; $p['author_verified'] = 0; $p['followed_by_user'] = false;
    } elseif (in_array($p['author_role'], ['doctor','pharmacy'],true) && !$p['author_verified']) $p['author_role'] = 'member';
    $p['top_doctor_answer'] = null;
    if (($p['type'] ?? 'question') === 'question' && (int)($p['doctor_answers_count'] ?? 0) > 0) {
        $p['top_doctor_answer'] = top_doctor_answer((int)$p['id'], $actor['uid']);
        if ($p['top_doctor_answer'] === null) $p['doctor_answers_count'] = 0;
    }
    $prefs = preferences($actor['uid']);
    $learned = $prefs['learn_activity'] ? (json_decode(row('SELECT interest_profile FROM user_profiles WHERE user_uid=?',[$actor['uid']])['interest_profile'] ?? '{}',true) ?: []) : [];
    $p['feed_reason'] = feed_reason($p, $prefs, $learned, $actor);
    if ($includeOriginal && $p['type']==='share') $p['original'] = safe_post(visible_post((int)$p['original_post_id']),false);
    return $p;
}
function preferences(string $uid): array {
    $p = row('SELECT * FROM community_preferences WHERE user_uid=?',[$uid]);
    if (!$p) {
        $legacy = json_decode(row('SELECT interest_profile FROM user_profiles WHERE user_uid=?',[$uid])['interest_profile'] ?? '{}',true) ?: [];
        return ['followed_topics'=>array_keys(array_filter($legacy,fn($w)=>is_numeric($w)&&$w>=20)), 'blocked_topics'=>array_keys(array_filter($legacy,fn($w)=>is_numeric($w)&&$w<=-20)), 'learn_activity'=>false];
    }
    return ['followed_topics'=>json_decode($p['followed_topics'],true), 'blocked_topics'=>json_decode($p['blocked_topics'],true), 'learn_activity'=>(bool)$p['learn_activity']];
}
function validate_privacy(array $settings): array {
    $clean = [];
    foreach ($settings as $key=>$value) {
        if ($key==='lock_profile') { if (!is_bool($value)) fail(422,'Invalid profile lock.'); $clean[$key]=$value; }
        elseif (in_array($key,['post_visibility','comment_visibility','message_permission','bio','location','education','profession','languages','social_links'],true)) $clean[$key]=enum_input($value,['everyone','public','followers','private','no_one']);
        else fail(422,'Unknown privacy setting.');
    }
    return $clean;
}
function notify_post(array $post, string $type, bool $anonymous = false): void {
    global $actor;
    // An anonymous reply must not disclose its author through notifications.
    if ($post['author_id']!==$actor['uid'] && !$anonymous) db_query('INSERT INTO notifications (recipient_uid,sender_uid,type,post_id) VALUES (?,?,?,?)',[$post['author_id'],$actor['uid'],$type,(int)$post['id']]);
}
function has_community_cover_column(): bool {
    static $hasColumn = null;
    if ($hasColumn !== null) return $hasColumn;
    global $conn;
    try {
        if (row("SHOW COLUMNS FROM users LIKE 'community_cover'")) return $hasColumn = true;
        $conn->query('ALTER TABLE users ADD community_cover VARCHAR(255) DEFAULT NULL');
        return $hasColumn = (bool)row("SHOW COLUMNS FROM users LIKE 'community_cover'");
    } catch (Throwable) {
        return $hasColumn = false;
    }
}
function community_action_limit(array $actor, string $kind): int {
    $isDoctor = (($actor['role'] ?? 'patient') === 'doctor');
    $base = $kind === 'comment' ? ($isDoctor ? 60 : 30) : ($isDoctor ? 10 : 5);
    $multiplier = !empty($actor['is_verified']) ? 5 : 1;
    return $base * $multiplier;
}
function sliding_window_state(?array $existing, int $limit, int $now, int $windowSeconds = 86400): array {
    $windowStart = (int)($existing['window_id'] ?? 0);
    $hits = (int)($existing['hits'] ?? 0);
    if ($windowStart <= 0 || ($now - $windowStart) >= $windowSeconds) {
        return ['allowed' => true, 'window_id' => $now, 'hits' => 1, 'retry_after' => 0];
    }
    if ($hits >= $limit) {
        return ['allowed' => false, 'window_id' => $windowStart, 'hits' => $hits, 'retry_after' => max(1, $windowSeconds - ($now - $windowStart))];
    }
    return ['allowed' => true, 'window_id' => $windowStart, 'hits' => $hits + 1, 'retry_after' => 0];
}
function format_limit_wait(int $seconds): string {
    $minutes = max(1, (int)ceil($seconds / 60));
    $hours = intdiv($minutes, 60);
    $mins = $minutes % 60;
    if ($hours > 0 && $mins > 0) return "{$hours}h {$mins}m";
    if ($hours > 0) return "{$hours}h";
    return "{$mins}m";
}
function enforce_community_daily_limit(array $actor, string $kind): void {
    global $conn;
    $limit = community_action_limit($actor, $kind);
    $key = hash('sha256', 'community_24h:' . $kind . ':' . (string)$actor['uid']);
    $now = time();
    ensure_rate_limit_table();
    $conn->begin_transaction();
    try {
        db_query('INSERT IGNORE INTO request_limits (bucket, window_id, hits) VALUES (?, 0, 0)', [$key]);
        $existing = row('SELECT window_id, hits FROM request_limits WHERE bucket=? FOR UPDATE', [$key]);
        $next = sliding_window_state($existing, $limit, $now, 86400);
        if (!$next['allowed']) {
            $conn->commit();
            $noun = $kind === 'comment' ? 'comments' : 'posts';
            $wait = format_limit_wait($next['retry_after']);
            header('Retry-After: ' . $next['retry_after']);
            fail(429, "You have reached your 24-hour limit of {$limit} {$noun}. Please try again in {$wait}.");
        }
        db_query('UPDATE request_limits SET window_id=?, hits=? WHERE bucket=?', [$next['window_id'], $next['hits'], $key]);
        $conn->commit();
    } catch (Throwable $e) {
        try { $conn->rollback(); } catch (Throwable) {}
        throw $e;
    }
}
function pick_highest_badge(int $count, string $category, string $metricLabel, array $tiers, bool $includeDefault = false, string $defaultName = 'Starter'): ?array {
    $best = null;
    $next = null;
    $allTiers = [];
    foreach ($tiers as [$threshold, $name, $tier]) {
        $unlocked = $count >= $threshold;
        $allTiers[] = [
            'threshold' => $threshold,
            'name' => $name,
            'tier' => $tier,
            'unlocked' => $unlocked,
        ];
        if ($unlocked) {
            $best = [
                'category' => $category,
                'threshold' => $threshold,
                'count' => $count,
                'name' => $name,
                'tier' => $tier,
                'is_default' => false,
                'label' => number_format($threshold) . '+ ' . $metricLabel,
                'metric_label' => $metricLabel,
            ];
        } elseif ($next === null) {
            $next = ['threshold' => $threshold, 'name' => $name, 'tier' => $tier];
        }
    }
    if ($best !== null) {
        $best['next_target'] = $next ? $next['threshold'] : null;
        $best['next_name'] = $next ? $next['name'] : null;
        $best['tiers'] = $allTiers;
        return $best;
    }
    if (!$includeDefault || $next === null) return null;
    return [
        'category' => $category,
        'threshold' => 0,
        'count' => $count,
        'name' => $defaultName,
        'tier' => 'default',
        'is_default' => true,
        'label' => number_format($count) . ' / ' . number_format($next['threshold']) . ' ' . $metricLabel,
        'metric_label' => $metricLabel,
        'next_target' => $next['threshold'],
        'next_name' => $next['name'],
        'tiers' => $allTiers,
    ];
}
function compute_community_badges(string $role, int $questionsCount, int $articlesCount, int $repliesCount, bool $includeDefault = false): array {
    $badges = [];
    if ($role === 'doctor') {
        $replyTiers = [
            [50, 'Guiding Clinician', 'bronze'],
            [100, 'Trusted Advisor', 'silver'],
            [200, 'Compassionate Healer', 'gold'],
            [500, 'Senior Consultant', 'emerald'],
            [1000, 'Beacon of Care', 'sapphire'],
            [2000, 'Grand Mentor', 'amethyst'],
            [3000, 'Luminary Physician', 'crimson'],
            [4000, 'Sovereign Healer', 'platinum'],
            [5000, 'Immortal Lifesaver', 'diamond'],
        ];
        $articleTiers = [
            [5, 'Clinical Scribe', 'bronze'],
            [10, 'Health Chronicler', 'silver'],
            [50, 'Medical Columnist', 'gold'],
            [100, 'Chief Educator', 'emerald'],
            [200, 'Master Scholar', 'sapphire'],
            [500, 'Laureate of Medicine', 'diamond'],
        ];
        if ($b = pick_highest_badge($articlesCount, 'doctor_article', 'Medical Articles', $articleTiers, $includeDefault, 'Aspiring Author')) $badges[] = $b;
        if ($b = pick_highest_badge($repliesCount, 'doctor_reply', 'Clinical Replies', $replyTiers, $includeDefault, 'Rising Responder')) $badges[] = $b;
        return $badges;
    }
    $questionTiers = [
        [10, 'Curious Seeker', 'bronze'],
        [50, 'Health Explorer', 'silver'],
        [100, 'Wellness Advocate', 'gold'],
        [200, 'Knowledge Catalyst', 'emerald'],
        [500, 'Vanguard of Awareness', 'diamond'],
    ];
    $patientReplyTiers = [
        [50, 'Helping Hand', 'bronze'],
        [100, 'Kindred Supporter', 'silver'],
        [200, 'Community Pillar', 'gold'],
        [500, 'Empathy Champion', 'emerald'],
        [1000, 'Guardian Angel', 'sapphire'],
        [2000, 'Heart of the Community', 'amethyst'],
        [3000, 'Radiant Ally', 'crimson'],
        [4000, 'Eternal Comforter', 'platinum'],
        [5000, 'Legend of Support', 'diamond'],
    ];
    if ($b = pick_highest_badge($questionsCount, 'patient_question', 'Questions Asked', $questionTiers, $includeDefault, 'First Steps')) $badges[] = $b;
    if ($b = pick_highest_badge($repliesCount, 'patient_reply', 'Helpful Replies', $patientReplyTiers, $includeDefault, 'Friendly Voice')) $badges[] = $b;
    return $badges;
}
