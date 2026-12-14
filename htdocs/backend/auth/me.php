<?php
require_once __DIR__ . '/../helpers/bootstrap.php';
$user = current_user($pdo);
if (!$user) ok(['user' => null], 'Guest');
ok(['user' => $user], 'Current user');
