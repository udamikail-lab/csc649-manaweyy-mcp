<?php
// backend/api/workspaces.php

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

function require_owner(PDO $pdo, int $workspaceId, int $userId) {
    $role = get_workspace_role($pdo, $workspaceId, $userId);

    if ($role !== 'Owner') {
        response_json(false, [
            "message" => "Only workspace owner can perform this action"
        ], 403);
    }

    return true;
}

function generate_workspace_code(PDO $pdo, string $workspaceName) {
    for ($i = 0; $i < 100; $i++) {
        $code = str_pad((string) random_int(0, 9999), 4, "0", STR_PAD_LEFT);

        $stmt = $pdo->prepare("
            SELECT workspace_id 
            FROM workspaces 
            WHERE LOWER(workspace_name) = LOWER(?) 
            AND workspace_code = ?
            LIMIT 1
        ");
        $stmt->execute([$workspaceName, $code]);

        if (!$stmt->fetch()) {
            return $code;
        }
    }

    response_json(false, [
        "message" => "Unable to generate workspace code. Please try again."
    ], 500);
}

function permanently_delete_workspace(PDO $pdo, int $workspaceId) {
    // Order matters because of foreign keys.
    $stmt = $pdo->prepare("DELETE FROM movements WHERE workspace_id = ?");
    $stmt->execute([$workspaceId]);

    $stmt = $pdo->prepare("DELETE FROM files WHERE workspace_id = ?");
    $stmt->execute([$workspaceId]);

    // Break self-reference first.
    $stmt = $pdo->prepare("UPDATE locations SET parent_location_id = NULL WHERE workspace_id = ?");
    $stmt->execute([$workspaceId]);

    $stmt = $pdo->prepare("DELETE FROM locations WHERE workspace_id = ?");
    $stmt->execute([$workspaceId]);

    $stmt = $pdo->prepare("DELETE FROM join_requests WHERE workspace_id = ?");
    $stmt->execute([$workspaceId]);

    $stmt = $pdo->prepare("DELETE FROM workspace_users WHERE workspace_id = ?");
    $stmt->execute([$workspaceId]);

    $stmt = $pdo->prepare("DELETE FROM workspaces WHERE workspace_id = ?");
    $stmt->execute([$workspaceId]);
}

function purge_expired_deleted_workspaces(PDO $pdo) {
    $stmt = $pdo->prepare("
        SELECT workspace_id
        FROM workspaces
        WHERE workspace_status = 'PendingDeletion'
        AND delete_effective_at IS NOT NULL
        AND delete_effective_at <= NOW()
    ");
    $stmt->execute();
    $expired = $stmt->fetchAll();

    foreach ($expired as $row) {
        $workspaceId = (int) $row['workspace_id'];

        $pdo->beginTransaction();

        try {
            permanently_delete_workspace($pdo, $workspaceId);
            $pdo->commit();
        } catch (Throwable $e) {
            $pdo->rollBack();
            // Continue checking other workspaces. Do not expose this to normal users here.
        }
    }
}

$userId = require_login_user_id();
$method = $_SERVER['REQUEST_METHOD'];

try {
    // Lazy cleanup. Permanent deletion happens after 14 days when API is accessed.
    purge_expired_deleted_workspaces($pdo);

    if ($method === 'GET') {
        $stmt = $pdo->prepare("
            SELECT 
                w.workspace_id,
                w.workspace_name,
                w.workspace_code,
                CONCAT(w.workspace_name, ' #', w.workspace_code) AS workspace_display_name,
                w.workspace_status,
                w.delete_requested_at,
                w.delete_effective_at,
                w.delete_requested_by,
                du.username AS delete_requested_by_username,
                w.created_by,
                wu.role,
                CASE WHEN w.created_by = ? THEN 1 ELSE 0 END AS is_creator
            FROM workspace_users wu
            INNER JOIN workspaces w ON w.workspace_id = wu.workspace_id
            LEFT JOIN users du ON du.user_id = w.delete_requested_by
            WHERE wu.user_id = ?
            AND wu.status = 'Active'
            AND w.workspace_status IN ('Active', 'PendingDeletion')
            ORDER BY 
                CASE WHEN w.workspace_status = 'PendingDeletion' THEN 1 ELSE 0 END,
                w.workspace_name ASC,
                w.workspace_code ASC
        ");
        $stmt->execute([$userId, $userId]);
        $workspaces = $stmt->fetchAll();

        $pendingStmt = $pdo->prepare("
            SELECT 
                jr.request_id,
                jr.workspace_id,
                jr.request_status,
                jr.requested_at,
                w.workspace_name,
                w.workspace_code,
                CONCAT(w.workspace_name, ' #', w.workspace_code) AS workspace_display_name
            FROM join_requests jr
            INNER JOIN workspaces w ON w.workspace_id = jr.workspace_id
            WHERE jr.user_id = ?
            AND jr.request_status = 'Pending'
            AND w.workspace_status = 'Active'
            ORDER BY jr.requested_at DESC
        ");
        $pendingStmt->execute([$userId]);
        $pendingRequests = $pendingStmt->fetchAll();

        response_json(true, [
            "workspaces" => $workspaces,
            "pending_requests" => $pendingRequests
        ]);
    }

    if ($method === 'POST') {
        $data = input_json();

        $workspaceName = trim($data['workspace_name'] ?? '');

        if ($workspaceName === '') {
            response_json(false, ["message" => "Workspace name is required"], 422);
        }

        if (strlen($workspaceName) > 150) {
            response_json(false, ["message" => "Workspace name is too long"], 422);
        }

        $workspaceCode = generate_workspace_code($pdo, $workspaceName);

        $pdo->beginTransaction();

        $stmt = $pdo->prepare("
            INSERT INTO workspaces 
                (workspace_name, workspace_code, workspace_status, created_by, created_at)
            VALUES 
                (?, ?, 'Active', ?, NOW())
        ");
        $stmt->execute([$workspaceName, $workspaceCode, $userId]);

        $workspaceId = (int) $pdo->lastInsertId();

        $memberStmt = $pdo->prepare("
            INSERT INTO workspace_users 
                (workspace_id, user_id, role, status, joined_at)
            VALUES 
                (?, ?, 'Owner', 'Active', NOW())
        ");
        $memberStmt->execute([$workspaceId, $userId]);

        $pdo->commit();

        response_json(true, [
            "message" => "Workspace created",
            "workspace" => [
                "workspace_id" => $workspaceId,
                "workspace_name" => $workspaceName,
                "workspace_code" => $workspaceCode,
                "workspace_display_name" => $workspaceName . " #" . $workspaceCode,
                "workspace_status" => "Active",
                "role" => "Owner",
                "is_creator" => 1
            ]
        ]);
    }

    if ($method === 'PUT') {
        $data = input_json();

        $workspaceId = (int) ($data['workspace_id'] ?? 0);
        $action = trim($data['action'] ?? '');

        if ($workspaceId <= 0) {
            response_json(false, ["message" => "Workspace ID is required"], 422);
        }

        require_owner($pdo, $workspaceId, $userId);

        if ($action === 'reopen') {
            $stmt = $pdo->prepare("
                SELECT workspace_id, workspace_status
                FROM workspaces
                WHERE workspace_id = ?
                LIMIT 1
            ");
            $stmt->execute([$workspaceId]);
            $workspace = $stmt->fetch();

            if (!$workspace) {
                response_json(false, ["message" => "Workspace not found"], 404);
            }

            if ($workspace['workspace_status'] !== 'PendingDeletion') {
                response_json(false, ["message" => "Workspace is not scheduled for deletion"], 409);
            }

            $stmt = $pdo->prepare("
                UPDATE workspaces
                SET 
                    workspace_status = 'Active',
                    delete_requested_at = NULL,
                    delete_effective_at = NULL,
                    delete_requested_by = NULL
                WHERE workspace_id = ?
            ");
            $stmt->execute([$workspaceId]);

            response_json(true, [
                "message" => "Workspace reopened successfully"
            ]);
        }

        // Normal workspace name update.
        $workspaceName = trim($data['workspace_name'] ?? '');

        if ($workspaceName === '') {
            response_json(false, ["message" => "Workspace name is required"], 422);
        }

        if (strlen($workspaceName) > 150) {
            response_json(false, ["message" => "Workspace name is too long"], 422);
        }

        $stmt = $pdo->prepare("
            SELECT workspace_code
            FROM workspaces
            WHERE workspace_id = ?
            LIMIT 1
        ");
        $stmt->execute([$workspaceId]);
        $existing = $stmt->fetch();

        if (!$existing) {
            response_json(false, ["message" => "Workspace not found"], 404);
        }

        $stmt = $pdo->prepare("
            SELECT workspace_id
            FROM workspaces
            WHERE LOWER(workspace_name) = LOWER(?)
            AND workspace_code = ?
            AND workspace_id <> ?
            LIMIT 1
        ");
        $stmt->execute([$workspaceName, $existing['workspace_code'], $workspaceId]);

        if ($stmt->fetch()) {
            response_json(false, [
                "message" => "Another workspace already uses this name and code"
            ], 409);
        }

        $stmt = $pdo->prepare("
            UPDATE workspaces
            SET workspace_name = ?
            WHERE workspace_id = ?
            AND workspace_status = 'Active'
        ");
        $stmt->execute([$workspaceName, $workspaceId]);

        response_json(true, [
            "message" => "Workspace updated"
        ]);
    }

    if ($method === 'DELETE') {
        $data = input_json();

        $workspaceId = (int) ($data['workspace_id'] ?? 0);

        if ($workspaceId <= 0) {
            response_json(false, ["message" => "Workspace ID is required"], 422);
        }

        require_owner($pdo, $workspaceId, $userId);

        $stmt = $pdo->prepare("
            SELECT workspace_id, workspace_name, workspace_code, workspace_status, delete_effective_at
            FROM workspaces
            WHERE workspace_id = ?
            LIMIT 1
        ");
        $stmt->execute([$workspaceId]);
        $workspace = $stmt->fetch();

        if (!$workspace) {
            response_json(false, ["message" => "Workspace not found"], 404);
        }

        if ($workspace['workspace_status'] === 'PendingDeletion') {
            response_json(true, [
                "message" => "Workspace is already scheduled for deletion",
                "delete_effective_at" => $workspace['delete_effective_at']
            ]);
        }

        $stmt = $pdo->prepare("
            UPDATE workspaces
            SET 
                workspace_status = 'PendingDeletion',
                delete_requested_at = NOW(),
                delete_effective_at = DATE_ADD(NOW(), INTERVAL 14 DAY),
                delete_requested_by = ?
            WHERE workspace_id = ?
            AND workspace_status = 'Active'
        ");
        $stmt->execute([$userId, $workspaceId]);

        $stmt = $pdo->prepare("
            SELECT delete_effective_at
            FROM workspaces
            WHERE workspace_id = ?
            LIMIT 1
        ");
        $stmt->execute([$workspaceId]);
        $updated = $stmt->fetch();

        response_json(true, [
            "message" => "Workspace scheduled for deletion",
            "delete_effective_at" => $updated['delete_effective_at'] ?? null
        ]);
    }

    response_json(false, ["message" => "Method not allowed"], 405);

} catch (Throwable $e) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }

    response_json(false, [
        "message" => "Workspace error",
        "error" => $e->getMessage()
    ], 500);
}
