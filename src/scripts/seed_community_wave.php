<?php
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit("CLI only.\n");
}

require_once __DIR__ . '/../api/db_connect.php';

$options = getopt('', ['dry-run', 'export-sql::', 'skip-db', 'force']);
$dryRun = array_key_exists('dry-run', $options);
$skipDb = array_key_exists('skip-db', $options);
$forceRun = array_key_exists('force', $options);
$exportSqlPath = isset($options['export-sql']) && is_string($options['export-sql']) && $options['export-sql'] !== ''
    ? $options['export-sql']
    : null;

/**
 * 45 clinical categories x 5 distinct questions = 225 unique patient questions.
 */
function build_question_bank(): array
{
    $domains = [
        [
            'specialty' => 'Cardiology',
            'tags' => '#Cardiology #HeartHealth',
            'items' => [
                ['Home blood pressure readings higher in the morning than evening — is that normal?', 'My home cuff consistently reads around 136/86 mmHg within 30 minutes of waking up, then settles around 122/78 mmHg after dinner. Should I track a weekly log before asking my clinician about adjusting timing?'],
                ['Occasional skipped heartbeat sensation when lying on my left side at night', 'For the past two weeks I feel an extra thump in my chest when resting quietly on my left side. No chest pain, dizziness, or breathlessness, and it stops when I turn onto my back.'],
                ['Can walking 30 minutes daily still help if my LDL cholesterol is borderline high?', 'Recent lipid panel showed LDL 3.5 mmol/L and HDL 1.3 mmol/L. I adjusted fried food intake and started brisk evening walks. How long before a repeat lipid check shows meaningful change?'],
                ['Mild ankle puffiness by late afternoon after starting amlodipine 5mg', 'Blood pressure has improved smoothly over the last three weeks on amlodipine, though both ankles leave slight sock marks before bedtime without pain or redness.'],
                ['Heart rate jumps from 68 to 105 bpm after a heavy spicy lunch — should I worry?', 'My smartwatch alerts mildly elevated resting beats for about an hour after large meals or strong teh tarik, then returns below 75 bpm once settled.'],
            ],
        ],
        [
            'specialty' => 'Endocrinology',
            'tags' => '#Endocrinology #Diabetes',
            'items' => [
                ['Fasting blood glucose hovering between 5.9 and 6.3 mmol/L despite cutting sugary drinks', 'I stopped sweetened tea and juices two months ago, yet morning fasting finger-pricks remain borderline while 2-hour post-meal values stay under 7.2 mmol/L. Could sleep or late dinners play a role?'],
                ['Best way to adjust meal portions during workdays to prevent mid-afternoon glucose dips', 'Around 4 pm at the office I often feel shaky and irritable before dinner. Looking for balanced snack ideas that keep blood sugar steady without spiking later.'],
                ['Subclinical hypothyroidism with TSH 5.6 mIU/L and normal Free T4 — retest or start treatment?', 'Routine annual screening flagged slightly elevated TSH with normal Free T4. Aside from mild morning sluggishness, I have no swelling or weight shifts.'],
                ['Should metformin extended-release be taken right after dinner to reduce stomach rumbling?', 'Taking standard metformin before meals caused loose stools twice. My clinic mentioned extended-release options; does evening meal timing make a noticeable difference?'],
                ['Does low Vitamin D around 38 nmol/L affect bone aches and insulin sensitivity?', 'Blood work showed mild Vitamin D insufficiency alongside HbA1c 6.0%. Curious how much morning sunlight versus daily supplementation helps adults safely.'],
            ],
        ],
        [
            'specialty' => 'Gastroenterology',
            'tags' => '#Gastroenterology #Nutrition',
            'items' => [
                ['Burning upper stomach discomfort two hours after spicy dinner or coffee on an empty stomach', 'Symptoms ease slightly after drinking warm water or eating crackers, though sour burps return if I lie down early. Helpful lifestyle steps before considering acid suppression?'],
                ['Alternating constipation and soft stools during stressful office deadline weeks', 'Whenever work deadlines pile up, my bowel pattern shifts for four or five days without weight loss, fever, or blood in stool. Could gut motility stress be contributing?'],
                ['Bloating and mild cramps every time I drink regular dairy milk with breakfast', 'Switching to soy or oat milk kept mornings comfortable this week. How can someone distinguish mild lactose intolerance from general irritable bowel sensitivity?'],
                ['Mild fatty liver noted on ultrasound with normal ALT and AST — what reversal targets work best?', 'Health screening ultrasound reported Grade 1 hepatic steatosis while liver enzymes remained inside reference limits. Seeking realistic waist and cardio goals over six months.'],
                ['Safe probiotic foods versus capsules after completing a 7-day antibiotic course', 'Completed amoxicillin for a dental infection yesterday and my stomach still feels unsettled. Wondering if yogurt, kefir, or fermented foods are enough for recovery.'],
            ],
        ],
        [
            'specialty' => 'Dermatology',
            'tags' => '#Dermatology #GeneralHealth',
            'items' => [
                ['Dry itchy eczema patches flaring around elbows during hot humid afternoons', 'Sweat seems to sting mild dry patches near my inner elbows. Looking for fragrance-free barrier moisturiser timing tips after showering.'],
                ['Sunscreen reapplication routine for sensitive acne-prone skin when commuting outdoors', 'Heavy mineral creams clog pores on my jawline while gel sunscreens wash off quickly with sweat. What non-comedogenic routine protects without breakouts?'],
                ['Tiny skin-colored bumps on outer upper arms that never turn red or painful', 'They have been around since university and feel slightly rough after air-conditioned office days. Does gentle urea or salicylic lotion smooth them safely?'],
                ['Noticeable hair shedding on my pillow three months after recovering from high fever', 'Had viral fever back in August and recently noticed extra hair strands while washing hair, though scalp looks normal without patchy bald spots.'],
                ['Dark healed marks lingering months after mild mosquito bites on ankles', 'Bite swelling clears within days, yet flat brown spots persist for months. Safe ways to prevent post-inflammatory marks from darkening further?'],
            ],
        ],
        [
            'specialty' => 'Pediatrics',
            'tags' => '#Pediatrics #Nutrition',
            'items' => [
                ['Helping a 5-year-old picky eater accept vegetables without mealtime battles', 'Our son eats rice, egg, and fruit happily but pushes away every green vegetable. Practical ways parents introduce variety calmly over time?'],
                ['Managing a toddler mild fever of 38.2 C when they are still playful and drinking fluids', 'First viral cold from preschool this term. Want to be clear on comfortable dressing, hydration cues, and when paracetamol timing is actually needed.'],
                ['Should children wear cotton pajamas with light blankets in air-conditioned bedrooms at 25 C?', 'Our daughter kicks off thick duvets at night and wakes up chilly. Trying to balance comfortable bedroom airflow without worsening morning nasal stuffiness.'],
                ['Age-appropriate screen time boundaries on weekends for an active 7-year-old', 'Notice longer tablet sessions leave him restless around bedtime. Looking for practical family wind-down schedules that replace screens smoothly.'],
                ['Checking routine childhood immunization catch-up after relocating cities earlier this year', 'We misplaced one clinic stamp card during our move and only have the digital summary. How do pediatric clinics verify missed booster timing cleanly?'],
            ],
        ],
        [
            'specialty' => 'Obstetrics & Gynecology (OB-GYN)',
            'tags' => '#WomensHealth #PreventiveCare',
            'items' => [
                ['Menstrual cycle shifting between 26 and 33 days during high-stress work months', 'Usually fairly regular around 28 days, though intense travel and late nights pushed this month back by five days without pain or heavy clots.'],
                ['Cramping on day one and two of period easing slightly with warm compress and gentle stretching', 'Prefer minimizing painkiller use if possible; wondering what magnesium-rich foods or light movement help pelvic discomfort safely.'],
                ['When is routine cervical screening recommended after turning 30 with normal prior checks?', 'Had a normal Pap test three years ago and want to schedule preventive follow-up properly, including whether HPV co-testing is advised.'],
                ['Iron-rich breakfast pairings for mild ferritin 18 ug/L without worsening constipation', 'Low iron stores explain afternoon tiredness lately. Trying to pair plant iron or gentle supplements with Vitamin C away from morning tea.'],
                ['Lower back ache and pelvic fatigue late in the second trimester during desk work', 'Sitting through long meetings leaves my lower spine stiff by 5 pm. Safe lumbar cushions and gentle prenatal stretches to ask my OB about?'],
            ],
        ],
        [
            'specialty' => 'Neurology',
            'tags' => '#Neurology #Sleep',
            'items' => [
                ['Tight band-like tension headache behind eyes after six hours of spreadsheet work', 'Pain improves noticeably within 20 minutes of stepping outside and doing neck rolls, with no nausea or visual aura. Practical ergonomics to cut weekly episodes?'],
                ['Pins and needles in ring and pinky finger waking me up when elbow stays bent overnight', 'Sensation clears completely two minutes after straightening my arm. Could ulnar nerve compression at the elbow explain this pattern?'],
                ['Trigger diary showing skipped lunches and bright glare reliably precede mild migraine aura', 'Seeing brief shimmering zigzags for 15 minutes before dull throbbing starts. What early non-drug calm-down steps help shorten recovery?'],
                ['Waking up unrefreshed with morning jaw soreness and dull temple ache', 'Partner says I clench teeth silently during stressful weeks. Worth checking night mouthguard evaluation or sleep hygiene habits?'],
                ['Brief lightheadedness for 3 seconds when standing too quickly from low floor seating', 'Blood pressure and hemoglobin checked normal last month, happens mainly on hot mornings before finishing a full glass of water.'],
            ],
        ],
        [
            'specialty' => 'Pulmonology (Respiratory Medicine)',
            'tags' => '#PreventiveCare #GeneralHealth',
            'items' => [
                ['Dry lingering tickle cough for 18 days after an otherwise mild viral cold', 'Fever and sore throat cleared in four days, yet speaking continuously triggers a dry cough at night. Typical post-viral airway sensitivity timeline?'],
                ['Early morning sneezing and clear nasal drip triggered by bedroom dust or ceiling fan', 'Symptoms fade quickly after warm shower and stepping outdoors. Best HEPA or dust-mite bedding washes that reduce morning sinus congestion?'],
                ['Breathing feels slightly tighter jogging outdoors during hazy afternoon air quality', 'Peak flow stays normal indoors on a treadmill, only mildly wheezy outdoors when AQI crosses 110. Safe outdoor workout thresholds to follow?'],
                ['Snoring louder when sleeping flat on my back compared to side-sleeping with body pillow', 'Wife noticed snoring drops dramatically whenever I stay on my side. At what point should someone schedule a formal sleep apnea assessment?'],
                ['Does annual influenza vaccination still help prevent winter respiratory flare-ups in tropical climates?', 'With rain-season flu spikes every few months, wondering what time of year gives best protection for adults commuting on crowded trains.'],
            ],
        ],
        [
            'specialty' => 'Orthopedic Surgery',
            'tags' => '#Fitness #GeneralHealth',
            'items' => [
                ['Dull kneecap ache walking downstairs after restarting weekend 5km jogs', 'No swelling or locking, only brief soreness around the kneecap descending stairs the day after running. Best glute and quad strengthening drills?'],
                ['Sharp upper shoulder pinch reaching backward to grab items from the car back seat', 'Everyday forward lifting is painless, only internal rotation overhead catches slightly. Signs distinguishing rotator cuff strain from frozen shoulder?'],
                ['Lower back stiffness lasting 20 minutes each morning before loosening up with walking', 'Mattress is seven years old and sitting in traffic adds stiffness. Should I focus on core bracing exercises or check lumbar disc posture first?'],
                ['Plantar heel soreness during the first five barefoot steps out of bed each morning', 'Clears once warmed up after breakfast, returns after standing long hours on tile floors. Helpful calf stretch and indoor slipper support tips?'],
                ['Preventing mild ankle instability when hiking uneven wet forest trails', 'Rolled my outer ankle twice gently over two years with minor bruising. Simple single-leg balance drills before returning to trail walks?'],
            ],
        ],
        [
            'specialty' => 'Internal Medicine',
            'tags' => '#GeneralHealth #PreventiveCare',
            'items' => [
                ['Borderline uric acid 440 umol/L without any toe joint pain — diet adjustment enough?', 'Routine blood panel flagged mild elevation while kidney function remained normal. Which purine and fructose swaps matter most besides shellfish?'],
                ['Managing chronic afternoon dehydration headaches in air-conditioned office buildings', 'I barely feel thirsty indoors until 3 pm fatigue hits and urine looks darker yellow. Practical electrolyte vs plain water pacing tips?'],
                ['How often should adults in their 30s repeat baseline kidney, liver, and lipid panels?', 'No chronic conditions and blood pressure runs 116/74. Trying to avoid unnecessary over-testing while keeping preventive checks up to date.'],
                ['Swollen tender lymph node under jawline fading slowly five days after mild mouth ulcer', 'Started pea-sized and tender when eating sour fruit; ulcer healed yesterday and lump is shrinking cleanly. Normal immune recovery window?'],
                ['Waking up around 3 am every night unable to fall back asleep for 45 minutes', 'Even without evening caffeine, brief light sleep wakes me at the same hour. Cognitive wind-down habits that avoid checking phone clocks?'],
            ],
        ],
    ];

    $variations = [
        ['prefix' => '', 'context' => 'Looking for clear, evidence-based perspective on what home tracking helps before an outpatient visit.'],
        ['prefix' => 'Practical check: ', 'context' => 'Would appreciate doctor insight on warning signs that mean a prompt clinic check vs safe home monitoring.'],
        ['prefix' => 'Follow-up question on ', 'context' => 'Trying to organize clear symptom notes over the next two weeks before my next routine clinic appointment.'],
        ['prefix' => 'Seeking guidance: ', 'context' => 'Any everyday habit adjustments or basic screening tests worth discussing with a family doctor would help.'],
        ['prefix' => 'Health perspective needed: ', 'context' => 'Curious which patterns doctors look for first when evaluating mild early symptoms like this.'],
    ];

    // Build 50 distinct templates for seed patients (5 questions each)
    $pool = [];
    foreach ($domains as $d) {
        foreach ($d['items'] as $idx => [$title, $body]) {
            $pool[] = [
                'specialty' => $d['specialty'],
                'tags' => $d['tags'],
                'title' => $title,
                'body' => $body,
            ];
        }
    }
    return [$pool, $variations];
}

