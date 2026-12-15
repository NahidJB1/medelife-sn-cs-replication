<?php
require_once __DIR__ . '/db_connect.php';
$actor = require_user();
require_role($actor, ['admin']);

if ($_SERVER['REQUEST_METHOD'] === 'GET') {
    $scope = $_GET['scope'] ?? '';
    if ($scope === '') {
        respond(rows(
            "SELECT r.id, r.post_id, r.reason, r.created_at, p.title, p.content, u.name AS author_name
             FROM community_reports r
             LEFT JOIN posts p ON p.id = r.post_id
             LEFT JOIN users u ON u.uid = p.author_id
             WHERE r.status = 'pending'
             ORDER BY r.created_at LIMIT 200"
        ));
    }

    if ($scope === 'reports') {
        $status = enum_input($_GET['status'] ?? 'pending', ['pending', 'dismissed', 'removed', 'all']);
        $q = trim((string)($_GET['q'] ?? ''));
        $where = ['1=1'];
        $params = [];
        if ($status !== 'all') {
            $where[] = 'r.status = ?';
            $params[] = $status;
        }
        if ($q !== '') {
            $like = '%' . $q . '%';
            $where[] = '(p.title LIKE ? OR p.content LIKE ? OR r.reason LIKE ? OR u.name LIKE ? OR rep.name LIKE ?)';
            array_push($params, $like, $like, $like, $like, $like);
        }
        $list = rows(
            "SELECT r.id, r.post_id, r.reason, r.status, r.created_at,
                    p.title, p.content, p.moderation_status, p.author_id AS author_uid,
                    u.name AS author_name, u.role AS author_role,
                    rep.name AS reporter_name, r.user_uid AS reporter_uid
             FROM community_reports r
             LEFT JOIN posts p ON p.id = r.post_id
             LEFT JOIN users u ON u.uid = p.author_id
             LEFT JOIN users rep ON rep.uid = r.user_uid
             WHERE " . implode(' AND ', $where) . '
             ORDER BY r.created_at DESC, r.id DESC
             LIMIT 200',
            $params
        );
        $counts = row(
            "SELECT SUM(CASE WHEN status='pending' THEN 1 ELSE 0 END) AS pending,
                    SUM(CASE WHEN status='dismissed' THEN 1 ELSE 0 END) AS dismissed,
                    SUM(CASE WHEN status='removed' THEN 1 ELSE 0 END) AS removed
             FROM community_reports"
        ) ?: [];
        respond(['status' => 'success', 'data' => $list, 'counts' => $counts]);
    }

    if ($scope === 'posts') {
        $modFilter = enum_input($_GET['status'] ?? 'all', ['all', 'visible', 'removed']);
        $q = trim((string)($_GET['q'] ?? ''));
        $where = ['1=1'];
        $params = [];
        if ($modFilter !== 'all') {
            $where[] = 'p.moderation_status = ?';
            $params[] = $modFilter;
        }
        if ($q !== '') {
            $like = '%' . $q . '%';
            $where[] = '(p.title LIKE ? OR p.content LIKE ? OR u.name LIKE ?)';
            array_push($params, $like, $like, $like);
        }
        $posts = rows(
            "SELECT p.id, p.author_id AS author_uid, p.title, p.content, p.type, p.is_anonymous,
                    p.moderation_status, p.created_at,
                    u.name AS author_name, u.role AS author_role, u.is_verified AS author_verified,
                    (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id) AS comment_count,
                    (SELECT COUNT(*) FROM likes l WHERE l.post_id = p.id) AS like_count,
                    (SELECT COUNT(*) FROM community_reports cr WHERE cr.post_id = p.id) AS report_count
             FROM posts p
             LEFT JOIN users u ON u.uid = p.author_id
             WHERE " . implode(' AND ', $where) . '
             ORDER BY p.created_at DESC, p.id DESC
             LIMIT 150',
            $params
        );
        respond(['status' => 'success', 'data' => $posts]);
    }

    fail(400, 'Invalid moderation scope.');
}

require_post();
$action = enum_input($_POST['action'] ?? '', ['dismiss', 'remove', 'restore', 'remove_post', 'restore_post']);

if (in_array($action, ['remove_post', 'restore_post'], true)) {
    $postId = (int)($_POST['post_id'] ?? 0);
    $post = row('SELECT p.id, p.author_id, u.id AS target_id FROM posts p LEFT JOIN users u ON u.uid = p.author_id WHERE p.id = ?', [$postId]);
    if (!$post) fail(404, 'Post unavailable.');
    $newMod = $action === 'remove_post' ? 'removed' : 'visible';
    $reportStatus = $action === 'remove_post' ? 'removed' : 'dismissed';

    $conn->begin_transaction();
    db_query('UPDATE posts SET moderation_status = ? WHERE id = ?', [$newMod, $postId]);
    if ($action === 'remove_post') {
        db_query("UPDATE community_reports SET status = 'removed' WHERE post_id = ? AND status = 'pending'", [$postId]);
    } else {
        db_query("UPDATE community_reports SET status = 'dismissed' WHERE post_id = ? AND status = 'removed'", [$postId]);
    }
    db_query(
        'INSERT INTO admin_audit_logs (admin_id, action_type, target_user_id, action_details, ip_address) VALUES (?, ?, ?, ?, ?)',
        [(int)$actor['id'], 'community_' . $action, (int)($post['target_id'] ?? 0), json_encode(['post_id' => $postId]), $_SERVER['REMOTE_ADDR'] ?? '']
    );
    $conn->commit();
    respond(['status' => 'success']);
}

$id = (int)($_POST['id'] ?? 0);
$r = row('SELECT r.*, u.id AS target_id FROM community_reports r LEFT JOIN posts p ON p.id = r.post_id LEFT JOIN users u ON u.uid = p.author_id WHERE r.id = ?', [$id]);
if (!$r) fail(404, 'Report unavailable.');

$conn->begin_transaction();
if ($action === 'remove') {
    db_query("UPDATE posts SET moderation_status = 'removed' WHERE id = ?", [(int)$r['post_id']]);
    db_query("UPDATE community_reports SET status = 'removed' WHERE id = ?", [$id]);
} elseif ($action === 'restore') {
    db_query("UPDATE posts SET moderation_status = 'visible' WHERE id = ?", [(int)$r['post_id']]);
    db_query("UPDATE community_reports SET status = 'dismissed' WHERE id = ?", [$id]);
} else {
    db_query("UPDATE community_reports SET status = 'dismissed' WHERE id = ?", [$id]);
}
db_query(
    'INSERT INTO admin_audit_logs (admin_id, action_type, target_user_id, action_details, ip_address) VALUES (?, ?, ?, ?, ?)',
    [(int)$actor['id'], 'community_' . $action, (int)($r['target_id'] ?? 0), json_encode(['report_id' => $id, 'post_id' => $r['post_id']]), $_SERVER['REMOTE_ADDR'] ?? '']
);
$conn->commit();
respond(['status' => 'success']);
