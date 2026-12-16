<?php
declare(strict_types=1);

// Shared by app/controllers/language-controller.php (the page, cookie session)
// and app/proxys/language-mcp.php (AI clients, bearer token), so there is one
// validator and one way to store a lesson whichever door it came through.
//
// The validator is a twin of validateLesson() in views/language/logic.js. Both
// walk views/language/components.json and both run the shared cases in
// tests/fixtures/language-cases.json; change them together.
//
// Requiring this file runs nothing and opens no connection, so
// tests/language-validator.test.php can load it with no database at all.

if (!defined('SECURE_ACCESS')) {
    header('HTTP/1.0 403 Forbidden');
    exit('Access denied.');
}

const LANGUAGE_VIEW_DIR = __DIR__ . '/../../views/language';

/** A refusal the caller turns into an HTTP status (page) or a tool error (MCP). */
final class LanguageLessonError extends RuntimeException
{
    /** @param array<int, array{path:string, message:string}> $errors */
    public function __construct(string $message, public readonly int $status = 400, public readonly array $errors = [])
    {
        parent::__construct($message);
    }
}

final class LanguageLessonValidator
{
    private const DEFAULT_MAX = ['string' => 200, 'text' => 2000, 'cloze' => 2000, 'choice_text' => 2000];

    /**
     * @param mixed $doc  the lesson decoded with json_decode($raw, false), so
     *                    JSON objects are stdClass and lists are arrays
     * @return array<int, array{path:string, message:string}>
     */
    public static function validate(mixed $doc, array $manifest): array
    {
        if (!($doc instanceof stdClass)) {
            return [['path' => '', 'message' => 'the lesson must be a JSON object']];
        }
        $errors = [];
        self::fields($doc, $manifest['lesson']['fields'], '', $errors, $manifest, []);
        return $errors;
    }

    public static function validateBlock(mixed $block, array $manifest, ?string $kind = null, string $path = 'block'): array
    {
        $errors = [];
        self::value($block, ['type' => 'block', 'kind' => $kind], $path, $errors, $manifest, null);
        return $errors;
    }

    private static function join(string $path, string $key): string
    {
        return $path === '' ? $key : "$path.$key";
    }

    private static function fields(stdClass $obj, array $fields, string $path, array &$errors, array $manifest, array $ignore): void
    {
        $vars = get_object_vars($obj);
        foreach (array_keys($vars) as $key) {
            $key = (string) $key;
            if (in_array($key, $ignore, true)) {
                continue;
            }
            if (!array_key_exists($key, $fields)) {
                $errors[] = ['path' => self::join($path, $key), 'message' => "unknown field \"$key\". Allowed: " . implode(', ', array_keys($fields))];
            }
        }
        foreach ($fields as $key => $spec) {
            $key = (string) $key;
            $p = self::join($path, $key);
            if (!array_key_exists($key, $vars) || $vars[$key] === null) {
                if (!empty($spec['required'])) {
                    $errors[] = ['path' => $p, 'message' => 'is required'];
                }
                continue;
            }
            self::value($vars[$key], $spec, $p, $errors, $manifest, $vars);
        }
    }

