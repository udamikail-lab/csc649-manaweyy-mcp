<?php
require_once __DIR__ . '/../config/db.php';
require_once __DIR__ . '/session.php';
start_app_session($pdo);
header('Content-Type: application/json; charset=utf-8');

function json_response($data, int $status = 200): void {
    http_response_code($status);
    echo json_encode($data);
    exit;
}

function ok($data = [], string $message = 'OK'): void {
    json_response(['success' => true, 'message' => $message, 'data' => $data]);
}

function fail(string $message, int $status = 400, $extra = []): void {
    json_response(array_merge(['success' => false, 'message' => $message], $extra), $status);
}

function input_json(): array {
    $raw = file_get_contents('php://input');
    if (!$raw) return [];
    $data = json_decode($raw, true);
    return is_array($data) ? $data : [];
}

function current_user_id(): ?int {
    return isset($_SESSION['user_id']) ? (int)$_SESSION['user_id'] : null;
}

function require_login(): int {
    $uid = current_user_id();
    if (!$uid) fail('Not logged in', 401);
    return $uid;
}

function current_user(PDO $pdo): ?array {
    $uid = current_user_id();
    if (!$uid) return null;
    $stmt = $pdo->prepare('SELECT user_id, username, email, created_at FROM users WHERE user_id = ?');
    $stmt->execute([$uid]);
    return $stmt->fetch() ?: null;
}

function membership(PDO $pdo, int $workspace_id, ?int $user_id = null): ?array {
    $uid = $user_id ?: require_login();
    $stmt = $pdo->prepare('SELECT * FROM workspace_users WHERE workspace_id = ? AND user_id = ? AND status = "Active"');
    $stmt->execute([$workspace_id, $uid]);
    return $stmt->fetch() ?: null;
}

function require_workspace_access(PDO $pdo, int $workspace_id): array {
    $m = membership($pdo, $workspace_id);
    if (!$m) fail('No access to this workspace', 403);
    return $m;
}

function require_admin(PDO $pdo, int $workspace_id): array {
    $m = require_workspace_access($pdo, $workspace_id);
    if (!in_array($m['role'], ['Owner', 'Admin'], true)) {
        fail('Admin access required', 403);
    }
    return $m;
}

function clean_str($value, int $max = 255): string {
    $value = trim((string)$value);
    if (mb_strlen($value) > $max) $value = mb_substr($value, 0, $max);
    return $value;
}

function parse_id_from_qr(string $text, string $prefix): ?int {
    $text = trim($text);
    if (preg_match('/^' . preg_quote($prefix, '/') . '(\d+)$/', $text, $m)) return (int)$m[1];
    if (ctype_digit($text)) return (int)$text;
    return null;
}
