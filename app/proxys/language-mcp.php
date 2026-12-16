<?php
declare(strict_types=1);
define('SECURE_ACCESS', true);

// MCP server for views/language: lets an AI client read the authoring rules
// and save lesson DRAFTS for the token's owner. There is no publish tool, on
// purpose: a person publishes from the page after reading the draft, so a
// leaked token can never put anything in front of learners.
//
// Transport: Streamable HTTP, stateless, plain JSON responses (no SSE, no
// sessions). Speaks both shapes clients use today:
//   - 2025-03-26 .. 2025-11-25: `initialize` handshake, then requests
//   - 2026-07-28: no handshake, version per request in _meta, server/discover
//
// Auth: `Authorization: Bearer lng_...` (or `X-Language-Token: lng_...` where
// a proxy strips Authorization). Tokens are created on the page under
// My lessons, stored hashed, and every call re-checks that the owner still
// holds the `author` role on the `language` project.

header('Cache-Control: no-store');

require_once __DIR__ . '/../config/dev-mode.php';
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../config/auth.php';
require_once __DIR__ . '/../services/language-lesson-service.php';

const MCP_VERSIONS   = ['2026-07-28', '2025-11-25', '2025-06-18', '2025-03-26'];
const MCP_HANDSHAKE  = ['2025-11-25', '2025-06-18', '2025-03-26'];
const MCP_SERVER     = ['name' => 'language-lessons', 'title' => 'Language lessons', 'version' => '1.0.0'];
const MCP_MAX_BODY   = 450000;
const MCP_INSTRUCTIONS = 'Writes language lessons for the Language page. Call get_authoring_guide first and follow it exactly. '
    . 'Check every lesson with validate_lesson before save_draft. save_draft only ever creates a draft: tell the user to open '
    . 'the review link, read it, and press Publish themselves.';

// ------------------------------------------------------------------
//  Transport
// ------------------------------------------------------------------

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    // No server-initiated stream and no sessions to end.
    header('Allow: POST');
    http_response_code(405);
    exit;
}

// The spec requires validating Origin: a browser page elsewhere must not be
// able to drive this with a token it has somehow been given.
$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
if ($origin !== '') {
    $host = parse_url($origin, PHP_URL_HOST);
    $port = parse_url($origin, PHP_URL_PORT);
    $originHost = strtolower((string) $host . ($port !== null ? ':' . $port : ''));
    if (!is_string($host) || !hash_equals(strtolower($_SERVER['HTTP_HOST'] ?? ''), $originHost)) {
        rpcError(null, -32600, 'Cross-origin request rejected', 403);
    }
}

$headerVersion = $_SERVER['HTTP_MCP_PROTOCOL_VERSION'] ?? null;
if ($headerVersion !== null && !in_array($headerVersion, MCP_VERSIONS, true)) {
    rpcError(null, -32022, 'Unsupported protocol version', 400, ['supported' => MCP_VERSIONS, 'requested' => $headerVersion]);
}

$raw = (string) file_get_contents('php://input', false, null, 0, MCP_MAX_BODY + 1);
if (strlen($raw) > MCP_MAX_BODY) {
    rpcError(null, -32600, 'Request too large', 413);
}
$msg = json_decode($raw, false, 128);
if (is_array($msg)) {
    rpcError(null, -32600, 'Batching is not supported: send one JSON-RPC message per request', 400);
}
if (!($msg instanceof stdClass) || ($msg->jsonrpc ?? null) !== '2.0' || !is_string($msg->method ?? null)) {
    rpcError(null, -32600, 'Invalid JSON-RPC request', 400);
}
$isNotification = !property_exists($msg, 'id');
$rpcId = $msg->id ?? null;
$params = ($msg->params ?? null) instanceof stdClass ? $msg->params : new stdClass();