    private static function value(mixed $v, array $spec, string $path, array &$errors, array $manifest, ?array $parent): void
    {
        $err = function (string $message) use (&$errors, $path): void {
            $errors[] = ['path' => $path, 'message' => $message];
        };
        $type = $spec['type'] ?? '';
        switch ($type) {
            case 'string':
            case 'text':
            case 'cloze':
            case 'choice_text':
                if (!is_string($v)) { $err('must be a string'); return; }
                if ($type === 'string' && preg_match('/[\r\n]/', $v)) { $err('must be a single line'); return; }
                $max = $spec['max'] ?? self::DEFAULT_MAX[$type];
                $len = mb_strlen($v, 'UTF-8');
                if ($len > $max) { $err("must be at most $max characters (got $len)"); return; }
                if (isset($spec['min']) && $len < $spec['min']) { $err("must be at least {$spec['min']} characters"); return; }
                if (!empty($spec['required']) && trim($v) === '') { $err('must not be empty'); return; }
                if (isset($spec['pattern']) && !preg_match('~' . $spec['pattern'] . '~uD', $v)) { $err("must match {$spec['pattern']}"); return; }
                if ($type === 'cloze') {
                    $c = self::parseCloze($v);
                    if ($c['error'] !== null) { $err("has {$c['error']}"); return; }
                    if (($spec['blanks'] ?? 'required') !== 'optional' && $c['blanks'] === 0) { $err('needs at least one [answer] blank'); return; }
                }
                if ($type === 'choice_text') {
                    $c = self::parseChoiceText($v);
                    if ($c['error'] !== null) { $err("has {$c['error']}"); return; }
                    if ($c['groups'] === 0) { $err('needs at least one {*right|wrong} group'); return; }
                }
                return;

            case 'int':
                // json_decode gives 2.0 and 1e2 as floats where JS sees whole numbers.
                $whole = is_int($v) || (is_float($v) && is_finite($v) && floor($v) === $v);
                if (!$whole) { $err('must be a whole number'); return; }
                if (isset($spec['min']) && $v < $spec['min']) { $err("must be at least {$spec['min']}"); return; }
                if (isset($spec['max']) && $v > $spec['max']) { $err("must be at most {$spec['max']}"); return; }
                return;

            case 'bool':
                if (!is_bool($v)) { $err('must be true or false'); }
                return;

            case 'enum':
                if (!in_array($v, $spec['values'], true)) {
                    $err('must be one of ' . implode(', ', array_map(static fn ($x) => json_encode($x, JSON_UNESCAPED_UNICODE), $spec['values'])));
                }
                return;

            case 'list':
                if (!is_array($v)) { $err('must be a list'); return; }
                $n = count($v);
                if (isset($spec['min']) && $n < $spec['min']) { $err("needs at least {$spec['min']} item" . ($spec['min'] === 1 ? '' : 's')); return; }
                if (isset($spec['max']) && $n > $spec['max']) { $err("allows at most {$spec['max']} items (got $n)"); return; }
                $width = null;
                if (isset($spec['row_width']) && $parent !== null && is_array($parent[$spec['row_width']] ?? null)) {
                    $width = count($parent[$spec['row_width']]);
                }
                foreach (array_values($v) as $i => $item) {
                    $p = "{$path}[$i]";
                    if ($width !== null && is_array($item) && count($item) !== $width) {
                        $errors[] = ['path' => $p, 'message' => 'has ' . count($item) . " cells but {$spec['row_width']} has $width"];
                        continue;
                    }
                    self::value($item, $spec['of'], $p, $errors, $manifest, $v);
                }
                return;

            case 'object':
                if (!($v instanceof stdClass)) { $err('must be an object'); return; }
                self::fields($v, $spec['fields'], $path, $errors, $manifest, []);
                return;

            case 'block':
                if (!($v instanceof stdClass)) { $err('must be an object with a "type"'); return; }
                $kind = $spec['kind'] ?? null;
                $allowed = [];
                foreach ($manifest['blocks'] as $t => $d) {
                    if ($kind === null || $d['kind'] === $kind) {
                        $allowed[] = $t;
                    }
                }
                $blockType = $v->type ?? null;
                $tp = self::join($path, 'type');
                if (!is_string($blockType)) {
                    $errors[] = ['path' => $tp, 'message' => 'is required. Use one of: ' . implode(', ', $allowed)];
                    return;
                }
                $def = $manifest['blocks'][$blockType] ?? null;
                if ($def === null) {
                    $errors[] = ['path' => $tp, 'message' => "unknown block type \"$blockType\". Use one of: " . implode(', ', $allowed)];
                    return;
                }
                if ($kind !== null && $def['kind'] !== $kind) {
                    $errors[] = ['path' => $tp, 'message' => "\"$blockType\" is a {$def['kind']} block and cannot go here. Use one of: " . implode(', ', $allowed)];
                    return;
                }
                $before = count($errors);
                self::fields($v, $def['fields'], $path, $errors, $manifest, ['type']);
                if (!empty($def['min_blanks']) && count($errors) === $before && self::countBlanks($v, $def['fields']) < $def['min_blanks']) {
                    $err("needs at least {$def['min_blanks']} [answer] blank");
                }
                return;

            default:
                $err("has an unknown field type \"$type\" in components.json");
        }
    }

