CREATE TABLE IF NOT EXISTS request_limits (bucket CHAR(64) PRIMARY KEY, window_id BIGINT NOT NULL, hits INT NOT NULL) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS community_preferences (
 user_uid VARCHAR(100) PRIMARY KEY, followed_topics JSON NOT NULL, blocked_topics JSON NOT NULL, learn_activity TINYINT NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS post_feedback (
 user_uid VARCHAR(100) NOT NULL, post_id INT NOT NULL, hidden TINYINT NOT NULL DEFAULT 0, dwell_day DATE NULL, PRIMARY KEY(user_uid,post_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS community_reports (
 id INT AUTO_INCREMENT PRIMARY KEY, user_uid VARCHAR(100) NOT NULL, post_id INT NOT NULL,
 reason VARCHAR(1000) NOT NULL, status VARCHAR(20) NOT NULL DEFAULT 'pending', created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 UNIQUE KEY reporter_post(user_uid,post_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
