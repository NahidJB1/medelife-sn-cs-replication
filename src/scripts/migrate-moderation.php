<?php
if(PHP_SAPI!=='cli'){http_response_code(404);exit;}
require_once __DIR__.'/../api/db_connect.php';
if(!row("SHOW COLUMNS FROM posts LIKE 'moderation_status'"))$conn->query("ALTER TABLE posts ADD moderation_status VARCHAR(20) NOT NULL DEFAULT 'visible'");
echo "Moderation schema ready.\n";
