<?php
function start_app_session(PDO $pdo): void {
    if (session_status() !== PHP_SESSION_NONE) return;
    if (getenv('APP_DB_SESSIONS') === '1') {
        $handler = new class($pdo) implements SessionHandlerInterface {
            private PDO $db;
            public function __construct(PDO $db) { $this->db = $db; }
            public function open(string $path, string $name): bool { return true; }
            public function close(): bool { return true; }
            public function read(string $id): string|false {
                $q = $this->db->prepare('SELECT data FROM app_sessions WHERE id = ? AND expires_at > ?');
                $q->execute([$id, time()]);
                $data = $q->fetchColumn();
                return $data === false ? '' : $data;
            }
            public function write(string $id, string $data): bool {
                $q = $this->db->prepare('INSERT INTO app_sessions (id, data, expires_at) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE data=VALUES(data), expires_at=VALUES(expires_at)');
                return $q->execute([$id, $data, time() + (int)ini_get('session.gc_maxlifetime')]);
            }
            public function destroy(string $id): bool {
                $q = $this->db->prepare('DELETE FROM app_sessions WHERE id = ?');
                return $q->execute([$id]);
            }
            public function gc(int $max_lifetime): int|false {
                $q = $this->db->prepare('DELETE FROM app_sessions WHERE expires_at <= ?');
                $q->execute([time()]);
                return $q->rowCount();
            }
        };
        session_set_save_handler($handler, true);
        session_set_cookie_params(['secure' => true, 'httponly' => true, 'samesite' => 'Lax', 'path' => '/']);
    }
    session_start();
}
