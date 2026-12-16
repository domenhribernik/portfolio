<?php
declare(strict_types=1);
define('SECURE_ACCESS', true);

// Backend for views/language, language lessons with a test.
//
// Audience: every branch needs a signed-in account (reading included, by
// design). Writing lessons and managing AI tokens needs the `author` role on
// the `language` project; site admins pass implicitly. Writes are always
// scoped to the caller's own rows.
//
// The AI door is app/proxys/language-mcp.php. Both doors store through
// app/services/language-lesson-service.php, which owns validation.
// Schema: app/models/language-model.sql

header('Content-Type: application/json; charset=utf-8');
// Responses vary with the session cookie, so they must never be cached.
header('Cache-Control: no-store');
// No Access-Control-Allow-Origin: cookie-authed, same-origin only.

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}

require_once __DIR__ . '/../config/dev-mode.php';
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../config/auth.php';
require_once __DIR__ . '/../services/language-lesson-service.php';

const LANG_RE   = '/^[a-z]{2,3}$/D';
const AUTHOR_RE = '/^[A-Za-z0-9._-]{3,32}$/D';
const SLUG_RE   = '/^[a-z0-9]+(-[a-z0-9]+)*$/D';
const MAX_BODY  = 450000;

$method   = $_SERVER['REQUEST_METHOD'];
$resource = $_GET['resource'] ?? null;
$action   = $_GET['action'] ?? null;
$id       = isset($_GET['id']) ? (int) $_GET['id'] : null;

try {
    $user = Auth::requireLogin();
    $userId = (int) $user['id'];

    switch ($resource) {
        case 'me':
            onlyGet($method);
            sendJson([
                'user' => [
                    'id'       => $userId,
                    'username' => $user['username'],
                    'name'     => ($user['display_name'] ?? '') !== '' ? $user['display_name'] : ($user['username'] ?? ''),
                ],
                'can_author' => Auth::hasProjectRole(LanguageLessons::PROJECT, LanguageLessons::ROLE),
            ]);

        case 'languages':
            onlyGet($method);
            sendJson(['languages' => LanguageLessons::languages()]);

        case 'authors':
            onlyGet($method);
            sendJson(['authors' => LanguageLessons::authors(param('lang', LANG_RE), param('from', LANG_RE))]);

        case 'lessons':
            onlyGet($method);
            $list = LanguageLessons::lessons(param('lang', LANG_RE), param('from', LANG_RE), param('author', AUTHOR_RE), $userId);
            if ($list === null) sendError('No lessons by this author in this course', 404);
            sendJson($list);

        case 'lesson':
            onlyGet($method);
            $lesson = LanguageLessons::lesson(param('lang', LANG_RE), param('from', LANG_RE), param('author', AUTHOR_RE), param('slug', SLUG_RE), $userId);
            if ($lesson === null) sendError('Lesson not found', 404);
            sendJson($lesson);

        case 'attempt':
            if ($method !== 'POST') sendError('Method not allowed', 405);
            if (!$id) sendError('Lesson id is required', 400);
            $body = readBody();
            sendJson(LanguageLessons::recordAttempt($id, $userId, $body->score ?? null, $body->total ?? null, $body->answers ?? null), 201);

        case 'mine':
            $author = Auth::requireProjectRole(LanguageLessons::PROJECT, LanguageLessons::ROLE);
            handleMine($method, $action, $id, $author);

        case 'results':
            Auth::requireProjectRole(LanguageLessons::PROJECT, LanguageLessons::ROLE);
            onlyGet($method);
            if (!$id) sendError('Lesson id is required', 400);
            sendJson(['results' => LanguageLessons::results($userId, $id)]);

        case 'tokens':
            Auth::requireProjectRole(LanguageLessons::PROJECT, LanguageLessons::ROLE);
            handleTokens($method, $id, $userId);

        default:
            sendError('Unknown resource', 400);
    }
} catch (LanguageLessonError $e) {
    $payload = ['error' => $e->getMessage()];
    if ($e->errors !== []) $payload['errors'] = $e->errors;
    sendJson($payload, $e->status);
} catch (\Throwable $e) {
    error_log('Language controller error: ' . $e->getMessage());
    sendError('Internal server error', 500);
}

function handleMine(string $method, ?string $action, ?int $id, array $author): never
{
    $userId = (int) $author['id'];
    if ($method === 'GET') {
        sendJson($id ? ['lesson' => LanguageLessons::getMine($userId, $id)] : ['lessons' => LanguageLessons::listMine($userId)]);
    }
    if ($method === 'POST' && $id && $action === 'publish') {
        LanguageLessons::publish($author, $id);
        sendJson(['lesson' => LanguageLessons::getMine($userId, $id)]);
    }
    if ($method === 'POST' && $id && $action === 'unpublish') {
        LanguageLessons::unpublish($userId, $id);
        sendJson(['lesson' => LanguageLessons::getMine($userId, $id)]);
    }
    if ($method === 'POST' && !$id) {
        $saved = LanguageLessons::saveDraft($userId, LanguageLessons::coerceDoc(readBody()->doc ?? null), 'editor');
        sendJson(['lesson' => LanguageLessons::getMine($userId, $saved['id'])], 201);
    }
    if ($method === 'PUT' && $id) {
        $saved = LanguageLessons::saveDraft($userId, LanguageLessons::coerceDoc(readBody()->doc ?? null), 'editor', $id);
        sendJson(['lesson' => LanguageLessons::getMine($userId, $saved['id'])]);
    }
    if ($method === 'DELETE' && $id) {
        LanguageLessons::delete($userId, $id);
        sendJson(['deleted' => $id]);
    }
    sendError('Unknown lesson action', 400);
}

function handleTokens(string $method, ?int $id, int $userId): never
{
    if ($method === 'GET') sendJson(['tokens' => LanguageLessons::listTokens($userId)]);
    if ($method === 'POST') sendJson(LanguageLessons::createToken($userId, readBody()->label ?? null), 201);
    if ($method === 'DELETE' && $id) {
        LanguageLessons::revokeToken($userId, $id);
        sendJson(['revoked' => $id]);
    }
    sendError('Unknown token action', 400);
}

// --- Helpers ---

function sendJson(mixed $data, int $code = 200): never
{
    http_response_code($code);
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function sendError(string $message, int $code = 400): never
{
    sendJson(['error' => $message], $code);
}

function onlyGet(string $method): void
{
    if ($method !== 'GET') sendError('Method not allowed', 405);
}

function param(string $name, string $pattern): string
{
    $v = $_GET[$name] ?? '';
    if (!is_string($v) || !preg_match($pattern, $v)) sendError("Missing or invalid $name", 400);
    return $v;
}

/** The body decoded with objects kept as objects, so a lesson's {} and [] stay distinct. */
function readBody(): stdClass
{
    $raw = (string) file_get_contents('php://input', false, null, 0, MAX_BODY + 1);
    if (strlen($raw) > MAX_BODY) sendError('Request too large', 413);
    if ($raw === '') return new stdClass();
    $body = json_decode($raw, false, 64);
    if (!($body instanceof stdClass)) sendError('Send a JSON object', 400);
    return $body;
}
