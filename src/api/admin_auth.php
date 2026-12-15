<?php
require_once __DIR__ . '/db_connect.php';
require_post(); rate_limit('admin-auth:'.($_SERVER['REMOTE_ADDR'] ?? 'unknown'),10,900);
$email = strtolower(text_input($_POST['email'] ?? '',100,true)); $password = $_POST['password'] ?? '';
if (!is_string($password) || strlen($password) > 72 || $password === '') fail(401, 'Invalid credentials.');
rate_limit('admin-auth-email:'.$email, 10, 900);
$user = row("SELECT * FROM users WHERE email=? AND role='admin'",[$email]);
if (!verify_user_password($password, $user)) fail(401,'Invalid credentials.');
$user = refresh_account_penalty($user);
if (($user['account_status'] ?? '') !== 'active') fail(401,'Invalid credentials.');
login_user($user); respond(['status'=>'success']);
