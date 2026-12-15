<?php
// Read-only hosting diagnostics. Never expose this script as a web endpoint.
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
require_once __DIR__.'/../api/db_connect.php';
require_once __DIR__.'/../api/crypto.php';
require_once __DIR__.'/../api/community_domain.php';

$failures = 0;
function probe(string $label, callable $check): void {
    global $failures;
    try {
        $check();
        echo "PASS: $label\n";
    } catch (Throwable $e) {
        $failures++;
        // Only schema/configuration errors; never print records or key values.
        echo "FAIL: $label - ".$e->getMessage()."\n";
    }
}

echo "MEDeLIFE Community hosting checks (read-only)\n";
probe('Community preferences schema', fn() => rows('SELECT user_uid,followed_topics,blocked_topics,learn_activity FROM community_preferences LIMIT 0'));
probe('Feed feedback schema', fn() => rows('SELECT user_uid,post_id,hidden,dwell_day FROM post_feedback LIMIT 0'));
probe('Community reports schema', fn() => rows('SELECT user_uid,post_id,reason,status FROM community_reports LIMIT 0'));
probe('Post moderation and insights schema', fn() => rows('SELECT moderation_status,views_count,likes_count,comments_count FROM posts LIMIT 0'));
$actor = ['uid'=>''];
probe('Feed visibility query', fn() => post_query('AND 1=0'));
probe('Conversation list query', fn() => rows('SELECT c.id FROM conversations c JOIN users u ON u.uid=IF(c.sender_id=?,c.recipient_id,c.sender_id) WHERE (c.sender_id=? OR c.recipient_id=?) ORDER BY c.last_updated DESC LIMIT 0', ['', '', '']));
probe('Message reply schema', fn() => rows('SELECT conversation_id,sender_id,message_text,reply_to_id,is_deleted,is_edited,reaction,is_read,created_at FROM messages LIMIT 0'));
probe('Current encryption key configuration', fn() => phi_key());
probe('Decryption of the latest 100 nonempty stored messages', function (): void {
    $messages = rows("SELECT conversation_id, message_text FROM messages WHERE message_text IS NOT NULL AND message_text<>'' ORDER BY id DESC LIMIT 100");
    foreach ($messages as $message) decrypt_phi($message['message_text'], 'messages:' . (int)$message['conversation_id']);
});
echo $failures ? "Some checks failed. Review the failures above before deployment.\n" : "All checks passed.\n";
exit($failures ? 1 : 0);