try {
    $auth = authenticate();
    if ($auth === null) {
        rpcError($rpcId, -32001, 'Missing, revoked or unauthorized token. Create one on the Language page under My lessons, '
            . 'and make sure your account still has the author role.', 401);
    }
    if ($isNotification) {
        http_response_code(202);
        exit;
    }

    switch ($msg->method) {
        case 'initialize':
            $asked = is_string($params->protocolVersion ?? null) ? $params->protocolVersion : '';
            rpcResult($rpcId, [
                'protocolVersion' => in_array($asked, MCP_HANDSHAKE, true) ? $asked : MCP_HANDSHAKE[0],
                'capabilities'    => ['tools' => ['listChanged' => false]],
                'serverInfo'      => MCP_SERVER,
                'instructions'    => MCP_INSTRUCTIONS,
            ]);
        case 'server/discover':
            rpcResult($rpcId, [
                'resultType'        => 'complete',
                'supportedVersions' => MCP_VERSIONS,
                'capabilities'      => ['tools' => new stdClass()],
                'instructions'      => MCP_INSTRUCTIONS,
                '_meta'             => ['io.modelcontextprotocol/serverInfo' => MCP_SERVER],
            ]);
        case 'ping':
            rpcResult($rpcId, ['resultType' => 'complete']);
        case 'tools/list':
            rpcResult($rpcId, ['resultType' => 'complete', 'tools' => toolDefinitions()]);
        case 'tools/call':
            $name = $params->name ?? null;
            $nameHeader = $_SERVER['HTTP_MCP_NAME'] ?? null;
            if ($nameHeader !== null && $nameHeader !== $name) {
                rpcError($rpcId, -32020, 'Mcp-Name header does not match params.name', 400);
            }
            $args = ($params->arguments ?? null) instanceof stdClass ? $params->arguments : new stdClass();
            rpcResult($rpcId, callTool(is_string($name) ? $name : '', $args, $auth));
        default:
            rpcError($rpcId, -32601, 'Method not found: ' . $msg->method, 200);
    }
} catch (\Throwable $e) {
    error_log('Language MCP error: ' . $e->getMessage());
    rpcError($rpcId, -32603, 'Internal error', 500);
}

// ------------------------------------------------------------------
//  Tools
// ------------------------------------------------------------------

function toolDefinitions(): array
{
    $lessonArg = [
        'type'        => 'object',
        'description' => 'The whole lesson document, shaped exactly as get_authoring_guide describes.',
    ];
    return [
        [
            'name'        => 'get_authoring_guide',
            'title'       => 'Read the authoring guide',
            'description' => 'Read this first, every session. The rules for writing a lesson, every component the page can render '
                . '(components.json, with fields, rules and an example each) and a complete example lesson.',
            'inputSchema' => ['type' => 'object', 'additionalProperties' => false],
            'annotations' => ['readOnlyHint' => true],
        ],
        [
            'name'        => 'list_my_lessons',
            'title'       => 'List my lessons',
            'description' => "The token owner's lessons, drafts and published, with id, language, from, slug, number and status. "
                . 'A course is a language taught through another (language sl, from en). Use it to pick the next lesson '
                . 'number in a course and to avoid reusing a slug there.',
            'inputSchema' => [
                'type' => 'object',
                'properties' => [
                    'language' => ['type' => 'string', 'description' => 'Only this language learned, e.g. sl.'],
                    'from'     => ['type' => 'string', 'description' => 'Only lessons taught in this language, e.g. en.'],
                ],
                'additionalProperties' => false,
            ],
            'annotations' => ['readOnlyHint' => true],
        ],
        [
            'name'        => 'get_lesson',
            'title'       => 'Read one of my lessons',
            'description' => "The current draft of one of the token owner's lessons, as the full lesson document. "
                . 'Read earlier lessons before writing the next one, so it builds on what they taught.',
            'inputSchema' => [
                'type' => 'object',
                'properties' => [
                    'id'       => ['type' => 'integer', 'description' => 'Lesson id from list_my_lessons.'],
                    'language' => ['type' => 'string', 'description' => 'With slug, instead of id.'],
                    'from'     => ['type' => 'string', 'description' => 'With language and slug, when the slug is used in more than one course.'],
                    'slug'     => ['type' => 'string'],
                ],
                'additionalProperties' => false,
            ],
            'annotations' => ['readOnlyHint' => true],
        ],
        [
            'name'        => 'validate_lesson',
            'title'       => 'Check a lesson',
            'description' => 'Check a lesson against the same rules the server applies on save, without saving. '
                . 'Returns every problem with its path, e.g. test[2].items[0].text.',
            'inputSchema' => [
                'type' => 'object',
                'properties' => ['lesson' => $lessonArg],
                'required' => ['lesson'],
                'additionalProperties' => false,
            ],
            'annotations' => ['readOnlyHint' => true],
        ],
        [
            'name'        => 'save_draft',
            'title'       => 'Save a lesson draft',
            'description' => 'Save a lesson as a draft for its author to review. It never publishes. A lesson with the same '
                . 'language, from and slug as an existing one replaces that lesson\'s draft; what learners see only changes when '
                . 'the author presses Publish on the page. Returns the review link to give the user.',
            'inputSchema' => [
                'type' => 'object',
                'properties' => ['lesson' => $lessonArg],
                'required' => ['lesson'],
                'additionalProperties' => false,
            ],
            'annotations' => ['readOnlyHint' => false, 'destructiveHint' => false, 'idempotentHint' => true, 'openWorldHint' => false],
        ],
    ];
}

