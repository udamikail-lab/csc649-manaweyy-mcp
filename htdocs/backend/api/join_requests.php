<?php
// backend/api/join_requests.php

require_once __DIR__ . '/../config/db.php';

require_once __DIR__ . '/../helpers/session.php';
start_app_session($pdo);

header('Content-Type: application/json');

function response_json($success, $data = [], $status = 200) {
    http_response_code($status);
    echo json_encode(array_merge(["success" => $success], $data));
    exit;
}

function input_json() {
    $raw = file_get_contents("php://input");
    $data = json_decode($raw, true);
    return is_array($data) ? $data : [];
}

function require_login_user_id() {
    if (empty($_SESSION['user_id'])) {
        response_json(false, ["message" => "Please login first"], 401);
    }

    return (int) $_SESSION['user_id'];
}

function get_workspace_role(PDO $pdo, int $workspaceId, int $userId) {
    $stmt = $pdo->prepare("
        SELECT role 
        FROM workspace_users
        WHERE workspace_id = ?
        AND user_id = ?
        AND status = 'Active'
        LIMIT 1
    ");
    $stmt->execute([$workspaceId, $userId]);
    $row = $stmt->fetch();

    return $row['role'] ?? null;
}

function require_admin_or_owner(PDO $pdo, int $workspaceId, int $userId) {
    $role = get_workspace_role($pdo, $workspaceId, $userId);

    if (!in_array($role, ['Owner', 'Admin'], true)) {
        response_json(false, ["message" => "Admin access only"], 403);
    }

    return $role;
}

$userId = require_login_user_id();
$method = $_SERVER['REQUEST_METHOD'];

try {
    if ($method === 'GET') {
        $workspaceId = (int) ($_GET['workspace_id'] ?? 0);

        if ($workspaceId <= 0) {
            response_json(false, ["message" => "Workspace ID is required"], 422);
        }

        require_admin_or_owner($pdo, $workspaceId, $userId);

        $stmt = $pdo->prepare("
            SELECT 
                jr.request_id,
                jr.workspace_id,
                jr.user_id,
                jr.request_status,
                jr.requested_at,
                u.username,
                u.email,
                w.workspace_name,
                w.workspace_code,
                CONCAT(w.workspace_name, ' #', w.workspace_code) AS workspace_display_name
            FROM join_requests jr
            INNER JOIN users u ON u.user_id = jr.user_id
            INNER JOIN workspaces w ON w.workspace_id = jr.workspace_id
            WHERE jr.workspace_id = ?
            AND jr.request_status = 'Pending'
            ORDER BY jr.requested_at DESC
        ");
        $stmt->execute([$workspaceId]);

        response_json(true, [
            "requests" => $stmt->fetchAll()
        ]);
    }

    if ($method === 'POST') {
        $data = input_json();

        $workspaceName = trim($data['workspace_name'] ?? '');
        $workspaceCode = trim($data['workspace_code'] ?? '');

        $workspaceCode = str_replace('#', '', $workspaceCode);
        $workspaceCode = preg_replace('/\D/', '', $workspaceCode);
        $workspaceCode = str_pad($workspaceCode, 4, "0", STR_PAD_LEFT);

        if ($workspaceName === '') {
            response_json(false, ["message" => "Workspace name is required"], 422);
        }

        if ($workspaceCode === '' || strlen($workspaceCode) !== 4) {
            response_json(false, ["message" => "Workspace 4-digit code is required"], 422);
        }

        $stmt = $pdo->prepare("
            SELECT 
                workspace_id,
                workspace_name,
                workspace_code
            FROM workspaces
            WHERE LOWER(workspace_name) = LOWER(?)
            AND workspace_code = ?
            LIMIT 1
        ");
        $stmt->execute([$workspaceName, $workspaceCode]);
        $workspace = $stmt->fetch();

        if (!$workspace) {
            response_json(false, [
                "message" => "Workspace not found. Please check name and #4-digit code."
            ], 404);
        }

        $workspaceId = (int) $workspace['workspace_id'];

        $memberStmt = $pdo->prepare("
            SELECT workspace_user_id
            FROM workspace_users
            WHERE workspace_id = ?
            AND user_id = ?
            AND status = 'Active'
            LIMIT 1
        ");
        $memberStmt->execute([$workspaceId, $userId]);

        if ($memberStmt->fetch()) {
            response_json(false, [
                "message" => "You are already a member of this workspace"
            ], 409);
        }

        $pendingStmt = $pdo->prepare("
            SELECT request_id
            FROM join_requests
            WHERE workspace_id = ?
            AND user_id = ?
            AND request_status = 'Pending'
            LIMIT 1
        ");
        $pendingStmt->execute([$workspaceId, $userId]);

        if ($pendingStmt->fetch()) {
            response_json(false, [
                "message" => "You already have a pending request for this workspace"
            ], 409);
        }

        $insertStmt = $pdo->prepare("
            INSERT INTO join_requests
                (workspace_id, user_id, request_status, requested_at)
            VALUES
                (?, ?, 'Pending', NOW())
        ");
        $insertStmt->execute([$workspaceId, $userId]);

        response_json(true, [
            "message" => "Join request sent",
            "workspace" => [
                "workspace_id" => $workspaceId,
                "workspace_name" => $workspace['workspace_name'],
                "workspace_code" => $workspace['workspace_code'],
                "workspace_display_name" => $workspace['workspace_name'] . " #" . $workspace['workspace_code']
            ]
        ]);
    }

    if ($method === 'PUT') {
        $data = input_json();

        $requestId = (int) ($data['request_id'] ?? 0);
        $decision = trim($data['decision'] ?? '');

        if ($requestId <= 0) {
            response_json(false, ["message" => "Request ID is required"], 422);
        }

        if (!in_array($decision, ['Approved', 'Rejected'], true)) {
            response_json(false, ["message" => "Invalid decision"], 422);
        }

        $stmt = $pdo->prepare("
            SELECT 
                jr.request_id,
                jr.workspace_id,
                jr.user_id,
                jr.request_status,
                w.workspace_name,
                w.workspace_code
            FROM join_requests jr
            INNER JOIN workspaces w ON w.workspace_id = jr.workspace_id
            WHERE jr.request_id = ?
            LIMIT 1
        ");
        $stmt->execute([$requestId]);
        $request = $stmt->fetch();

        if (!$request) {
            response_json(false, ["message" => "Request not found"], 404);
        }

        if ($request['request_status'] !== 'Pending') {
            response_json(false, ["message" => "Request already processed"], 409);
        }

        $workspaceId = (int) $request['workspace_id'];
        $requestUserId = (int) $request['user_id'];

        require_admin_or_owner($pdo, $workspaceId, $userId);

        $pdo->beginTransaction();

        $updateStmt = $pdo->prepare("
            UPDATE join_requests
            SET 
                request_status = ?,
                responded_at = NOW(),
                responded_by = ?
            WHERE request_id = ?
        ");
        $updateStmt->execute([$decision, $userId, $requestId]);

        if ($decision === 'Approved') {
            $checkStmt = $pdo->prepare("
                SELECT workspace_user_id
                FROM workspace_users
                WHERE workspace_id = ?
                AND user_id = ?
                LIMIT 1
            ");
            $checkStmt->execute([$workspaceId, $requestUserId]);
            $existingMember = $checkStmt->fetch();

            if ($existingMember) {
                $activateStmt = $pdo->prepare("
                    UPDATE workspace_users
                    SET 
                        status = 'Active',
                        role = 'Staff'
                    WHERE workspace_id = ?
                    AND user_id = ?
                ");
                $activateStmt->execute([$workspaceId, $requestUserId]);
            } else {
                $insertMemberStmt = $pdo->prepare("
                    INSERT INTO workspace_users
                        (workspace_id, user_id, role, status, joined_at)
                    VALUES
                        (?, ?, 'Staff', 'Active', NOW())
                ");
                $insertMemberStmt->execute([$workspaceId, $requestUserId]);
            }
        }

        $pdo->commit();

        response_json(true, [
            "message" => "Request " . strtolower($decision)
        ]);
    }

    response_json(false, ["message" => "Method not allowed"], 405);

} catch (Throwable $e) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }

    response_json(false, [
        "message" => "Join request error",
        "error" => $e->getMessage()
    ], 500);
}
