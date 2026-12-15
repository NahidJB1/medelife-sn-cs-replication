<?php
if (PHP_SAPI!=='cli') { http_response_code(404); exit; }
require_once __DIR__.'/../api/db_connect.php';
require_once __DIR__.'/../api/crypto.php';
if (env_value('MEDELIFE_DB_NAME')!=='medelife_test' || env_value('MEDELIFE_DB_HOST')!=='127.0.0.1') throw new RuntimeException('Fixtures are only allowed in the isolated medelife_test database.');
if (!row("SHOW TABLES LIKE 'follows'")) {
    $sql = str_replace('utf8mb4_uca1400_ai_ci', 'utf8mb4_unicode_ci', file_get_contents(__DIR__.'/../u629648508_medelife_db.sql'));
    $conn->multi_query($sql);
    do { if($r=$conn->store_result())$r->free(); } while($conn->more_results()&&$conn->next_result());
}
ensure_policy_integrity_schema();
$accounts=[['patient_a','Sofia Rahman','patient',0],['patient_b','Daniel Lim','patient',0],['doctor_a','Aisha Farah','doctor',1],['doctor_pending','Unverified Doctor','doctor',0],['admin_a','Community Moderator','admin',1],['patient_private','Private Member','patient',0],['pharmacy_a','Test Pharmacy','pharmacy',1]];
foreach($accounts as [$uid,$name,$role,$verified]) {
    $hash = password_hash('Test-only-pass-2026!', PASSWORD_ARGON2ID);
    $pwdMac = policy_password_mac($uid, $hash);
    $verMac = policy_verified_mac($uid, $role, $verified);
    $blkMac = policy_blocked_doctors_mac($uid, []);
    db_query(
        "INSERT INTO users (uid,name,email,password,password_mac,role,is_verified,verified_mac,blocked_doctors_mac,account_status)
         VALUES (?,?,?,?,?,?,?,?,?,'active')
         ON DUPLICATE KEY UPDATE password=VALUES(password),password_mac=VALUES(password_mac),role=VALUES(role),is_verified=VALUES(is_verified),verified_mac=VALUES(verified_mac),blocked_doctors_mac=VALUES(blocked_doctors_mac),account_status='active'",
        [$uid,$name,$uid.'@example.test',$hash,$pwdMac,$role,$verified,$verMac,$blkMac]
    );
}
if (!row('SELECT id FROM posts LIMIT 1')) {
    $posts=[
      ['doctor_a','article','Small steps toward a better night’s sleep','A consistent bedtime can be a useful place to start. What helps you wind down after a busy day? Share a routine that works for you.','#Sleep #GeneralHealth'],
      ['patient_b','question','What helps you stay consistent with daily walks?','I’m trying to make a short walk part of my lunch break. Some days are easier than others. I’d love to hear how you built the habit.','#Fitness #Mindfulness'],
      ['patient_a','question','Making room for rest without feeling guilty','This week I’m trying to take a real break between work and everything else. How do you remind yourself that rest is part of looking after yourself?','#MentalHealth #Mindfulness'],
      ['doctor_a','article','Bringing better questions to your next appointment','Writing down your questions before an appointment can help you make the most of your time together. A short list of what has changed and what matters most to you is a good starting point.','#GeneralHealth'],
      ['patient_b','question','Your favourite simple weekday lunch?','I’m collecting easy lunch ideas that don’t need much preparation. What’s a regular on your menu?','#Nutrition'],
      ['patient_a','question','A small win worth sharing','I finally put my phone away earlier last night and picked up a book. A tiny change, but it felt good. What’s your small win this week?','#Sleep #MentalHealth'],
      ['doctor_a','article','Health conversations start listening','Every person brings a different experience. Listening closely and asking what support someone needs can make a conversation more helpful.','#MentalHealth #GeneralHealth'],
      ['patient_private','question','Private fixture','PRIVATE POST MUST NOT LEAK','#GeneralHealth']
    ];
    foreach($posts as $i=>[$uid,$type,$title,$content,$tags]){
      $u=row('SELECT name,role FROM users WHERE uid=?',[$uid]);
      db_query('INSERT INTO posts (author_id,author_name,author_role,type,title,content,tags,created_at) VALUES (?,?,?,?,?,?,?,DATE_SUB(NOW(),INTERVAL ? HOUR))',[$uid,$u['name'],$u['role'],$type,$title,$content,$tags,$i*3]);
    }
    db_query('INSERT INTO user_profiles (user_uid,bio,location,education,privacy_settings) VALUES (?,?,?,?,?)',['patient_a','Learning to take better care of myself, one small habit at a time. Here to listen, learn, and share the little wins.','Kuala Lumpur','',json_encode(['location'=>'public'])]);
    db_query('INSERT INTO user_profiles (user_uid,bio,privacy_settings) VALUES (?,?,?)',['patient_private','SECRET BIO',json_encode(['post_visibility'=>'no_one','bio'=>'private','comment_visibility'=>'no_one','lock_profile'=>true])]);
    db_query('INSERT INTO follows (follower_uid,followed_uid) VALUES (?,?)',['patient_a','doctor_a']);
    foreach([1,2,4] as $id) db_query('INSERT INTO likes (post_id,user_id) VALUES (?,?)',[$id,'patient_b']);
    db_query('INSERT INTO comments (post_id,user_id,author_name,author_role,content) VALUES (1,?,?,?,?)',['patient_b','Daniel Lim','patient','A few quiet minutes with a book helps me switch off. I’m still working on keeping the same bedtime!']);
    $reqDate = gmdate('Y-m-d H:i:s');
    $apptMac = policy_appointment_mac('patient_a', 'doctor_a', 'accepted', 1, $reqDate);
    db_query("INSERT INTO appointments (patient_id,doctor_id,patient_name,doctor_name,status,share_docs,request_date,appt_mac) VALUES ('patient_a','doctor_a','Sofia Rahman','Aisha Farah','accepted',1,?,?)", [$reqDate, $apptMac]);
}
echo "Disposable test fixtures ready.\n";