/** @param array{user: array, token_id: int} $auth */
function callTool(string $name, stdClass $args, array $auth): array
{
    $userId = (int) $auth['user']['id'];
    try {
        switch ($name) {
            case 'get_authoring_guide':
                return toolText(LanguageLessons::authoringGuide());

            case 'list_my_lessons':
                $lang = $args->language ?? null;
                $from = $args->from ?? null;
                $lessons = LanguageLessons::listMine(
                    $userId,
                    is_string($lang) && $lang !== '' ? $lang : null,
                    is_string($from) && $from !== '' ? $from : null
                );
                return toolJson(['lessons' => $lessons], $lessons === [] ? 'No lessons yet.' : null);

            case 'get_lesson':
                $id = $args->id ?? null;
                if (!is_int($id)) {
                    $id = findIdBySlug($userId, $args->language ?? null, $args->from ?? null, $args->slug ?? null);
                }
                $lesson = LanguageLessons::getMine($userId, $id);
                return toolJson(['lesson' => $lesson]);

            case 'validate_lesson':
                $doc = LanguageLessons::coerceDoc($args->lesson ?? null);
                LanguageLessons::check($doc);
                return toolJson(['valid' => true, 'errors' => []], 'The lesson is valid.');

            case 'save_draft':
                $perHour = (int) (getenv('LANGUAGE_MCP_SAVES_PER_HOUR') ?: 30);
                if (!LanguageLessons::spendSave($auth['token_id'], $perHour)) {
                    return toolError("This token has saved $perHour drafts in the last hour. Wait, then try again.");
                }
                $doc = LanguageLessons::coerceDoc($args->lesson ?? null);
                $saved = LanguageLessons::saveDraft($userId, $doc, 'mcp', null, true);
                $lesson = LanguageLessons::getMine($userId, $saved['id']);
                $url = reviewUrl($saved['id']);
                $what = $saved['created'] ? 'Saved a new draft' : 'Replaced the draft of an existing lesson';
                $live = $lesson['status'] === 'draft' ? '' : ' The published version learners see has not changed.';
                return toolJson(
                    ['id' => $saved['id'], 'created' => $saved['created'], 'status' => $lesson['status'], 'review_url' => $url],
                    "$what (id {$saved['id']}).$live Ask the user to review it and press Publish: $url"
                );

            default:
                return toolError("Unknown tool \"$name\".");
        }
    } catch (LanguageLessonError $e) {
        $text = $e->getMessage();
        foreach ($e->errors as $err) {
            $text .= "\n- " . ($err['path'] === '' ? '(lesson)' : $err['path']) . ': ' . $err['message'];
        }
        return toolError($text, $e->errors !== [] ? ['valid' => false, 'errors' => $e->errors] : null);
    }
}