    private static function countBlanks(stdClass $block, array $fields): int
    {
        $n = 0;
        $walk = function (mixed $v, ?array $spec) use (&$walk, &$n): void {
            if ($v === null || $spec === null) {
                return;
            }
            if ($spec['type'] === 'cloze' && is_string($v)) {
                $n += self::parseCloze($v)['blanks'];
            } elseif ($spec['type'] === 'list' && is_array($v)) {
                foreach ($v as $x) {
                    $walk($x, $spec['of']);
                }
            } elseif ($spec['type'] === 'object' && $v instanceof stdClass) {
                foreach ($spec['fields'] as $k => $s) {
                    $walk($v->$k ?? null, $s);
                }
            }
        };
        foreach ($fields as $k => $s) {
            $walk($block->$k ?? null, $s);
        }
        return $n;
    }

    /** @return array{blanks:int, error:?string} Brackets are ASCII, so byte offsets are safe in UTF-8. */
    public static function parseCloze(string $s): array
    {
        $blanks = 0;
        $len = strlen($s);
        for ($i = 0; $i < $len; $i++) {
            $ch = $s[$i];
            if ($ch === ']') return ['blanks' => $blanks, 'error' => "a ']' with no '[' before it"];
            if ($ch !== '[') continue;
            $end = strpos($s, ']', $i + 1);
            if ($end === false) return ['blanks' => $blanks, 'error' => "a '[' that is never closed"];
            $inner = substr($s, $i + 1, $end - $i - 1);
            if (str_contains($inner, '[')) return ['blanks' => $blanks, 'error' => "a '[' inside another blank"];
            foreach (explode('|', $inner) as $a) {
                if (trim($a) === '') return ['blanks' => $blanks, 'error' => "an empty answer in [$inner]"];
            }
            $blanks++;
            $i = $end;
        }
        return ['blanks' => $blanks, 'error' => null];
    }

    /** @return array{groups:int, error:?string} */
    public static function parseChoiceText(string $s): array
    {
        $groups = 0;
        $len = strlen($s);
        for ($i = 0; $i < $len; $i++) {
            $ch = $s[$i];
            if ($ch === '}') return ['groups' => $groups, 'error' => "a '}' with no '{' before it"];
            if ($ch !== '{') continue;
            $end = strpos($s, '}', $i + 1);
            if ($end === false) return ['groups' => $groups, 'error' => "a '{' that is never closed"];
            $inner = substr($s, $i + 1, $end - $i - 1);
            if (str_contains($inner, '{')) return ['groups' => $groups, 'error' => "a '{' inside another group"];
            $raw = array_map('trim', explode('|', $inner));
            if (count($raw) < 2) return ['groups' => $groups, 'error' => "{{$inner}} needs at least two options"];
            $starred = count(array_filter($raw, static fn ($o) => str_starts_with($o, '*')));
            if ($starred !== 1) return ['groups' => $groups, 'error' => "{{$inner}} needs exactly one option starred with *, found $starred"];
            foreach ($raw as $o) {
                $option = str_starts_with($o, '*') ? trim(substr($o, 1)) : $o;
                if ($option === '') {
                    return ['groups' => $groups, 'error' => "an empty option in {{$inner}}"];
                }
            }
            $groups++;
            $i = $end;
        }
        return ['groups' => $groups, 'error' => null];
    }
}

final class LanguageLessons
{
    public const MAX_DOC_BYTES = 200000;
    public const MAX_ANSWERS_BYTES = 65536;
    public const MAX_TOKENS = 10;
    public const PROJECT = 'language';
    public const ROLE = 'author';

    private static ?array $manifest = null;

    public static function manifest(): array
    {
        if (self::$manifest === null) {
            $raw = file_get_contents(LANGUAGE_VIEW_DIR . '/components.json');
            self::$manifest = json_decode((string) $raw, true, 64, JSON_THROW_ON_ERROR);
        }
        return self::$manifest;
    }

    /** Everything an AI needs to write a lesson: the rules, the component manifest, a full example. */
    public static function authoringGuide(): string
    {
        return rtrim((string) file_get_contents(LANGUAGE_VIEW_DIR . '/AUTHORING.md')) . "\n\n"
            . "## components.json\n\n```json\n" . rtrim((string) file_get_contents(LANGUAGE_VIEW_DIR . '/components.json')) . "\n```\n\n"
            . "## Example: Lesson 1 (Slovenian, biti)\n\n```json\n" . rtrim((string) file_get_contents(LANGUAGE_VIEW_DIR . '/examples/sl-biti.json')) . "\n```\n";
    }

