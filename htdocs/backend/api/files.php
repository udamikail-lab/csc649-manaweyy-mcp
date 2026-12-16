<?php
require_once __DIR__ . '/../helpers/bootstrap.php';

$uid = require_login();
$method = $_SERVER['REQUEST_METHOD'];

function clean_location_id($value) {
    if ($value === null || $value === '') {
        return null;
    }

    $id = (int)$value;
    return $id > 0 ? $id : null;
}

function clean_file_metadata_date($value): ?string {
    $date = trim((string)$value);
    if ($date === '') {
        return null;
    }

    if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $date)) {
        fail('Case filing date must use YYYY-MM-DD', 422);
    }

    [$year, $month, $day] = array_map('intval', explode('-', $date));
    if (!checkdate($month, $day, $year)) {
        fail('Case filing date is invalid', 422);
    }

    return $date;
}

function file_metadata_values(array $data): array {
    return [
        'firm_matter_id' => clean_str($data['firm_matter_id'] ?? '', 100) ?: null,
        'client_reference' => clean_str($data['client_reference'] ?? '', 80) ?: null,
        'court_case_number' => clean_str($data['court_case_number'] ?? '', 120) ?: null,
        'case_name' => clean_str($data['case_name'] ?? '', 255) ?: null,
        'court_name' => clean_str($data['court_name'] ?? '', 180) ?: null,
        'filing_date' => clean_file_metadata_date($data['filing_date'] ?? ''),
        'nature_of_suit' => clean_str($data['nature_of_suit'] ?? '', 150) ?: null,
        'document_type' => clean_str($data['document_type'] ?? '', 100) ?: null,
        'tags' => clean_str($data['tags'] ?? '', 500) ?: null
    ];
}

function resolve_court_reference(PDO $pdo, ?string $name, ?string $existing_id = null): array {
    if ($name === null || $name === '') return [null, null];
    if ($existing_id !== null) {
        $stmt = $pdo->prepare('SELECT court_name FROM courts WHERE court_id = ?');
        $stmt->execute([$existing_id]);
        if ($stmt->fetchColumn() === $name) return [$existing_id, null];
    }
    $stmt = $pdo->prepare('SELECT court_id FROM courts WHERE court_name = ? LIMIT 2');
    $stmt->execute([$name]);
    $ids = $stmt->fetchAll(PDO::FETCH_COLUMN);
    return count($ids) === 1 ? [$ids[0], null] : [null, $name];
}

