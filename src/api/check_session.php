<?php
require_once __DIR__ . '/db_connect.php';
$user = require_user(true);
respond(['status'=>'authenticated','user'=>public_user($user),'csrf_token'=>$_SESSION['csrf_token']]);
