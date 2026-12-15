<?php
if(PHP_SAPI!=='cli'){http_response_code(404);exit;}
define('MEDELIFE_AI_HELPERS_ONLY', true);
require __DIR__.'/../api/security.php';require __DIR__.'/../api/crypto.php';require __DIR__.'/../api/community_domain.php';require __DIR__.'/../api/pharmacy_guard.php';require __DIR__.'/../api/uploads.php';require __DIR__.'/../api/ai_summary.php';
$checks=0;
function check(bool $ok,string $label):void{global $checks;if(!$ok)throw new RuntimeException('FAILED: '.$label);$checks++;}
putenv('MEDELIFE_AES_KEY='.base64_encode(str_repeat('t',32)));
putenv('MEDELIFE_THROW_ON_FAIL=1');
foreach(['0','Private health information','Unicode: café 💚',str_repeat('x',40000)] as $text){$a=encrypt_phi($text);$b=encrypt_phi($text);check($a!==$b,'fresh nonce');check(str_starts_with($a,'v3:'),'v3 AEAD prefix emitted');check(decrypt_phi($a)===$text,'authenticated encryption round trip');}
$encrypted=encrypt_phi('tamper fixture');$bytes=base64_decode(substr($encrypted,3));$bytes[20]=chr(ord($bytes[20])^1);$rejected=false;try{decrypt_phi('v3:'.base64_encode($bytes));}catch(RuntimeException){$rejected=true;}check($rejected,'tampering fails closed');
// HKDF-SHA256 7-way key separation checks (including policy-row MAC and PIN pepper subkeys)
$subkeys=[phi_master_key(),phi_encryption_key(),qr_signing_key(),rx_code_hmac_key(),audit_chain_key(),vital_card_key(),policy_mac_key(),pin_pepper_key()];
check(count(array_unique($subkeys))===8 && strlen(phi_encryption_key())===32 && strlen(policy_mac_key())===32 && strlen(pin_pepper_key())===32,'HKDF derives 7 distinct 256-bit subkeys distinct from master key');
// Context-bound length-prefixed AAD cross-patient / cross-privacy / cross-type / issuer-role / same-patient cross-row / row_version rollback rejection
$ctxDocOnly=phi_report_context('content','pat_A','Report','doctors_only','doctor',101,1);
$cDocOnly=encrypt_phi('Confidential psychiatry note',$ctxDocOnly);
check(decrypt_phi($cDocOnly,$ctxDocOnly)==='Confidential psychiatry note','context-bound v3 ciphertext decrypts under matching context');
foreach([
    ['cross-patient swap',phi_report_context('content','pat_B','Report','doctors_only','doctor',101,1)],
    ['doctors_only to all downgrade',phi_report_context('content','pat_A','Report','all','doctor',101,1)],
    ['Report to Prescription swap',phi_report_context('content','pat_A','Prescription','all','doctor',101,1)],
    ['issuer role swap (patient->doctor)',phi_report_context('content','pat_A','Report','doctors_only','patient',101,1)],
    ['same-patient cross-row r_id swap',phi_report_context('content','pat_A','Report','doctors_only','doctor',102,1)],
    ['same-row ciphertext version rollback',phi_report_context('content','pat_A','Report','doctors_only','doctor',101,2)],
    ['column swap',phi_report_context('doctor_details','pat_A','Report','doctors_only','doctor',101,1)],
] as [$swapLabel,$wrongCtx]) {
    $swapRej=false;try{decrypt_phi($cDocOnly,$wrongCtx);}catch(RuntimeException){$swapRej=true;}
    check($swapRej,'v3 context-bound AAD rejects '.$swapLabel);
}
// Policy-row MAC (K_policy) & HKDF PIN-pepper checks (K_pin)
$verMac = policy_verified_mac('doc_A', 'doctor', 1);
check(!hash_equals($verMac, policy_verified_mac('doc_A', 'doctor', 0)), 'verified_mac separates verified=1 from verified=0');
$blkMac = policy_blocked_doctors_mac('pat_A', ['doc_2', 'doc_1']);
check(hash_equals($blkMac, policy_blocked_doctors_mac('pat_A', ['doc_1', 'doc_2'])) && !hash_equals($blkMac, policy_blocked_doctors_mac('pat_A', ['doc_1'])), 'blocked_doctors_mac canonicalizes order and detects row deletion');
$erMac = policy_emergency_grant_mac('pat_A', 'doc_A', 'cg_1', '2026-12-15 16:00:00');
check(!hash_equals($erMac, policy_emergency_grant_mac('pat_A', 'doc_A', 'cg_1', '2026-12-16 16:00:00')), 'emergency_grant_mac detects expiry extension');
$rxMac = policy_rx_share_mac('pat_A', 'pharm_1', 42, 'abc', 'dispensed', '2026-12-16 00:00:00');
check(!hash_equals($rxMac, policy_rx_share_mac('pat_A', 'pharm_1', 42, 'abc', 'active', '2026-12-16 00:00:00')), 'rx_share_mac detects reset from dispensed to active');
$auditH1 = compute_audit_entry_hmac(str_repeat('0', 64), 10, 'doc_A', 'pat_A', 'report_list', 42, '2026-12-15 10:00:00', 10, 'Mode4_ER', 'ALLOW_200');
check(!hash_equals($auditH1, compute_audit_entry_hmac(str_repeat('0', 64), 10, 'doc_A', 'pat_A', 'report_list', 42, '2026-12-15 10:00:00', 10, 'Mode2_Routine', 'ALLOW_200')), 'audit HMAC detects mode relabeling');
check(!hash_equals($auditH1, compute_audit_entry_hmac(str_repeat('0', 64), 10, 'doc_A', 'pat_A', 'report_list', 42, '2026-12-15 10:00:00', 10, 'Mode4_ER', 'DENY_403')), 'audit HMAC detects decision relabeling');
$pepA = pin_pepper_input('pat_A', '787898');
check(strlen($pepA) === 64 && !hash_equals($pepA, pin_pepper_input('pat_B', '787898')), 'HKDF PIN pepper binds PIN to patient UID without raw secret in DB');
// Child-process environment scrubbing check (MEDELIFE_AES_KEY must not leak to child parser env)
$childEnvOut = run_local_extractor_cmd(['/usr/bin/env']);
check($childEnvOut !== '' && !str_contains($childEnvOut, 'MEDELIFE_AES_KEY') && str_contains($childEnvOut, 'LC_ALL=C.UTF-8'), 'local extractor proc_open strips MEDELIFE_AES_KEY from child environment');
// Strict v3/v3b fail-closed default against legacy v2/CBC downgrade attacks
$ivLegacy=random_bytes(12);$tagLegacy='';
$cLegacy=openssl_encrypt('Legacy v2 secret','aes-256-gcm',phi_master_key(),OPENSSL_RAW_DATA,$ivLegacy,$tagLegacy,'MEDeLIFE:v2');
$v2Legacy='v2:'.base64_encode($ivLegacy.$tagLegacy.$cLegacy);
$v2Rej=false;try{decrypt_phi($v2Legacy,$ctxDocOnly);}catch(RuntimeException){$v2Rej=true;}
check($v2Rej,'strict v3 default rejects legacy v2 downgrade ciphertext');
putenv('MEDELIFE_ALLOW_LEGACY_DECRYPT=1');
check(decrypt_phi($v2Legacy,$ctxDocOnly)==='Legacy v2 secret','explicit migration flag enables legacy v2 decryption');
putenv('MEDELIFE_ALLOW_LEGACY_DECRYPT=');
// Raw binary v3b AEAD (+32B constant overhead, zero base64 bloat) and file-context + MIME binding
$rawBin=random_bytes(4096);$fCtx=phi_file_context('reports','pat_A','private/abc.pdf.enc','Report','all','doctor');
$encBin=encrypt_phi_bytes($rawBin,$fCtx);
check(str_starts_with($encBin,'v3b:')&&strlen($encBin)===strlen($rawBin)+32,'v3b binary AEAD adds exact 32-byte constant overhead');
check(decrypt_phi($encBin,$fCtx)===$rawBin,'v3b binary AEAD round trip succeeds');
$binSwapRej=false;try{decrypt_phi($encBin,phi_file_context('reports','pat_B','private/abc.pdf.enc','Report','all','doctor'));}catch(RuntimeException){$binSwapRej=true;}
check($binSwapRej,'v3b binary AEAD rejects cross-patient file substitution');
$mimeSwapRej=false;try{decrypt_phi($encBin,phi_file_context('reports','pat_A','private/abc.pdf.enc','Report','all','doctor','image/png'));}catch(RuntimeException){$mimeSwapRej=true;}
check($mimeSwapRej,'v3b binary AEAD rejects MIME-type tampering');
// Layer 1 Vital-Card opaque AEAD token & doctor-bound emergency lookup token checks
$vcTok=vital_card_token('pat_unconscious_1', 2);
check(!str_contains($vcTok,'pat_unconscious_1'),'vital card token hides internal patient UID');
$vcParsed=verify_vital_card_token($vcTok, 2);
check($vcParsed!==null && $vcParsed['uid']==='pat_unconscious_1' && $vcParsed['epoch']===2,'vital card token verifies UID and epoch');
check(verify_vital_card_token($vcTok, 3)===null,'revoked epoch vital card token is rejected');
check(verify_vital_card_token($vcTok.'x', 2)===null,'tampered vital card token is rejected');
$erTok=emergency_lookup_token('pat_unconscious_1', 'doc_er_1', 900, 1700000000);
check(verify_emergency_lookup_token($erTok, 'doc_er_1', 1700000100)==='pat_unconscious_1','doctor-bound emergency lookup token resolves patient UID');
check(verify_emergency_lookup_token($erTok, 'doc_other', 1700000100)===null,'emergency lookup token rejects wrong doctor');
check(verify_emergency_lookup_token($erTok, 'doc_er_1', 1700001000)===null,'expired emergency lookup token is rejected');
// Exact 6-digit Privacy PIN enforcement (4-digit weak PINs rejected)
$pin4Rej=false;try{validate_docs_pin('1234');}catch(RuntimeException){$pin4Rej=true;}
check($pin4Rej && validate_docs_pin('787898')==='787898','Privacy PIN rejects 4-digit weak PIN and accepts exact 6-digit PIN');
// Local degraded-mode fallback includes mandatory clinician safety warning
$fbOut=build_local_overview([], 'clinical_brief', '', [], true);
check(($fbOut['degraded_mode']??false)===true && str_contains((string)($fbOut['degraded_mode_warning']??''),'DEGRADED LOCAL MODE'),'local fallback emits explicit degraded-mode clinical warning');
check(topic_tags('#Sleep #sleep #SleepApnea')===['sleep','sleepapnea'],'exact deduplicated tags');
check(normalized_topics(['#Sleep',' sleep ','','Nutrition'])===['sleep','nutrition'],'canonical preferences');
$now=strtotime('2026-09-13 00:00:00');$base=['created_at'=>'2026-09-12 23:00:00','likes_count'=>0,'comments_count'=>0,'tags'=>'#Sleep','followed_by_user'=>false];$prefs=['followed_topics'=>['sleep'],'blocked_topics'=>[],'learn_activity'=>false];
$other=$base;$other['tags']='#SleepApnea';check(feed_score($base,$prefs,[],$now,'foryou')>feed_score($other,$prefs,[],$now,'foryou'),'exact followed topic ranks higher');
$older=$base;$older['created_at']='2026-08-13 00:00:00';check(feed_score($base,$prefs,[],$now,'foryou')>feed_score($older,$prefs,[],$now,'foryou'),'freshness decay');
check(feed_score($base,$prefs,['sleep'=>200],$now,'foryou')===feed_score($base,$prefs,[],$now,'foryou'),'activity is opt-in');
$prefs['learn_activity']=true;check(feed_score($base,$prefs,['sleep'=>10000],$now,'foryou')===feed_score($base,$prefs,['sleep'=>20],$now,'foryou'),'learned signal capped');
$future=$base;$future['created_at']='2030-01-01 00:00:00';check(is_finite(feed_score($future,$prefs,[],$now,'trending')),'future timestamps remain finite');
$ranked=diverse_feed([['author_id'=>'a','id'=>1],['author_id'=>'a','id'=>2],['author_id'=>'a','id'=>3],['author_id'=>'b','id'=>4]]);check(array_column($ranked,'id')===[1,2,4,3],'author diversity');
$answered=$base;$answered['doctor_answers_count']=1;check(feed_score($answered,$prefs,[],$now,'foryou')>feed_score($base,$prefs,[],$now,'foryou'),'verified doctor answer boosts question score');
$unanswered=$base;$unanswered['type']='question';$unanswered['doctor_answers_count']=0;$doctorViewer=['role'=>'doctor','is_verified'=>1];
check(feed_score($unanswered,$prefs,[],$now,'foryou',$doctorViewer)>feed_score($unanswered,$prefs,[],$now,'foryou',['role'=>'patient','is_verified'=>0]),'verified doctor receives unanswered question routing boost');
check(str_contains(feed_reason($unanswered,$prefs,[],$doctorViewer),'Unanswered question'),'doctor feed reason identifies unanswered question');
$seen=$base;$seen['seen_today']=true;check(feed_score($base,$prefs,[],$now,'foryou')>feed_score($seen,$prefs,[],$now,'foryou'),'already seen posts are demoted');
$rising=$base;$rising['recent_likes_24h']=10;check(feed_score($rising,$prefs,[],$now,'trending')>feed_score($base,$prefs,[],$now,'trending'),'24h velocity boosts trending score');
$comments=[
    ['id'=>1,'parent_id'=>null,'type'=>'comment','author_verified'=>0,'likes_count'=>1,'created_at'=>'2026-09-12 10:00:00'],
    ['id'=>2,'parent_id'=>null,'type'=>'comment','author_verified'=>0,'likes_count'=>5,'created_at'=>'2026-09-12 11:00:00'],
    ['id'=>3,'parent_id'=>null,'type'=>'answer','author_verified'=>1,'likes_count'=>0,'created_at'=>'2026-09-12 12:00:00'],
    ['id'=>4,'parent_id'=>1,'type'=>'comment','author_verified'=>0,'likes_count'=>9,'created_at'=>'2026-09-12 12:30:00'],
];
check(array_column(rank_comments($comments),'id')===[3,2,1,4],'comments rank doctor answers first, then most liked, keeping child replies threaded');
check(!audience_allows('private',false,true),'following does not bypass private');check(audience_allows('followers',false,true),'followers audience');check(!audience_allows('followers',false,false),'nonfollowers denied');check(audience_allows('private',true,false),'owner can see own data');
$famToken=family_qr_token('pat_123', 2, 3600, 1700000000);
check(verify_family_qr_token($famToken, 2, 1700001000)==='pat_123','family QR token round trip verifies UID within TTL and epoch');
check(verify_family_qr_token($famToken, 2, 1700004000)===null,'expired family QR token is rejected');
check(verify_family_qr_token($famToken, 3, 1700001000)===null,'revoked epoch family QR token is rejected');
check(verify_family_qr_token($famToken.'x', 2, 1700001000)===null,'tampered family QR token fails verification');
check(verify_doctor_qr_token($famToken, 2, 1700001000)===null,'family QR token is rejected by doctor QR verifier (domain separation)');
$docToken=doctor_qr_token('doc_456', 0, 3600, 1700000000);
check(verify_family_qr_token($docToken, 0, 1700001000)===null,'doctor QR token is rejected by family QR verifier (domain separation)');
check(normalize_established_year('')===null,'blank established year normalizes to null');
check(normalize_established_year('1998')===1998,'valid established year parses as int');
check(normalize_established_year('1700')===false&&normalize_established_year('abcd')===false,'out-of-range or non-numeric established year is rejected');
check(normalize_safe_web_url('medicare-rx.com')==='https://medicare-rx.com','bare domain defaults to https');
check(normalize_safe_web_url('http://rx.example/path')==='http://rx.example/path','valid http URL is preserved');
check(normalize_safe_web_url('javascript:alert(1)')===null&&normalize_safe_web_url('https://bad host.com')===null,'unsafe schemes and malformed URLs are rejected');
$soc=normalize_pharmacy_social_links(['facebook'=>'fb.com/med','whatsapp'=>'+60 12-345 6789','instagram'=>'https://instagram.com/med']);
check(is_array($soc)&&($soc['facebook']??'')==='https://fb.com/med'&&($soc['whatsapp']??'')==='https://wa.me/60123456789','pharmacy social links normalize WhatsApp and web URLs');
check(normalize_pharmacy_social_links(['x'=>'javascript:evil()'])===null,'invalid pharmacy social link scheme is rejected');
$rxCode=generate_rx_share_code();
check(strlen($rxCode)===14&&str_starts_with($rxCode,'RX'),'generated Rx share code has RX prefix and 14 chars (60-bit entropy)');
check(normalize_rx_share_code(' rx-7k 9m2q ')==='RX7K9M2Q','Rx share code normalization strips separators and uppercases');
$rxHashA=hash_rx_share_code($rxCode);$rxHashB=hash_rx_share_code($rxCode);
check(strlen($rxHashA)===64&&hash_equals($rxHashA,$rxHashB)&&$rxHashA!==$rxCode,'Rx share code hash is deterministic 64-hex HMAC');
check(normalize_geo_coordinate('',-90.0,90.0)===null,'blank geo coordinate normalizes to null');
check(normalize_geo_coordinate('3.1125841',-90.0,90.0)===3.1125841,'valid latitude parses accurately');
check(normalize_geo_coordinate('95.5',-90.0,90.0)===false&&normalize_geo_coordinate('abc',-180.0,180.0)===false,'invalid or out-of-range coordinates rejected');
check(haversine_distance_km(3.1125,101.6650,3.1125,101.6650)===0.0,'identical coordinates have zero haversine distance');
$klDist=haversine_distance_km(3.1125,101.6650,3.1579,101.7116);
check($klDist>5.5&&$klDist<8.5,'Bangsar South to KLCC haversine distance is realistic (~7.2km)');
check(location_match_score('Bangsar South',['CarePlus Pharmacy','Bangsar South, Kuala Lumpur'])>location_match_score('Bangsar South',['Subang Clinic','Subang Jaya'])&&location_match_score('Penang',['CarePlus Pharmacy','Bangsar South, Kuala Lumpur'])===0,'location_match_score ranks matching areas and zeroes non-matches');
$extUploadsDir=sys_get_temp_dir().'/medelife-unit-uploads-'.bin2hex(random_bytes(4));
putenv('MEDELIFE_UPLOADS_DIR='.$extUploadsDir);
$targetAvatar=upload_target_path('uploads/avatars/unit_test_avatar.png');
file_put_contents($targetAvatar,'unit-avatar-bytes');
check(str_starts_with(strtolower(str_replace('\\','/',$targetAvatar)),strtolower(str_replace('\\','/',$extUploadsDir))),'upload_target_path writes inside external MEDELIFE_UPLOADS_DIR');
check(find_upload_file('uploads/avatars/unit_test_avatar.png')===realpath($targetAvatar),'find_upload_file locates uploaded file in external MEDELIFE_UPLOADS_DIR');
check(find_upload_file('uploads/community/seed_womens.png')!==null,'find_upload_file falls back to web-root uploads for seed assets');
check(find_upload_file('uploads/avatars/../secret.txt')===null,'find_upload_file rejects traversal paths');
delete_stored_file('uploads/avatars/unit_test_avatar.png');
check(!is_file($targetAvatar),'delete_stored_file removes file from external MEDELIFE_UPLOADS_DIR');
@rmdir($extUploadsDir.'/avatars');@rmdir($extUploadsDir);
putenv('MEDELIFE_UPLOADS_DIR=');
check(community_action_limit(['role'=>'patient','is_verified'=>0],'post')===5&&community_action_limit(['role'=>'patient','is_verified'=>0],'comment')===30,'unverified patient limits are 5 posts and 30 comments per 24h');
check(community_action_limit(['role'=>'pharmacy','is_verified'=>0],'post')===5&&community_action_limit(['role'=>'pharmacy','is_verified'=>0],'comment')===30,'unverified pharmacy limits are 5 posts and 30 comments per 24h');
check(community_action_limit(['role'=>'doctor','is_verified'=>0],'post')===10&&community_action_limit(['role'=>'doctor','is_verified'=>0],'comment')===60,'unverified doctor limits are 10 posts and 60 comments per 24h');
check(community_action_limit(['role'=>'patient','is_verified'=>1],'post')===25&&community_action_limit(['role'=>'patient','is_verified'=>1],'comment')===150,'verified patient gets 5x limits (25 posts, 150 comments)');
check(community_action_limit(['role'=>'pharmacy','is_verified'=>1],'post')===25&&community_action_limit(['role'=>'pharmacy','is_verified'=>1],'comment')===150,'verified pharmacy gets 5x limits (25 posts, 150 comments)');
check(community_action_limit(['role'=>'doctor','is_verified'=>1],'post')===50&&community_action_limit(['role'=>'doctor','is_verified'=>1],'comment')===300,'verified doctor gets 5x limits (50 posts, 300 comments)');
$w1=sliding_window_state(null,5,1000,86400);
check($w1['allowed']&&$w1['window_id']===1000&&$w1['hits']===1,'first action starts 24h window from action timestamp');
$w2=sliding_window_state(['window_id'=>1000,'hits'=>5],5,1000+3600,86400);
check(!$w2['allowed']&&$w2['retry_after']===82800,'limit reached within 24h window rejects with remaining retry_after');
$w3=sliding_window_state(['window_id'=>1000,'hits'=>5],5,1000+86400,86400);
check($w3['allowed']&&$w3['window_id']===87400&&$w3['hits']===1,'24h window resets after 86400s from first action');
$docBadges=compute_community_badges('doctor',0,12,520);
check(count($docBadges)===2&&$docBadges[0]['name']==='Health Chronicler'&&$docBadges[0]['threshold']===10&&$docBadges[1]['name']==='Senior Consultant'&&$docBadges[1]['threshold']===500,'doctor gets only highest earned article and reply badges');
$patBadges=compute_community_badges('patient',55,0,49);
check(count($patBadges)===1&&$patBadges[0]['name']==='Health Explorer'&&$patBadges[0]['threshold']===50,'patient gets highest earned question badge and none below reply threshold');
$patMax=compute_community_badges('patient',500,0,5000);
check(count($patMax)===2&&$patMax[0]['name']==='Vanguard of Awareness'&&$patMax[1]['name']==='Legend of Support','patient top milestone badges resolve cleanly');
$ownerDefault=compute_community_badges('patient',3,0,27,true);
check(count($ownerDefault)===2&&$ownerDefault[0]['is_default']===true&&$ownerDefault[0]['next_target']===10&&$ownerDefault[1]['is_default']===true&&$ownerDefault[1]['count']===27&&$ownerDefault[1]['next_target']===50,'owner sees default starter badges with exact target progress');
$visitorDefault=compute_community_badges('patient',3,0,27,false);
check(count($visitorDefault)===0,'other users do not see default starter badges');

