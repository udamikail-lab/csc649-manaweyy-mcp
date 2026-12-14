<?php
$path = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH);
if ($path === '/' || $path === '/index.php') {
    require __DIR__ . '/../htdocs/index.php';
    return;
}
if (preg_match('#^/backend/(auth|api)/([a-z_]+\.php)$#', $path, $matches)) {
    $target = __DIR__ . '/../htdocs/backend/' . $matches[1] . '/' . $matches[2];
    if (is_file($target)) {
        require $target;
        return;
    }
}
http_response_code(404);
echo 'Not found';
