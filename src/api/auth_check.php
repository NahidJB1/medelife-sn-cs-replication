<?php
require_once __DIR__ . '/db_connect.php';
$user = require_user(true);
respond(['user_uid'=>$user['uid'],'user_role'=>$user['role'],'user_name'=>$user['name'],'user_email'=>$user['email']??'','is_verified'=>(int)($user['is_verified']??0)]);