function get_file(PDO $pdo, int $workspace_id, int $file_id) {
    $stmt = $pdo->prepare("
        SELECT f.*, COALESCE(c.court_name, f.court_name) AS court_name
        FROM files f
        LEFT JOIN courts c ON c.court_id = f.court_id
        WHERE f.workspace_id = ?
        AND f.file_id = ?
        LIMIT 1
    ");
    $stmt->execute([$workspace_id, $file_id]);
    return $stmt->fetch();
}

function log_file_event(PDO $pdo, int $workspace_id, int $file_id, string $action, $from_location_id, $to_location_id, int $action_by, $borrowed_by = null, ?string $remarks = null) {
    $stmt = $pdo->prepare("
        INSERT INTO movements
            (workspace_id, file_id, action, from_location_id, to_location_id, action_by, borrowed_by, remarks, created_at)
        VALUES
            (?, ?, ?, ?, ?, ?, ?, ?, NOW())
    ");

    $stmt->execute([
        $workspace_id,
        $file_id,
        $action,
        $from_location_id,
        $to_location_id,
        $action_by,
        $borrowed_by,
        $remarks
    ]);
}

function build_file_change_remarks(array $old, array $new) {
    $changes = [];

    if (($old['file_name'] ?? '') !== ($new['file_name'] ?? '')) {
        $changes[] = "File name changed from \"" . ($old['file_name'] ?? '') . "\" to \"" . ($new['file_name'] ?? '') . "\"";
    }

    if (($old['description'] ?? '') !== ($new['description'] ?? '')) {
        $changes[] = "Description updated";
    }

    if ((string)($old['location_id'] ?? '') !== (string)($new['location_id'] ?? '')) {
        $changes[] = "Location changed";
    }

    if (($old['status'] ?? '') !== ($new['status'] ?? '')) {
        $changes[] = "Status changed from \"" . ($old['status'] ?? '') . "\" to \"" . ($new['status'] ?? '') . "\"";
    }

    foreach ([
        'firm_matter_id' => 'Firm matter ID',
        'client_reference' => 'Client reference',
        'court_case_number' => 'Court case number',
        'case_name' => 'Matter / case title',
        'court_name' => 'Court / tribunal',
        'filing_date' => 'Case filing date',
        'nature_of_suit' => 'Practice area / case type',
        'document_type' => 'Document type',
        'tags' => 'Tags'
    ] as $field => $label) {
        if (($old[$field] ?? null) !== ($new[$field] ?? null)) {
            $changes[] = $label . ' updated';
        }
    }

    if (!$changes) {
        return "File updated with no visible field changes";
    }

    return implode("; ", $changes);
}

try {
    if ($method === 'GET') {
        $workspace_id = (int)($_GET['workspace_id'] ?? 0);

        require_workspace_access($pdo, $workspace_id);

        $stmt = $pdo->prepare("
            SELECT
                f.*,
                COALESCE(c.court_name, f.court_name) AS court_name,
                l.location_name,
                u.username AS borrowed_by_username
            FROM files f
            LEFT JOIN courts c ON c.court_id = f.court_id
            LEFT JOIN locations l ON l.location_id = f.location_id
            LEFT JOIN users u ON u.user_id = f.borrowed_by
            WHERE f.workspace_id = ?
            ORDER BY f.created_at DESC, f.file_id DESC
        ");
        $stmt->execute([$workspace_id]);

        ok([
            'files' => $stmt->fetchAll()
        ]);
    }

    if ($method === 'POST') {
        $data = input_json();

        $workspace_id = (int)($data['workspace_id'] ?? 0);
        $file_name = trim($data['file_name'] ?? '');
        $description = trim($data['description'] ?? '');
        $location_id = clean_location_id($data['location_id'] ?? null);
        $status = $data['status'] ?? 'Available';
        $metadata = file_metadata_values($data);

        require_workspace_access($pdo, $workspace_id);

        if ($file_name === '') {
            fail('File name is required', 422);
        }

        // Only Owner/Admin can manually create file with non-Available status.
        if ($status !== 'Available') {
            require_admin($pdo, $workspace_id);
        }

        $borrowed_by = null;
        $borrowed_at_sql = "NULL";

        if ($status === 'Borrowed') {
            $borrowed_by = $uid;
            $borrowed_at_sql = "NOW()";
        }

        [$court_id, $stored_court_name] = resolve_court_reference($pdo, $metadata['court_name']);
        $pdo->beginTransaction();

        $stmt = $pdo->prepare("
            INSERT INTO files
                (workspace_id, file_name, description, location_id, status, firm_matter_id, client_reference, court_case_number, case_name, court_name, filing_date, nature_of_suit, document_type, tags, borrowed_by, borrowed_at, qr_code, court_id, created_at, updated_at)
            VALUES
                (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, $borrowed_at_sql, NULL, ?, NOW(), NOW())
        ");
        $stmt->execute([
            $workspace_id,
            $file_name,
            $description,
            $location_id,
            $status,
            $metadata['firm_matter_id'],
            $metadata['client_reference'],
            $metadata['court_case_number'],
            $metadata['case_name'],
            $stored_court_name,
            $metadata['filing_date'],
            $metadata['nature_of_suit'],
            $metadata['document_type'],
            $metadata['tags'],
            $borrowed_by,
            $court_id
        ]);

        $file_id = (int)$pdo->lastInsertId();
        $qr_code = "MNDOC-FILE-" . $file_id;

        $stmt = $pdo->prepare("
            UPDATE files
            SET qr_code = ?
            WHERE file_id = ?
            AND workspace_id = ?
        ");
        $stmt->execute([
            $qr_code,
            $file_id,
            $workspace_id
        ]);

        log_file_event(
            $pdo,
            $workspace_id,
            $file_id,
            'Create',
            null,
            $location_id,
            $uid,
            $borrowed_by,
            'File created manually'
        );

        $pdo->commit();

        ok([
            'file_id' => $file_id,
            'qr_code' => $qr_code
        ], 'File created');
    }

    if ($method === 'PUT') {
        $data = input_json();

        $workspace_id = (int)($data['workspace_id'] ?? 0);
        $file_id = (int)($data['file_id'] ?? 0);

        $file_name = trim($data['file_name'] ?? '');
        $description = trim($data['description'] ?? '');
        $location_id = clean_location_id($data['location_id'] ?? null);
        $status = $data['status'] ?? 'Available';
        $metadata = file_metadata_values($data);

        require_workspace_access($pdo, $workspace_id);

        if ($file_id <= 0) {
            fail('File ID is required', 422);
        }

        if ($file_name === '') {
            fail('File name is required', 422);
        }

        if (!in_array($status, ['Available', 'Borrowed', 'Missing'], true)) {
            fail('Invalid file status', 422);
        }

        $old = get_file($pdo, $workspace_id, $file_id);

        if (!$old) {
            fail('File not found', 404);
        }

        [$court_id, $stored_court_name] = resolve_court_reference($pdo, $metadata['court_name'], $old['court_id'] ?? null);
        $new = [
            'file_name' => $file_name,
            'description' => $description,
            'location_id' => $location_id,
            'status' => $status
        ] + $metadata;

        $remarks = build_file_change_remarks($old, $new);

        $old_location_id = $old['location_id'] ? (int)$old['location_id'] : null;
        $new_location_id = $location_id;

        $action = ((string)$old_location_id !== (string)$new_location_id) ? 'Move' : 'Update';

        $borrowed_by = $old['borrowed_by'] ?? null;
        $borrowed_at = $old['borrowed_at'] ?? null;

        if ($status !== 'Borrowed') {
            $borrowed_by = null;
            $borrowed_at = null;
        } elseif ($status === 'Borrowed' && empty($borrowed_by)) {
            $borrowed_by = $uid;
            $borrowed_at = date('Y-m-d H:i:s');
        }

        $pdo->beginTransaction();

        $stmt = $pdo->prepare("
            UPDATE files
            SET
                file_name = ?,
                description = ?,
                location_id = ?,
                status = ?,
                firm_matter_id = ?,
                client_reference = ?,
                court_case_number = ?,
                case_name = ?,
                court_name = ?,
                court_id = ?,
                filing_date = ?,
                nature_of_suit = ?,
                document_type = ?,
                tags = ?,
                borrowed_by = ?,
                borrowed_at = ?,
                updated_at = NOW()
            WHERE file_id = ?
            AND workspace_id = ?
        ");

        $stmt->execute([
            $file_name,
            $description,
            $location_id,
            $status,
            $metadata['firm_matter_id'],
            $metadata['client_reference'],
            $metadata['court_case_number'],
            $metadata['case_name'],
            $stored_court_name,
            $court_id,
            $metadata['filing_date'],
            $metadata['nature_of_suit'],
            $metadata['document_type'],
            $metadata['tags'],
            $borrowed_by,
            $borrowed_at,
            $file_id,
            $workspace_id
        ]);

        log_file_event(
            $pdo,
            $workspace_id,
            $file_id,
            $action,
            $old_location_id,
            $new_location_id,
            $uid,
            $borrowed_by,
            'Manual file update: ' . $remarks
        );

        $pdo->commit();

        ok([], 'File updated');
    }

    if ($method === 'DELETE') {
        $data = input_json();

        $workspace_id = (int)($data['workspace_id'] ?? 0);
        $file_id = (int)($data['file_id'] ?? 0);

        require_admin($pdo, $workspace_id);

        $old = get_file($pdo, $workspace_id, $file_id);

        if (!$old) {
            fail('File not found', 404);
        }

        // Only Owner/Admin can manually change file status.
        if (($old['status'] ?? '') !== $status) {
            require_admin($pdo, $workspace_id);
        }

        $pdo->beginTransaction();

        // Since movements.file_id has FK to files.file_id, old movement records must be removed first.
        $stmt = $pdo->prepare("
            DELETE FROM movements
            WHERE workspace_id = ?
            AND file_id = ?
        ");
        $stmt->execute([$workspace_id, $file_id]);

        $stmt = $pdo->prepare("
            DELETE FROM files
            WHERE workspace_id = ?
            AND file_id = ?
        ");
        $stmt->execute([$workspace_id, $file_id]);

        $pdo->commit();

        ok([], 'File deleted');
    }

    fail('Method not allowed', 405);

} catch (Throwable $e) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }

    fail('File error', 500, [
        'error' => $e->getMessage()
    ]);
}
