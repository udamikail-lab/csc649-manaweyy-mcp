<?php
require_once __DIR__ . '/../helpers/bootstrap.php';

$uid = require_login();

if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
    fail('Method not allowed', 405);
}

$workspace_id = (int)($_GET['workspace_id'] ?? 0);
$file_id = isset($_GET['file_id']) ? (int)$_GET['file_id'] : 0;

require_workspace_access($pdo, $workspace_id);
// Global movement log is admin only.
// Normal staff can only view history through a specific file.
if ($file_id <= 0) {
    require_admin($pdo, $workspace_id);
}
try {
    $params = [$workspace_id];

    $where = "
        WHERE m.workspace_id = ?
    ";

    if ($file_id > 0) {
        $where .= "
            AND m.file_id = ?
        ";
        $params[] = $file_id;
    }

    $stmt = $pdo->prepare("
        SELECT
            m.movement_id,
            m.workspace_id,
            m.file_id,
            m.action,
            m.from_location_id,
            m.to_location_id,
            m.action_by,
            m.borrowed_by,
            m.remarks,
            m.created_at,

            f.file_name,

            fl.location_name AS from_location_name,
            tl.location_name AS to_location_name,

            au.username AS action_by_username,
            bu.username AS borrowed_by_username

        FROM movements m
        INNER JOIN files f ON f.file_id = m.file_id
        LEFT JOIN locations fl ON fl.location_id = m.from_location_id
        LEFT JOIN locations tl ON tl.location_id = m.to_location_id
        LEFT JOIN users au ON au.user_id = m.action_by
        LEFT JOIN users bu ON bu.user_id = m.borrowed_by

        $where

        ORDER BY m.created_at DESC, m.movement_id DESC
    ");

    $stmt->execute($params);
    $movements = $stmt->fetchAll();

    ok([
        'movements' => $movements
    ]);

} catch (Throwable $e) {
    fail('Failed to load movement log', 500, [
        'error' => $e->getMessage()
    ]);
}