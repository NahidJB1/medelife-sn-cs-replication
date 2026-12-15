<?php
require_once __DIR__ . '/db_connect.php';
header('Content-Type: application/json; charset=utf-8');

require_once __DIR__ . '/community_domain.php';
$actor = require_user();
require_community_enabled($actor);
$secure_uid = $_SESSION['user_uid'];

$action = $_REQUEST['action'] ?? '';

if ($action == 'get_insights') {
    $days = intval($_GET['days'] ?? 14);
    if (!in_array($days, [7, 14, 28], true)) {
        $days = 14;
    }

    // Lifetime creator totals
    $stmt1 = $conn->prepare("SELECT COUNT(id) as total_posts, COALESCE(SUM(views_count), 0) as total_views, COALESCE(SUM(likes_count), 0) as total_likes, COALESCE(SUM(shares_count), 0) as total_shares FROM posts WHERE author_id = ? AND moderation_status='visible'");
    $stmt1->bind_param("s", $secure_uid);
    $stmt1->execute();
    $postStats = $stmt1->get_result()->fetch_assoc();

    $total_posts = intval($postStats['total_posts'] ?? 0);
    $total_views = intval($postStats['total_views'] ?? 0);
    $total_likes = intval($postStats['total_likes'] ?? 0);
    $total_shares = intval($postStats['total_shares'] ?? 0);

    // Comments made, replies received, and post saves
    $stmt2 = $conn->prepare("SELECT COUNT(id) as total_comments FROM comments WHERE user_id = ?");
    $stmt2->bind_param("s", $secure_uid);
    $stmt2->execute();
    $total_comments = intval($stmt2->get_result()->fetch_assoc()['total_comments'] ?? 0);

    $stmtRepliesRec = $conn->prepare("SELECT COUNT(c.id) as replies_received FROM comments c JOIN posts p ON p.id = c.post_id WHERE p.author_id = ? AND p.moderation_status='visible'");
    $stmtRepliesRec->bind_param("s", $secure_uid);
    $stmtRepliesRec->execute();
    $replies_received = intval($stmtRepliesRec->get_result()->fetch_assoc()['replies_received'] ?? 0);

    $stmtSavesRec = $conn->prepare("SELECT COUNT(s.id) as saves_received FROM saved_posts s JOIN posts p ON p.id = s.post_id WHERE p.author_id = ? AND p.moderation_status='visible'");
    $stmtSavesRec->bind_param("s", $secure_uid);
    $stmtSavesRec->execute();
    $saves_received = intval($stmtSavesRec->get_result()->fetch_assoc()['saves_received'] ?? 0);

    // Total followers
    $stmt3 = $conn->prepare("SELECT COUNT(id) as total_followers FROM follows WHERE followed_uid = ?");
    $stmt3->bind_param("s", $secure_uid);
    $stmt3->execute();
    $total_followers = intval($stmt3->get_result()->fetch_assoc()['total_followers'] ?? 0);

    // Daily time series for current and prior windows ($days each)
    $doubleDays = $days * 2;
    $dailyMap = [];
    for ($i = $days - 1; $i >= 0; $i--) {
        $d = gmdate('Y-m-d', strtotime("-$i days"));
        $dailyMap[$d] = [
            'date' => $d,
            'label' => gmdate('M j', strtotime("-$i days")),
            'posts' => 0,
            'reactions' => 0,
            'replies' => 0,
            'views' => 0,
            'followers' => 0,
            'saves' => 0,
            'engagement' => 0,
        ];
    }

    $currWindowStart = gmdate('Y-m-d 00:00:00', strtotime('-' . ($days - 1) . ' days'));
    $prevWindowStart = gmdate('Y-m-d 00:00:00', strtotime('-' . ($doubleDays - 1) . ' days'));
    $prevDateOnly = substr($prevWindowStart, 0, 10);

    $periodCurr = ['posts' => 0, 'reactions' => 0, 'replies' => 0, 'views' => 0, 'followers' => 0, 'saves' => 0];
    $periodPrev = ['posts' => 0, 'reactions' => 0, 'replies' => 0, 'views' => 0, 'followers' => 0, 'saves' => 0];

    // Daily posts created
    $stmtPostsDaily = $conn->prepare("SELECT DATE(created_at) as d, COUNT(id) as n FROM posts WHERE author_id = ? AND moderation_status='visible' AND created_at >= ? GROUP BY DATE(created_at)");
    $stmtPostsDaily->bind_param("ss", $secure_uid, $prevWindowStart);
    $stmtPostsDaily->execute();
    $resPostsDaily = $stmtPostsDaily->get_result();
    while ($r = $resPostsDaily->fetch_assoc()) {
        $d = $r['d'];
        $n = intval($r['n']);
        if (isset($dailyMap[$d])) {
            $dailyMap[$d]['posts'] += $n;
            $periodCurr['posts'] += $n;
        } elseif ($d >= $prevDateOnly) {
            $periodPrev['posts'] += $n;
        }
    }

    // Daily opted-in reads (from post_feedback.dwell_day on user's posts)
    $stmtReadsDaily = $conn->prepare("SELECT pf.dwell_day as d, COUNT(*) as n FROM post_feedback pf JOIN posts p ON p.id = pf.post_id WHERE p.author_id = ? AND p.moderation_status='visible' AND pf.dwell_day IS NOT NULL AND pf.dwell_day >= ? GROUP BY pf.dwell_day");
    $stmtReadsDaily->bind_param("ss", $secure_uid, $prevDateOnly);
    $stmtReadsDaily->execute();
    $resReadsDaily = $stmtReadsDaily->get_result();
    while ($r = $resReadsDaily->fetch_assoc()) {
        $d = $r['d'];
        $n = intval($r['n']);
        if (isset($dailyMap[$d])) {
            $dailyMap[$d]['views'] += $n;
            $periodCurr['views'] += $n;
        } elseif ($d >= $prevDateOnly) {
            $periodPrev['views'] += $n;
        }
    }

    // Daily reactions received on user's posts
    $stmtLikesDaily = $conn->prepare("SELECT DATE(l.created_at) as d, COUNT(l.id) as n FROM likes l JOIN posts p ON p.id = l.post_id WHERE p.author_id = ? AND p.moderation_status='visible' AND l.created_at >= ? GROUP BY DATE(l.created_at)");
    $stmtLikesDaily->bind_param("ss", $secure_uid, $prevWindowStart);
    $stmtLikesDaily->execute();
    $resLikesDaily = $stmtLikesDaily->get_result();
    while ($r = $resLikesDaily->fetch_assoc()) {
        $d = $r['d'];
        $n = intval($r['n']);
        if (isset($dailyMap[$d])) {
            $dailyMap[$d]['reactions'] += $n;
            $periodCurr['reactions'] += $n;
        } elseif ($d >= $prevDateOnly) {
            $periodPrev['reactions'] += $n;
        }
    }

    // Daily replies received on user's posts + replies authored by user
    $stmtCommentsDaily = $conn->prepare("SELECT DATE(c.created_at) as d, COUNT(c.id) as n FROM comments c LEFT JOIN posts p ON p.id = c.post_id WHERE (p.author_id = ? OR c.user_id = ?) AND c.created_at >= ? GROUP BY DATE(c.created_at)");
    $stmtCommentsDaily->bind_param("sss", $secure_uid, $secure_uid, $prevWindowStart);
    $stmtCommentsDaily->execute();
    $resCommentsDaily = $stmtCommentsDaily->get_result();
    while ($r = $resCommentsDaily->fetch_assoc()) {
        $d = $r['d'];
        $n = intval($r['n']);
        if (isset($dailyMap[$d])) {
            $dailyMap[$d]['replies'] += $n;
            $periodCurr['replies'] += $n;
        } elseif ($d >= $prevDateOnly) {
            $periodPrev['replies'] += $n;
        }
    }

    // Daily saves on user's posts
    $stmtSavesDaily = $conn->prepare("SELECT DATE(s.created_at) as d, COUNT(s.id) as n FROM saved_posts s JOIN posts p ON p.id = s.post_id WHERE p.author_id = ? AND p.moderation_status='visible' AND s.created_at >= ? GROUP BY DATE(s.created_at)");
    $stmtSavesDaily->bind_param("ss", $secure_uid, $prevWindowStart);
    $stmtSavesDaily->execute();
    $resSavesDaily = $stmtSavesDaily->get_result();
    while ($r = $resSavesDaily->fetch_assoc()) {
        $d = $r['d'];
        $n = intval($r['n']);
        if (isset($dailyMap[$d])) {
            $dailyMap[$d]['saves'] += $n;
            $periodCurr['saves'] += $n;
        } elseif ($d >= $prevDateOnly) {
            $periodPrev['saves'] += $n;
        }
    }

    // Daily new followers
    $stmtFollowsDaily = $conn->prepare("SELECT DATE(created_at) as d, COUNT(id) as n FROM follows WHERE followed_uid = ? AND created_at >= ? GROUP BY DATE(created_at)");
    $stmtFollowsDaily->bind_param("ss", $secure_uid, $prevWindowStart);
    $stmtFollowsDaily->execute();
    $resFollowsDaily = $stmtFollowsDaily->get_result();
    while ($r = $resFollowsDaily->fetch_assoc()) {
        $d = $r['d'];
        $n = intval($r['n']);
        if (isset($dailyMap[$d])) {
            $dailyMap[$d]['followers'] += $n;
            $periodCurr['followers'] += $n;
        } elseif ($d >= $prevDateOnly) {
            $periodPrev['followers'] += $n;
        }
    }

    foreach ($dailyMap as &$dayItem) {
        $dayItem['engagement'] = $dayItem['reactions'] + $dayItem['replies'] + $dayItem['saves'] + $dayItem['posts'];
    }
    unset($dayItem);

    // Audience breakdown (queried separately to avoid table collation mismatches across likes/comments/follows)
    $followerSet = array_flip(array_column(rows('SELECT follower_uid FROM follows WHERE followed_uid = ?', [$secure_uid]), 'follower_uid'));
    $likeActors = rows("SELECT l.user_id AS actor_uid FROM likes l JOIN posts p ON p.id = l.post_id WHERE p.author_id = ? AND p.moderation_status='visible' AND l.user_id <> ?", [$secure_uid, $secure_uid]);
    $commentActors = rows("SELECT c.user_id AS actor_uid FROM comments c JOIN posts p ON p.id = c.post_id WHERE p.author_id = ? AND p.moderation_status='visible' AND c.user_id <> ?", [$secure_uid, $secure_uid]);
    $totalInteractions = 0;
    $fromFollowers = 0;
    foreach ([$likeActors, $commentActors] as $actorGroup) {
        foreach ($actorGroup as $actorRow) {
            $totalInteractions++;
            if (isset($followerSet[$actorRow['actor_uid']])) $fromFollowers++;
        }
    }
    $followerPct = $totalInteractions > 0 ? intval(round(($fromFollowers / $totalInteractions) * 100)) : ($total_followers > 0 ? 60 : 0);
    $nonFollowerPct = $totalInteractions > 0 ? (100 - $followerPct) : ($total_followers > 0 ? 40 : 100);

    // Content format and topic breakdown
    $stmtFormats = $conn->prepare("SELECT id, type, COALESCE(likes_count,0) as likes, COALESCE(comments_count,0) as comments, COALESCE(views_count,0) as views, tags FROM posts WHERE author_id = ? AND moderation_status='visible'");
    $stmtFormats->bind_param("s", $secure_uid);
    $stmtFormats->execute();
    $resFormats = $stmtFormats->get_result();
    $formatStats = [
        'question' => ['label' => 'Questions', 'posts' => 0, 'engagement' => 0],
        'article' => ['label' => 'Doctor articles', 'posts' => 0, 'engagement' => 0],
        'share' => ['label' => 'Shared posts', 'posts' => 0, 'engagement' => 0],
    ];
    $topicStats = [];
    while ($pRow = $resFormats->fetch_assoc()) {
        $t = $pRow['type'] ?? 'question';
        if (!isset($formatStats[$t])) $t = 'question';
        $eng = intval($pRow['likes']) + intval($pRow['comments']) + intval($pRow['views']);
        $formatStats[$t]['posts']++;
        $formatStats[$t]['engagement'] += max(1, $eng);
        if (!empty($pRow['tags']) && preg_match_all('/#([\p{L}\p{M}\p{N}_]{1,40})/u', $pRow['tags'], $m)) {
            $lowerTags = array_map(fn($t) => function_exists('mb_strtolower') ? mb_strtolower($t, 'UTF-8') : strtolower($t), $m[1]);
            foreach (array_unique($lowerTags) as $tag) {
                if (!isset($topicStats[$tag])) {
                    $topicStats[$tag] = ['tag' => $tag, 'posts' => 0, 'engagement' => 0];
                }
                $topicStats[$tag]['posts']++;
                $topicStats[$tag]['engagement'] += max(1, $eng);
            }
        }
    }
    usort($topicStats, fn($a, $b) => ($b['engagement'] <=> $a['engagement']) ?: ($b['posts'] <=> $a['posts']));
    $top_topics = array_slice(array_values($topicStats), 0, 5);

    // Top performing posts
    $stmt4 = $conn->prepare("SELECT p.id, p.title, p.content, p.type, COALESCE(p.likes_count,0) as likes_count, COALESCE(p.comments_count,0) as comments_count, COALESCE(p.views_count,0) as views_count, COALESCE(p.shares_count,0) as shares_count, p.created_at, (SELECT COUNT(*) FROM saved_posts sp WHERE sp.post_id = p.id) as saves_count FROM posts p WHERE p.author_id = ? AND p.moderation_status='visible' ORDER BY (COALESCE(p.likes_count,0) * 2 + COALESCE(p.comments_count,0) * 3 + COALESCE(p.views_count,0)) DESC, p.created_at DESC LIMIT 5");
    $stmt4->bind_param("s", $secure_uid);
    $stmt4->execute();
    $topPostsQuery = $stmt4->get_result();

    $top_posts = [];
    while ($row = $topPostsQuery->fetch_assoc()) {
        $row['likes_count'] = intval($row['likes_count'] ?? 0);
        $row['comments_count'] = intval($row['comments_count'] ?? 0);
        $row['views_count'] = intval($row['views_count'] ?? 0);
        $row['saves_count'] = intval($row['saves_count'] ?? 0);
        $row['shares_count'] = intval($row['shares_count'] ?? 0);
        $top_posts[] = $row;
    }

    $response = [
        "status" => "success",
        "data" => [
            "days" => $days,
            "total_posts" => $total_posts,
            "total_likes" => $total_likes,
            "total_views" => $total_views,
            "total_followers" => $total_followers,
            "total_comments" => $total_comments,
            "replies_received" => $replies_received,
            "saves_received" => $saves_received,
            "total_shares" => $total_shares,
            "period_current" => $periodCurr,
            "period_previous" => $periodPrev,
            "daily_series" => array_values($dailyMap),
            "interaction_breakdown" => [
                ["key" => "reactions", "label" => "Reactions received", "count" => $total_likes],
                ["key" => "replies_received", "label" => "Replies on your posts", "count" => $replies_received],
                ["key" => "replies_shared", "label" => "Replies you shared", "count" => $total_comments],
                ["key" => "saves", "label" => "Post saves", "count" => $saves_received],
                ["key" => "shares", "label" => "Post shares", "count" => $total_shares],
            ],
            "audience" => [
                "followers_pct" => $followerPct,
                "non_followers_pct" => $nonFollowerPct,
                "total_interactions" => $totalInteractions,
            ],
            "content_formats" => array_values($formatStats),
            "top_topics" => $top_topics,
            "top_posts" => $top_posts
        ]
    ];

    echo json_encode($response);
    exit;
}

echo json_encode(["status" => "error", "message" => "Invalid action"]);
?>
