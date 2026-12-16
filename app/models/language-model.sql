-- Language lessons (views/language). Run manually in phpMyAdmin, after
-- auth-model.sql. Safe to re-run: every statement is idempotent.
--
-- Reading needs only a signed-in account. Writing needs the `author` role on
-- the `language` project below (site admins pass implicitly), granted from the
-- admin dashboard.
--
-- Applied the first version of this file (language_lessons without
-- from_language)? CREATE IF NOT EXISTS will not add the column: run
-- seeds/language-courses-2026-12.sql once instead.

INSERT INTO projects (project_key, name) VALUES ('language', 'Language')
ON DUPLICATE KEY UPDATE name = name;

-- One row per lesson. A lesson keeps two documents on purpose:
--   draft_doc      what the author (or an AI, through the MCP endpoint) last saved
--   published_doc  what learners see; NULL until the author presses Publish
-- Saving never touches published_doc, so an AI revising a live lesson cannot
-- change what learners read until a person publishes it.
-- Both are the validated lesson JSON (see views/language/components.json),
-- kept as text rather than JSON so the author's key order survives.
CREATE TABLE IF NOT EXISTS language_lessons (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    -- Identity, copied from the draft on save. A lesson belongs to a course,
    -- the language learned (language) taught through another (from_language,
    -- the document's `from`). A published lesson's address is
    -- #/<language>-from-<from_language>/<username>/<slug>, so these three cannot
    -- change while it is live.
    language VARCHAR(3) NOT NULL,
    from_language VARCHAR(3) NOT NULL,
    slug VARCHAR(60) NOT NULL,
    -- From the draft, for the author's list without decoding every document.
    number INT NOT NULL,
    title VARCHAR(120) NOT NULL,
    draft_doc MEDIUMTEXT NOT NULL,
    published_doc MEDIUMTEXT DEFAULT NULL,
    -- Where the latest draft came from: the page's editor or an AI token.
    source ENUM('editor', 'mcp') NOT NULL DEFAULT 'editor',
    published_at DATETIME DEFAULT NULL,
    draft_updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_ll_user_course_slug (user_id, language, from_language, slug),
    INDEX idx_ll_course (language, from_language),
    CONSTRAINT fk_ll_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- A learner's finished test. Graded in the browser (the answers ship inside
-- the lesson, this is self-study), so score/total are what the page reported.
CREATE TABLE IF NOT EXISTS language_attempts (
    id INT AUTO_INCREMENT PRIMARY KEY,
    lesson_id INT NOT NULL,
    user_id INT NOT NULL,
    score INT NOT NULL,
    total INT NOT NULL,
    -- The raw responses per test block, so an author can see what was typed.
    answers MEDIUMTEXT DEFAULT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_la_lesson_user (lesson_id, user_id),
    INDEX idx_la_user (user_id),
    CONSTRAINT fk_la_lesson FOREIGN KEY (lesson_id) REFERENCES language_lessons(id) ON DELETE CASCADE,
    CONSTRAINT fk_la_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- API tokens for app/proxys/language-mcp.php. Shown once at creation, stored
-- only as a SHA-256 hash, like sessions. A token is worth nothing on its own:
-- every request re-checks that its owner still holds the author role.
-- window_start / window_count are the hourly save limit, kept on the row so
-- there is no extra table to prune.
CREATE TABLE IF NOT EXISTS language_tokens (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    label VARCHAR(60) NOT NULL,
    token_hash CHAR(64) NOT NULL UNIQUE,
    last_used_at DATETIME DEFAULT NULL,
    revoked_at DATETIME DEFAULT NULL,
    window_start DATETIME DEFAULT NULL,
    window_count INT NOT NULL DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_lt_user (user_id),
    CONSTRAINT fk_lt_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
