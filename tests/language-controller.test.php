<?php
declare(strict_types=1);

// Integration tests for the two doors into views/language:
//   app/controllers/language-controller.php  (the page, cookie session)
//   app/proxys/language-mcp.php              (AI clients, bearer token)
//
// The contracts held here:
//   READING NEEDS AN ACCOUNT, WRITING NEEDS THE ROLE. Signed out is 401 on
//     everything; a signed-in reader without the author role is 403 on every
//     authoring branch.
//   A DRAFT NEVER REACHES LEARNERS. Saving, from either door, never changes
//     what readers get; only Publish on the page does, and the MCP door has no
//     way to publish at all.
//   A TOKEN IS ONLY AS GOOD AS ITS OWNER'S ROLE. Revoking the token, or the
//     role, disarms it on the next call.
//   NAMES, NEVER EMAILS, in anything another person reads.
//
// Runs ONLY against the local scratch DB (127.0.0.1/portfolio): the DB_* env
// overrides below make database.php skip app/.env (which points at the remote
// production database). Never run these against prod.
//
// Requires the seeded test users in the local DB:
//   admin@test.local  session token = 64 x 'a'
//   guest@test.local  session token = 64 x 'b'
// Applies app/models/language-model.sql if absent. Teardown deletes only rows
// this run created (id baselines), drops any role it granted, and restores the
// admin fixture's username.
//
// Run: /opt/lampp/bin/php tests/language-controller.test.php

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('CLI only');
}

const DB_DSN   = 'mysql:host=127.0.0.1;port=3306;dbname=portfolio;charset=utf8mb4';
const DB_USER  = 'portfolio_dev';
const DB_PASS  = 'R2miswz1pNKOxdl4';
const PHP_BIN  = PHP_BINARY;
const DOC_ROOT = __DIR__ . '/..';
const HOST     = '127.0.0.1';
const PORT     = 8973;
const BASE     = 'http://' . HOST . ':' . PORT;
const API      = BASE . '/app/controllers/language-controller.php';
const MCP      = BASE . '/app/proxys/language-mcp.php';
const SAVES_PER_HOUR = 5;

// A language code no real lesson will use, so the scratch DB's own lessons
// never collide with the assertions.
const LANG = 'qx';
const FROM = 'en'; // what sl-biti.json is taught in

$ADMIN_SID = str_repeat('a', 64);
$GUEST_SID = str_repeat('b', 64);

$passed = 0;
$failed = 0;

function check(string $name, bool $cond, string $detail = ''): void
{
    global $passed, $failed;
    if ($cond) {
        $passed++;
        echo "  ok  $name\n";
    } else {
        $failed++;
        echo "FAIL  $name" . ($detail !== '' ? "  ($detail)" : '') . "\n";
    }
}

/** @return array{status:int, body:mixed, raw:string, headers:string[]} */
function request(string $method, string $url, ?string $sid = null, mixed $body = null, array $extraHeaders = []): array
{
    $headers = $extraHeaders;
    if ($sid !== null) {
        $headers[] = 'Cookie: portfolio_sid=' . $sid;
    }
    $opts = ['http' => ['method' => $method, 'ignore_errors' => true, 'timeout' => 15]];
    if ($body !== null) {
        $headers[] = 'Content-Type: application/json';
        $opts['http']['content'] = is_string($body) ? $body : json_encode($body, JSON_UNESCAPED_UNICODE);
    }
    if ($headers) $opts['http']['header'] = implode("\r\n", $headers);
    $raw = @file_get_contents($url, false, stream_context_create($opts));
    $status = 0;
    foreach ($http_response_header ?? [] as $h) {
        if (preg_match('#^HTTP/\S+\s+(\d{3})#', $h, $m)) {
            $status = (int) $m[1];
        }
    }
    return [
        'status'  => $status,
        'body'    => $raw !== false && $raw !== '' ? json_decode($raw, true) : null,
        'raw'     => $raw === false ? '' : $raw,
        'headers' => $http_response_header ?? [],
    ];
}

function hasHeader(array $headers, string $name): bool
{
    foreach ($headers as $h) {
        if (stripos($h, $name . ':') === 0) return true;
    }
    return false;
}