    /**
     * Validate a decoded lesson (stdClass) or throw with every error at once.
     * @return string the document re-encoded for storage
     */
    public static function check(mixed $doc): string
    {
        $errors = LanguageLessonValidator::validate($doc, self::manifest());
        if ($errors !== []) {
            throw new LanguageLessonError('The lesson has ' . count($errors) . ' problem' . (count($errors) === 1 ? '' : 's') . '.', 422, $errors);
        }
        $json = json_encode($doc, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        if ($json === false || strlen($json) > self::MAX_DOC_BYTES) {
            throw new LanguageLessonError('The lesson is too large (over ' . (self::MAX_DOC_BYTES / 1000) . ' KB). Split it into two lessons.', 413);
        }
        return $json;
    }

    /** A lesson document may arrive as an object or, from some AI clients, as a JSON string. */
    public static function coerceDoc(mixed $doc): mixed
    {
        if (is_string($doc)) {
            if (strlen($doc) > self::MAX_DOC_BYTES * 2) {
                throw new LanguageLessonError('The lesson is too large.', 413);
            }
            $decoded = json_decode($doc, false, 64);
            if (json_last_error() !== JSON_ERROR_NONE) {
                throw new LanguageLessonError('The lesson string is not valid JSON: ' . json_last_error_msg(), 400);
            }
            return $decoded;
        }
        return $doc;
    }

    public static function decodeStored(?string $json): ?stdClass
    {
        if ($json === null) {
            return null;
        }
        $doc = json_decode($json, false);
        return $doc instanceof stdClass ? $doc : null;
    }

    // ------------------------------------------------------------------
    //  Reading (any signed-in user). Only published lessons by active
    //  accounts with a username, which is the author part of the address.
    // ------------------------------------------------------------------

    private const PUBLIC_AUTHOR = "u.is_active = 1 AND u.username IS NOT NULL AND u.username <> ''";

    /** The courses on offer: a language learned (code) through another (from). */
    public static function languages(): array
    {
        $rows = Database::read()->query(
            'SELECT l.language, l.from_language, COUNT(*) AS lessons, COUNT(DISTINCT l.user_id) AS authors
             FROM language_lessons l JOIN users u ON u.id = l.user_id
             WHERE l.published_doc IS NOT NULL AND ' . self::PUBLIC_AUTHOR . '
             GROUP BY l.language, l.from_language'
        )->fetchAll();
        // Courses of one language sit together (Slovenian from English, then from
        // German), the language with the most lessons first.
        $total = [];
        foreach ($rows as $r) {
            $total[$r['language']] = ($total[$r['language']] ?? 0) + (int) $r['lessons'];
        }
        usort($rows, static fn (array $a, array $b) =>
            [$total[$b['language']], $a['language'], (int) $b['lessons'], $a['from_language']]
            <=> [$total[$a['language']], $b['language'], (int) $a['lessons'], $b['from_language']]);
        return array_map(static fn (array $r) => [
            'code'    => $r['language'],
            'from'    => $r['from_language'],
            'lessons' => (int) $r['lessons'],
            'authors' => (int) $r['authors'],
        ], $rows);
    }

    /** Author label: display name, else username. Never the email, this is shown to other people. */
    private const AUTHOR_NAME = "COALESCE(NULLIF(u.display_name, ''), u.username)";

    public static function authors(string $lang, string $from): array
    {
        $stmt = Database::read()->prepare(
            'SELECT u.username, ' . self::AUTHOR_NAME . ' AS name, u.avatar_url,
                    COUNT(*) AS lessons, MAX(l.published_at) AS last_published
             FROM language_lessons l JOIN users u ON u.id = l.user_id
             WHERE l.language = ? AND l.from_language = ? AND l.published_doc IS NOT NULL AND ' . self::PUBLIC_AUTHOR . '
             GROUP BY u.id, u.username, u.display_name, u.avatar_url
             ORDER BY lessons DESC, name'
        );
        $stmt->execute([$lang, $from]);
        return array_map(static fn (array $r) => [
            'username'       => $r['username'],
            'name'           => $r['name'],
            'avatar_url'     => $r['avatar_url'],
            'lessons'        => (int) $r['lessons'],
            'last_published' => $r['last_published'],
        ], $stmt->fetchAll());
    }

    /** @return array{author: array, lessons: array}|null */
    public static function lessons(string $lang, string $from, string $username, int $viewerId): ?array
    {
        $stmt = Database::read()->prepare(
            'SELECT l.id, l.slug, l.published_doc, l.published_at,
                    u.username, ' . self::AUTHOR_NAME . ' AS name, u.avatar_url
             FROM language_lessons l JOIN users u ON u.id = l.user_id
             WHERE l.language = ? AND l.from_language = ? AND u.username = ? AND l.published_doc IS NOT NULL AND ' . self::PUBLIC_AUTHOR
        );
        $stmt->execute([$lang, $from, $username]);
        $rows = $stmt->fetchAll();
        if ($rows === []) {
            return null;
        }
        $scores = self::viewerScores(array_map(static fn ($r) => (int) $r['id'], $rows), $viewerId);
        $lessons = [];
        foreach ($rows as $r) {
            $doc = self::decodeStored($r['published_doc']);
            if ($doc === null) {
                continue;
            }
            $id = (int) $r['id'];
            $lessons[] = [
                'id'      => $id,
                'slug'    => $r['slug'],
                'number'  => (int) ($doc->number ?? 0),
                'title'   => (string) ($doc->title ?? ''),
                'level'   => (string) ($doc->level ?? ''),
                'minutes' => (int) ($doc->minutes ?? 0),
                'summary' => (string) ($doc->summary ?? ''),
                'best'    => $scores[$id]['best'] ?? null,
                'tries'   => $scores[$id]['tries'] ?? 0,
            ];
        }
        usort($lessons, static fn ($a, $b) => [$a['number'], $a['title']] <=> [$b['number'], $b['title']]);
        return [
            'author'  => ['username' => $rows[0]['username'], 'name' => $rows[0]['name'], 'avatar_url' => $rows[0]['avatar_url']],
            'lessons' => $lessons,
        ];
    }

    /** @return array<int, array{best: array{score:int,total:int}, tries:int}> */
    private static function viewerScores(array $lessonIds, int $viewerId): array
    {
        if ($lessonIds === []) {
            return [];
        }
        $in = implode(',', array_fill(0, count($lessonIds), '?'));
        $stmt = Database::read()->prepare(
            "SELECT lesson_id, score, total FROM language_attempts WHERE user_id = ? AND lesson_id IN ($in)"
        );
        $stmt->execute([$viewerId, ...$lessonIds]);
        $out = [];
        foreach ($stmt->fetchAll() as $a) {
            $id = (int) $a['lesson_id'];
            $score = (int) $a['score'];
            $total = max(1, (int) $a['total']);
            $out[$id]['tries'] = ($out[$id]['tries'] ?? 0) + 1;
            $best = $out[$id]['best'] ?? null;
            if ($best === null || $score / $total > $best['score'] / max(1, $best['total'])) {
                $out[$id]['best'] = ['score' => $score, 'total' => $total];
            }
        }
        return $out;
    }

    public static function lesson(string $lang, string $from, string $username, string $slug, int $viewerId): ?array
    {
        $list = self::lessons($lang, $from, $username, $viewerId);
        if ($list === null) {
            return null;
        }
        $hit = null;
        foreach ($list['lessons'] as $l) {
            if ($l['slug'] === $slug) {
                $hit = $l;
            }
        }
        if ($hit === null) {
            return null;
        }
        $stmt = Database::read()->prepare('SELECT published_doc, published_at FROM language_lessons WHERE id = ?');
        $stmt->execute([$hit['id']]);
        $row = $stmt->fetch();
        $attempts = Database::read()->prepare(
            'SELECT score, total, created_at FROM language_attempts
             WHERE lesson_id = ? AND user_id = ? ORDER BY created_at DESC, id DESC LIMIT 5'
        );
        $attempts->execute([$hit['id'], $viewerId]);
        return [
            'lesson' => [
                'id'           => $hit['id'],
                'doc'          => self::decodeStored($row['published_doc']),
                'published_at' => $row['published_at'],
                'best'         => $hit['best'],
            ],
            'author'   => $list['author'],
            'siblings' => array_map(static fn ($l) => [
                'slug' => $l['slug'], 'number' => $l['number'], 'title' => $l['title'], 'best' => $l['best'],
            ], $list['lessons']),
            'attempts' => array_map(static fn ($a) => [
                'score' => (int) $a['score'], 'total' => (int) $a['total'], 'created_at' => $a['created_at'],
            ], $attempts->fetchAll()),
        ];
    }

    public static function recordAttempt(int $lessonId, int $userId, mixed $score, mixed $total, mixed $answers): array
    {
        if (!is_int($score) || !is_int($total) || $total < 1 || $total > 1000 || $score < 0 || $score > $total) {
            throw new LanguageLessonError('score and total must be whole numbers with 0 <= score <= total', 400);
        }
        $stmt = Database::read()->prepare('SELECT id FROM language_lessons WHERE id = ? AND published_doc IS NOT NULL');
        $stmt->execute([$lessonId]);
        if (!$stmt->fetch()) {
            throw new LanguageLessonError('Lesson not found', 404);
        }
        $json = $answers === null ? null : json_encode($answers, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        if ($json !== null && ($json === false || strlen($json) > self::MAX_ANSWERS_BYTES)) {
            $json = null; // the score still counts; the raw answers are a nicety
        }
        Database::write()->prepare(
            'INSERT INTO language_attempts (lesson_id, user_id, score, total, answers) VALUES (?, ?, ?, ?, ?)'
        )->execute([$lessonId, $userId, $score, $total, $json]);
        return ['id' => (int) Database::write()->lastInsertId(), 'score' => $score, 'total' => $total];
    }

    // ------------------------------------------------------------------
    //  Authoring (author role). Every query is scoped to the owner.
    // ------------------------------------------------------------------

    public static function listMine(int $userId, ?string $language = null, ?string $from = null): array
    {
        $sql = 'SELECT l.id, l.language, l.from_language, l.slug, l.number, l.title, l.source, l.draft_updated_at, l.published_at,
                       (l.published_doc IS NOT NULL) AS is_published,
                       (l.published_doc IS NOT NULL AND l.published_doc <> l.draft_doc) AS has_changes,
                       (SELECT COUNT(*) FROM language_attempts a WHERE a.lesson_id = l.id) AS attempts
                FROM language_lessons l WHERE l.user_id = ?';
        $params = [$userId];
        if ($language !== null) {
            $sql .= ' AND l.language = ?';
            $params[] = $language;
        }
        if ($from !== null) {
            $sql .= ' AND l.from_language = ?';
            $params[] = $from;
        }
        $stmt = Database::read()->prepare($sql . ' ORDER BY l.language, l.from_language, l.number, l.title');
        $stmt->execute($params);
        return array_map([self::class, 'mineRow'], $stmt->fetchAll());
    }

    private static function mineRow(array $r): array
    {
        $published = (int) $r['is_published'] === 1;
        return [
            'id'               => (int) $r['id'],
            'language'         => $r['language'],
            'from'             => $r['from_language'],
            'slug'             => $r['slug'],
            'number'           => (int) $r['number'],
            'title'            => $r['title'],
            'source'           => $r['source'],
            'status'           => !$published ? 'draft' : ((int) $r['has_changes'] === 1 ? 'changed' : 'published'),
            'draft_updated_at' => $r['draft_updated_at'],
            'published_at'     => $r['published_at'],
            'attempts'         => (int) $r['attempts'],
        ];
    }

    public static function getMine(int $userId, int $id): array
    {
        $stmt = Database::read()->prepare(
            'SELECT l.*, (l.published_doc IS NOT NULL) AS is_published,
                    (l.published_doc IS NOT NULL AND l.published_doc <> l.draft_doc) AS has_changes,
                    (SELECT COUNT(*) FROM language_attempts a WHERE a.lesson_id = l.id) AS attempts
             FROM language_lessons l WHERE l.id = ? AND l.user_id = ?'
        );
        $stmt->execute([$id, $userId]);
        $row = $stmt->fetch();
        if (!$row) {
            throw new LanguageLessonError('Lesson not found', 404);
        }
        $out = self::mineRow($row);
        $out['doc'] = self::decodeStored($row['draft_doc']);
        return $out;
    }

    /** Who took this lesson's test, for its author. Names only, never emails. */
    public static function results(int $userId, int $id): array
    {
        self::getMine($userId, $id); // ownership check, 404 otherwise
        $stmt = Database::read()->prepare(
            "SELECT COALESCE(NULLIF(u.display_name, ''), NULLIF(u.username, ''), 'A learner') AS learner,
                    a.score, a.total, a.created_at
             FROM language_attempts a JOIN users u ON u.id = a.user_id
             WHERE a.lesson_id = ? ORDER BY a.created_at DESC, a.id DESC LIMIT 100"
        );
        $stmt->execute([$id]);
        return array_map(static fn (array $r) => [
            'learner' => $r['learner'], 'score' => (int) $r['score'], 'total' => (int) $r['total'], 'created_at' => $r['created_at'],
        ], $stmt->fetchAll());
    }

    /**
     * Save a draft. Never touches published_doc: what learners see changes only on publish.
     *
     * @param ?int $id    update this lesson (the page's editor)
     * @param bool $upsert with no id, update the lesson with the same course and
     *                     slug if there is one (the MCP door), instead of refusing
     * @return array{id:int, created:bool}
     */
    public static function saveDraft(int $userId, mixed $doc, string $source, ?int $id = null, bool $upsert = false): array
    {
        $json = self::check($doc);
        $lang = $doc->language;
        $from = $doc->from;
        $slug = $doc->slug;
        $course = "$lang-from-$from";
        $db = Database::write();

        $find = $db->prepare(
            'SELECT id FROM language_lessons WHERE user_id = ? AND language = ? AND from_language = ? AND slug = ?'
        );
        $find->execute([$userId, $lang, $from, $slug]);
        $same = $find->fetch() ?: null;

        if ($id === null) {
            if ($same !== null && !$upsert) {
                throw new LanguageLessonError("You already have a lesson called \"$slug\" in $course. Open it and save there, or change the slug.", 409);
            }
            if ($same !== null) {
                $id = (int) $same['id'];
            } else {
                $db->prepare(
                    'INSERT INTO language_lessons (user_id, language, from_language, slug, number, title, draft_doc, source, draft_updated_at)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())'
                )->execute([$userId, $lang, $from, $slug, (int) $doc->number, $doc->title, $json, $source]);
                return ['id' => (int) $db->lastInsertId(), 'created' => true];
            }
        }

        $own = $db->prepare('SELECT id, language, from_language, slug, published_doc FROM language_lessons WHERE id = ? AND user_id = ?');
        $own->execute([$id, $userId]);
        $row = $own->fetch();
        if (!$row) {
            throw new LanguageLessonError('Lesson not found', 404);
        }
        $moved = $row['language'] !== $lang || $row['from_language'] !== $from || $row['slug'] !== $slug;
        if ($moved && $row['published_doc'] !== null) {
            throw new LanguageLessonError(
                "This lesson is live at {$row['language']}-from-{$row['from_language']}/{$row['slug']}, so its language, "
                . 'from and slug cannot change. Unpublish it first.',
                409
            );
        }
        if ($moved && $same !== null && (int) $same['id'] !== $id) {
            throw new LanguageLessonError("You already have a lesson called \"$slug\" in $course.", 409);
        }
        $db->prepare(
            'UPDATE language_lessons
             SET language = ?, from_language = ?, slug = ?, number = ?, title = ?, draft_doc = ?, source = ?, draft_updated_at = NOW()
             WHERE id = ? AND user_id = ?'
        )->execute([$lang, $from, $slug, (int) $doc->number, $doc->title, $json, $source, $id, $userId]);
        return ['id' => $id, 'created' => false];
    }

    /** Copy the draft live. Re-validated, because components.json may have changed since it was saved. */
    public static function publish(array $user, int $id): void
    {
        if (trim((string) ($user['username'] ?? '')) === '') {
            throw new LanguageLessonError('Set a username on your account page first. It becomes the author part of the lesson address.', 409);
        }
        $lesson = self::getMine((int) $user['id'], $id);
        $json = self::check($lesson['doc']);
        Database::write()->prepare(
            'UPDATE language_lessons SET draft_doc = ?, published_doc = ?, published_at = NOW() WHERE id = ? AND user_id = ?'
        )->execute([$json, $json, $id, (int) $user['id']]);
    }

    public static function unpublish(int $userId, int $id): void
    {
        self::getMine($userId, $id);
        Database::write()->prepare(
            'UPDATE language_lessons SET published_doc = NULL, published_at = NULL WHERE id = ? AND user_id = ?'
        )->execute([$id, $userId]);
    }

    public static function delete(int $userId, int $id): void
    {
        $stmt = Database::write()->prepare('DELETE FROM language_lessons WHERE id = ? AND user_id = ?');
        $stmt->execute([$id, $userId]);
        if ($stmt->rowCount() === 0) {
            throw new LanguageLessonError('Lesson not found', 404);
        }
    }

    // ------------------------------------------------------------------
    //  API tokens for the MCP endpoint
    // ------------------------------------------------------------------

    public static function listTokens(int $userId): array
    {
        $stmt = Database::read()->prepare(
            'SELECT id, label, created_at, last_used_at FROM language_tokens
             WHERE user_id = ? AND revoked_at IS NULL ORDER BY created_at DESC, id DESC'
        );
        $stmt->execute([$userId]);
        return array_map(static fn (array $r) => [
            'id' => (int) $r['id'], 'label' => $r['label'], 'created_at' => $r['created_at'], 'last_used_at' => $r['last_used_at'],
        ], $stmt->fetchAll());
    }

    /** @return array{id:int, token:string} the raw token, which is never retrievable again */
    public static function createToken(int $userId, mixed $label): array
    {
        $label = is_string($label) ? trim(preg_replace('/\s+/u', ' ', $label) ?? '') : '';
        if ($label === '' || mb_strlen($label) > 60) {
            throw new LanguageLessonError('Give the token a name of up to 60 characters, e.g. the AI tool it is for.', 400);
        }
        if (count(self::listTokens($userId)) >= self::MAX_TOKENS) {
            throw new LanguageLessonError('You have ' . self::MAX_TOKENS . ' tokens already. Revoke one you no longer use.', 409);
        }
        $token = 'lng_' . bin2hex(random_bytes(24));
        Database::write()->prepare(
            'INSERT INTO language_tokens (user_id, label, token_hash) VALUES (?, ?, ?)'
        )->execute([$userId, $label, hash('sha256', $token)]);
        return ['id' => (int) Database::write()->lastInsertId(), 'token' => $token];
    }

    public static function revokeToken(int $userId, int $id): void
    {
        $stmt = Database::write()->prepare(
            'UPDATE language_tokens SET revoked_at = NOW() WHERE id = ? AND user_id = ? AND revoked_at IS NULL'
        );
        $stmt->execute([$id, $userId]);
        if ($stmt->rowCount() === 0) {
            throw new LanguageLessonError('Token not found', 404);
        }
    }

    /**
     * Resolve a raw token to its owner, or null. The owner must still be an
     * active account holding the author role: that check is Auth's, live, on
     * every call, so taking the role away disarms every token at once.
     * @return array{user: array, token_id: int}|null
     */
    public static function resolveToken(string $raw): ?array
    {
        if (!preg_match('/^lng_[a-f0-9]{48}$/', $raw)) {
            return null;
        }
        $stmt = Database::read()->prepare(
            'SELECT t.id AS token_id, u.* FROM language_tokens t JOIN users u ON u.id = t.user_id
             WHERE t.token_hash = ? AND t.revoked_at IS NULL'
        );
        $stmt->execute([hash('sha256', $raw)]);
        $row = $stmt->fetch();
        if (!$row) {
            return null;
        }
        $tokenId = (int) $row['token_id'];
        unset($row['token_id'], $row['password_hash']);
        $row['id'] = (int) $row['id'];
        if (!Auth::userHasProjectRole($row, self::PROJECT, self::ROLE)) {
            return null;
        }
        Database::write()->prepare('UPDATE language_tokens SET last_used_at = NOW() WHERE id = ?')->execute([$tokenId]);
        return ['user' => $row, 'token_id' => $tokenId];
    }

    /** Count one save against the token's hourly budget; false once it is spent. */
    public static function spendSave(int $tokenId, int $perHour): bool
    {
        $db = Database::write();
        // MySQL applies SET left to right: window_count reads the OLD window_start.
        $db->prepare(
            'UPDATE language_tokens
             SET window_count = IF(window_start IS NULL OR window_start < NOW() - INTERVAL 1 HOUR, 1, window_count + 1),
                 window_start = IF(window_start IS NULL OR window_start < NOW() - INTERVAL 1 HOUR, NOW(), window_start)
             WHERE id = ?'
        )->execute([$tokenId]);
        $stmt = $db->prepare('SELECT window_count FROM language_tokens WHERE id = ?');
        $stmt->execute([$tokenId]);
        return (int) $stmt->fetchColumn() <= $perHour;
    }
}
