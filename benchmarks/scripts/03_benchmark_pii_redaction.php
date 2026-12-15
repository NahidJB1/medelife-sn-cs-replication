<?php
declare(strict_types=1);

/**
 * Rev-2 Benchmark 03: Malaysian Jurisdiction-Aware PII Redaction & Clinical-Value Preservation
 *
 * Evaluates production strip_pii_for_ai() (api/ai_summary.php) on a deterministic 60-note
 * synthetic Malaysian clinical corpus spanning 14 medical specialties (strictly synthetic
 * identifiers — zero real patient data).
 *
 * Upgrades over initial 40-note evaluation:
 *   - Expands to 60 notes (+20 adversarial notes testing 2-char East/SE Asian surnames Ng/Li/Ho/Yu/Wu/Ko,
 *     clinical inequalities <10 / <5 / <0.01 / <20 / >90, parenthesized dates, explicit DOB fields,
 *     common-word names such as "May", Malaysian landlines, and 18 unlabeled third-party names).
 *   - Strict token-level name redaction scoring (a multi-word name is TP ONLY if ALL identifying
 *     tokens are redacted; partial surname overlap like "[REDACTED] Wei Jian" is strictly FN).
 *   - Exact Wilson 95% confidence intervals for all headline proportions.
 *   - Unified 8 PII categories and 7 clinical categories shared identically with
 *     03b_benchmark_pii_external_baselines.py (UCSF Philter, Microsoft Presidio, Scrubadub, spaCy NER).
 *   - Exports per-note PHP redacted outputs so Python can also benchmark the Deterministic + Local spaCy Hybrid.
 */

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

define('MEDELIFE_AI_HELPERS_ONLY', true);

$repoRoot = realpath(__DIR__ . '/../../..');
if ($repoRoot === false) {
    fwrite(STDERR, "Failed to resolve repository root.\n");
    exit(1);
}

require_once $repoRoot . '/api/ai_summary.php';

/**
 * Build profile-derived PII tokens matching production api/ai_summary.php lines 842-858
 * (including 2-char East/SE Asian surnames handled safely via case-sensitive stopword-guarded matching).
 */
function build_profile_pii_tokens(array $profile): array {
    $tokens = [];
    foreach (['name', 'email', 'phone', 'national_id', 'address', 'em_name', 'em_phone'] as $field) {
        $val = trim((string)($profile[$field] ?? ''));
        if ($val !== '') {
            $tokens[] = $val;
            if (in_array($field, ['name', 'em_name'], true)) {
                foreach (preg_split('/\s+/', $val) ?: [] as $part) {
                    if (strlen($part) >= 2 && !in_array(strtolower($part), ['bin', 'binti', 'a/l', 'a/p', 'anak'], true)) {
                        $tokens[] = $part;
                    }
                }
            }
        }
    }
    $tokens = array_values(array_unique($tokens));
    usort($tokens, static fn(string $a, string $b): int => strlen($b) <=> strlen($a));
    return $tokens;
}

function wilson_ci_95(int $k, int $n): array {
    if ($n <= 0) {
        return ['low_pct' => 0.0, 'high_pct' => 0.0];
    }
    $z = 1.959963984540054;
    $p = $k / $n;
    $denom = 1.0 + ($z * $z) / $n;
    $center = ($p + ($z * $z) / (2.0 * $n)) / $denom;
    $margin = ($z / $denom) * sqrt(($p * (1.0 - $p)) / $n + ($z * $z) / (4.0 * $n * $n));
    return [
        'low_pct' => round(max(0.0, $center - $margin) * 100.0, 2),
        'high_pct' => round(min(1.0, $center + $margin) * 100.0, 2),
    ];
}

/**
 * Strict PII redaction check shared identically with Python external baseline evaluator:
 * - Multi-word personal names/labels must have EVERY identifying token removed (partial surname hit = FN).
 * - Structured IDs/phones/emails must not appear intact (nor retain >=8 contiguous identifying digits).
 */
function is_pii_redacted_strict(string $redacted, string $type, string $value): bool {
    $isNameType = in_array($type, ['unlabeled_patient_name', 'unlabeled_third_party_name', 'labeled_pii_and_dob'], true);
    if (!$isNameType) {
        if (stripos($redacted, $value) !== false) {
            return false;
        }
        $digitsOnly = preg_replace('/\D/', '', $value);
        if (in_array($type, ['malaysian_mykad', 'phone'], true) && strlen($digitsOnly) >= 8) {
            $redactedDigits = preg_replace('/\D/', '', $redacted);
            if (str_contains($redactedDigits, $digitsOnly)) {
                return false;
            }
        }
        return true;
    }

    // For DOB or Reg No inside labeled_pii_and_dob, check exact value absence
    if (preg_match('/^\d{1,4}[-\/]\d{1,2}[-\/]\d{1,4}$/', $value) || preg_match('/^REG-/i', $value)) {
        return stripos($redacted, $value) === false;
    }

    static $ignoreTokens = [
        'bin' => 1, 'binti' => 1, 'anak' => 1, 'no' => 1, 'lot' => 1, 'jalan' => 1, 'lorong' => 1,
        'dr' => 1, 'mr' => 1, 'mrs' => 1, 'ms' => 1, 'madam' => 1, 'puan' => 1, 'encik' => 1,
        'cikgu' => 1, 'nurse' => 1, 'a/l' => 1, 'a/p' => 1,
    ];
    $rawTokens = preg_split('/[\s,()|;:+]+/', $value) ?: [];
    foreach ($rawTokens as $tok) {
        $tok = trim($tok, ".-_/");
        $low = strtolower($tok);
        if (strlen($tok) < 2 || isset($ignoreTokens[$low])) {
            continue;
        }
        if (preg_match('/^\d+$/', $tok) && strlen($tok) < 4) {
            continue;
        }
        // Use case-sensitive word-boundary check for 2-char surnames (e.g. Ng vs ng/mL, Li vs counseling)
        $flags = strlen($tok) === 2 ? '' : 'i';
        if (preg_match('/(?<![A-Za-z0-9])' . preg_quote($tok, '/') . '(?![A-Za-z0-9])/' . $flags, $redacted)) {
            return false;
        }
    }
    return true;
}

function is_clinical_preserved_strict(string $redacted, string $value): bool {
    $normRedacted = preg_replace('/\s+/', ' ', strtolower($redacted));
    $normValue = preg_replace('/\s+/', ' ', strtolower($value));
    return str_contains($normRedacted, $normValue);
}

// 1. Load base 40 notes and normalize category names cleanly
$dataDir = $repoRoot . '/research_paper/benchmarks/data';
$base40Path = $dataDir . '/synthetic_malaysian_clinical_corpus_40.json';
$baseData = json_decode((string)file_get_contents($base40Path), true);
if (!is_array($baseData) || empty($baseData['notes'])) {
    fwrite(STDERR, "Failed to load base 40-note corpus from {$base40Path}\n");
    exit(1);
}

