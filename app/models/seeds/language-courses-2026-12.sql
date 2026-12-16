-- views/language: a lesson now belongs to a COURSE, the language learned
-- (language) taught through another (from_language, the document's `from`),
-- e.g. Slovenian from English.
--
-- Run ONCE in phpMyAdmin, only on a database where the FIRST version of
-- language-model.sql was applied (language_lessons has no from_language
-- column). A database set up from the current language-model.sql already has
-- all of this; running it there fails at step 1 and changes nothing.
--
-- Until this runs, every read of the Language page answers 500 with
-- "Unknown column 'l.from_language'" in the PHP error log.

-- 1. The column. Every lesson written before this change was explained in
--    English, so the default is right for them; step 4 checks each one anyway.
ALTER TABLE language_lessons
    ADD COLUMN from_language VARCHAR(3) NOT NULL DEFAULT 'en' AFTER language;

-- 2. Uniqueness and the read index move to the course. Keep this as ONE
--    statement: the old unique key is the index the user foreign key rides
--    on, and MySQL only lets it go in the same ALTER that adds another key
--    starting with user_id.
ALTER TABLE language_lessons
    DROP INDEX uq_ll_user_lang_slug,
    ADD UNIQUE KEY uq_ll_user_course_slug (user_id, language, from_language, slug),
    DROP INDEX idx_ll_language,
    ADD INDEX idx_ll_course (language, from_language);

-- 3. Match a fresh install: the code always writes the column, so no default.
ALTER TABLE language_lessons ALTER COLUMN from_language DROP DEFAULT;

-- 4. Read each lesson's real `from` out of its document, the live one when it
--    is published. Last on purpose: if this server's MySQL lacks the JSON
--    functions, everything above is already done and the 'en' from step 1
--    stands, which is correct for every lesson written so far.
UPDATE language_lessons
SET from_language = COALESCE(
    JSON_UNQUOTE(JSON_EXTRACT(published_doc, '$.from')),
    JSON_UNQUOTE(JSON_EXTRACT(draft_doc, '$.from')),
    from_language
);
