<?php
require_once __DIR__ . '/security.php';
mysqli_report(MYSQLI_REPORT_ERROR | MYSQLI_REPORT_STRICT);
try {
    $db_host = env_value('MEDELIFE_DB_HOST', 'localhost');
    $db_user = env_value('MEDELIFE_DB_USER');
    $db_pass = env_value('MEDELIFE_DB_PASSWORD');
    $db_name = env_value('MEDELIFE_DB_NAME');
    $db_port = (int)env_value('MEDELIFE_DB_PORT', '3306');
    if ($db_name === '' || $db_user === '') throw new RuntimeException('Database configuration missing');
    $conn = new mysqli($db_host, $db_user, $db_pass, $db_name, $db_port);
    $conn->set_charset('utf8mb4'); $conn->query("SET time_zone = '+00:00'");
} catch (Throwable $e) {
    error_log('MEDeLIFE database unavailable: ' . $e->getMessage());
    fail(503, 'Service temporarily unavailable. Please try again later.');
}
