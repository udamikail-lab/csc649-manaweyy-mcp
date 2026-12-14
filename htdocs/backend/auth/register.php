<?php
require_once __DIR__ . '/../helpers/bootstrap.php';
if ($_SERVER['REQUEST_METHOD'] !== 'POST') fail('Method not allowed', 405);
$data = input_json();
$username = clean_str($data['username'] ?? '', 100);
$email = clean_str($data['email'] ?? '', 150);
$password = (string)($data['password'] ?? '');

if ($username === '' || $email === '' || $password === '') fail('Please fill all fields');
if (!filter_var($email, FILTER_VALIDATE_EMAIL)) fail('Invalid email address');
if (strlen($password) < 6) fail('Password must be at least 6 characters');

$stmt = $pdo->prepare('SELECT user_id FROM users WHERE username = ? OR email = ?');
$stmt->execute([$username, $email]);
if ($stmt->fetch()) fail('Username or email already exists');

$hash = password_hash($password, PASSWORD_DEFAULT);
$stmt = $pdo->prepare('INSERT INTO users (username, email, password_hash) VALUES (?, ?, ?)');
$stmt->execute([$username, $email, $hash]);
ok(['user_id' => (int)$pdo->lastInsertId()], 'Account created');