function findIdBySlug(int $userId, mixed $lang, mixed $from, mixed $slug): int
{
    if (!is_string($lang) || !is_string($slug)) {
        throw new LanguageLessonError('Pass an id, or a language and a slug.', 400);
    }
    $from = is_string($from) && $from !== '' ? $from : null;
    $hits = array_values(array_filter(
        LanguageLessons::listMine($userId, $lang, $from),
        static fn (array $l) => $l['slug'] === $slug
    ));
    if (count($hits) > 1) {
        $courses = implode(', ', array_map(static fn ($l) => $l['from'], $hits));
        throw new LanguageLessonError("The slug \"$slug\" is used in more than one $lang course (from $courses). Pass from too, or the id.", 400);
    }
    if ($hits === []) {
        throw new LanguageLessonError("No $lang lesson with slug \"$slug\"" . ($from ? " taught from $from" : '') . '.', 404);
    }
    return $hits[0]['id'];
}

function reviewUrl(int $id): string
{
    $https = ($_SERVER['HTTPS'] ?? '') !== '' && $_SERVER['HTTPS'] !== 'off';
    $host = preg_replace('/[^A-Za-z0-9.:-]/', '', $_SERVER['HTTP_HOST'] ?? 'domenhribernik.com');
    return ($https ? 'https' : 'http') . '://' . $host . '/views/language/#/mine/' . $id;
}

function toolText(string $text): array
{
    return ['resultType' => 'complete', 'content' => [['type' => 'text', 'text' => $text]], 'isError' => false];
}

function toolJson(array $data, ?string $summary = null): array
{
    $json = json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT);
    return [
        'resultType'        => 'complete',
        'content'           => [['type' => 'text', 'text' => $summary !== null ? "$summary\n\n$json" : $json]],
        'structuredContent' => $data,
        'isError'           => false,
    ];
}

function toolError(string $text, ?array $data = null): array
{
    $out = ['resultType' => 'complete', 'content' => [['type' => 'text', 'text' => $text]], 'isError' => true];
    if ($data !== null) {
        $out['structuredContent'] = $data;
    }
    return $out;
}

// ------------------------------------------------------------------
//  Auth and JSON-RPC plumbing
// ------------------------------------------------------------------

/** @return array{user: array, token_id: int}|null */
function authenticate(): ?array
{
    // Apache under CGI/FPM drops Authorization unless a rewrite rule restores
    // it, and prod's .htaccess is not in the repo, so look everywhere it lands.
    $candidates = [
        $_SERVER['HTTP_AUTHORIZATION'] ?? null,
        $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? null,
    ];
    if (function_exists('getallheaders')) {
        foreach (getallheaders() as $k => $v) {
            if (strcasecmp($k, 'Authorization') === 0) $candidates[] = $v;
        }
    }
    $token = null;
    foreach ($candidates as $c) {
        if (is_string($c) && preg_match('/^\s*Bearer\s+(\S+)\s*$/i', $c, $m)) {
            $token = $m[1];
            break;
        }
    }
    $token ??= $_SERVER['HTTP_X_LANGUAGE_TOKEN'] ?? null;
    return is_string($token) ? LanguageLessons::resolveToken(trim($token)) : null;
}

function rpcResult(mixed $id, array $result): never
{
    header('Content-Type: application/json; charset=utf-8');
    http_response_code(200);
    echo json_encode(['jsonrpc' => '2.0', 'id' => $id, 'result' => $result], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function rpcError(mixed $id, int $code, string $message, int $http, ?array $data = null): never
{
    header('Content-Type: application/json; charset=utf-8');
    http_response_code($http);
    $error = ['code' => $code, 'message' => $message];
    if ($data !== null) $error['data'] = $data;
    echo json_encode(['jsonrpc' => '2.0', 'id' => $id, 'error' => $error], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}
