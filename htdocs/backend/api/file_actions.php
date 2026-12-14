<?php
require_once __DIR__ . '/../helpers/bootstrap.php';

$uid = require_login();

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    fail('Method not allowed', 405);
}

$data = input_json();

$workspace_id = (int)($data['workspace_id'] ?? 0);
$action = $data['action'] ?? '';

require_workspace_access($pdo, $workspace_id);

function file_by_id_or_qr(PDO $pdo, int $workspace_id, $file_key): ?array {
    $file_id = is_numeric($file_key)
        ? (int)$file_key
        : parse_id_from_qr((string)$file_key, 'MNDOC-FILE-');

    if ($file_id) {
        $stmt = $pdo->prepare('
            SELECT f.*, u.username AS borrowed_by_username
            FROM files f
            LEFT JOIN users u ON u.user_id = f.borrowed_by
            WHERE f.workspace_id = ?
            AND f.file_id = ?
            LIMIT 1
        ');
        $stmt->execute([$workspace_id, $file_id]);
        return $stmt->fetch() ?: null;
    }

    $stmt = $pdo->prepare('
        SELECT f.*, u.username AS borrowed_by_username
        FROM files f
        LEFT JOIN users u ON u.user_id = f.borrowed_by
        WHERE f.workspace_id = ?
        AND f.qr_code = ?
        LIMIT 1
    ');
    $stmt->execute([$workspace_id, $file_key]);
    return $stmt->fetch() ?: null;
}

function location_by_id_or_qr(PDO $pdo, int $workspace_id, $loc_key): ?array {
    $loc_id = is_numeric($loc_key)
        ? (int)$loc_key
        : parse_id_from_qr((string)$loc_key, 'MNDOC-LOC-');

    if ($loc_id) {
        $stmt = $pdo->prepare('
            SELECT *
            FROM locations
            WHERE workspace_id = ?
            AND location_id = ?
            LIMIT 1
        ');
        $stmt->execute([$workspace_id, $loc_id]);
        return $stmt->fetch() ?: null;
    }

    $stmt = $pdo->prepare('
        SELECT *
        FROM locations
        WHERE workspace_id = ?
        AND qr_code = ?
        LIMIT 1
    ');
    $stmt->execute([$workspace_id, $loc_key]);
    return $stmt->fetch() ?: null;
}

$file = file_by_id_or_qr($pdo, $workspace_id, $data['file_id'] ?? $data['file_qr'] ?? '');

if (!$file) {
    fail('File not found');
}

if ($action === 'borrow') {
    if ($file['status'] === 'Borrowed') {
        $borrowerName = $file['borrowed_by_username'] ?? 'another user';
        fail('File already borrowed by ' . $borrowerName);
    }

    if ($file['status'] === 'Missing') {
        fail('Cannot borrow a file marked as missing');
    }

    $pdo->beginTransaction();

    try {
        $stmt = $pdo->prepare('
            UPDATE files
            SET 
                status = "Borrowed",
                borrowed_by = ?,
                borrowed_at = NOW()
            WHERE file_id = ?
            AND workspace_id = ?
        ');
        $stmt->execute([
            $uid,
            $file['file_id'],
            $workspace_id
        ]);

        $stmt = $pdo->prepare('
            INSERT INTO movements
                (workspace_id, file_id, action, from_location_id, to_location_id, action_by, borrowed_by, remarks)
            VALUES
                (?, ?, "Borrow", ?, NULL, ?, ?, ?)
        ');
        $stmt->execute([
            $workspace_id,
            $file['file_id'],
            $file['location_id'],
            $uid,
            $uid,
            $data['remarks'] ?? null
        ]);

        $pdo->commit();

        ok([], 'File borrowed');

    } catch (Throwable $e) {
        $pdo->rollBack();
        fail('Failed to borrow file', 500, ['error' => $e->getMessage()]);
    }
}

if ($action === 'return') {
    if ($file['status'] !== 'Borrowed') {
        fail('This file is not currently borrowed');
    }

    if (empty($file['borrowed_by'])) {
        fail('Borrower record not found for this file');
    }

    if ((int)$file['borrowed_by'] !== (int)$uid) {
        $borrowerName = $file['borrowed_by_username'] ?? 'the original borrower';
        fail('Only ' . $borrowerName . ' can return this file');
    }

    $loc = location_by_id_or_qr($pdo, $workspace_id, $data['location_id'] ?? $data['location_qr'] ?? '');

    if (!$loc) {
        fail('Location not found');
    }

    $pdo->beginTransaction();

    try {
        $stmt = $pdo->prepare('
            UPDATE files
            SET 
                status = "Available",
                borrowed_by = NULL,
                borrowed_at = NULL,
                location_id = ?
            WHERE file_id = ?
            AND workspace_id = ?
            AND borrowed_by = ?
        ');
        $stmt->execute([
            $loc['location_id'],
            $file['file_id'],
            $workspace_id,
            $uid
        ]);

        if ($stmt->rowCount() < 1) {
            throw new Exception('Return failed because this file is not borrowed by current user');
        }

        $stmt = $pdo->prepare('
            INSERT INTO movements
                (workspace_id, file_id, action, from_location_id, to_location_id, action_by, borrowed_by, remarks)
            VALUES
                (?, ?, "Return", ?, ?, ?, ?, ?)
        ');
        $stmt->execute([
            $workspace_id,
            $file['file_id'],
            $file['location_id'],
            $loc['location_id'],
            $uid,
            $file['borrowed_by'],
            $data['remarks'] ?? null
        ]);

        $pdo->commit();

        ok([], 'File returned');

    } catch (Throwable $e) {
        $pdo->rollBack();
        fail('Failed to return file', 500, ['error' => $e->getMessage()]);
    }
}

if ($action === 'missing') {
    require_admin($pdo, $workspace_id);

    $stmt = $pdo->prepare('
        UPDATE files
        SET status = "Missing"
        WHERE file_id = ?
        AND workspace_id = ?
    ');
    $stmt->execute([
        $file['file_id'],
        $workspace_id
    ]);

    $stmt = $pdo->prepare('
        INSERT INTO movements
            (workspace_id, file_id, action, from_location_id, to_location_id, action_by, borrowed_by, remarks)
        VALUES
            (?, ?, "Mark Missing", ?, NULL, ?, ?, ?)
    ');
    $stmt->execute([
        $workspace_id,
        $file['file_id'],
        $file['location_id'],
        $uid,
        $file['borrowed_by'],
        $data['remarks'] ?? null
    ]);

    ok([], 'File marked as missing');
}

fail('Invalid action');