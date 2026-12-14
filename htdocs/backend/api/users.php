<?php
require_once __DIR__ . '/../helpers/bootstrap.php';

$uid = require_login();
$method = $_SERVER['REQUEST_METHOD'];

function get_workspace_user(PDO $pdo, int $workspace_id, int $user_id) {
    $stmt = $pdo->prepare("
        SELECT 
            wu.workspace_user_id,
            wu.workspace_id,
            wu.user_id,
            wu.role,
            wu.status,
            u.username,
            u.email
        FROM workspace_users wu
        INNER JOIN users u ON u.user_id = wu.user_id
        WHERE wu.workspace_id = ?
        AND wu.user_id = ?
        AND wu.status = 'Active'
        LIMIT 1
    ");
    $stmt->execute([$workspace_id, $user_id]);
    return $stmt->fetch();
}

try {
    if ($method === 'GET') {
        $workspace_id = (int)($_GET['workspace_id'] ?? 0);

        require_admin($pdo, $workspace_id);

        $stmt = $pdo->prepare("
            SELECT 
                wu.user_id,
                u.username,
                u.email,
                wu.role,
                wu.status,
                wu.joined_at
            FROM workspace_users wu
            INNER JOIN users u ON u.user_id = wu.user_id
            WHERE wu.workspace_id = ?
            AND wu.status = 'Active'
            ORDER BY
                CASE wu.role
                    WHEN 'Owner' THEN 1
                    WHEN 'Admin' THEN 2
                    ELSE 3
                END,
                u.username ASC
        ");
        $stmt->execute([$workspace_id]);

        ok([
            'users' => $stmt->fetchAll()
        ]);
    }

    if ($method === 'PUT') {
        $data = input_json();

        $workspace_id = (int)($data['workspace_id'] ?? 0);
        $target_user_id = (int)($data['user_id'] ?? 0);
        $new_role = trim($data['role'] ?? '');

        require_admin($pdo, $workspace_id);

        if ($workspace_id <= 0 || $target_user_id <= 0) {
            fail('Workspace ID and User ID are required', 422);
        }

        if (!in_array($new_role, ['Staff', 'Admin'], true)) {
            fail('Invalid role. Role must be Staff or Admin.', 422);
        }

        $actor = get_workspace_user($pdo, $workspace_id, $uid);

        if (!$actor) {
            fail('Current user not found in workspace', 403);
        }

        $target = get_workspace_user($pdo, $workspace_id, $target_user_id);

        if (!$target) {
            fail('Target user not found in workspace', 404);
        }

        if ($target['role'] === 'Owner') {
            fail('Owner role cannot be changed', 403);
        }

        if ((int)$target_user_id === (int)$uid && $target['role'] === 'Admin' && $new_role === 'Staff') {
            fail('You cannot dismiss yourself as admin', 403);
        }

        $stmt = $pdo->prepare("
            UPDATE workspace_users
            SET role = ?
            WHERE workspace_id = ?
            AND user_id = ?
            AND status = 'Active'
            AND role <> 'Owner'
        ");
        $stmt->execute([
            $new_role,
            $workspace_id,
            $target_user_id
        ]);

        ok([], 'User role updated');
    }

    if ($method === 'DELETE') {
        $data = input_json();

        $workspace_id = (int)($data['workspace_id'] ?? 0);
        $target_user_id = (int)($data['user_id'] ?? 0);

        require_admin($pdo, $workspace_id);

        if ($workspace_id <= 0 || $target_user_id <= 0) {
            fail('Workspace ID and User ID are required', 422);
        }

        if ((int)$target_user_id === (int)$uid) {
            fail('You cannot remove yourself from this workspace', 403);
        }

        $target = get_workspace_user($pdo, $workspace_id, $target_user_id);

        if (!$target) {
            fail('Target user not found in workspace', 404);
        }

        if ($target['role'] === 'Owner') {
            fail('Owner cannot be removed', 403);
        }

        $stmt = $pdo->prepare("
            UPDATE workspace_users
            SET status = 'Inactive'
            WHERE workspace_id = ?
            AND user_id = ?
            AND role <> 'Owner'
        ");
        $stmt->execute([
            $workspace_id,
            $target_user_id
        ]);

        ok([], 'User removed from workspace');
    }

    fail('Method not allowed', 405);

} catch (Throwable $e) {
    fail('User management error', 500, [
        'error' => $e->getMessage()
    ]);
}