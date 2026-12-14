<?php
require_once __DIR__ . '/../helpers/bootstrap.php';
if ($_SERVER['REQUEST_METHOD'] !== 'POST') fail('Method not allowed', 405);
$data = input_json();
$login = clean_str($data['username'] ?? '', 150);
$password = (string)($data['password'] ?? '');
if ($login === '' || $password === '') fail('Please enter username/email and password');

$stmt = $pdo->prepare('SELECT * FROM users WHERE username = ? OR email = ? LIMIT 1');
$stmt->execute([$login, $login]);
$user = $stmt->fetch();
if (!$user || !password_verify($password, $user['password_hash'])) fail('Invalid username or password', 401);

session_regenerate_id(true);
$_SESSION['user_id'] = (int)$user['user_id'];
ok(['user_id' => (int)$user['user_id'], 'username' => $user['username'], 'email' => $user['email']], 'Logged in');
