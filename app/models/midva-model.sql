-- Midva (views/midva): two people, each with a small paper character.
--
-- Run manually in phpMyAdmin, like all SQL in this repo. Requires auth-model.sql
-- first. Who belongs together is set up by hand too: one midva_couples row, then
-- one midva_members row per person. Never commit those rows, this repo is public.

CREATE TABLE IF NOT EXISTS midva_couples (
    id INT AUTO_INCREMENT PRIMARY KEY,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- user_id is unique, so a person is in one couple at most. The slot pair is what
-- caps a couple at two: there is no third value to insert.
CREATE TABLE IF NOT EXISTS midva_members (
    id INT AUTO_INCREMENT PRIMARY KEY,
    couple_id INT NOT NULL,
    user_id INT NOT NULL UNIQUE,
    slot ENUM('a', 'b') NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_mm_couple_slot (couple_id, slot),
    CONSTRAINT fk_mm_couple FOREIGN KEY (couple_id)
        REFERENCES midva_couples(id) ON DELETE CASCADE,
    CONSTRAINT fk_mm_user FOREIGN KEY (user_id)
        REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- user_id is who the character IS, not who drew it: the first version is made by
-- the partner. ready_at is set once, when they press Done, and never cleared.
-- When both characters of a couple have it, the two are revealed.
CREATE TABLE IF NOT EXISTS midva_characters (
    id INT AUTO_INCREMENT PRIMARY KEY,
    couple_id INT NOT NULL,
    user_id INT NOT NULL UNIQUE,
    recipe JSON NOT NULL,
    ready_at DATETIME DEFAULT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_mc_couple (couple_id),
    CONSTRAINT fk_mc_couple FOREIGN KEY (couple_id)
        REFERENCES midva_couples(id) ON DELETE CASCADE,
    CONSTRAINT fk_mc_user FOREIGN KEY (user_id)
        REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- One row per moment, whatever kind it is: the kinds are views/midva/moments.json.
-- Whoever in the couple is not the sender is who it is for. All times are UTC.
--
-- client_key is made by the page for one press of Send, so a double tap or a
-- retry after a lost answer finds the first row instead of making a second.
--
-- opened_at decides what the RECEIVER sees next. The sender must never learn it:
-- it is left out of their state, and out of their data export by
-- EXPORT_HIDDEN_COLUMNS in auth-controller.php.
CREATE TABLE IF NOT EXISTS midva_moments (
    id INT AUTO_INCREMENT PRIMARY KEY,
    couple_id INT NOT NULL,
    sender_id INT NOT NULL,
    type VARCHAR(32) NOT NULL,
    client_key CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    sent_at DATETIME NOT NULL,
    expires_at DATETIME NOT NULL,
    opened_at DATETIME DEFAULT NULL,
    UNIQUE KEY uq_mo_sender_key (sender_id, client_key),
    INDEX idx_mo_latest (couple_id, sender_id, id),
    CONSTRAINT fk_mo_couple FOREIGN KEY (couple_id)
        REFERENCES midva_couples(id) ON DELETE CASCADE,
    CONSTRAINT fk_mo_sender FOREIGN KEY (sender_id)
        REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- One row per phone or browser that said yes to notifications. Everything here
-- but the owner is a credential: never print it, log it or export it.
--
-- vapid_jwt is the signed token last used for this row. Push services want it
-- reused rather than made anew for every message.
CREATE TABLE IF NOT EXISTS midva_push_subscriptions (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    endpoint_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
    push_endpoint VARCHAR(1024) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    p256dh VARCHAR(100) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    push_auth VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    vapid_jwt VARCHAR(600) CHARACTER SET ascii COLLATE ascii_bin DEFAULT NULL,
    vapid_jwt_at DATETIME DEFAULT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_mps_user (user_id),
    CONSTRAINT fk_mps_user FOREIGN KEY (user_id)
        REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