function build_doctor_reply(array $doc, array $q, int $replyIndex): string
{
    $spec = $doc['specialist'] ?: 'General Practice';
    $deg = $doc['degrees'] ? ' (' . $doc['degrees'] . ')' : '';
    $topic = $q['specialty'];

    $perspectives = [
        0 => "As a {$spec} clinician{$deg}: This is a very practical pattern to notice early. For concerns touching {$topic}, logging exact timing, triggers, and 1–2 weeks of simple daily measurements gives your doctor far better context than a single clinic snapshot. In the meantime, stay hydrated, pace lifestyle adjustments steadily, and schedule a non-urgent primary care review if trends stay persistent. Seek prompt care if you ever notice sudden severe pain, fever, fainting, chest tightness, or unexplained shortness of breath.",
        1 => "Sharing a {$spec} perspective{$deg}: Before jumping to major medication or diet changes, look at consistent day-to-day patterns — sleep duration, meal timing, stress load, and how long each episode actually lasts. Bringing a concise 7-day note and recent baseline lab results makes an outpatient consultation much more productive. Always escalate promptly to urgent medical care if symptoms worsen rapidly or red-flag warning signs appear.",
        2 => "From a {$spec} standpoint{$deg}: Many patients see early improvement once contributing triggers are separated cleanly from normal day-to-day variation. Keep track of anything that relieves or aggravates the symptom over the coming week, avoid doubling doses or unverified supplements on your own, and review routine screening targets directly with your treating clinician.",
    ];
    return $perspectives[$replyIndex % 3];
}

