<?php
require_once __DIR__ . '/db_connect.php';
require_post();
$action = $_POST['action'] ?? '';
rate_limit('auth-ip:' . ($_SERVER['REMOTE_ADDR'] ?? 'unknown'), 30, 900);
if ($action === 'guest_login') {
    $user = ['uid'=>'guest_'.bin2hex(random_bytes(16)), 'role'=>'guest', 'name'=>'Guest Visitor'];
    login_user($user); respond(['status'=>'success', 'user'=>$user]);
}
$email = strtolower(text_input($_POST['email'] ?? '', 100, true));
$password = $_POST['password'] ?? '';
if (!is_string($password) || strlen($password)>72 || $password==='') fail(422,'Invalid password.');
if (!filter_var($email, FILTER_VALIDATE_EMAIL)) fail(422,'Enter a valid email address.');
rate_limit('auth-email:'.$email, 15, 900);
if ($action === 'register') {
    $role = enum_input($_POST['role'] ?? 'patient', ['patient','doctor','pharmacy']);
    $name = text_input($_POST['name'] ?? '',100,true);
    $phone = text_input($_POST['phone'] ?? '',20);
    if (strlen($password)<12) fail(422,'Use a password between 12 and 72 characters (max 72 bytes UTF-8).');
    if (row('SELECT uid FROM users WHERE email=?',[$email])) fail(409,'Registration could not be completed with these details.');
    ensure_policy_integrity_schema();
    require_once __DIR__ . '/crypto.php';
    $uid = 'u_'.bin2hex(random_bytes(16));
    $hash = password_hash($password, PASSWORD_ARGON2ID);
    $pwdMac = policy_password_mac($uid, $hash);
    $verMac = policy_verified_mac($uid, $role, 0);
    $blkMac = policy_blocked_doctors_mac($uid, []);
    db_query('INSERT INTO users (uid,name,email,password,password_mac,role,phone,is_verified,verified_mac,blocked_doctors_mac) VALUES (?,?,?,?,?,?,?,0,?,?)',[$uid,$name,$email,$hash,$pwdMac,$role,$phone,$verMac,$blkMac]);
    $user = row('SELECT * FROM users WHERE uid=?',[$uid]); login_user($user);
    respond(['status'=>'success','user'=>public_user($user)]);
}
if ($action!=='login') fail(400,'Unknown action.');
ensure_account_lifecycle_schema();
finalize_due_account_deletions();
$user = row('SELECT * FROM users WHERE email=?',[$email]);
if (!verify_user_password($password, $user)) fail(401,'Invalid email or password.');
$user = refresh_account_penalty($user);
if (!empty($user['deleted_at'])) fail(401, 'Invalid email or password.');
if (is_account_sleeping($user)) {
    fail(403, 'Your account is in Sleep Mode until ' . $user['sleep_until'] . ' UTC and will wake up automatically when that period ends.');
}
$reactivated = false;
if (!empty($user['deletion_scheduled_for'])) {
    db_query('UPDATE users SET deletion_scheduled_for=NULL, data_retention_until=NULL WHERE uid=?', [$user['uid']]);
    $user['deletion_scheduled_for'] = null;
    $user['data_retention_until'] = null;
    $reactivated = true;
    audit_record_access($user, $user['uid'], 'account_reactivated');
}
if (in_array($user['account_status'] ?? '', ['banned', 'suspended'], true)) fail(403, 'This account is not active. Contact support.');
login_user($user); $GLOBALS['actor'] = $user;
respond(['status'=>'success','user'=>public_user($user)] + ($reactivated ? ['reactivated_from_deletion'=>true] : []));