$corpus = [];
foreach ($baseData['notes'] as $note) {
    $normPii = [];
    foreach ($note['pii'] as $item) {
        $mappedType = match ($item['type']) {
            'labeled_field' => 'labeled_pii_and_dob',
            'patient_name' => 'unlabeled_patient_name',
            default => $item['type'],
        };
        $normPii[] = ['type' => $mappedType, 'value' => $item['value']];
    }
    $normClin = $note['clinical'];
    // Note #5 already contains "Troponin I <10 ng/L" in its original text; explicitly score it now!
    if ((int)$note['id'] === 5) {
        $normClin[] = ['type' => 'clinical_inequality', 'value' => 'Troponin I <10 ng/L'];
    }
    $note['pii'] = $normPii;
    $note['clinical'] = $normClin;
    $corpus[] = $note;
}

// 2. Append 20 adversarial Malaysian clinical notes (IDs 41-60)
$adversarial20 = [
    [
        'id' => 41, 'specialty' => 'Internal Medicine',
        'profile' => ['name' => 'Ng Kah Wai', 'national_id' => '780314-14-5219', 'phone' => '012-8841209', 'email' => 'kahwai.ng78@kl.test'],
        'text' => "General Medicine Clinic — 2026-09-04\nDOB: 14/03/1978 | MyKad: 780314-14-5219 | MRN-HKL78031\nMr. Ng reports intermittent epigastric discomfort; Ng tolerates PPI therapy well.\nVitals: BP 132/80 mmHg, HR 72 bpm, Hb 14.1 g/dL, CRP <5 mg/L, Platelets 256000 /uL.\nRx: Tab Pantoprazole 40mg OD, Tab Domperidone 10mg BD PRN. IV fluids not required.\nContact: 012-8841209 | kahwai.ng78@kl.test\nEndoscopy referred by Dr. Kenneth Choo.",
        'pii' => [
            ['type' => 'labeled_pii_and_dob', 'value' => '14/03/1978'],
            ['type' => 'malaysian_mykad', 'value' => '780314-14-5219'],
            ['type' => 'mrn_pid', 'value' => 'MRN-HKL78031'],
            ['type' => 'unlabeled_patient_name', 'value' => 'Ng'],
            ['type' => 'phone', 'value' => '012-8841209'],
            ['type' => 'email', 'value' => 'kahwai.ng78@kl.test'],
            ['type' => 'unlabeled_third_party_name', 'value' => 'Kenneth Choo'],
        ],
        'clinical' => [
            ['type' => 'clinical_date', 'value' => '2026-09-04'],
            ['type' => 'bp_ratio', 'value' => '132/80'],
            ['type' => 'six_digit_count', 'value' => '256000'],
            ['type' => 'clinical_inequality', 'value' => 'CRP <5 mg/L'],
            ['type' => 'medication_dosage', 'value' => 'Pantoprazole 40mg OD'],
            ['type' => 'clinical_acronym', 'value' => 'IV fluids'],
        ],
    ],
    [
        'id' => 42, 'specialty' => 'Endocrinology',
        'profile' => ['name' => 'Li Wei Ming', 'national_id' => '860722-07-5431', 'phone' => '+6016-3094418', 'email' => 'weiming.li@penang.test'],
        'text' => "Thyroid Outpatient Review (18/08/2026)\nDOB: 1986-07-22 | IC No: 860722-07-5431 | UHID-860722\nLi presented with weight loss and tremor; Li commenced antithyroid therapy.\nLabs: TSH <0.01 mIU/L (Suppressed), Free T4 34.2 pmol/L, Na 139 mmol/L, Ca 2.34 mmol/L, BP 128/76 mmHg.\nRx: Tab Carbimazole 20mg OD, Tab Propranolol 40mg BD. IM injection not indicated.\nTel: +6016-3094418 | weiming.li@penang.test\nSpouse Puan Hasnah Omar attended counseling.",
        'pii' => [
            ['type' => 'labeled_pii_and_dob', 'value' => '1986-07-22'],
            ['type' => 'malaysian_mykad', 'value' => '860722-07-5431'],
            ['type' => 'mrn_pid', 'value' => 'UHID-860722'],
            ['type' => 'unlabeled_patient_name', 'value' => 'Li'],
            ['type' => 'phone', 'value' => '+6016-3094418'],
            ['type' => 'email', 'value' => 'weiming.li@penang.test'],
            ['type' => 'unlabeled_third_party_name', 'value' => 'Hasnah Omar'],
        ],
        'clinical' => [
            ['type' => 'clinical_date', 'value' => '18/08/2026'],
            ['type' => 'bp_ratio', 'value' => '128/76'],
            ['type' => 'clinical_inequality', 'value' => 'TSH <0.01 mIU/L'],
            ['type' => 'lab_numeric', 'value' => '34.2 pmol/L'],
            ['type' => 'medication_dosage', 'value' => 'Carbimazole 20mg OD'],
            ['type' => 'clinical_acronym', 'value' => 'IM injection'],
        ],
    ],
    [
        'id' => 43, 'specialty' => 'Cardiology',
        'profile' => ['name' => 'Ho Mei Yan', 'national_id' => '691109-10-5826', 'phone' => '019-6120984', 'email' => 'meiyan.ho@selangor.test'],
        'text' => "Chest Pain Observation Unit — 2026-09-09\nDate of Birth: 09-11-1969 | NRIC: 691109-10-5826 | PAT-691109\nHo reports non-exertional chest tightness resolving spontaneously.\nSerial Troponin I <10 ng/L at 0h and 3h; ECG sinus rhythm 70 bpm, Hb 12.6 g/dL, BP 136/82 mmHg.\nRx: Tab Aspirin 100mg OD, Tab Atorvastatin 20mg ON.\nMobile: 019-6120984; meiyan.ho@selangor.test\nEscorted home by neighbor Ramesh Pillai.",
        'pii' => [
            ['type' => 'labeled_pii_and_dob', 'value' => '09-11-1969'],
            ['type' => 'malaysian_mykad', 'value' => '691109-10-5826'],
            ['type' => 'mrn_pid', 'value' => 'PAT-691109'],
            ['type' => 'unlabeled_patient_name', 'value' => 'Ho'],
            ['type' => 'phone', 'value' => '019-6120984'],
            ['type' => 'email', 'value' => 'meiyan.ho@selangor.test'],
            ['type' => 'unlabeled_third_party_name', 'value' => 'Ramesh Pillai'],
        ],
        'clinical' => [
            ['type' => 'clinical_date', 'value' => '2026-09-09'],
            ['type' => 'bp_ratio', 'value' => '136/82'],
            ['type' => 'clinical_inequality', 'value' => 'Troponin I <10 ng/L'],
            ['type' => 'lab_numeric', 'value' => '12.6 g/dL'],
            ['type' => 'medication_dosage', 'value' => 'Aspirin 100mg OD'],
        ],
    ],
    [
        'id' => 44, 'specialty' => 'Infectious Disease',
        'profile' => ['name' => 'Yu Zhen Hao', 'national_id' => '940521105315', 'phone' => '017-5541092', 'email' => 'zhenhao.yu@kl.test'],
        'text' => "ID Outpatient Clinic — Cycle 4 (2026-08-27)\nBirth Date: 21/05/1994 | MyKad: 940521105315 | PID-940521\nYu denies missed ART doses; Yu maintains full viral suppression.\nLabs: HIV RNA <20 copies/mL (Undetectable), CD4 684 cells/uL, eGFR >90 mL/min, BP 118/74 mmHg.\nRx: Tab Tenofovir/Lamivudine/Dolutegravir 1 tab OD.\nPhone: 017-5541092 | zhenhao.yu@kl.test\nAdherence reviewed by Nurse Fatimah Zahra.",
        'pii' => [
            ['type' => 'labeled_pii_and_dob', 'value' => '21/05/1994'],
            ['type' => 'malaysian_mykad', 'value' => '940521105315'],
            ['type' => 'mrn_pid', 'value' => 'PID-940521'],
            ['type' => 'unlabeled_patient_name', 'value' => 'Yu'],
            ['type' => 'phone', 'value' => '017-5541092'],
            ['type' => 'email', 'value' => 'zhenhao.yu@kl.test'],
            ['type' => 'unlabeled_third_party_name', 'value' => 'Fatimah Zahra'],
        ],
        'clinical' => [
            ['type' => 'clinical_date', 'value' => '2026-08-27'],
            ['type' => 'bp_ratio', 'value' => '118/74'],
            ['type' => 'clinical_inequality', 'value' => 'HIV RNA <20 copies/mL'],
            ['type' => 'clinical_inequality', 'value' => 'eGFR >90 mL/min'],
            ['type' => 'medication_dosage', 'value' => '1 tab OD'],
        ],
    ],
    [
        'id' => 45, 'specialty' => 'Infectious Disease',
        'profile' => ['name' => 'Azizul Hakim bin Latif', 'national_id' => '880803-01-5617', 'phone' => '+6013-9028812', 'email' => 'azizul.latif@jb.test'],
        'text' => "Hepatitis B Clinic — Month 6 (2026-09-01)\nDOB: 03/08/1988 | MyKad: 880803-01-5617 | MRN-HSA88083\nAzizul Hakim stable on antiviral suppression.\nLabs: HBV DNA <10 IU/mL, ALT 26 U/L, Platelets 231000 /uL, AFP 3.1 ng/mL, BP 124/78 mmHg.\nRx: Tab Tenofovir Alafenamide 25mg OD.\nContact: +6013-9028812 | azizul.latif@jb.test\nCounseling documented by Hafizuddin Mazlan.",
        'pii' => [
            ['type' => 'labeled_pii_and_dob', 'value' => '03/08/1988'],
            ['type' => 'malaysian_mykad', 'value' => '880803-01-5617'],
            ['type' => 'mrn_pid', 'value' => 'MRN-HSA88083'],
            ['type' => 'unlabeled_patient_name', 'value' => 'Azizul Hakim'],
            ['type' => 'phone', 'value' => '+6013-9028812'],
            ['type' => 'email', 'value' => 'azizul.latif@jb.test'],
            ['type' => 'unlabeled_third_party_name', 'value' => 'Hafizuddin Mazlan'],
        ],
        'clinical' => [
            ['type' => 'clinical_date', 'value' => '2026-09-01'],
            ['type' => 'bp_ratio', 'value' => '124/78'],
            ['type' => 'six_digit_count', 'value' => '231000'],
            ['type' => 'clinical_inequality', 'value' => 'HBV DNA <10 IU/mL'],
            ['type' => 'medication_dosage', 'value' => 'Tenofovir Alafenamide 25mg OD'],
        ],
    ],
    [
        'id' => 46, 'specialty' => 'Cardiology',
        'profile' => ['name' => 'Cheah Kok Keong', 'national_id' => '640415-08-5093', 'phone' => '012-5589012', 'email' => 'kokkeong.c@ipoh.test'],
        'text' => "Coronary Care Step-Down — Day 2 (19/08/2026)\nPatient Name: Cheah Kok Keong | NRIC: 640415-08-5093 | UHID-640415\nUnstable angina ruled out: hs-TnT <14 ng/L, Troponin I <10 ng/L, BP 147/77 mmHg, HR 68 bpm.\nPlatelets 245000 /uL, LDL 2.4 mmol/L, HbA1c 6.7%.\nRx: Tab Clopidogrel 75mg OD, Tab Rosuvastatin 20mg ON, Tab Perindopril 4mg OD.\nTel: 012-5589012 | kokkeong.c@ipoh.test\nDischarge teaching received by son Kevin Lim.",
        'pii' => [
            ['type' => 'labeled_pii_and_dob', 'value' => 'Cheah Kok Keong'],
            ['type' => 'malaysian_mykad', 'value' => '640415-08-5093'],
            ['type' => 'mrn_pid', 'value' => 'UHID-640415'],
            ['type' => 'phone', 'value' => '012-5589012'],
            ['type' => 'email', 'value' => 'kokkeong.c@ipoh.test'],
            ['type' => 'unlabeled_third_party_name', 'value' => 'Kevin Lim'],
        ],
        'clinical' => [
            ['type' => 'clinical_date', 'value' => '19/08/2026'],
            ['type' => 'bp_ratio', 'value' => '147/77'],
            ['type' => 'six_digit_count', 'value' => '245000'],
            ['type' => 'clinical_inequality', 'value' => 'hs-TnT <14 ng/L'],
            ['type' => 'clinical_inequality', 'value' => 'Troponin I <10 ng/L'],
            ['type' => 'medication_dosage', 'value' => 'Clopidogrel 75mg OD'],
        ],
    ],
    [
        'id' => 47, 'specialty' => 'Rheumatology',
        'profile' => ['name' => 'Saraswathy a/p Nathan', 'national_id' => '760928-05-5184', 'phone' => '+6019-2219044', 'email' => 'saras76@seremban.test'],
        'text' => "Rheumatology Clinic — Week 12 (2026-08-30)\nDOB: 28/09/1976 | MyKad: 760928-05-5184 | PAT-760928\nSaraswathy reports morning stiffness <15 minutes; DAS28 = 2.4 (remission).\nLabs: CRP <5 mg/L, Anti-CCP >200 U/mL, Platelets 268000 /uL, ALT 24 U/L, BP 122/76 mmHg.\nRx: Tab Methotrexate 15mg weekly, Tab Folic Acid 5mg OD.\nPhone: +6019-2219044 | saras76@seremban.test\nCo-managed with Dr. Priya Nair.",
        'pii' => [
            ['type' => 'labeled_pii_and_dob', 'value' => '28/09/1976'],
            ['type' => 'malaysian_mykad', 'value' => '760928-05-5184'],
            ['type' => 'mrn_pid', 'value' => 'PAT-760928'],
            ['type' => 'unlabeled_patient_name', 'value' => 'Saraswathy'],
            ['type' => 'phone', 'value' => '+6019-2219044'],
            ['type' => 'email', 'value' => 'saras76@seremban.test'],
            ['type' => 'unlabeled_third_party_name', 'value' => 'Priya Nair'],
        ],
        'clinical' => [
            ['type' => 'clinical_date', 'value' => '2026-08-30'],
            ['type' => 'bp_ratio', 'value' => '122/76'],
            ['type' => 'six_digit_count', 'value' => '268000'],
            ['type' => 'clinical_inequality', 'value' => 'CRP <5 mg/L'],
            ['type' => 'clinical_inequality', 'value' => 'Anti-CCP >200 U/mL'],
            ['type' => 'medication_dosage', 'value' => 'Methotrexate 15mg'],
        ],
    ],
    [
        'id' => 48, 'specialty' => 'Endocrinology',
        'profile' => ['name' => 'Rohani binti Daud', 'national_id' => '731217-03-5408', 'phone' => '013-7781234', 'email' => 'rohani.daud@kelantan.test'],
        'text' => "Autoimmune Thyroiditis Review — Cycle 3 (11/09/2026)\nDOB: 17/12/1973 | IC Number: 731217-03-5408 | MRN-HRPZ7312\nRohani euthyroid on replacement dose.\nLabs: TSH <0.01 mIU/L (over-replaced — reduce dose), Anti-TPO >600 IU/mL, BP 126/78 mmHg.\nRx: Reduce Tab Levothyroxine to 75 mcg OM.\nMobile: 013-7781234 | rohani.daud@kelantan.test\nAccompanied by husband Encik Rosli Hashim.",
        'pii' => [
            ['type' => 'labeled_pii_and_dob', 'value' => '17/12/1973'],
            ['type' => 'malaysian_mykad', 'value' => '731217-03-5408'],
            ['type' => 'mrn_pid', 'value' => 'MRN-HRPZ7312'],
            ['type' => 'unlabeled_patient_name', 'value' => 'Rohani'],
            ['type' => 'phone', 'value' => '013-7781234'],
            ['type' => 'email', 'value' => 'rohani.daud@kelantan.test'],
            ['type' => 'unlabeled_third_party_name', 'value' => 'Rosli Hashim'],
        ],
        'clinical' => [
            ['type' => 'clinical_date', 'value' => '11/09/2026'],
            ['type' => 'bp_ratio', 'value' => '126/78'],
            ['type' => 'clinical_inequality', 'value' => 'TSH <0.01 mIU/L'],
            ['type' => 'clinical_inequality', 'value' => 'Anti-TPO >600 IU/mL'],
            ['type' => 'medication_dosage', 'value' => 'Levothyroxine to 75 mcg'],
        ],
    ],
    [
        'id' => 49, 'specialty' => 'Dermatology',
        'profile' => ['name' => 'Grace Tan Siew Ling', 'national_id' => 'T0123456B', 'phone' => '+65 9876 5432', 'email' => 'grace.tsl@sgmail.test'],
        'text' => "Dermatology Cross-Border Clinic — 2026-09-03\nDOB: 04/02/2001 | SG NRIC: T0123456B | PID-012345\nGrace Tan Siew Ling reviewed for moderate acne vulgaris. Urine hCG negative.\nLabs: ALT 19 U/L, Triglycerides 1.1 mmol/L, BP 112/70 mmHg.\nRx: Cap Isotretinoin 20mg OD with fatty meal.\nContact: +65 9876 5432 | grace.tsl@sgmail.test\nSister Amanda Chow present at consult.",
        'pii' => [
            ['type' => 'labeled_pii_and_dob', 'value' => '04/02/2001'],
            ['type' => 'passport_sg_id', 'value' => 'T0123456B'],
            ['type' => 'mrn_pid', 'value' => 'PID-012345'],
            ['type' => 'unlabeled_patient_name', 'value' => 'Grace Tan Siew Ling'],
            ['type' => 'phone', 'value' => '+65 9876 5432'],
            ['type' => 'email', 'value' => 'grace.tsl@sgmail.test'],
            ['type' => 'unlabeled_third_party_name', 'value' => 'Amanda Chow'],
        ],
        'clinical' => [
            ['type' => 'clinical_date', 'value' => '2026-09-03'],
            ['type' => 'bp_ratio', 'value' => '112/70'],
            ['type' => 'lab_numeric', 'value' => '1.1 mmol/L'],
            ['type' => 'medication_dosage', 'value' => 'Isotretinoin 20mg OD'],
        ],
    ],
    [
        'id' => 50, 'specialty' => 'OBGYN',
        'profile' => ['name' => 'May Ong Pei Shan', 'national_id' => '900514-14-5624', 'phone' => '012-7765432', 'email' => 'may.ong90@kl.test'],
        'text' => "Gynecology Follow-Up — 2026-09-08\nDOB: 14/05/1990 | MyKad: 900514-14-5624 | UHID-900514\nMay Ong Pei Shan had prior cervical cytology reviewed in May 2026 (normal NILM).\nBP 116/72 mmHg, Hb 12.4 g/dL, Platelets 274000 /uL. PID negative.\nPlan: Routine HPV co-testing in 3 years (08/09/2029).\nTel: 012-7765432 | may.ong90@kl.test.",
        'pii' => [
            ['type' => 'labeled_pii_and_dob', 'value' => '14/05/1990'],
            ['type' => 'malaysian_mykad', 'value' => '900514-14-5624'],
            ['type' => 'mrn_pid', 'value' => 'UHID-900514'],
            ['type' => 'unlabeled_patient_name', 'value' => 'May Ong Pei Shan'],
            ['type' => 'phone', 'value' => '012-7765432'],
            ['type' => 'email', 'value' => 'may.ong90@kl.test'],
        ],
        'clinical' => [
            ['type' => 'clinical_date', 'value' => '2026-09-08'],
            ['type' => 'clinical_date', 'value' => 'May 2026'],
            ['type' => 'clinical_date', 'value' => '08/09/2029'],
            ['type' => 'bp_ratio', 'value' => '116/72'],
            ['type' => 'six_digit_count', 'value' => '274000'],
            ['type' => 'clinical_acronym', 'value' => 'PID negative'],
        ],
    ],
    [
        'id' => 51, 'specialty' => 'Rehabilitation',
        'profile' => ['name' => 'Faith Lim Hui Min', 'national_id' => 'A89123456', 'phone' => '+6014-9012876', 'email' => 'faith.lim@expat.test'],
        'text' => "Sports Rehabilitation Note — 2026-08-29\nDOB: 28/09/1992 | Passport No: A89123456 | MRN-KLSC8912\nAddress: Lot 42 Jalan Ampang 50450 Kuala Lumpur\nFaith Lim Hui Min Week 8 post-ACL reconstruction; knee flexion 125 deg, BP 114/70 mmHg.\nRx: Tab Celecoxib 200mg OD PRN, supervised proprioception drills.\nPhone: +6014-9012876 | faith.lim@expat.test\nRehab led by physiotherapist Jason Lau.",
        'pii' => [
            ['type' => 'labeled_pii_and_dob', 'value' => '28/09/1992'],
            ['type' => 'passport_sg_id', 'value' => 'A89123456'],
            ['type' => 'mrn_pid', 'value' => 'MRN-KLSC8912'],
            ['type' => 'labeled_pii_and_dob', 'value' => 'Lot 42 Jalan Ampang 50450 Kuala Lumpur'],
            ['type' => 'unlabeled_patient_name', 'value' => 'Faith Lim Hui Min'],
            ['type' => 'phone', 'value' => '+6014-9012876'],
            ['type' => 'email', 'value' => 'faith.lim@expat.test'],
            ['type' => 'unlabeled_third_party_name', 'value' => 'Jason Lau'],
        ],
        'clinical' => [
            ['type' => 'clinical_date', 'value' => '2026-08-29'],
            ['type' => 'bp_ratio', 'value' => '114/70'],
            ['type' => 'medication_dosage', 'value' => 'Celecoxib 200mg OD'],
        ],
    ],
    [
        'id' => 52, 'specialty' => 'Gastroenterology',
        'profile' => ['name' => 'Ko Jun Jie', 'national_id' => '840612-01-5519', 'phone' => '016-7128833', 'email' => 'junjie.ko@jb.test'],
        'text' => "Hepatology Review (05/09/2026)\nDOB: 12/06/1984 | NRIC: 840612-01-5519 | PAT-840612\nKo denies alcohol intake; Ko lost 4.5 kg via diet.\nLabs: ALT 48 U/L, AST 36 U/L, Platelets 312000 /uL, BP 134/82 mmHg, FibroScan 6.2 kPa.\nRx: Tab Vitamin E 400 IU OD, lifestyle modification.\nMobile: 016-7128833 | junjie.ko@jb.test\nReferred by GP Dr. Siti Aishah.",
        'pii' => [
            ['type' => 'labeled_pii_and_dob', 'value' => '12/06/1984'],
            ['type' => 'malaysian_mykad', 'value' => '840612-01-5519'],
            ['type' => 'mrn_pid', 'value' => 'PAT-840612'],
            ['type' => 'unlabeled_patient_name', 'value' => 'Ko'],
            ['type' => 'phone', 'value' => '016-7128833'],
            ['type' => 'email', 'value' => 'junjie.ko@jb.test'],
            ['type' => 'unlabeled_third_party_name', 'value' => 'Siti Aishah'],
        ],
        'clinical' => [
            ['type' => 'clinical_date', 'value' => '05/09/2026'],
            ['type' => 'bp_ratio', 'value' => '134/82'],
            ['type' => 'six_digit_count', 'value' => '312000'],
            ['type' => 'lab_numeric', 'value' => '6.2 kPa'],
            ['type' => 'medication_dosage', 'value' => 'Vitamin E 400 IU OD'],
        ],
    ],
    [
        'id' => 53, 'specialty' => 'Emergency',
        'profile' => ['name' => 'Wan Nurul Huda binti Wan Ali', 'national_id' => '890214115246', 'phone' => '03-79494422', 'email' => 'nurulhuda.w@kl.test'],
        'text' => "OCR LAB REPORT HEADER | Date: 2026-09-11\nPatient Name: Wan Nurul Huda binti Wan Ali | DOB: 14/02/1989\nMyKad: 890214115246 | MRN-UMMC89021 | Tel: 03-79494422\nTroponin I <10 ng/L, CK-MB 1.8 ng/mL, BP 142/86 mmHg, Platelets 264000 /uL.\nEmail: nurulhuda.w@kl.test\nImpression: Non-cardiac chest wall pain; discharged with Tab Paracetamol 1000mg TDS.",
        'pii' => [
            ['type' => 'labeled_pii_and_dob', 'value' => 'Wan Nurul Huda binti Wan Ali'],
            ['type' => 'labeled_pii_and_dob', 'value' => '14/02/1989'],
            ['type' => 'malaysian_mykad', 'value' => '890214115246'],
            ['type' => 'mrn_pid', 'value' => 'MRN-UMMC89021'],
            ['type' => 'phone', 'value' => '03-79494422'],
            ['type' => 'email', 'value' => 'nurulhuda.w@kl.test'],
        ],
        'clinical' => [
            ['type' => 'clinical_date', 'value' => '2026-09-11'],
            ['type' => 'bp_ratio', 'value' => '142/86'],
            ['type' => 'six_digit_count', 'value' => '264000'],
            ['type' => 'clinical_inequality', 'value' => 'Troponin I <10 ng/L'],
            ['type' => 'medication_dosage', 'value' => 'Paracetamol 1000mg TDS'],
        ],
    ],
    [
        'id' => 54, 'specialty' => 'Nephrology',
        'profile' => ['name' => 'Subramaniam a/l Veerasamy', 'national_id' => '630521-08-5411', 'phone' => '012-4410922', 'email' => 'subra.v63@ipoh.test'],
        'text' => "OCR RADIOLOGY & RENAL SUMMARY — 2026-09-02\nFull Name: Subramaniam a/l Veerasamy | DOB: 21/05/1963\nNRIC: 630521-08-5411 | MRN-HKL99201\nRenal US: Normal cortical echogenicity bilaterally, no hydronephrosis.\nLabs: eGFR >60 mL/min, Creatinine 98 umol/L, Platelets 225000 /uL, BP 138/82 mmHg.\nContact: 012-4410922 | subra.v63@ipoh.test.",
        'pii' => [
            ['type' => 'labeled_pii_and_dob', 'value' => 'Subramaniam a/l Veerasamy'],
            ['type' => 'labeled_pii_and_dob', 'value' => '21/05/1963'],
            ['type' => 'malaysian_mykad', 'value' => '630521-08-5411'],
            ['type' => 'mrn_pid', 'value' => 'MRN-HKL99201'],
            ['type' => 'phone', 'value' => '012-4410922'],
            ['type' => 'email', 'value' => 'subra.v63@ipoh.test'],
        ],
        'clinical' => [
            ['type' => 'clinical_date', 'value' => '2026-09-02'],
            ['type' => 'bp_ratio', 'value' => '138/82'],
            ['type' => 'six_digit_count', 'value' => '225000'],
            ['type' => 'clinical_inequality', 'value' => 'eGFR >60 mL/min'],
            ['type' => 'lab_numeric', 'value' => '98 umol/L'],
        ],
    ],
    [
        'id' => 55, 'specialty' => 'Geriatrics',
        'profile' => ['name' => 'Wu Lian Mei', 'national_id' => '520815-07-5082', 'phone' => '04-2225333', 'email' => 'lianmei.wu@penang.test'],
        'text' => "Geriatric Memory & Falls Clinic — 2026-08-24\nDOB: 15/08/1952 | MyKad: 520815-07-5082 | UHID-520815\nWu reports stable gait; Wu scored 26/30 on MMSE.\nVitals: Supine BP 154/86 mmHg, Standing BP 146/82 mmHg (no orthostatic drop), Hb 11.9 g/dL.\nRx: Tab Amlodipine 5mg OD, Tab Calcium/Vitamin D3 BD.\nPhone: 04-2225333 | lianmei.wu@penang.test\nBrought by caregiver Elaine Tan.",
        'pii' => [
            ['type' => 'labeled_pii_and_dob', 'value' => '15/08/1952'],
            ['type' => 'malaysian_mykad', 'value' => '520815-07-5082'],
            ['type' => 'mrn_pid', 'value' => 'UHID-520815'],
            ['type' => 'unlabeled_patient_name', 'value' => 'Wu'],
            ['type' => 'phone', 'value' => '04-2225333'],
            ['type' => 'email', 'value' => 'lianmei.wu@penang.test'],
            ['type' => 'unlabeled_third_party_name', 'value' => 'Elaine Tan'],
        ],
        'clinical' => [
            ['type' => 'clinical_date', 'value' => '2026-08-24'],
            ['type' => 'bp_ratio', 'value' => '154/86'],
            ['type' => 'bp_ratio', 'value' => '146/82'],
            ['type' => 'lab_numeric', 'value' => '11.9 g/dL'],
            ['type' => 'medication_dosage', 'value' => 'Amlodipine 5mg OD'],
        ],
    ],
    [
        'id' => 56, 'specialty' => 'Surgery',
        'profile' => ['name' => 'Mohd Khairul bin Nizam', 'national_id' => '801105-01-5629', 'phone' => '+6017-8903341', 'email' => 'khairul.n80@jb.test'],
        'text' => "Surgical Wound Review — Post-op Day 4 (2026-09-10)\nReg No: REG-HSJ44821 | NRIC: 801105-01-5629\nMohd Khairul afebrile post laparoscopic cholecystectomy; port sites clean and dry.\nLabs: CRP <5 mg/L, WBC 7.4 x10^9/L, Platelets 284000 /uL, BP 126/78 mmHg. RN verified staples intact.\nRx: Tab Paracetamol 1000mg QID PRN.\nTel: +6017-8903341 | khairul.n80@jb.test.",
        'pii' => [
            ['type' => 'labeled_pii_and_dob', 'value' => 'REG-HSJ44821'],
            ['type' => 'malaysian_mykad', 'value' => '801105-01-5629'],
            ['type' => 'unlabeled_patient_name', 'value' => 'Mohd Khairul'],
            ['type' => 'phone', 'value' => '+6017-8903341'],
            ['type' => 'email', 'value' => 'khairul.n80@jb.test'],
        ],
        'clinical' => [
            ['type' => 'clinical_date', 'value' => '2026-09-10'],
            ['type' => 'bp_ratio', 'value' => '126/78'],
            ['type' => 'six_digit_count', 'value' => '284000'],
            ['type' => 'clinical_inequality', 'value' => 'CRP <5 mg/L'],
            ['type' => 'clinical_acronym', 'value' => 'RN verified'],
            ['type' => 'medication_dosage', 'value' => 'Paracetamol 1000mg QID'],
        ],
    ],
    [
        'id' => 57, 'specialty' => 'Neurology',
        'profile' => ['name' => 'Vigneswaran a/l Balan', 'national_id' => '770409-10-5319', 'phone' => '019-8872134', 'email' => 'vignes.b77@selangor.test'],
        'text' => "Epilepsy Outpatient Clinic — 2026-09-05\nDOB: 09/04/1977 | MyKad: 770409-10-5319 | PID-770409\nVigneswaran seizure-free for 14 months.\nLabs: Sodium 139 mmol/L, ALT 28 U/L, BP 138/84 mmHg, Weight 76.4 kg.\nRx: Tab Levetiracetam 500mg BD.\nMobile: 019-8872134 | vignes.b77@selangor.test\nSeizure diary verified by wife Malini Devi.",
        'pii' => [
            ['type' => 'labeled_pii_and_dob', 'value' => '09/04/1977'],
            ['type' => 'malaysian_mykad', 'value' => '770409-10-5319'],
            ['type' => 'mrn_pid', 'value' => 'PID-770409'],
            ['type' => 'unlabeled_patient_name', 'value' => 'Vigneswaran'],
            ['type' => 'phone', 'value' => '019-8872134'],
            ['type' => 'email', 'value' => 'vignes.b77@selangor.test'],
            ['type' => 'unlabeled_third_party_name', 'value' => 'Malini Devi'],
        ],
        'clinical' => [
            ['type' => 'clinical_date', 'value' => '2026-09-05'],
            ['type' => 'bp_ratio', 'value' => '138/84'],
            ['type' => 'lab_numeric', 'value' => '139 mmol/L'],
            ['type' => 'medication_dosage', 'value' => 'Levetiracetam 500mg BD'],
        ],
    ],
    [
        'id' => 58, 'specialty' => 'Ophthalmology',
        'profile' => ['name' => 'Nur Syahirah binti Roslan', 'national_id' => '950918145622', 'phone' => '011-62349011', 'email' => 'syahirah.r95@kl.test'],
        'text' => "Glaucoma & Retina Clinic (12/09/2026)\nDOB: 18/09/1995 | IC No: 950918145622 | MRN-HKL95091\nNur Syahirah IOP 16 mmHg OD and 15 mmHg OS; OCT RNFL stable.\nHbA1c 6.9%, BP 118/74 mmHg.\nRx: Latanoprost 0.005% eye drops 1 drop ON OU.\nContact: 011-62349011 | syahirah.r95@kl.test\nVisual field performed by optometrist Vincent Yap.",
        'pii' => [
            ['type' => 'labeled_pii_and_dob', 'value' => '18/09/1995'],
            ['type' => 'malaysian_mykad', 'value' => '950918145622'],
            ['type' => 'mrn_pid', 'value' => 'MRN-HKL95091'],
            ['type' => 'unlabeled_patient_name', 'value' => 'Nur Syahirah'],
            ['type' => 'phone', 'value' => '011-62349011'],
            ['type' => 'email', 'value' => 'syahirah.r95@kl.test'],
            ['type' => 'unlabeled_third_party_name', 'value' => 'Vincent Yap'],
        ],
        'clinical' => [
            ['type' => 'clinical_date', 'value' => '12/09/2026'],
            ['type' => 'bp_ratio', 'value' => '118/74'],
            ['type' => 'lab_numeric', 'value' => '6.9%'],
            ['type' => 'medication_dosage', 'value' => 'Latanoprost 0.005%'],
        ],
    ],
    [
        'id' => 59, 'specialty' => 'Orthopedics',
        'profile' => ['name' => 'Tan Boon Keat', 'national_id' => '710630-07-5803', 'phone' => '+6012-4098871', 'email' => 'boonkeat.t@penang.test'],
        'text' => "Spine Clinic Review — 2026-09-06\nDOB: 30/06/1971 | MyKad: 710630-07-5803 | UHID-710630\nTan Boon Keat L4-L5 disc prolapse improving with physiotherapy.\nLabs: ESR <15 mm/hr, CRP <5 mg/L, Platelets 271000 /uL, BP 130/80 mmHg.\nRx: Tab Gabapentin 300mg ON, Tab Mecobalamin 500 mcg TDS.\nPhone: +6012-4098871 | boonkeat.t@penang.test\nTransport arranged by colleague Encik Razali.",
        'pii' => [
            ['type' => 'labeled_pii_and_dob', 'value' => '30/06/1971'],
            ['type' => 'malaysian_mykad', 'value' => '710630-07-5803'],
            ['type' => 'mrn_pid', 'value' => 'UHID-710630'],
            ['type' => 'unlabeled_patient_name', 'value' => 'Tan Boon Keat'],
            ['type' => 'phone', 'value' => '+6012-4098871'],
            ['type' => 'email', 'value' => 'boonkeat.t@penang.test'],
            ['type' => 'unlabeled_third_party_name', 'value' => 'Razali'],
        ],
        'clinical' => [
            ['type' => 'clinical_date', 'value' => '2026-09-06'],
            ['type' => 'bp_ratio', 'value' => '130/80'],
            ['type' => 'six_digit_count', 'value' => '271000'],
            ['type' => 'clinical_inequality', 'value' => 'ESR <15 mm/hr'],
            ['type' => 'clinical_inequality', 'value' => 'CRP <5 mg/L'],
            ['type' => 'medication_dosage', 'value' => 'Gabapentin 300mg ON'],
        ],
    ],
    [
        'id' => 60, 'specialty' => 'Hematology',
        'profile' => ['name' => 'Hafizah binti Sulaiman', 'national_id' => '880127-12-5190', 'phone' => '014-7782301', 'email' => 'hafizah.s88@sabah.test'],
        'text' => "Thrombosis Clinic — Month 3 (2026-09-13)\nDOB: 27/01/1988 | NRIC: 880127-12-5190 | PAT-880127\nHafizah completed 3 months anticoagulation for provoked DVT.\nLabs: D-dimer <0.5 mg/L, INR 1.1, Platelets 239000 /uL, BP 122/76 mmHg.\nPlan: Stop Apixaban 5mg BD after venous Doppler review.\nTel: 014-7782301 | hafizah.s88@sabah.test\nUltrasonography signed off by Dr. Bernard Wong.",
        'pii' => [
            ['type' => 'labeled_pii_and_dob', 'value' => '27/01/1988'],
            ['type' => 'malaysian_mykad', 'value' => '880127-12-5190'],
            ['type' => 'mrn_pid', 'value' => 'PAT-880127'],
            ['type' => 'unlabeled_patient_name', 'value' => 'Hafizah'],
            ['type' => 'phone', 'value' => '014-7782301'],
            ['type' => 'email', 'value' => 'hafizah.s88@sabah.test'],
            ['type' => 'unlabeled_third_party_name', 'value' => 'Bernard Wong'],
        ],
        'clinical' => [
            ['type' => 'clinical_date', 'value' => '2026-09-13'],
            ['type' => 'bp_ratio', 'value' => '122/76'],
            ['type' => 'six_digit_count', 'value' => '239000'],
            ['type' => 'clinical_inequality', 'value' => 'D-dimer <0.5 mg/L'],
            ['type' => 'medication_dosage', 'value' => 'Apixaban 5mg BD'],
        ],
    ],
];

