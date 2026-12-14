<?php
require_once __DIR__ . '/../helpers/bootstrap.php';
require_login();
if ($_SERVER['REQUEST_METHOD'] !== 'GET') fail('Method not allowed', 405);
$workspace_id = (int)($_GET['workspace_id'] ?? 0);
require_workspace_access($pdo, $workspace_id);

$counts = [];
$stmt = $pdo->prepare('SELECT COUNT(*) FROM files WHERE workspace_id = ?');
$stmt->execute([$workspace_id]);
$counts['total_files'] = (int)$stmt->fetchColumn();
foreach (['Available', 'Borrowed', 'Missing'] as $status) {
    $stmt = $pdo->prepare('SELECT COUNT(*) FROM files WHERE workspace_id = ? AND status = ?');
    $stmt->execute([$workspace_id, $status]);
    $counts[strtolower($status)] = (int)$stmt->fetchColumn();
}
$stmt = $pdo->prepare('SELECT COUNT(*) FROM locations WHERE workspace_id = ?');
$stmt->execute([$workspace_id]);
$counts['locations'] = (int)$stmt->fetchColumn();
$stmt = $pdo->prepare('SELECT COUNT(*) FROM join_requests WHERE workspace_id = ? AND request_status = "Pending"');
$stmt->execute([$workspace_id]);
$counts['pending_requests'] = (int)$stmt->fetchColumn();

$stmt = $pdo->prepare('
    SELECT m.*, f.file_name, au.username AS action_by_username, bu.username AS borrowed_by_username,
           fl.location_name AS from_location_name, tl.location_name AS to_location_name
    FROM movements m
    INNER JOIN files f ON f.file_id = m.file_id
    LEFT JOIN users au ON au.user_id = m.action_by
    LEFT JOIN users bu ON bu.user_id = m.borrowed_by
    LEFT JOIN locations fl ON fl.location_id = m.from_location_id
    LEFT JOIN locations tl ON tl.location_id = m.to_location_id
    WHERE m.workspace_id = ?
    ORDER BY m.created_at DESC
    LIMIT 5
');
$stmt->execute([$workspace_id]);
$recent = $stmt->fetchAll();
ok(['counts' => $counts, 'recent' => $recent]);