// Multilingual & 1024-word content limit unit tests
$multiTags = topic_tags('#Sleep #স্বাস্থ্য #Kesihatan #健康 #صحة #Salud');
check($multiTags === ['sleep', 'স্বাস্থ্য', 'kesihatan', '健康', 'صحة', 'salud'], 'multilingual topic tags preserve combining marks and scripts');

$normMulti = normalized_topics(['#স্বাস্থ্য', ' Kesihatan ', '#健康']);
check($normMulti === ['স্বাস্থ্য', 'kesihatan', '健康'], 'normalized topics handles multibyte UTF-8 scripts');

$eng1024 = implode(' ', array_fill(0, 1024, 'wellness'));
check(count_multilingual_words($eng1024) === 1024, 'exact 1024 English words counted');
check(content_input($eng1024, 1024) === $eng1024, '1024-word English content passes validation');

$eng1025 = $eng1024 . ' extra';
$rejected1025 = false;
try { content_input($eng1025, 1024); } catch (Throwable) { $rejected1025 = true; }
check($rejected1025, '1025-word English content is rejected');

$ben1024 = implode(' ', array_fill(0, 1024, 'স্বাস্থ্য'));
check(count_multilingual_words($ben1024) === 1024, '1024 Bengali words counted');
check(content_input($ben1024, 1024) === $ben1024, '1024-word Bengali content passes byte-equivalent validation');

