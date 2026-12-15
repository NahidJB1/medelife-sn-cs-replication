<?php
require_once __DIR__.'/db_connect.php';
$actor=require_user();require_role($actor,['admin']);require_post();
$action=enum_input($_POST['action']??'',['reset_password','suspend','restrict','ban','activate']);
$uid=text_input($_POST['uid']??'',100,true);$target=row('SELECT id,role FROM users WHERE uid=?',[$uid]);
if(!$target)fail(404,'Account unavailable.');
if($target['role']==='admin')fail(403,'Administrator accounts require a separate operator procedure.');
$details=[];
if($action==='reset_password'){
 $password=$_POST['new_password']??'';
 if(!is_string($password)||strlen($password)<12||strlen($password)>72)fail(422,'Use a password between 12 and 72 characters.');
 ensure_policy_integrity_schema();
 require_once __DIR__ . '/crypto.php';
 $hash=password_hash($password,PASSWORD_ARGON2ID);
 $pwdMac=policy_password_mac($uid,$hash);
 $conn->begin_transaction();db_query('UPDATE users SET password=?, password_mac=? WHERE uid=?',[$hash,$pwdMac,$uid]);
}else{
 $status=['suspend'=>'suspended','restrict'=>'restricted','ban'=>'banned','activate'=>'active'][$action];
 $reason=$action==='activate'?null:text_input($_POST['reason']??'',1000,true);
 $days=max(0,min(3650,(int)($_POST['duration_days']??0)));
 $expiration=in_array($action,['suspend','restrict'],true)&&$days?date('Y-m-d H:i:s',time()+$days*86400):null;
 $features=null;
 if($action==='restrict'){
   $features=object_input($_POST['restricted_features']??'[]');
   foreach($features as $f)enum_input($f,['post','comment','message','community','appointment','report','search','all']);
   if(!$features)fail(422,'Choose at least one feature.');
 }
 $details=['reason'=>$reason,'duration_days'=>$days,'restricted_features'=>$features];
 $conn->begin_transaction();db_query('UPDATE users SET account_status=?,status_reason=?,penalty_expiration=?,restricted_features=? WHERE uid=?',[$status,$reason,$expiration,$features?json_encode($features):null,$uid]);
}
db_query('INSERT INTO admin_audit_logs (admin_id,action_type,target_user_id,action_details,ip_address) VALUES (?,?,?,?,?)',[(int)$actor['id'],$action,(int)$target['id'],json_encode($details),$_SERVER['REMOTE_ADDR']??'']);
$conn->commit();respond(['status'=>'success']);