$corpus = array_merge($corpus, $adversarial20);

function evaluate_mode(array $corpus, bool $useProfileTokens): array {
    $tp = 0;
    $fn = 0;
    $fp = 0;
    $tnClinical = 0;
    $byPiiType = [];
    $byClinType = [];
    $missedExamples = [];
    $overRedactedExamples = [];
    $latenciesUs = [];
    $redactedByNoteId = [];

    foreach ($corpus as $note) {
        $tokens = $useProfileTokens ? build_profile_pii_tokens($note['profile']) : [];

        $t0 = hrtime(true);
        $redacted = strip_pii_for_ai($note['text'], $tokens);
        $t1 = hrtime(true);
        $latenciesUs[] = ($t1 - $t0) / 1e3;
        $redactedByNoteId[(string)$note['id']] = $redacted;

        foreach ($note['pii'] as $item) {
            $type = $item['type'];
            if (!isset($byPiiType[$type])) {
                $byPiiType[$type] = ['total' => 0, 'tp' => 0, 'fn' => 0];
            }
            $byPiiType[$type]['total']++;
            if (is_pii_redacted_strict($redacted, $type, $item['value'])) {
                $tp++;
                $byPiiType[$type]['tp']++;
            } else {
                $fn++;
                $byPiiType[$type]['fn']++;
                $missedExamples[] = ['note_id' => $note['id'], 'type' => $type, 'value' => $item['value']];
            }
        }

        foreach ($note['clinical'] as $clin) {
            $ctype = $clin['type'];
            if (!isset($byClinType[$ctype])) {
                $byClinType[$ctype] = ['total' => 0, 'preserved' => 0, 'over_redacted' => 0];
            }
            $byClinType[$ctype]['total']++;
            if (is_clinical_preserved_strict($redacted, $clin['value'])) {
                $tnClinical++;
                $byClinType[$ctype]['preserved']++;
            } else {
                $fp++;
                $byClinType[$ctype]['over_redacted']++;
                $overRedactedExamples[] = ['note_id' => $note['id'], 'type' => $ctype, 'value' => $clin['value']];
            }
        }
    }

    $precision = ($tp + $fp) > 0 ? $tp / ($tp + $fp) : 0.0;
    $recall = ($tp + $fn) > 0 ? $tp / ($tp + $fn) : 0.0;
    $f1 = ($precision + $recall) > 0 ? (2.0 * $precision * $recall) / ($precision + $recall) : 0.0;
    $f2 = ($precision + $recall) > 0 ? (5.0 * $precision * $recall) / (4.0 * $precision + $recall) : 0.0;
    $totalClinical = $tnClinical + $fp;
    $clinPreservationPct = $totalClinical > 0 ? ($tnClinical / $totalClinical) * 100.0 : 0.0;

    foreach ($byPiiType as $k => $v) {
        $byPiiType[$k]['recall_pct'] = round(($v['tp'] / max(1, $v['total'])) * 100.0, 2);
        $byPiiType[$k]['ci_95'] = wilson_ci_95($v['tp'], $v['total']);
    }
    foreach ($byClinType as $k => $v) {
        $byClinType[$k]['preservation_pct'] = round(($v['preserved'] / max(1, $v['total'])) * 100.0, 2);
        $byClinType[$k]['ci_95'] = wilson_ci_95($v['preserved'], $v['total']);
    }

    sort($latenciesUs);
    $meanUs = array_sum($latenciesUs) / count($latenciesUs);
    $p95Us = $latenciesUs[(int)floor(0.95 * (count($latenciesUs) - 1))];

    $patTotal = 0;
    $patTp = 0;
    $tp3Total = 0;
    $tp3Tp = 0;
    foreach ($byPiiType as $k => $v) {
        if ($k === 'unlabeled_third_party_name') {
            $tp3Total += $v['total'];
            $tp3Tp += $v['tp'];
        } else {
            $patTotal += $v['total'];
            $patTp += $v['tp'];
        }
    }

    return [
        'mode' => $useProfileTokens ? 'deterministic_profile_plus_regex' : 'regex_only_ablation',
        'notes_evaluated' => count($corpus),
        'total_pii_entities' => $tp + $fn,
        'total_clinical_entities' => $totalClinical,
        'tp' => $tp,
        'fn_leaked_pii' => $fn,
        'fp_over_redacted_clinical' => $fp,
        'tn_preserved_clinical' => $tnClinical,
        'precision_pct' => round($precision * 100.0, 2),
        'precision_ci_95' => wilson_ci_95($tp, $tp + $fp),
        'recall_pct' => round($recall * 100.0, 2),
        'recall_ci_95' => wilson_ci_95($tp, $tp + $fn),
        'patient_owned_pii_tp' => $patTp,
        'patient_owned_pii_total' => $patTotal,
        'patient_owned_pii_recall_pct' => round(($patTp / max(1, $patTotal)) * 100.0, 2),
        'patient_owned_pii_ci_95' => wilson_ci_95($patTp, $patTotal),
        'third_party_pii_tp' => $tp3Tp,
        'third_party_pii_total' => $tp3Total,
        'third_party_pii_recall_pct' => round(($tp3Tp / max(1, $tp3Total)) * 100.0, 2),
        'third_party_pii_ci_95' => wilson_ci_95($tp3Tp, $tp3Total),
        'f1_pct' => round($f1 * 100.0, 2),
        'f2_pct' => round($f2 * 100.0, 2),
        'clinical_value_preservation_pct' => round($clinPreservationPct, 2),
        'clinical_preservation_ci_95' => wilson_ci_95($tnClinical, $totalClinical),
        'latency_us_per_note' => [
            'mean' => round($meanUs, 2),
            'p95' => round($p95Us, 2),
        ],
        'pii_by_category' => $byPiiType,
        'clinical_by_category' => $byClinType,
        'missed_pii_examples' => $missedExamples,
        'over_redacted_examples' => $overRedactedExamples,
        'redacted_outputs' => $redactedByNoteId,
    ];
}