$cjkContent = str_repeat('健康生活每一天。', 100); // 800 characters ≈ 500 equivalent words
check(count_multilingual_words($cjkContent) <= 1024, 'CJK content counted with morpheme equivalent words');
check(content_input($cjkContent, 1024) === $cjkContent, 'CJK content passes validation');

$multibyteTitle = 'মিরপুর, ঢাকা (Mirpur, Dhaka)'; // 28 chars, 50 bytes
check(text_input($multibyteTitle, 30) === $multibyteTitle, 'text_input allows multibyte text within character limit');

$rejectedMultibyte = false;
try { text_input($multibyteTitle, 20); } catch (Throwable) { $rejectedMultibyte = true; }
check($rejectedMultibyte, 'text_input rejects multibyte text exceeding character limit');

// Algorithm v2 unit checks
$reportedPost = $base;
$reportedPost['pending_reports_count'] = 2;
check(feed_score($reportedPost, $prefs, [], $now, 'foryou') < feed_score($base, $prefs, [], $now, 'foryou') * 0.3, 'pending reports trigger safety penalty');

$prefsLearn = $prefs;
$prefsLearn['learn_activity'] = true;
$negLearned = ['sleep' => -10.0];
$posLearned = ['sleep' => 10.0];
check(feed_score($base, $prefsLearn, $negLearned, $now, 'foryou') < feed_score($base, $prefsLearn, [], $now, 'foryou'), 'negative learning downweights disliked topics');
check(feed_score($base, $prefsLearn, $posLearned, $now, 'foryou') > feed_score($base, $prefsLearn, [], $now, 'foryou'), 'positive learning upweights interested topics');