// Fetch seed patients, verified seed doctors, active community seed pool, and manual targets
$seedPatients = [];
$r = $conn->query("SELECT uid, name, area FROM users WHERE uid LIKE 'seed_pat_%' AND role='patient' AND account_status='active' AND community_enabled=1 ORDER BY uid");
while ($row = $r->fetch_assoc()) $seedPatients[] = $row;

$verifiedDoctors = [];
$r = $conn->query("SELECT uid, name, specialist, degrees FROM users WHERE uid LIKE 'seed_doc_%' AND role='doctor' AND is_verified=1 AND account_status='active' AND community_enabled=1 ORDER BY uid");
while ($row = $r->fetch_assoc()) $verifiedDoctors[] = $row;

$allSeedUsers = [];
$r = $conn->query("SELECT uid, name, role, is_verified FROM users WHERE uid LIKE 'seed_%' AND account_status='active' AND community_enabled=1 ORDER BY uid");
while ($row = $r->fetch_assoc()) $allSeedUsers[] = $row;

$manualAccounts = [];
$r = $conn->query("
    SELECT u.uid, u.name, u.email, u.role, u.is_verified, up.privacy_settings
    FROM users u
    LEFT JOIN user_profiles up ON up.user_uid = u.uid
    WHERE u.uid NOT LIKE 'seed_%'
      AND u.uid <> 'patient_private'
      AND u.account_status = 'active'
      AND u.community_enabled = 1
      AND u.email NOT LIKE 'request-%@example.test'
      AND u.email NOT LIKE 'optin-%@example.test'
      AND u.email NOT LIKE 'unverified_%@example.test'
      AND u.email NOT LIKE 'sunrise_rx_%@example.test'
    ORDER BY u.role, u.uid
");
while ($row = $r->fetch_assoc()) {
    $priv = json_decode((string)($row['privacy_settings'] ?? '{}'), true) ?: [];
    if (!empty($priv['lock_profile'])) {
        continue; // Respect locked profiles
    }
    $manualAccounts[] = $row;
}

if (!$seedPatients || !$verifiedDoctors || !$allSeedUsers) {
    fwrite(STDERR, "Missing seed accounts in database.\n");
    exit(1);
}

[$pool, $variations] = build_question_bank();
$poolCount = count($pool); // 50 templates

// Prepare 5 unique questions per seed patient
$existingTitles = [];
$resTitles = $conn->query("SELECT title FROM posts WHERE title IS NOT NULL");
while ($row = $resTitles->fetch_row()) $existingTitles[$row[0]] = true;

$markerTitle = $pool[0]['title'];
if (!$forceRun && !$skipDb && isset($existingTitles[$markerTitle])) {
    echo "Seed community wave already applied to this database (found marker title). Re-run with --force to insert an additional wave.\n";
    exit(0);
}

$planPosts = [];
$baseTs = time() - 72 * 3600;
$step = 0;

foreach ($seedPatients as $pIdx => $patient) {
    for ($qNum = 0; $qNum < 5; $qNum++) {
        $tpl = $pool[($pIdx * 5 + $qNum) % $poolCount];
        $var = $variations[$qNum % count($variations)];
        $rawTitle = ($var['prefix'] !== '' && $qNum > 0)
            ? $var['prefix'] . lcfirst($tpl['title'])
            : $tpl['title'];

        // Ensure title uniqueness across patients
        $title = $rawTitle;
        if (isset($existingTitles[$title])) {
            $regionHint = trim((string)($patient['area'] ?? ''));
            $altTags = ['(Morning pattern)', '(Weekly log)', '(Diet & rest)', '(Preventive check)', '(Symptom note)'];
            $title = $rawTitle . ' ' . ($regionHint !== '' ? "[$regionHint]" : $altTags[$qNum % 5]);
        }
        $n = 2;
        while (isset($existingTitles[$title])) {
            $title = $rawTitle . " (#{$n})";
            $n++;
        }
        $existingTitles[$title] = true;

        $content = $tpl['body'] . ' ' . $var['context'];
        $createdAtTs = min(time() - 300, $baseTs + ($step * 1020) + random_int(30, 600));
        $createdAt = gmdate('Y-m-d H:i:s', $createdAtTs);
        $step++;

        // Pick 1-3 verified doctors, prioritizing specialty match
        $matching = array_values(array_filter($verifiedDoctors, fn($d) => strcasecmp($d['specialist'] ?? '', $tpl['specialty']) === 0));
        $others = array_values(array_filter($verifiedDoctors, fn($d) => strcasecmp($d['specialist'] ?? '', $tpl['specialty']) !== 0));
        shuffle($matching);
        shuffle($others);
        $orderedDocs = array_merge($matching, $others);
        $replyCount = random_int(1, 3);
        $chosenDocs = array_slice($orderedDocs, 0, $replyCount);

        $replies = [];
        foreach ($chosenDocs as $rIdx => $doc) {
            $replyTs = min(time() - 60, $createdAtTs + ($rIdx + 1) * random_int(900, 3600));
            $replies[] = [
                'doc' => $doc,
                'content' => build_doctor_reply($doc, $tpl, $rIdx),
                'created_at' => gmdate('Y-m-d H:i:s', $replyTs),
                'likes_uids' => [],
            ];
        }

        // Other 8-12 seed accounts like the new question
        $likerPool = array_values(array_filter($allSeedUsers, fn($u) => $u['uid'] !== $patient['uid']));
        shuffle($likerPool);
        $postLikesCount = random_int(8, 12);
        $postLikerUids = array_map(fn($u) => $u['uid'], array_slice($likerPool, 0, $postLikesCount));

        // Other 8-12 seed accounts like each new doctor reply
        foreach ($replies as &$rep) {
            $cPool = array_values(array_filter($allSeedUsers, fn($u) => $u['uid'] !== $rep['doc']['uid']));
            shuffle($cPool);
            $cLikesCount = random_int(8, 12);
            $rep['likes_uids'] = array_map(fn($u) => $u['uid'], array_slice($cPool, 0, $cLikesCount));
        }
        unset($rep);

        $planPosts[] = [
            'patient' => $patient,
            'title' => $title,
            'content' => $content,
            'tags' => $tpl['tags'],
            'views_count' => random_int(48, 240),
            'created_at' => $createdAt,
            'likes_uids' => $postLikerUids,
            'replies' => $replies,
        ];
    }
}

// Follow counts: 12-20 followers for doctors, 6-10 for non-doctors
$followTargets = [];
foreach ($manualAccounts as $m) {
    $isDoc = ($m['role'] === 'doctor');
    $followTargets[$m['uid']] = [
        'uid' => $m['uid'],
        'role' => $m['role'],
        'target' => $isDoc ? random_int(12, 20) : random_int(6, 10),
        'label' => 'manual:' . $m['uid'],
    ];
}
foreach ($verifiedDoctors as $doc) {
    $followTargets[$doc['uid']] = [
        'uid' => $doc['uid'],
        'role' => 'doctor',
        'target' => random_int(12, 20),
        'label' => 'seed_doc:' . $doc['uid'],
    ];
}

// Current seed follower counts per target
$plannedFollows = [];
foreach ($followTargets as $tUid => $meta) {
    $existingFollowers = [];
    $stmtF = $conn->prepare("SELECT follower_uid FROM follows WHERE followed_uid=?");
    $stmtF->bind_param('s', $tUid);
    $stmtF->execute();
    $resF = $stmtF->get_result();
    while ($row = $resF->fetch_row()) $existingFollowers[$row[0]] = true;
    $stmtF->close();

    $existingSeedCount = 0;
    foreach (array_keys($existingFollowers) as $fUid) {
        if (str_starts_with($fUid, 'seed_')) $existingSeedCount++;
    }
    $needed = max(0, $meta['target'] - $existingSeedCount);
    if ($needed <= 0) continue;

    $candidates = array_values(array_filter(
        $allSeedUsers,
        fn($u) => $u['uid'] !== $tUid && !isset($existingFollowers[$u['uid']])
    ));
    shuffle($candidates);
    foreach (array_slice($candidates, 0, $needed) as $fUser) {
        $plannedFollows[] = [
            'follower_uid' => $fUser['uid'],
            'followed_uid' => $tUid,
            'created_at' => gmdate('Y-m-d H:i:s', time() - random_int(120, 172800)),
        ];
    }
}

$totalReplies = array_sum(array_map(fn($p) => count($p['replies']), $planPosts));
$totalPostLikes = array_sum(array_map(fn($p) => count($p['likes_uids']), $planPosts));
$totalCommentLikes = 0;
foreach ($planPosts as $p) {
    foreach ($p['replies'] as $r) $totalCommentLikes += count($r['likes_uids']);
}

echo sprintf(
    "Planned: %d seed patients -> %d new questions, %d verified doctor replies (1-3/question), %d post likes (8-12/post), %d reply likes (8-12/reply), 0 shares, %d new seed follows across %d targets.\n",
    count($seedPatients),
    count($planPosts),
    $totalReplies,
    $totalPostLikes,
    $totalCommentLikes,
    count($plannedFollows),
    count($followTargets)
);

// Optional SQL export for Hostinger phpMyAdmin import
if ($exportSqlPath !== null) {
    $q = fn(string $v) => "'" . $conn->real_escape_string($v) . "'";
    $sqlLines = [];
    $sqlLines[] = "-- MEDeLIFE Community Seed Wave (generated " . gmdate('c') . ")";
    $sqlLines[] = "SET NAMES utf8mb4;";
    $sqlLines[] = "SET time_zone = '+00:00';";
    $sqlLines[] = "START TRANSACTION;";

    foreach ($planPosts as $p) {
        $sqlLines[] = sprintf(
            "INSERT INTO posts (author_id, author_name, author_role, type, title, content, images, likes_count, comments_count, shares_count, views_count, original_post_id, created_at, is_pinned, is_anonymous, tags, moderation_status) VALUES (%s, %s, 'patient', 'question', %s, %s, '[]', %d, %d, 0, %d, NULL, %s, 0, 0, %s, 'visible');",
            $q($p['patient']['uid']),
            $q($p['patient']['name']),
            $q($p['title']),
            $q($p['content']),
            count($p['likes_uids']),
            count($p['replies']),
            $p['views_count'],
            $q($p['created_at']),
            $q($p['tags'])
        );
        $sqlLines[] = "SET @wave_pid = LAST_INSERT_ID();";
        foreach ($p['likes_uids'] as $lUid) {
            $sqlLines[] = sprintf("INSERT IGNORE INTO likes (post_id, user_id, created_at) VALUES (@wave_pid, %s, %s);", $q($lUid), $q($p['created_at']));
        }
        foreach ($p['replies'] as $rep) {
            $docName = str_starts_with($rep['doc']['name'], 'Dr.') ? $rep['doc']['name'] : 'Dr. ' . $rep['doc']['name'];
            $sqlLines[] = sprintf(
                "INSERT INTO comments (post_id, parent_id, user_id, author_name, author_role, content, type, likes_count, created_at, is_anonymous) VALUES (@wave_pid, NULL, %s, %s, 'doctor', %s, 'answer', %d, %s, 0);",
                $q($rep['doc']['uid']),
                $q($docName),
                $q($rep['content']),
                count($rep['likes_uids']),
                $q($rep['created_at'])
            );
            $sqlLines[] = "SET @wave_cid = LAST_INSERT_ID();";
            foreach ($rep['likes_uids'] as $clUid) {
                $sqlLines[] = sprintf("INSERT IGNORE INTO comment_likes (comment_id, user_id, created_at) VALUES (@wave_cid, %s, %s);", $q($clUid), $q($rep['created_at']));
            }
            $sqlLines[] = sprintf("INSERT INTO notifications (recipient_uid, sender_uid, type, post_id, is_read, created_at) VALUES (%s, %s, 'answer', @wave_pid, 0, %s);", $q($p['patient']['uid']), $q($rep['doc']['uid']), $q($rep['created_at']));
        }
    }

    // Dynamic Hostinger-safe SQL follows: top up verified seed doctors & any active manual accounts to 12-20 (doctors) or 8 (members)
    $sqlLines[] = "-- Ensure manual doctors & verified seed doctors have 12-20 seed followers and manual members get seed followers dynamically";
    $sqlLines[] = <<<'SQL'
INSERT IGNORE INTO follows (follower_uid, followed_uid, created_at)
SELECT f.seed_uid, f.target_uid, NOW()
FROM (
    SELECT s.uid AS seed_uid, t.uid AS target_uid,
           ROW_NUMBER() OVER (PARTITION BY t.uid ORDER BY SHA2(CONCAT(s.uid, ':', t.uid), 256)) AS rn,
           CASE
               WHEN t.role = 'doctor' THEN 12 + (CRC32(t.uid) % 9)
               ELSE 8
           END AS desired_total
    FROM users t
    JOIN users s ON s.uid LIKE 'seed_%' AND s.account_status = 'active' AND s.community_enabled = 1 AND s.uid <> t.uid
    WHERE t.account_status = 'active'
      AND t.community_enabled = 1
      AND (
          (t.uid NOT LIKE 'seed_%' AND t.email NOT LIKE '%@example.test')
          OR (t.role = 'doctor' AND t.is_verified = 1)
      )
      AND NOT EXISTS (
          SELECT 1 FROM user_profiles up
          WHERE up.user_uid = t.uid AND up.privacy_settings LIKE '%"lock_profile":true%'
      )
      AND NOT EXISTS (SELECT 1 FROM follows ef WHERE ef.follower_uid = s.uid AND ef.followed_uid = t.uid)
) f
WHERE f.rn <= GREATEST(0, f.desired_total - (
    SELECT COUNT(*) FROM follows cur WHERE cur.followed_uid = f.target_uid AND cur.follower_uid LIKE 'seed_%'
));
SQL;

    $sqlLines[] = "COMMIT;";
    file_put_contents($exportSqlPath, implode("\n", $sqlLines) . "\n");
    echo "Exported Hostinger SQL script to: $exportSqlPath\n";
}

if ($dryRun || $skipDb) {
    echo "Dry-run / skip-db complete. No database rows modified.\n";
    exit(0);
}

$conn->begin_transaction();
try {
    $stmtPost = $conn->prepare("
        INSERT INTO posts
            (author_id, author_name, author_role, type, title, content, images, likes_count, comments_count, shares_count, views_count, original_post_id, created_at, is_pinned, is_anonymous, tags, moderation_status)
        VALUES (?, ?, 'patient', 'question', ?, ?, '[]', ?, ?, 0, ?, NULL, ?, 0, 0, ?, 'visible')
    ");
    $stmtLike = $conn->prepare("INSERT IGNORE INTO likes (post_id, user_id, created_at) VALUES (?, ?, ?)");
    $stmtComment = $conn->prepare("
        INSERT INTO comments
            (post_id, parent_id, user_id, author_name, author_role, content, type, likes_count, created_at, is_anonymous)
        VALUES (?, NULL, ?, ?, 'doctor', ?, 'answer', ?, ?, 0)
    ");
    $stmtCommentLike = $conn->prepare("INSERT IGNORE INTO comment_likes (comment_id, user_id, created_at) VALUES (?, ?, ?)");
    $stmtNotif = $conn->prepare("INSERT INTO notifications (recipient_uid, sender_uid, type, post_id, is_read, created_at) VALUES (?, ?, ?, ?, 0, ?)");
    $stmtFollow = $conn->prepare("INSERT IGNORE INTO follows (follower_uid, followed_uid, created_at) VALUES (?, ?, ?)");

    foreach ($planPosts as $p) {
        $likesCount = count($p['likes_uids']);
        $commentsCount = count($p['replies']);
        $stmtPost->bind_param(
            'ssssiiiss',
            $p['patient']['uid'],
            $p['patient']['name'],
            $p['title'],
            $p['content'],
            $likesCount,
            $commentsCount,
            $p['views_count'],
            $p['created_at'],
            $p['tags']
        );
        $stmtPost->execute();
        $postId = (int)$conn->insert_id;

        foreach ($p['likes_uids'] as $lUid) {
            $stmtLike->bind_param('iss', $postId, $lUid, $p['created_at']);
            $stmtLike->execute();
        }
        // Record one sample like notification for the post author
        if (!empty($p['likes_uids'])) {
            $firstLiker = $p['likes_uids'][0];
            $notifType = 'like';
            $stmtNotif->bind_param('sssis', $p['patient']['uid'], $firstLiker, $notifType, $postId, $p['created_at']);
            $stmtNotif->execute();
        }

        foreach ($p['replies'] as $rep) {
            $docName = str_starts_with($rep['doc']['name'], 'Dr.') ? $rep['doc']['name'] : 'Dr. ' . $rep['doc']['name'];
            $cLikesCount = count($rep['likes_uids']);
            $stmtComment->bind_param(
                'isssis',
                $postId,
                $rep['doc']['uid'],
                $docName,
                $rep['content'],
                $cLikesCount,
                $rep['created_at']
            );
            $stmtComment->execute();
            $commentId = (int)$conn->insert_id;

            foreach ($rep['likes_uids'] as $clUid) {
                $stmtCommentLike->bind_param('iss', $commentId, $clUid, $rep['created_at']);
                $stmtCommentLike->execute();
            }

            $notifType = 'answer';
            $stmtNotif->bind_param('sssis', $p['patient']['uid'], $rep['doc']['uid'], $notifType, $postId, $rep['created_at']);
            $stmtNotif->execute();
        }
    }

    foreach ($plannedFollows as $f) {
        $stmtFollow->bind_param('sss', $f['follower_uid'], $f['followed_uid'], $f['created_at']);
        $stmtFollow->execute();
        if ($stmtFollow->affected_rows > 0) {
            $notifType = 'follow';
            $nullPost = null;
            $stmtNotif->bind_param('sssis', $f['followed_uid'], $f['follower_uid'], $notifType, $nullPost, $f['created_at']);
            $stmtNotif->execute();
        }
    }

    $conn->commit();
    echo "Database wave applied cleanly inside transaction.\n";
} catch (Throwable $e) {
    $conn->rollback();
    fwrite(STDERR, "Failed and rolled back: " . $e->getMessage() . "\n");
    exit(1);
}
