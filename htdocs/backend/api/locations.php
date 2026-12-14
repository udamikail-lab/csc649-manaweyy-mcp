<?php
require_once __DIR__ . '/../helpers/bootstrap.php';
$uid = require_login();
$method = $_SERVER['REQUEST_METHOD'];

if ($method === 'GET') {
    $workspace_id = (int)($_GET['workspace_id'] ?? 0);
    require_workspace_access($pdo, $workspace_id);
    $stmt = $pdo->prepare('
        SELECT l.*, p.location_name AS parent_location_name,
               (SELECT COUNT(*) FROM files f WHERE f.location_id = l.location_id) AS file_count
        FROM locations l
        LEFT JOIN locations p ON p.location_id = l.parent_location_id
        WHERE l.workspace_id = ?
        ORDER BY l.parent_location_id IS NOT NULL, l.location_name
    ');
    $stmt->execute([$workspace_id]);
    ok(['locations' => $stmt->fetchAll()]);
}

if ($method === 'POST') {
    $data = input_json();
    $workspace_id = (int)($data['workspace_id'] ?? 0);
    require_admin($pdo, $workspace_id);
    $name = clean_str($data['location_name'] ?? '', 150);
    $type = $data['location_type'] ?? 'Room';
    $parent = !empty($data['parent_location_id']) ? (int)$data['parent_location_id'] : null;
    if ($name === '') fail('Location name is required');
    if (!in_array($type, ['Room', 'Cabinet', 'Shelf'], true)) fail('Invalid location type');

    if ($parent) {
        $stmt = $pdo->prepare('SELECT location_id FROM locations WHERE location_id = ? AND workspace_id = ?');
        $stmt->execute([$parent, $workspace_id]);
        if (!$stmt->fetch()) fail('Parent location not found');
    }

    $stmt = $pdo->prepare('INSERT INTO locations (workspace_id, location_name, location_type, parent_location_id) VALUES (?, ?, ?, ?)');
    $stmt->execute([$workspace_id, $name, $type, $parent]);
    $id = (int)$pdo->lastInsertId();
    $qr = 'MNDOC-LOC-' . $id;
    $stmt = $pdo->prepare('UPDATE locations SET qr_code = ? WHERE location_id = ?');
    $stmt->execute([$qr, $id]);
    ok(['location_id' => $id, 'qr_code' => $qr], 'Location added');
}

if ($method === 'PUT') {
    $data = input_json();
    $workspace_id = (int)($data['workspace_id'] ?? 0);
    $location_id = (int)($data['location_id'] ?? 0);
    require_admin($pdo, $workspace_id);
    $name = clean_str($data['location_name'] ?? '', 150);
    $type = $data['location_type'] ?? 'Room';
    $parent = !empty($data['parent_location_id']) ? (int)$data['parent_location_id'] : null;
    if ($name === '') fail('Location name is required');
    if (!in_array($type, ['Room', 'Cabinet', 'Shelf'], true)) fail('Invalid location type');
    if ($parent === $location_id) fail('Parent cannot be same location');

    $stmt = $pdo->prepare('SELECT location_id FROM locations WHERE location_id = ? AND workspace_id = ?');
    $stmt->execute([$location_id, $workspace_id]);
    if (!$stmt->fetch()) fail('Location not found');

    $stmt = $pdo->prepare('UPDATE locations SET location_name = ?, location_type = ?, parent_location_id = ? WHERE location_id = ? AND workspace_id = ?');
    $stmt->execute([$name, $type, $parent, $location_id, $workspace_id]);
    ok([], 'Location updated');
}

if ($method === 'DELETE') {
    $data = input_json();
    $workspace_id = (int)($data['workspace_id'] ?? 0);
    $location_id = (int)($data['location_id'] ?? 0);
    require_admin($pdo, $workspace_id);

    $stmt = $pdo->prepare('UPDATE files SET location_id = NULL WHERE workspace_id = ? AND location_id = ?');
    $stmt->execute([$workspace_id, $location_id]);
    $stmt = $pdo->prepare('UPDATE locations SET parent_location_id = NULL WHERE workspace_id = ? AND parent_location_id = ?');
    $stmt->execute([$workspace_id, $location_id]);
    $stmt = $pdo->prepare('DELETE FROM locations WHERE location_id = ? AND workspace_id = ?');
    $stmt->execute([$location_id, $workspace_id]);
    ok([], 'Location deleted');
}

fail('Method not allowed', 405);
