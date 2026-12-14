<?php
require_once __DIR__ . '/../helpers/bootstrap.php';
$_SESSION = [];
session_destroy();
ok([], 'Logged out');