$docArticle = $base;
$docArticle['type'] = 'article';
$docArticle['author_role'] = 'doctor';
$docArticle['author_verified'] = 1;
$docArticle['created_at'] = date('Y-m-d H:i:s', $now - 36 * 3600); // 36h old
$normalPost = $base;
$normalPost['created_at'] = date('Y-m-d H:i:s', $now - 36 * 3600);
check(feed_score($docArticle, $prefs, [], $now, 'foryou') > feed_score($normalPost, $prefs, [], $now, 'foryou'), 'doctor articles have 72h evergreen half-life');

// Jurisdiction-aware PII redaction & clinical-value preservation unit checks
$piiSample = "Patient Name: Ahmad Faiz bin Hassan\nMyKad: 940512-14-5281\nUnformatted IC 940512145281 and SG S8912345A and Passport A54829103 and MRN-2026-4412\nPhone: +60 12-345 6789; Alt 019-8765432; Email: ahmad.faiz@example.my\nVisit Date: 2026-04-12 (Follow-up 12-05-2026)\nBP: 142/88 mmHg; HbA1c: 8.2%; Platelets: 245000 /uL; PID negative; Tab. Metformin 500mg BD";
$scrubbed = strip_pii_for_ai($piiSample, ['Ahmad', 'Faiz', 'Hassan']);
check(!str_contains($scrubbed, 'Ahmad') && !str_contains($scrubbed, 'Hassan'), 'patient name and tokens are redacted');
check(!str_contains($scrubbed, '940512-14-5281') && !str_contains($scrubbed, '940512145281'), 'formatted and unformatted Malaysian MyKad/NRIC are redacted');
check(!str_contains($scrubbed, 'S8912345A') && !str_contains($scrubbed, 'A54829103') && !str_contains($scrubbed, 'MRN-2026-4412'), 'SG NRIC, Malaysian passport, and prefixed MRN are redacted');
check(!str_contains($scrubbed, '012-345') && !str_contains($scrubbed, '019-8765432') && !str_contains($scrubbed, 'ahmad.faiz@example.my'), 'Malaysian phones and email are redacted');
check(str_contains($scrubbed, '2026-04-12') && str_contains($scrubbed, '12-05-2026'), 'clinical visit dates are preserved for longitudinal trends');
check(str_contains($scrubbed, '142/88') && str_contains($scrubbed, '8.2%') && str_contains($scrubbed, '245000') && str_contains($scrubbed, 'PID negative') && str_contains($scrubbed, 'Metformin 500mg BD'), 'clinical values (BP, HbA1c, platelets, PID negative, dosage) are preserved without over-scrubbing');
// Rev-1 edge cases: clinical <10 inequality, parenthesized date, and 2-char Asian surname
$edgeSample = "Ng Poh Yee review on Month 2 (2026-08-25): Troponin I <10 ng/L; Aspirin 100mg OD; Atorvastatin 40mg ON. BP 147/77 mmHg.";
$edgeScrub = strip_pii_for_ai($edgeSample, ['Ng Poh Yee', 'Ng', 'Poh', 'Yee']);
check(!str_contains($edgeScrub, 'Ng') && !str_contains($edgeScrub, 'Poh'), '2-char Asian surname Ng and profile tokens are redacted');
check(str_contains($edgeScrub, 'Troponin I <10 ng/L') && str_contains($edgeScrub, 'Aspirin 100mg OD') && str_contains($edgeScrub, 'Atorvastatin 40mg ON'), 'clinical <10 inequality does not truncate trailing medications');
check(str_contains($edgeScrub, '2026-08-25') && str_contains($edgeScrub, '147/77'), 'parenthesized clinical date and 147/77 BP ratio are preserved');
// Rev-1 on-server OCR + pre-LLM PII scrubbing check (when Tesseract + GD available)
if (function_exists('imagecreatetruecolor') && is_executable('/usr/bin/tesseract')) {
    $im = imagecreatetruecolor(900, 260);
    $white = imagecolorallocate($im, 255, 255, 255);
    $black = imagecolorallocate($im, 0, 0, 0);
    imagefilledrectangle($im, 0, 0, 900, 260, $white);
    $ttf = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf';
    if (function_exists('imagettftext') && is_file($ttf)) {
        imagettftext($im, 22, 0, 24, 50, $black, $ttf, 'Patient Name: Siti Aminah');
        imagettftext($im, 22, 0, 24, 100, $black, $ttf, 'MyKad: 880314-10-5512');
        imagettftext($im, 22, 0, 24, 150, $black, $ttf, 'HbA1c: 8.9% High');
        imagettftext($im, 22, 0, 24, 200, $black, $ttf, 'BP: 154/92 mmHg');
    } else {
        imagestring($im, 5, 20, 20, 'Patient Name: Siti Aminah', $black);
        imagestring($im, 5, 20, 60, 'MyKad: 880314-10-5512', $black);
        imagestring($im, 5, 20, 100, 'HbA1c: 8.9% High', $black);
        imagestring($im, 5, 20, 140, 'BP: 154/92 mmHg', $black);
    }
    ob_start(); imagepng($im); $pngBytes = (string)ob_get_clean(); imagedestroy($im);
    $ocrExtract = extract_attachment_locally_redacted(
        ['id'=>999,'report_type'=>'Report','doc_category'=>'Lab Panel','timestamp'=>'2026-09-10','uploaded_by'=>'doctor','is_manual'=>0],
        ['mime'=>'image/png','bytes'=>$pngBytes],
        ['Siti Aminah','Siti','Aminah','880314-10-5512']
    );
    $ocrJoined = json_encode($ocrExtract, JSON_UNESCAPED_SLASHES);
    check($ocrExtract['binary_parsed']===true && $ocrExtract['extraction_method']==='local-tesseract-ocr','local Tesseract OCR parses clinical PNG on-server');
    check(!str_contains($ocrJoined,'Siti') && !str_contains($ocrJoined,'880314-10-5512'),'local OCR + strip_pii_for_ai strips burned-in image PII before LLM');
    check(str_contains($ocrJoined,'8.9%') && str_contains($ocrJoined,'154/92'),'local OCR retains clinical values (HbA1c 8.9%, BP 154/92)');
}

echo "$checks unit checks passed.\n";
