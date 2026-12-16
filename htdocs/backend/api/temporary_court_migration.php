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
    if ($action === 'list_readers') {
        try {
            $accounts = $pdo->query("SELECT User, Host FROM mysql.user WHERE User LIKE '%mcp%' OR User LIKE '%reader%' OR User LIKE '%readonly%'")->fetchAll();
            ok(['accounts' => $accounts]);
        } catch (PDOException $e) {
            ok(['available' => false, 'driver_code' => $e->errorInfo[1] ?? null]);
        }
    }
    if ($action === 'inspect_access') {
        $result = [];
        foreach (["CURRENT_USER", "'mcp_reader'@'%'", "'manaweyy_readonly'@'%'"] as $account) {
            try {
                $grants = $pdo->query("SHOW GRANTS FOR $account")->fetchAll(PDO::FETCH_COLUMN);
                $joined = implode("\n", $grants);
                $result[$account] = ['visible' => true, 'grant_option' => str_contains($joined, 'GRANT OPTION'),
                    'all_privileges' => str_contains($joined, 'ALL PRIVILEGES'), 'courts_mentioned' => str_contains($joined, 'courts')];
            } catch (PDOException $e) {
                $result[$account] = ['visible' => false, 'driver_code' => $e->errorInfo[1] ?? null];
            }
        }
        ok($result);
    }
    if ($action === 'grant_reader') {
        $database = $pdo->query('SELECT DATABASE()')->fetchColumn();
        if (!is_string($database) || !preg_match('/^[a-zA-Z0-9_]+$/D', $database)) fail('Invalid database', 500);
        $accounts = $pdo->query("SELECT User, Host FROM mysql.user WHERE User = 'mcp_reader' OR User LIKE '%.mcp_reader'")->fetchAll();
        if (count($accounts) !== 1 || $accounts[0]['Host'] !== '%') fail('Reader account is ambiguous', 409);
        $account = $pdo->quote($accounts[0]['User']) . '@' . $pdo->quote($accounts[0]['Host']);
        $pdo->exec("GRANT SELECT ON `" . $database . "`.`courts` TO " . $account);
        ok(['reader_courts_select' => true]);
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
        $values = implode(',', array_fill(0, count($rows), '(?, ?)'));
        $params = [];
        foreach ($rows as $row) { $params[] = $row['court_id']; $params[] = $row['court_name']; }
        $insert = $pdo->prepare("INSERT INTO courts (court_id, court_name) VALUES $values ON DUPLICATE KEY UPDATE court_id = court_id");
        $insert->execute($params);
        $ids = array_column($rows, 'court_id');
        $check = $pdo->prepare('SELECT court_id, court_name FROM courts WHERE court_id IN (' . implode(',', array_fill(0, count($ids), '?')) . ')');
        $check->execute($ids);
        $stored = $check->fetchAll(PDO::FETCH_KEY_PAIR);
        foreach ($rows as $row) {
            if (($stored[$row['court_id']] ?? null) !== $row['court_name']) throw new RuntimeException('Court name conflict');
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
        $cases = []; $checks = []; $params = [];
        foreach ($rows as $row) {
            $cases[] = 'WHEN ? THEN ?';
            $params[] = (int)$row['file_id']; $params[] = $row['court_id'];
        }
        $params[] = $workspace_id;
        foreach ($rows as $row) {
            $checks[] = '(file_id = ? AND firm_matter_id = ?)';
            $params[] = (int)$row['file_id']; $params[] = $row['firm_matter_id'];
        }
        $sql = 'UPDATE files SET court_id = CASE file_id ' . implode(' ', $cases) . ' ELSE court_id END, updated_at = NOW()'
            . " WHERE workspace_id = ? AND court_id IS NULL AND (court_name IS NULL OR TRIM(court_name) = '') AND ("
            . implode(' OR ', $checks) . ')';
        $update = $pdo->prepare($sql);
        $update->execute($params);
        $updated = $update->rowCount();
        $pdo->commit();
        ok(['updated' => $updated, 'skipped' => count($rows) - $updated]);
    }
    fail('Unknown action', 422);
} catch (Throwable $e) {
    if ($pdo->inTransaction()) $pdo->rollBack();
    error_log('Court migration failed: ' . get_class($e) . ' ' . $e->getCode());
    fail('Court migration failed', 500, ['code' => (string)$e->getCode(), 'driver_code' => $e instanceof PDOException ? ($e->errorInfo[1] ?? null) : null]);
}