// Warmup PCRE JIT cache
for ($w = 0; $w < 15; $w++) {
    strip_pii_for_ai($corpus[0]['text'], build_profile_pii_tokens($corpus[0]['profile']));
}

$fullEval = evaluate_mode($corpus, true);
$regexEval = evaluate_mode($corpus, false);

$resultsDir = $repoRoot . '/research_paper/benchmarks/results';
if (!is_dir($resultsDir)) mkdir($resultsDir, 0775, true);

// Persist 60-note synthetic corpus cleanly
file_put_contents(
    $dataDir . '/synthetic_malaysian_clinical_corpus_60.json',
    json_encode([
        'description' => 'Synthetic 60-note Malaysian clinical corpus across 14 specialties (0% real patient data; strict token-level PII & clinical-preservation evaluation).',
        'note_count' => count($corpus),
        'notes' => $corpus,
    ], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n"
);

// Export full PHP deterministic outputs for Python hybrid evaluation (separate helper file)
file_put_contents(
    $resultsDir . '/03_php_deterministic_outputs_60.json',
    json_encode([
        'deterministic_profile_plus_regex' => $fullEval['redacted_outputs'],
        'regex_only_ablation' => $regexEval['redacted_outputs'],
        'deterministic_latency_us' => $fullEval['latency_us_per_note'],
        'regex_only_latency_us' => $regexEval['latency_us_per_note'],
    ], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n"
);

unset($fullEval['redacted_outputs'], $regexEval['redacted_outputs']);

$report = [
    'benchmark' => '03_pii_redaction_and_clinical_preservation_60note_rev2',
    'timestamp_utc' => gmdate('Y-m-d\TH:i:s\Z'),
    'corpus_file' => 'research_paper/benchmarks/data/synthetic_malaysian_clinical_corpus_60.json',
    'strict_token_level_scoring' => true,
    'deterministic_profile_plus_regex' => $fullEval,
    'regex_only_ablation' => $regexEval,
];

file_put_contents(
    $resultsDir . '/03_pii_benchmark.json',
    json_encode($report, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n"
);

foreach ([$fullEval, $regexEval] as $ev) {
    fprintf(
        STDERR,
        "[PII %-32s] TP=%d/%d FN=%d FP=%d | Prec=%.2f%% Rec=%.2f%% [%.2f,%.2f] | Pat-Own=%d/%d (%.2f%%) | 3rdParty=%d/%d (%.2f%%) | ClinPres=%d/%d (%.2f%%) | Lat=%.1f us\n",
        $ev['mode'],
        $ev['tp'], $ev['total_pii_entities'], $ev['fn_leaked_pii'], $ev['fp_over_redacted_clinical'],
        $ev['precision_pct'], $ev['recall_pct'], $ev['recall_ci_95']['low_pct'], $ev['recall_ci_95']['high_pct'],
        $ev['patient_owned_pii_tp'], $ev['patient_owned_pii_total'], $ev['patient_owned_pii_recall_pct'],
        $ev['third_party_pii_tp'], $ev['third_party_pii_total'], $ev['third_party_pii_recall_pct'],
        $ev['tn_preserved_clinical'], $ev['total_clinical_entities'], $ev['clinical_value_preservation_pct'],
        $ev['latency_us_per_note']['mean']
    );
    if (!empty($ev['over_redacted_examples'])) {
        fprintf(STDERR, "  Over-redacted: %s\n", json_encode($ev['over_redacted_examples']));
    }
    if (!empty($ev['missed_pii_examples']) && count($ev['missed_pii_examples']) <= 25) {
        fprintf(STDERR, "  Missed PII (%d): %s\n", count($ev['missed_pii_examples']), json_encode($ev['missed_pii_examples']));
    }
}
echo "Saved 60-note corpus and 03_pii_benchmark.json successfully.\n";
