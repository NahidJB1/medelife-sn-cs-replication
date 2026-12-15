<?php
error_reporting(E_ALL);
ini_set('display_errors', 0); 
header('Content-Type: application/json');

try {
    require_once 'db_connect.php';
    require_once __DIR__.'/angel_guard.php'; 

    $action = $_REQUEST['action'] ?? '';

    if ($action === 'search') {
        $name = $_GET['name'] ?? '';
        $name_param = '%' . $name . '%';
        // FIX: Added "role = 'patient'" constraint so doctors/pharmacies cannot be Angels
        $stmt = $conn->prepare("SELECT uid, name, profile_pic FROM users WHERE name LIKE ? AND role = 'patient' LIMIT 5");
        if(!$stmt) throw new Exception("Search Prepare Failed: " . $conn->error);
        
        $stmt->bind_param("s", $name_param);
        $stmt->execute();
        $result = $stmt->get_result();
        
        if ($result->num_rows > 0) {
            $users = $result->fetch_all(MYSQLI_ASSOC);
            echo json_encode(['status' => 'success', 'user' => $users[0], 'users' => $users]);
        } else {
            echo json_encode(['status' => 'error', 'message' => 'No patient account found with that name.']);
        }
    } 
    elseif ($action === 'send_request') {
        $req_uid = $_POST['requester_uid'] ?? '';
        $target_uid = $_POST['target_uid'] ?? '';
        $rel = $_POST['relationship'] ?? '';
        $phone = $_POST['phone'] ?? '';
        
        // 1. Check for Exact Duplicate Request (A to B only, allowing B to A)
        $check = $conn->prepare("SELECT id FROM angel_connections WHERE patient_uid=? AND angel_uid=?");
        if(!$check) throw new Exception("Check Prepare Failed: " . $conn->error);
        $check->bind_param("ss", $req_uid, $target_uid);
        $check->execute();
        if($check->get_result()->num_rows > 0) {
            echo json_encode(['status' => 'error', 'message' => 'You have already sent a request to this user.']);
            exit;
        }

        // 2. Enforce Max 3 Angels per Patient
        $check2 = $conn->prepare("SELECT COUNT(*) as count FROM angel_connections WHERE patient_uid=? AND status != 'declined'");
        $check2->bind_param("s", $req_uid);
        $check2->execute();
        $res2 = $check2->get_result()->fetch_assoc();
        if($res2['count'] >= 3) {
            echo json_encode(['status' => 'error', 'message' => 'You can only have a maximum of 3 Angels.']);
            exit;
        }

        // 3. Enforce Max 3 times being an Angel for someone else
        $check3 = $conn->prepare("SELECT COUNT(*) as count FROM angel_connections WHERE angel_uid=? AND status != 'declined'");
        $check3->bind_param("s", $target_uid);
        $check3->execute();
        $res3 = $check3->get_result()->fetch_assoc();
        if($res3['count'] >= 3) {
            echo json_encode(['status' => 'error', 'message' => 'This user is already an Angel for the maximum number of patients (3).']);
            exit;
        }

        $stmt = $conn->prepare("INSERT INTO angel_connections (patient_uid, angel_uid, relationship, phone_number, status) VALUES (?, ?, ?, ?, 'pending')");
        if(!$stmt) throw new Exception("Insert Prepare Failed: " . $conn->error);
        
        $stmt->bind_param("ssss", $req_uid, $target_uid, $rel, $phone);
        
        if ($stmt->execute()) {
            refresh_angel_conn_mac((int)$stmt->insert_id);
            audit_record_access($actor, $req_uid, 'angel_request_sent', (int)$stmt->insert_id ?: null);
            echo json_encode(['status' => 'success']);
        } else {
            throw new Exception("Insert failed: " . $stmt->error);
        }
    }
    elseif ($action === 'get_lists') {
        $uid = $_GET['uid'] ?? '';
        $response = ['active' => [], 'angel_to' => [], 'pending' => []];

        // 1. Active Angels 
        $stmt1 = $conn->prepare("SELECT a.id, a.relationship, a.phone_number, a.phone_number AS phone, u.name, u.profile_pic as pic FROM angel_connections a JOIN users u ON a.angel_uid = u.uid WHERE a.patient_uid = ? AND a.status = 'accepted'");
        if(!$stmt1) throw new Exception("Lists Prepare Failed (Active): " . $conn->error);
        $stmt1->bind_param("s", $uid);
        $stmt1->execute();
        $res1 = $stmt1->get_result();
        while($row = $res1->fetch_assoc()) { $response['active'][] = $row; }

        // 2. Angel To 
        $stmt2 = $conn->prepare("SELECT a.id, a.relationship, u.name, u.profile_pic as pic FROM angel_connections a JOIN users u ON a.patient_uid = u.uid WHERE a.angel_uid = ? AND a.status = 'accepted'");
        if(!$stmt2) throw new Exception("Lists Prepare Failed (To): " . $conn->error);
        $stmt2->bind_param("s", $uid);
        $stmt2->execute();
        $res2 = $stmt2->get_result();
        while($row = $res2->fetch_assoc()) { $response['angel_to'][] = $row; }

        // 3. Pending 
        $stmt3 = $conn->prepare("
            SELECT a.id, a.patient_uid as requester_uid, a.angel_uid as target_uid, 
            u1.name as requester_name, u1.profile_pic as req_pic,
            u2.name as target_name, u2.profile_pic as tar_pic
            FROM angel_connections a 
            JOIN users u1 ON a.patient_uid = u1.uid 
            JOIN users u2 ON a.angel_uid = u2.uid 
            WHERE (a.patient_uid = ? OR a.angel_uid = ?) AND a.status = 'pending'
        ");
        if(!$stmt3) throw new Exception("Lists Prepare Failed (Pending): " . $conn->error);
        $stmt3->bind_param("ss", $uid, $uid);
        $stmt3->execute();
        $res3 = $stmt3->get_result();
        while($row = $res3->fetch_assoc()) {
            $row['pic'] = ($row['target_uid'] == $uid) ? $row['req_pic'] : $row['tar_pic'];
            $response['pending'][] = $row;
        }

        echo json_encode($response);
    }
    elseif ($action === 'get_notifications') {
        $uid = $_GET['uid'] ?? '';
        
        $stmt1 = $conn->prepare("
            SELECT a.id, a.patient_uid as requester_uid, u.name as requester_name, 
                   'angel_request' as type, a.request_date, a.status 
            FROM angel_connections a 
            JOIN users u ON a.patient_uid = u.uid 
            WHERE a.angel_uid = ? AND a.status = 'pending'
        ");
        if(!$stmt1) throw new Exception("Notif Prepare Failed 1: " . $conn->error);
        $stmt1->bind_param("s", $uid);
        $stmt1->execute();
        $requests = [];
        $res1 = $stmt1->get_result();
        while($row = $res1->fetch_assoc()) { $requests[] = $row; }

        $stmt2 = $conn->prepare("
            SELECT a.id, a.angel_uid as angel_id, u.name as angel_name, 
                   'angel_accepted' as type, a.request_date, a.status 
            FROM angel_connections a 
            JOIN users u ON a.angel_uid = u.uid 
            WHERE a.patient_uid = ? AND a.status = 'accepted'
        ");
        if(!$stmt2) throw new Exception("Notif Prepare Failed 2: " . $conn->error);
        $stmt2->bind_param("s", $uid);
        $stmt2->execute();
        $accepted = [];
        $res2 = $stmt2->get_result();
        while($row = $res2->fetch_assoc()) { $accepted[] = $row; }

        echo json_encode(array_merge($requests, $accepted));
    }
    elseif (in_array($action, ['accept', 'decline', 'remove'])) {
        $id = $_POST['connection_id'] ?? 0;
        if($action === 'accept') {
            $stmt = $conn->prepare("UPDATE angel_connections SET status = 'accepted' WHERE id = ?");
        } else {
            $stmt = $conn->prepare("DELETE FROM angel_connections WHERE id = ?");
        }
        if(!$stmt) throw new Exception("Update/Delete Prepare Failed: " . $conn->error);
        
        $stmt->bind_param("i", $id);
        if ($stmt->execute()) {
            if ($action === 'accept') {
                refresh_angel_conn_mac((int)$id);
            }
            $patTarget = $c['patient_uid'] ?? $actor['uid'];
            if ($action === 'remove' && !empty($c['angel_uid'])) {
                revoke_emergency_access_grants((string)$patTarget, null, (string)$c['angel_uid']);
            }
            audit_record_access($actor, $patTarget, $action === 'accept' ? 'angel_accepted' : 'angel_removed', (int)$id, 'Mode4_ER', $action === 'accept' ? 'ALLOW_200' : 'DENY_403');
            echo json_encode(['status' => 'success']);
        } else {
            throw new Exception("Update/Delete failed: " . $stmt->error);
        }
    }
    elseif ($action === 'request_emergency') {
        $pat_uid = $_POST['patient_uid'] ?? '';
        $doc_uid = $_POST['doctor_uid'] ?? '';
        $doc_name = $_POST['doctor_name'] ?? '';

        // 1. Check if doctor is blocked (via tamper-evident blocked_doctors_mac)
        if (is_doctor_blocked($pat_uid, $doc_uid)) {
            audit_record_access($actor, $pat_uid, 'emergency_blocked', null, 'Doctor_Veto', 'DENY_403');
            echo json_encode(['status' => 'blocked']);
            exit;
        }

        // 2. Check if patient has any active Angels
        $checkAngels = $conn->prepare("SELECT id, patient_uid, angel_uid, status, conn_mac FROM angel_connections WHERE patient_uid=? AND status='accepted'");
        $checkAngels->bind_param("s", $pat_uid);
        $checkAngels->execute();
        $angRows = $checkAngels->get_result()->fetch_all(MYSQLI_ASSOC);
        $validAngel = false;
        foreach ($angRows as $ar) {
            if (angel_conn_mac_valid($ar)) { $validAngel = true; break; }
        }
        if (!$validAngel) {
            echo json_encode(['status' => 'no_angels']);
            exit;
        }

        // 3. PREVENT DUPLICATES: Check if a request is already pending
        $checkPending = $conn->prepare("SELECT id FROM emergency_requests WHERE patient_uid=? AND doctor_uid=? AND status='pending'");
        $checkPending->bind_param("ss", $pat_uid, $doc_uid);
        $checkPending->execute();
        if($checkPending->get_result()->num_rows > 0) {
            echo json_encode(['status' => 'already_pending']);
            exit;
        }

        // 4. Create Pending Request
        $stmt = $conn->prepare("INSERT INTO emergency_requests (patient_uid, doctor_uid, doctor_name) VALUES (?, ?, ?)");
        $stmt->bind_param("sss", $pat_uid, $doc_uid, $doc_name);
        $stmt->execute();
        audit_record_access($actor, $pat_uid, 'emergency_requested', (int)$stmt->insert_id ?: null);
        echo json_encode(['status' => 'success']);
    }
    elseif ($action === 'check_emergency') {
        $uid = $_GET['uid'] ?? '';
        $stmt = $conn->prepare("
            SELECT e.id, e.patient_uid, e.doctor_uid, e.doctor_name, u.name as patient_name 
            FROM emergency_requests e
            JOIN angel_connections a ON e.patient_uid = a.patient_uid
            JOIN users u ON e.patient_uid = u.uid
            WHERE a.angel_uid = ? AND a.status = 'accepted' AND e.status = 'pending'
        ");
        $stmt->bind_param("s", $uid);
        $stmt->execute();
        $requests = $stmt->get_result()->fetch_all(MYSQLI_ASSOC);
        echo json_encode(['status' => 'success', 'requests' => $requests]);
    }
    elseif ($action === 'resolve_emergency') {
        $req_id = $_POST['req_id'] ?? '';
        $status = $_POST['status'] ?? '';
        $doc_uid = $_POST['doctor_uid'] ?? '';
        $pat_uid = $_POST['patient_uid'] ?? '';

        // Update the request status
        $stmt = $conn->prepare("UPDATE emergency_requests SET status = ? WHERE id = ? AND status = 'pending'");
        $stmt->bind_param("si", $status, $req_id);
        $stmt->execute();

        if ($stmt->affected_rows > 0 && $status === 'approved') {
            ensure_emergency_grants_schema();
            $nowTs = time();
            $grantedAt = gmdate('Y-m-d H:i:s', $nowTs);
            $expiresAt = gmdate('Y-m-d H:i:s', $nowTs + 14400);
            $grantMac = policy_emergency_grant_mac($pat_uid, $doc_uid, (string)$actor['uid'], $expiresAt);
            db_query(
                'INSERT INTO emergency_access_grants (request_id, patient_uid, doctor_uid, approved_by_angel_uid, granted_at, expires_at, revoked_at, grant_mac)
                 VALUES (?, ?, ?, ?, ?, ?, NULL, ?)
                 ON DUPLICATE KEY UPDATE request_id=VALUES(request_id), approved_by_angel_uid=VALUES(approved_by_angel_uid), granted_at=VALUES(granted_at), expires_at=VALUES(expires_at), revoked_at=NULL, grant_mac=VALUES(grant_mac)',
                [(int)$req_id ?: null, $pat_uid, $doc_uid, $actor['uid'], $grantedAt, $expiresAt, $grantMac]
            );
        }
        audit_record_access($actor, $pat_uid, $status === 'approved' ? 'emergency_approved' : 'emergency_declined', (int)$req_id ?: null, 'Mode4_ER', $status === 'approved' ? 'ALLOW_200' : 'DENY_403');
        echo json_encode(['status' => 'success', 'expires_in_hours' => $status === 'approved' ? 4 : null]);
    }
    elseif ($action === 'revoke_emergency') {
        $pat_uid = text_input($_POST['patient_uid'] ?? '', 100, true);
        $doc_uid = text_input($_POST['doctor_uid'] ?? '', 100, false);
        revoke_emergency_access_grants($pat_uid, $doc_uid !== '' ? $doc_uid : null);
        audit_record_access($actor, $pat_uid, 'emergency_revoked', null, 'Mode4_ER', 'DENY_403');
        echo json_encode(['status' => 'success']);
    }
    elseif ($action === 'block_doctor') {
        $pat_uid = $_POST['patient_uid'] ?? '';
        $doc_uid = $_POST['doctor_uid'] ?? '';
        $stmt = $conn->prepare("INSERT INTO blocked_doctors (patient_uid, doctor_uid) VALUES (?, ?)");
        $stmt->bind_param("ss", $pat_uid, $doc_uid);
        $stmt->execute();
        refresh_blocked_doctors_mac($pat_uid);
        audit_record_access($actor, $pat_uid, 'doctor_blocked', null, 'Doctor_Veto', 'DENY_403');
        echo json_encode(['status' => 'success']);
    }
    else {
        // THIS MUST ALWAYS BE LAST
        echo json_encode(['status' => 'error', 'message' => 'Invalid action provided.']);
    }

} catch (Throwable $e) {
    http_response_code(500); 
    echo json_encode(['status' => 'error', 'message' => 'The request could not be completed.']);
}
?>