/** One JSON-RPC call to the MCP door. */
function rpc(?string $token, string $method, array $params = [], array $extra = [], bool $notification = false): array
{
    $msg = ['jsonrpc' => '2.0', 'method' => $method];
    if (!$notification) $msg['id'] = random_int(1, 1_000_000);
    if ($params !== []) $msg['params'] = $params;
    $headers = array_merge(['Accept: application/json, text/event-stream'], $extra);
    if ($token !== null) $headers[] = 'Authorization: Bearer ' . $token;
    return request('POST', MCP, null, $msg, $headers);
}

function tool(string $token, string $name, array $args = []): array
{
    $res = rpc($token, 'tools/call', ['name' => $name, 'arguments' => (object) $args]);
    return $res['body']['result'] ?? ['_raw' => $res];
}

// ------------------------------------------------------------------
//  Fixtures
// ------------------------------------------------------------------

$pdo = new PDO(DB_DSN, DB_USER, DB_PASS, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
$admin = $pdo->query("SELECT id, username FROM users WHERE email = 'admin@test.local'")->fetch(PDO::FETCH_ASSOC);
$guestId = (int) $pdo->query("SELECT id FROM users WHERE email = 'guest@test.local'")->fetchColumn();
if (!$admin || $guestId === 0) {
    fwrite(STDERR, "Missing admin/guest fixture users in local DB\n");
    exit(1);
}
$adminId = (int) $admin['id'];
$adminUsername = $admin['username'];

$schema = (string) file_get_contents(DOC_ROOT . '/app/models/language-model.sql');
$schema = preg_replace('/^\s*--.*$/m', '', $schema);
foreach (array_filter(array_map('trim', explode(';', $schema))) as $sql) {
    $pdo->exec($sql);
}
$projectId = (int) $pdo->query("SELECT id FROM projects WHERE project_key = 'language'")->fetchColumn();
$guestHadRole = (bool) $pdo->query("SELECT 1 FROM user_project_roles WHERE user_id = $guestId AND project_id = $projectId")->fetchColumn();

$lessonBaseline = (int) $pdo->query('SELECT COALESCE(MAX(id), 0) FROM language_lessons')->fetchColumn();
$tokenBaseline  = (int) $pdo->query('SELECT COALESCE(MAX(id), 0) FROM language_tokens')->fetchColumn();

register_shutdown_function(function () use ($pdo, $lessonBaseline, $tokenBaseline, $adminId, $adminUsername, $guestId, $projectId, $guestHadRole) {
    // Attempts cascade off the lessons.
    $pdo->exec("DELETE FROM language_lessons WHERE id > $lessonBaseline");
    $pdo->exec("DELETE FROM language_tokens WHERE id > $tokenBaseline");
    if (!$guestHadRole) {
        $pdo->exec("DELETE FROM user_project_roles WHERE user_id = $guestId AND project_id = $projectId");
    }
    $pdo->prepare('UPDATE users SET username = ? WHERE id = ?')->execute([$adminUsername, $adminId]);
});

$lesson1 = json_decode((string) file_get_contents(DOC_ROOT . '/views/language/examples/sl-biti.json'), true);
$doc = $lesson1;
$doc['language'] = LANG;
$doc['slug'] = 'lt-biti';

// ------------------------------------------------------------------
//  Boot the built-in server against the LOCAL scratch DB
// ------------------------------------------------------------------

$nullDev = PHP_OS_FAMILY === 'Windows' ? 'NUL' : '/dev/null';
$serverEnv = [
    'DB_HOST'   => '127.0.0.1',
    'DB_PORT'   => '3306',
    'DB_NAME'   => 'portfolio',
    'DB_USER_W' => DB_USER,
    'DB_PASS_W' => DB_PASS,
    'DB_USER_R' => DB_USER,
    'DB_PASS_R' => DB_PASS,
    'LANGUAGE_MCP_SAVES_PER_HOUR' => (string) SAVES_PER_HOUR,
    'PATH'      => getenv('PATH') ?: '/usr/bin:/bin',
];
if (PHP_OS_FAMILY === 'Windows') {
    $serverEnv['SystemRoot'] = getenv('SystemRoot') ?: 'C:\\Windows';
}

$server = proc_open(
    [PHP_BIN, '-d', 'variables_order=EGPCS', '-S', HOST . ':' . PORT, '-t', DOC_ROOT],
    [1 => ['file', $nullDev, 'w'], 2 => ['file', $nullDev, 'w']],
    $pipes,
    DOC_ROOT,
    $serverEnv
);
register_shutdown_function(function () use ($server) {
    if (is_resource($server)) proc_terminate($server);
});

$ready = false;
for ($i = 0; $i < 50; $i++) {
    $sock = @fsockopen(HOST, PORT, $errno, $errstr, 0.2);
    if ($sock) {
        fclose($sock);
        $ready = true;
        break;
    }
    usleep(100_000);
}
if (!$ready) {
    fwrite(STDERR, 'Built-in PHP server did not start on port ' . PORT . "\n");
    exit(1);
}

// ------------------------------------------------------------------
echo "gates\n";
// ------------------------------------------------------------------

$res = request('GET', API . '?resource=me');
check('signed out is 401, even for reading', $res['status'] === 401, "got {$res['status']}");
$res = request('GET', API . '?resource=languages');
check('signed out cannot list languages', $res['status'] === 401, "got {$res['status']}");
check('no wildcard CORS header', !hasHeader($res['headers'], 'Access-Control-Allow-Origin'));

$res = request('GET', API . '?resource=me', $GUEST_SID);
check('a reader sees who they are', $res['status'] === 200 && ($res['body']['user']['id'] ?? 0) === $guestId);
check('a reader without the role cannot author', ($res['body']['can_author'] ?? null) === false);

foreach ([
    ['GET', '?resource=mine'],
    ['POST', '?resource=mine'],
    ['GET', '?resource=tokens'],
    ['POST', '?resource=tokens'],
    ['GET', '?resource=results&id=1'],
] as [$m, $q]) {
    $res = request($m, API . $q, $GUEST_SID, $m === 'POST' ? ['doc' => $doc, 'label' => 'x'] : null);
    check("a reader is 403 on $m $q", $res['status'] === 403, "got {$res['status']}");
}

$res = request('GET', API . '?resource=me', $ADMIN_SID);
check('an admin passes the author check', ($res['body']['can_author'] ?? null) === true);

$res = request('GET', API . '?resource=lessons&lang=QX&from=en&author=someone', $GUEST_SID);
check('a malformed language code is 400', $res['status'] === 400, "got {$res['status']}");
$res = request('GET', API . '?resource=lessons&lang=qx&from=EN&author=someone', $GUEST_SID);
check('so is a malformed course language', $res['status'] === 400, "got {$res['status']}");
$res = request('GET', API . '?resource=lessons&lang=qx&author=someone', $GUEST_SID);
check('and a missing one: a course needs both languages', $res['status'] === 400, "got {$res['status']}");

// ------------------------------------------------------------------
echo "\nauthoring\n";
// ------------------------------------------------------------------

$res = request('POST', API . '?resource=mine', $ADMIN_SID, ['doc' => $doc]);
$lessonId = (int) ($res['body']['lesson']['id'] ?? 0);
check('an author saves a new draft (201)', $res['status'] === 201 && $lessonId > $lessonBaseline, "got {$res['status']} " . $res['raw']);
check('a new lesson starts as a draft from the editor',
    ($res['body']['lesson']['status'] ?? '') === 'draft' && ($res['body']['lesson']['source'] ?? '') === 'editor');
check('the saved draft comes back whole', ($res['body']['lesson']['doc']['test'][0]['type'] ?? '') === 'table_fill');

$res = request('POST', API . '?resource=mine', $ADMIN_SID, ['doc' => $doc]);
check('the page refuses a second lesson with the same slug (409)', $res['status'] === 409, "got {$res['status']}");

$bad = $doc;
$bad['level'] = 'Z9';
$bad['test'][0]['rows'][1] = ['ti'];
$res = request('POST', API . '?resource=mine', $ADMIN_SID, ['doc' => $bad]);
$paths = array_column($res['body']['errors'] ?? [], 'path');
sort($paths);
check('an invalid lesson is 422 with every error pinned to its path',
    $res['status'] === 422 && $paths === ['level', 'test[0].rows[1]'], "got {$res['status']} " . json_encode($paths));

$res = request('POST', API . '?resource=mine', $ADMIN_SID, ['doc' => '{"oops"']);
check('a lesson sent as broken JSON text is 400', $res['status'] === 400, "got {$res['status']}");

$res = request('GET', API . '?resource=languages', $GUEST_SID);
$codes = array_column($res['body']['languages'] ?? [], 'code');
check('a draft is invisible to readers', !in_array(LANG, $codes, true));

$pdo->prepare('UPDATE users SET username = NULL WHERE id = ?')->execute([$adminId]);
$res = request('POST', API . "?resource=mine&id=$lessonId&action=publish", $ADMIN_SID);
check('publishing without a username is refused (409)', $res['status'] === 409 && str_contains($res['body']['error'] ?? '', 'username'), "got {$res['status']}");

$username = 'lt_author_' . bin2hex(random_bytes(3));
$pdo->prepare('UPDATE users SET username = ? WHERE id = ?')->execute([$username, $adminId]);
$res = request('POST', API . "?resource=mine&id=$lessonId&action=publish", $ADMIN_SID);
check('an author publishes', $res['status'] === 200 && ($res['body']['lesson']['status'] ?? '') === 'published', "got {$res['status']} " . $res['raw']);

// ------------------------------------------------------------------
echo "\nreading\n";
// ------------------------------------------------------------------

$res = request('GET', API . '?resource=languages', $GUEST_SID);
$row = array_values(array_filter($res['body']['languages'] ?? [], fn ($l) => $l['code'] === LANG && ($l['from'] ?? '') === FROM))[0] ?? null;
check('the course appears once something is published', $row !== null && $row['lessons'] === 1 && $row['authors'] === 1, json_encode($row));

$res = request('GET', API . '?resource=authors&lang=' . LANG . '&from=' . FROM, $GUEST_SID);
check('the author is listed under the language', ($res['body']['authors'][0]['username'] ?? '') === $username);
check('the author list carries no email', !str_contains($res['raw'], '@test.local'));

$res = request('GET', API . '?resource=lessons&lang=' . LANG . '&from=' . FROM . '&author=' . $username, $GUEST_SID);
$l = $res['body']['lessons'][0] ?? [];
check('the lesson list reads number, title and minutes from the published lesson',
    ($l['number'] ?? 0) === 1 && ($l['title'] ?? '') === 'Biti: to be' && ($l['minutes'] ?? 0) === 20, json_encode($l));
check('a reader with no tries has no best score', array_key_exists('best', $l) && $l['best'] === null);

$res = request('GET', API . '?resource=lesson&lang=' . LANG . '&from=' . FROM . "&author=$username&slug=lt-biti", $GUEST_SID);
check('a reader opens the lesson', $res['status'] === 200 && ($res['body']['lesson']['doc']['slug'] ?? '') === 'lt-biti', "got {$res['status']}");
check('the lesson carries its siblings for the rail', count($res['body']['siblings'] ?? []) === 1);

$res = request('GET', API . '?resource=lesson&lang=' . LANG . '&from=' . FROM . "&author=$username&slug=nope", $GUEST_SID);
check('an unknown lesson is 404', $res['status'] === 404, "got {$res['status']}");

$res = request('POST', API . "?resource=attempt&id=$lessonId", $GUEST_SID, ['score' => 20, 'total' => 24, 'answers' => [['x']]]);
check('a reader records a finished test (201)', $res['status'] === 201, "got {$res['status']} " . $res['raw']);
$res = request('POST', API . "?resource=attempt&id=$lessonId", $GUEST_SID, ['score' => 25, 'total' => 24]);
check('a score above the total is refused', $res['status'] === 400, "got {$res['status']}");
$res = request('POST', API . "?resource=attempt&id=$lessonId", $GUEST_SID, ['score' => '20', 'total' => 24]);
check('a score that is not a number is refused', $res['status'] === 400, "got {$res['status']}");
request('POST', API . "?resource=attempt&id=$lessonId", $GUEST_SID, ['score' => 12, 'total' => 24]);

$res = request('GET', API . '?resource=lessons&lang=' . LANG . '&from=' . FROM . "&author=$username", $GUEST_SID);
$l = $res['body']['lessons'][0] ?? [];
check('the list shows the best try, not the last', ($l['best'] ?? null) === ['score' => 20, 'total' => 24] && ($l['tries'] ?? 0) === 2, json_encode($l));

$res = request('GET', API . "?resource=results&id=$lessonId", $ADMIN_SID);
check('the author sees who took the test', count($res['body']['results'] ?? []) === 2 && ($res['body']['results'][0]['learner'] ?? '') === 'Guest User', $res['raw']);
check('results carry names, never emails', !str_contains($res['raw'], '@test.local'));

// ------------------------------------------------------------------
echo "\na draft never reaches learners\n";
// ------------------------------------------------------------------

$changed = $doc;
$changed['title'] = 'Biti: to be (revised)';
$res = request('PUT', API . "?resource=mine&id=$lessonId", $ADMIN_SID, ['doc' => $changed]);
check('saving over a live lesson marks it changed', $res['status'] === 200 && ($res['body']['lesson']['status'] ?? '') === 'changed', $res['raw']);
$res = request('GET', API . '?resource=lesson&lang=' . LANG . '&from=' . FROM . "&author=$username&slug=lt-biti", $GUEST_SID);
check('readers still get the published title', ($res['body']['lesson']['doc']['title'] ?? '') === 'Biti: to be');

$moved = $changed;
$moved['slug'] = 'lt-moved';
$res = request('PUT', API . "?resource=mine&id=$lessonId", $ADMIN_SID, ['doc' => $moved]);
check('a live lesson cannot change its slug (409)', $res['status'] === 409, "got {$res['status']}");

$res = request('POST', API . "?resource=mine&id=$lessonId&action=unpublish", $ADMIN_SID);
check('unpublish returns it to draft', ($res['body']['lesson']['status'] ?? '') === 'draft');
$res = request('GET', API . '?resource=lesson&lang=' . LANG . '&from=' . FROM . "&author=$username&slug=lt-biti", $GUEST_SID);
check('an unpublished lesson is gone for readers', $res['status'] === 404, "got {$res['status']}");
$res = request('POST', API . "?resource=attempt&id=$lessonId", $GUEST_SID, ['score' => 1, 'total' => 2]);
check('and takes no new test results', $res['status'] === 404, "got {$res['status']}");
request('POST', API . "?resource=mine&id=$lessonId&action=publish", $ADMIN_SID);

// ------------------------------------------------------------------
echo "\ntokens and the MCP door\n";
// ------------------------------------------------------------------

$res = request('POST', API . '?resource=tokens', $ADMIN_SID, ['label' => 'Claude Code']);
$token = (string) ($res['body']['token'] ?? '');
$tokenId = (int) ($res['body']['id'] ?? 0);
check('an author creates a token, shown once', $res['status'] === 201 && preg_match('/^lng_[a-f0-9]{48}$/', $token) === 1, $res['raw']);
$res = request('GET', API . '?resource=tokens', $ADMIN_SID);
check('the token list never repeats the token or its hash', !str_contains($res['raw'], $token) && !str_contains($res['raw'], hash('sha256', $token)));
$res = request('POST', API . '?resource=tokens', $ADMIN_SID, ['label' => '   ']);
check('a token needs a name', $res['status'] === 400, "got {$res['status']}");

$res = request('GET', MCP);
check('GET on the MCP endpoint is 405', $res['status'] === 405, "got {$res['status']}");
$res = rpc(null, 'tools/list');
check('no token is 401', $res['status'] === 401, "got {$res['status']}");
$res = rpc('lng_' . str_repeat('0', 48), 'tools/list');
check('an unknown token is 401', $res['status'] === 401, "got {$res['status']}");
$res = rpc($token, 'tools/list', [], ['Origin: https://evil.example']);
check('a foreign Origin is 403', $res['status'] === 403, "got {$res['status']}");
$res = rpc($token, 'tools/list', [], ['MCP-Protocol-Version: 1999-01-01']);
check('an unsupported protocol version is 400 with the supported list',
    $res['status'] === 400 && ($res['body']['error']['code'] ?? 0) === -32022 && in_array('2025-11-25', $res['body']['error']['data']['supported'] ?? [], true));
$res = request('POST', MCP, null, [['jsonrpc' => '2.0', 'id' => 1, 'method' => 'ping']], ['Authorization: Bearer ' . $token]);
check('a batch is refused', $res['status'] === 400, "got {$res['status']}");

$res = rpc($token, 'initialize', ['protocolVersion' => '2025-06-18', 'capabilities' => new stdClass(), 'clientInfo' => ['name' => 't', 'version' => '1']]);
check('initialize echoes a version it supports', ($res['body']['result']['protocolVersion'] ?? '') === '2025-06-18');
check('initialize declares tools and names the server',
    isset($res['body']['result']['capabilities']['tools']) && ($res['body']['result']['serverInfo']['name'] ?? '') === 'language-lessons');
$res = rpc($token, 'initialize', ['protocolVersion' => '2099-01-01']);
check('initialize answers an unknown version with its own latest handshake version', ($res['body']['result']['protocolVersion'] ?? '') === '2025-11-25');
$res = rpc($token, 'notifications/initialized', [], [], true);
check('a notification is 202 with no body', $res['status'] === 202 && $res['raw'] === '', "got {$res['status']}");
$res = rpc($token, 'server/discover', ['_meta' => ['io.modelcontextprotocol/protocolVersion' => '2026-07-28', 'io.modelcontextprotocol/clientCapabilities' => new stdClass()]]);
check('server/discover lists the supported versions', in_array('2026-07-28', $res['body']['result']['supportedVersions'] ?? [], true));
$res = rpc($token, 'no/such/method');
check('an unknown method is -32601', ($res['body']['error']['code'] ?? 0) === -32601);

$res = rpc($token, 'tools/list');
$names = array_column($res['body']['result']['tools'] ?? [], 'name');
sort($names);
check('the five tools are listed', $names === ['get_authoring_guide', 'get_lesson', 'list_my_lessons', 'save_draft', 'validate_lesson'], json_encode($names));
check('no tool can publish', !preg_grep('/publish/i', $names));
check('every tool has an object input schema', count(array_filter($res['body']['result']['tools'] ?? [], fn ($t) => ($t['inputSchema']['type'] ?? '') === 'object')) === 5);

$r = tool($token, 'get_authoring_guide');
$guideText = $r['content'][0]['text'] ?? '';
check('the guide carries the rules, the manifest and the example', ($r['isError'] ?? true) === false
    && str_contains($guideText, '# Writing a lesson') && str_contains($guideText, '"fill_blank"') && str_contains($guideText, '"slug": "biti"'));

$r = tool($token, 'validate_lesson', ['lesson' => $bad]);
check('validate_lesson reports errors as a tool error, not a protocol error',
    ($r['isError'] ?? false) === true && count($r['structuredContent']['errors'] ?? []) === 2, json_encode($r));
$r = tool($token, 'validate_lesson', ['lesson' => $doc]);
check('validate_lesson passes a good lesson', ($r['structuredContent']['valid'] ?? false) === true);

$mcpDoc = $doc;
$mcpDoc['slug'] = 'lt-mcp';
$mcpDoc['number'] = 2;
$r = tool($token, 'save_draft', ['lesson' => $mcpDoc]);
$mcpId = (int) ($r['structuredContent']['id'] ?? 0);
check('save_draft creates a draft', ($r['structuredContent']['created'] ?? false) === true && ($r['structuredContent']['status'] ?? '') === 'draft', json_encode($r));
check('and hands back a review link', str_contains($r['structuredContent']['review_url'] ?? '', '/views/language/#/mine/' . $mcpId));
$row = $pdo->query("SELECT source, published_doc FROM language_lessons WHERE id = $mcpId")->fetch(PDO::FETCH_ASSOC);
check('an AI draft is marked as such and is not live', ($row['source'] ?? '') === 'mcp' && $row['published_doc'] === null);

$mcpDoc['title'] = 'Second try';
$r = tool($token, 'save_draft', ['lesson' => json_encode($mcpDoc, JSON_UNESCAPED_UNICODE)]);
check('saving the same slug again replaces the draft (lesson sent as a string)',
    ($r['structuredContent']['created'] ?? true) === false && ($r['structuredContent']['id'] ?? 0) === $mcpId, json_encode($r));

$res = request('GET', API . '?resource=lesson&lang=' . LANG . '&from=' . FROM . "&author=$username&slug=lt-biti", $GUEST_SID);
$liveTitle = $res['body']['lesson']['doc']['title'] ?? '';
$live = $doc;
$live['title'] = 'Rewritten by an AI';
$r = tool($token, 'save_draft', ['lesson' => $live]);
check('an AI saving over a live lesson leaves it changed, not republished', ($r['structuredContent']['status'] ?? '') === 'changed', json_encode($r));
$res = request('GET', API . '?resource=lesson&lang=' . LANG . '&from=' . FROM . "&author=$username&slug=lt-biti", $GUEST_SID);
check('readers still see the published title after the AI save',
    $liveTitle !== '' && ($res['body']['lesson']['doc']['title'] ?? '') === $liveTitle, "live was \"$liveTitle\"");

$r = tool($token, 'list_my_lessons', ['language' => LANG]);
check('list_my_lessons returns the owner\'s lessons', count($r['structuredContent']['lessons'] ?? []) === 2);
$r = tool($token, 'get_lesson', ['language' => LANG, 'slug' => 'lt-mcp']);
check('get_lesson by slug returns the draft document', ($r['structuredContent']['lesson']['doc']['title'] ?? '') === 'Second try');
$r = tool($token, 'get_lesson', ['id' => 999999999]);
check('get_lesson on someone else\'s or no lesson is a tool error', ($r['isError'] ?? false) === true);

// The hourly budget: a fresh token, SAVES_PER_HOUR saves, then a refusal.
$res = request('POST', API . '?resource=tokens', $ADMIN_SID, ['label' => 'rate']);
$rateToken = (string) ($res['body']['token'] ?? '');
$okSaves = 0;
for ($i = 0; $i < SAVES_PER_HOUR; $i++) {
    $r = tool($rateToken, 'save_draft', ['lesson' => $mcpDoc]);
    if (($r['isError'] ?? true) === false) $okSaves++;
}
$r = tool($rateToken, 'save_draft', ['lesson' => $mcpDoc]);
check('a token gets its hourly saves', $okSaves === SAVES_PER_HOUR, "got $okSaves");
check('then is refused until the hour is up', ($r['isError'] ?? false) === true && str_contains($r['content'][0]['text'] ?? '', 'last hour'));

$res = request('DELETE', API . "?resource=tokens&id=$tokenId", $ADMIN_SID);
check('an author revokes a token', $res['status'] === 200);
$res = rpc($token, 'tools/list');
check('a revoked token is 401 on the next call', $res['status'] === 401, "got {$res['status']}");

// A non-admin author: the role is what arms the token.
$pdo->prepare('INSERT INTO user_project_roles (user_id, project_id, role) VALUES (?, ?, ?)
               ON DUPLICATE KEY UPDATE role = VALUES(role)')->execute([$guestId, $projectId, 'author']);
$res = request('POST', API . '?resource=tokens', $GUEST_SID, ['label' => 'guest ai']);
$guestToken = (string) ($res['body']['token'] ?? '');
check('a granted author creates a token', $res['status'] === 201, "got {$res['status']}");
$r = tool($guestToken, 'list_my_lessons');
check('which only sees its owner\'s lessons', ($r['structuredContent']['lessons'] ?? null) === [], json_encode($r));
$r = tool($guestToken, 'get_lesson', ['id' => $mcpId]);
check('and cannot read another author\'s draft', ($r['isError'] ?? false) === true);
$res = request('DELETE', API . "?resource=mine&id=$lessonId", $GUEST_SID);
check('nor delete another author\'s lesson through the page', $res['status'] === 404, "got {$res['status']}");
$pdo->prepare('DELETE FROM user_project_roles WHERE user_id = ? AND project_id = ?')->execute([$guestId, $projectId]);
$res = rpc($guestToken, 'tools/list');
check('taking the role away disarms the token at once', $res['status'] === 401, "got {$res['status']}");

// ------------------------------------------------------------------
echo "\na course is a language taught through another\n";
// ------------------------------------------------------------------

$res = request('POST', API . '?resource=tokens', $ADMIN_SID, ['label' => 'courses']);
$courseToken = (string) ($res['body']['token'] ?? '');

$german = $doc;
$german['from'] = 'de';
$german['title'] = 'Biti: sein';
$res = request('POST', API . '?resource=mine', $ADMIN_SID, ['doc' => $german]);
$germanId = (int) ($res['body']['lesson']['id'] ?? 0);
check('the same slug taught from another language is a new lesson, not a clash (201)',
    $res['status'] === 201 && $germanId > 0 && $germanId !== $lessonId, "got {$res['status']} " . $res['raw']);
check('the author\'s list says which course a lesson is in', ($res['body']['lesson']['from'] ?? '') === 'de', $res['raw']);
request('POST', API . "?resource=mine&id=$germanId&action=publish", $ADMIN_SID);

$res = request('GET', API . '?resource=languages', $GUEST_SID);
$pairs = array_map(fn ($l) => $l['code'] . '<' . ($l['from'] ?? '?'),
    array_values(array_filter($res['body']['languages'] ?? [], fn ($l) => $l['code'] === LANG)));
sort($pairs);
check('readers choose between the two courses', $pairs === [LANG . '<de', LANG . '<en'], json_encode($pairs));
$at = array_keys(array_filter($res['body']['languages'] ?? [], fn ($l) => $l['code'] === LANG));
check('and the courses of one language sit together', count($at) === 2 && $at[1] - $at[0] === 1, json_encode($res['body']['languages'] ?? []));

$res = request('GET', API . '?resource=authors&lang=' . LANG . '&from=de', $GUEST_SID);
check('each course has its own authors', ($res['body']['authors'][0]['lessons'] ?? 0) === 1, $res['raw']);
$res = request('GET', API . '?resource=lessons&lang=' . LANG . "&from=de&author=$username", $GUEST_SID);
check('each course lists only its own lessons',
    count($res['body']['lessons'] ?? []) === 1 && ($res['body']['lessons'][0]['title'] ?? '') === 'Biti: sein', $res['raw']);
$res = request('GET', API . '?resource=lesson&lang=' . LANG . "&from=en&author=$username&slug=lt-biti", $GUEST_SID);
check('the same slug opens the lesson of the course asked for',
    ($res['body']['lesson']['id'] ?? 0) === $lessonId && count($res['body']['siblings'] ?? []) === 1, $res['raw']);

$german['title'] = 'Biti: sein (AI)';
$r = tool($courseToken, 'save_draft', ['lesson' => $german]);
check('an AI save lands in the course its lesson names',
    ($r['structuredContent']['id'] ?? 0) === $germanId && ($r['structuredContent']['created'] ?? true) === false, json_encode($r));
$r = tool($courseToken, 'list_my_lessons', ['language' => LANG, 'from' => 'de']);
check('list_my_lessons narrows to one course', array_column($r['structuredContent']['lessons'] ?? [], 'id') === [$germanId], json_encode($r));
$r = tool($courseToken, 'get_lesson', ['language' => LANG, 'slug' => 'lt-biti']);
check('get_lesson asks which course when a slug is in two',
    ($r['isError'] ?? false) === true && str_contains($r['content'][0]['text'] ?? '', 'from'), json_encode($r));
$r = tool($courseToken, 'get_lesson', ['language' => LANG, 'from' => 'de', 'slug' => 'lt-biti']);
check('and answers once it is told', ($r['structuredContent']['lesson']['id'] ?? 0) === $germanId, json_encode($r));

$elsewhere = $german;
$elsewhere['from'] = 'it';
$res = request('PUT', API . "?resource=mine&id=$germanId", $ADMIN_SID, ['doc' => $elsewhere]);
check('a live lesson cannot move to another course (409)', $res['status'] === 409, "got {$res['status']}");

// ------------------------------------------------------------------
echo "\ndata rights\n";
// ------------------------------------------------------------------

$res = request('GET', BASE . '/app/controllers/auth-controller.php?action=export', $ADMIN_SID);
$export = $res['body']['data'] ?? [];
check('the export carries the author\'s lessons and tokens', isset($export['language_lessons'], $export['language_tokens']), implode(',', array_keys($export)));
check('the export never carries a token hash', !str_contains($res['raw'], hash('sha256', $token)));
$res = request('GET', BASE . '/app/controllers/auth-controller.php?action=export', $GUEST_SID);
check('the export carries a learner\'s test results', isset($res['body']['data']['language_attempts']));

$res = request('DELETE', API . "?resource=mine&id=$mcpId", $ADMIN_SID);
check('an author deletes a lesson', $res['status'] === 200 && (int) $pdo->query("SELECT COUNT(*) FROM language_lessons WHERE id = $mcpId")->fetchColumn() === 0);

echo "\n$passed passed, $failed failed\n";
exit($failed === 0 ? 0 : 1);
