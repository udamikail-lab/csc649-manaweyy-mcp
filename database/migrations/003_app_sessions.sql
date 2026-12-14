CREATE TABLE app_sessions (
    id VARCHAR(128) NOT NULL PRIMARY KEY,
    data BLOB NOT NULL,
    expires_at BIGINT NOT NULL,
    INDEX (expires_at)
);
