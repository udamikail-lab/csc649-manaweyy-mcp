<?php
require_once __DIR__ . '/../helpers/bootstrap.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') fail('Method not allowed', 405);
require_login();
$data = input_json();
$workspace_id = (int)($data['workspace_id'] ?? 0);
if ($workspace_id !== 1) fail('Unexpected workspace', 403);
$member = require_admin($pdo, $workspace_id);
if ($member['role'] !== 'Owner') fail('Owner access required', 403);
$stmt = $pdo->prepare('SELECT workspace_name FROM workspaces WHERE workspace_id = ?');
$stmt->execute([$workspace_id]);
if ($stmt->fetchColumn() !== 'CSC649 Law Firm Demo - Synthetic Files') fail('Unexpected workspace', 403);

try {
    $action = $data['action'] ?? '';
    if ($action === 'schema') {
        $sql = file_get_contents(__DIR__ . '/../../../database/migrations/004_add_courts.sql');
        $statements = array_values(array_filter(array_map('trim', explode(';', $sql))));
        if (count($statements) !== 3) fail('Migration unavailable', 500);
        $pdo->exec($statements[0]);
        $column = $pdo->query("SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'files' AND COLUMN_NAME = 'court_id'")->fetchColumn();
        if (!$column) $pdo->exec($statements[1]);
        $constraint = $pdo->query("SELECT COUNT(*) FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'files' AND CONSTRAINT_NAME = 'fk_files_court' AND REFERENCED_TABLE_NAME = 'courts'")->fetchColumn();
        if (!$constraint) $pdo->exec($statements[2]);
        ok(['schema_ready' => true]);
    }
    $rows = $data['rows'] ?? null;
    if (!is_array($rows) || count($rows) < 1 || count($rows) > 200) fail('Invalid batch', 422);
    if ($action === 'seed') {
        foreach ($rows as $row) {
            if (!is_array($row) || !preg_match('/^[a-z0-9_-]{1,32}$/D', $row['court_id'] ?? '')
                || !is_string($row['court_name'] ?? null) || trim($row['court_name']) === ''
                || mb_strlen($row['court_name']) > 180) fail('Invalid court', 422);
        }
        $pdo->beginTransaction();
        $insert = $pdo->prepare('INSERT INTO courts (court_id, court_name) VALUES (?, ?) ON DUPLICATE KEY UPDATE court_id = court_id');
        $check = $pdo->prepare('SELECT court_name FROM courts WHERE court_id = ?');
        foreach ($rows as $row) {
            $insert->execute([$row['court_id'], $row['court_name']]);
            $check->execute([$row['court_id']]);
            if ($check->fetchColumn() !== $row['court_name']) throw new RuntimeException('Court name conflict');
        }
        $pdo->commit();
        ok(['checked' => count($rows)]);
    }
    if ($action === 'link') {
        foreach ($rows as $row) {
            if (!is_array($row) || (int)($row['file_id'] ?? 0) <= 0
                || !preg_match('/^SYN-MAT-\d{5}$/D', $row['firm_matter_id'] ?? '')
                || !preg_match('/^[a-z0-9_-]{1,32}$/D', $row['court_id'] ?? '')) fail('Invalid file link', 422);
        }
        $pdo->beginTransaction();
        $update = $pdo->prepare("UPDATE files SET court_id = ?, updated_at = NOW()
            WHERE workspace_id = ? AND file_id = ? AND firm_matter_id = ?
              AND court_id IS NULL AND (court_name IS NULL OR TRIM(court_name) = '')");
        $updated = 0;
        foreach ($rows as $row) {
            $update->execute([$row['court_id'], $workspace_id, (int)$row['file_id'], $row['firm_matter_id']]);
            $updated += $update->rowCount();
        }
        $pdo->commit();
        ok(['updated' => $updated, 'skipped' => count($rows) - $updated]);
    }
    fail('Unknown action', 422);
} catch (Throwable $e) {
    if ($pdo->inTransaction()) $pdo->rollBack();
    error_log('Court migration failed: ' . get_class($e) . ' ' . $e->getCode());
    fail('Court migration failed', 500, ['code' => (string)$e->getCode()]);
}
