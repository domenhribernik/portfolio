<?php
declare(strict_types=1);

// Integration tests for app/proxys/vrata.php (the door unlock / camera
// stream backend of the standalone views/vrata PWA).
//
// SEC-03: the unlock used to run on a bare GET with the shared key in the
// query string. Now the contract is: POST only (405 otherwise), JSON body
// only (415 otherwise), key accepted ONLY from the body (never the URL),
// same-origin enforced, session users with a role in the 'vrata' project
// (admins implicitly) pass without a key, failed key attempts are rate
// limited per IP, and there is no wildcard CORS header.
//
// No real Tuya calls: a second built-in server serves
// tests/fixtures/tuya-stub.php and TUYA_BASE_URL points at it. The stub logs
// every call it receives, so the tests can also assert that NOTHING reaches
// the door on denied requests.
//
// Runs ONLY against the local scratch DB (127.0.0.1/portfolio): the DB_* env
// overrides below make database.php skip loading app/.env (which points at
// the remote production database). Never run these against prod.
//
// Requires the seeded test users in the local DB:
//   admin@test.local  session token = 64 x 'a'
//   guest@test.local  session token = 64 x 'b'
//
// Run: /opt/lampp/bin/php tests/vrata.test.php

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('CLI only');
}

const DB_DSN    = 'mysql:host=127.0.0.1;port=3306;dbname=portfolio;charset=utf8mb4';
const DB_USER   = 'portfolio_dev';
const DB_PASS   = 'R2miswz1pNKOxdl4';
const PHP_BIN   = PHP_BINARY;
const DOC_ROOT  = __DIR__ . '/..';
const HOST      = '127.0.0.1';
const PORT      = 8959;
const STUB_PORT = 8960;
// A second proxy with no ffmpeg of its own, whose "uploaded" binary is a file
// the suite rewrites between requests to stage each bad-upload case.
const BARE_PORT = 8972;
const BARE_API  = 'http://' . HOST . ':' . BARE_PORT . '/app/proxys/vrata.php';
const API       = 'http://' . HOST . ':' . PORT . '/app/proxys/vrata.php';
const VRATA_KEY = 'test-vrata-key-123';

$ADMIN_SID = str_repeat('a', 64);
$GUEST_SID = str_repeat('b', 64);

$attemptsFile = __DIR__ . '/vrata-attempts.test.json';
$stubLog      = __DIR__ . '/tuya-stub.test.log';
// Never the real views/vrata/frame/shots: publishing prunes to the newest one.
$shotsDir     = __DIR__ . '/vrata-shots.test';
$scenarioFile = __DIR__ . '/tuya-stub-scenario.test.txt';
$fakeBin      = __DIR__ . '/vrata-fake-ffmpeg.test';

/** A runnable ffmpeg, or null. The capture tests need one; nothing else does. */
function vrataTestFfmpeg(): ?string
{
    $env = getenv('FFMPEG_BIN');
    if (is_string($env) && $env !== '' && is_executable($env)) return $env;
    foreach ([DOC_ROOT . '/app/bin/ffmpeg', '/usr/bin/ffmpeg', '/usr/local/bin/ffmpeg'] as $p) {
        if (is_executable($p)) return $p;
    }
    if (PHP_OS_FAMILY === 'Windows') {
        exec('where ffmpeg 2>NUL', $out, $code);
        if ($code === 0 && isset($out[0]) && is_executable(trim($out[0]))) return trim($out[0]);
    }
    return null;
}

function setScenario(?string $word): void
{
    global $scenarioFile;
    if ($word === null) @unlink($scenarioFile);
    else file_put_contents($scenarioFile, $word);
}

/** Published stills on disk right now. */
function shotsOnDisk(): array
{
    global $shotsDir;
    return glob($shotsDir . '/shot-*.jpg') ?: [];
}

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

/**
 * @param string[] $extraHeaders
 * @return array{status:int, body:mixed, headers:string[]}
 */
function request(string $method, string $url, ?string $sid = null, ?string $content = null, array $extraHeaders = []): array
{
    $headers = $extraHeaders;
    if ($sid !== null) {
        $headers[] = 'Cookie: portfolio_sid=' . $sid;
    }
    $opts = ['http' => ['method' => $method, 'ignore_errors' => true, 'timeout' => 10]];
    if ($content !== null) {
        $opts['http']['content'] = $content;
    }
    if ($headers) $opts['http']['header'] = implode("\r\n", $headers);
    $raw = @file_get_contents($url, false, stream_context_create($opts));    $status = 0;
    foreach ($http_response_header ?? [] as $h) {
        if (preg_match('#^HTTP/\S+\s+(\d{3})#', $h, $m)) {
            $status = (int) $m[1];
        }
    }
    return [
        'status'  => $status,
        'body'    => $raw !== false ? json_decode($raw, true) : null,
        'headers' => $http_response_header ?? [],
    ];
}

/** POST a JSON body (the PWA's request shape). */
function postJson(string $url, array $body, ?string $sid = null, array $extraHeaders = []): array
{
    $extraHeaders[] = 'Content-Type: application/json';
    return request('POST', $url, $sid, json_encode($body), $extraHeaders);
}

function hasHeader(array $headers, string $name): bool
{
    foreach ($headers as $h) {
        if (stripos($h, $name . ':') === 0) {
            return true;
        }
    }
    return false;
}

/** @return array<int, array{path:string, method:string, body:string}> */
function stubCalls(): array
{
    global $stubLog;
    if (!file_exists($stubLog)) return [];
    $lines = array_filter(explode("\n", (string) file_get_contents($stubLog)));
    return array_values(array_map(fn($l) => json_decode($l, true), $lines));
}

function clearStubLog(): void
{
    global $stubLog;
    @unlink($stubLog);
}

// ------------------------------------------------------------------
//  DB fixtures
// ------------------------------------------------------------------

$pdo = new PDO(DB_DSN, DB_USER, DB_PASS, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);

$pdo->exec("INSERT INTO projects (project_key, name) VALUES ('vrata', 'Vrata')
            ON DUPLICATE KEY UPDATE active = 1");
$projectId = (int) $pdo->query("SELECT id FROM projects WHERE project_key = 'vrata'")->fetchColumn();

$adminId = (int) $pdo->query("SELECT id FROM users WHERE email = 'admin@test.local'")->fetchColumn();
$guestId = (int) $pdo->query("SELECT id FROM users WHERE email = 'guest@test.local'")->fetchColumn();
if ($adminId === 0 || $guestId === 0) {
    fwrite(STDERR, "Missing admin/guest fixture users in local DB\n");
    exit(1);
}

// Clean slate: guest starts without a role in the project.
$pdo->prepare('DELETE FROM user_project_roles WHERE user_id = ? AND project_id = ?')
    ->execute([$guestId, $projectId]);

register_shutdown_function(function () use ($pdo, $guestId, $projectId, $attemptsFile, $shotsDir, $fakeBin) {
    @unlink($fakeBin);
    $pdo->prepare('DELETE FROM user_project_roles WHERE user_id = ? AND project_id = ?')
        ->execute([$guestId, $projectId]);
    @unlink($attemptsFile);
    // glob('*') skips dotfiles, and the proxy keeps .lock and .capture-* there.
    foreach (array_merge(glob($shotsDir . '/*') ?: [], glob($shotsDir . '/.[!.]*') ?: []) as $f) {
        @unlink($f);
    }
    @rmdir($shotsDir);
    setScenario(null);
    clearStubLog();
});

@unlink($attemptsFile);
setScenario(null);
clearStubLog();

// ------------------------------------------------------------------
//  Boot two built-in servers: the proxy and the fake Tuya cloud
// ------------------------------------------------------------------

$nullDev = PHP_OS_FAMILY === 'Windows' ? 'NUL' : '/dev/null';
$commonEnv = [
    'PATH'               => getenv('PATH') ?: '/usr/bin:/bin',
    'TUYA_STUB_LOG'      => $stubLog,
    'TUYA_STUB_SCENARIO' => $scenarioFile,
];
if (PHP_OS_FAMILY === 'Windows') {
    $commonEnv['SystemRoot'] = getenv('SystemRoot') ?: 'C:\\Windows';
}

$proxyEnv = $commonEnv + [
    'DB_HOST'   => '127.0.0.1',
    'DB_PORT'   => '3306',
    'DB_NAME'   => 'portfolio',
    'DB_USER_W' => DB_USER,
    'DB_PASS_W' => DB_PASS,
    'DB_USER_R' => DB_USER,
    'DB_PASS_R' => DB_PASS,

    'VRATA_KEY'            => VRATA_KEY,
    'VRATA_ATTEMPTS_FILE'  => $attemptsFile,
    'VRATA_SNAPSHOT_DIR'   => $shotsDir,
    'VRATA_MAX_ATTEMPTS'   => '3',
    'VRATA_ATTEMPT_WINDOW' => '900',

    'TUYA_CLIENT_ID' => 'stub-client',
    'TUYA_SECRET'    => 'stub-secret',
    'TUYA_DOOR_ID'   => 'stub-door',
    'TUYA_CAMERA_ID' => 'stub-camera',
    'TUYA_BASE_URL'  => 'http://' . HOST . ':' . STUB_PORT . '/tests/fixtures/tuya-stub.php',
];
if (($ffmpegForTests = vrataTestFfmpeg()) !== null) {
    $proxyEnv['FFMPEG_BIN'] = $ffmpegForTests;
}

// No FFMPEG_BIN and a PATH with no ffmpeg on it, so the planted file is the
// only ffmpeg in play (the hard-coded /usr/bin fallbacks aside, see below).
$bareEnv = array_diff_key($proxyEnv, ['FFMPEG_BIN' => 1]);
$bareEnv['VRATA_FFMPEG_BUNDLED'] = $fakeBin;
$bareEnv['PATH'] = PHP_OS_FAMILY === 'Windows' ? (getenv('SystemRoot') ?: 'C:\\Windows') : '/nonexistent';

$servers = [];
foreach ([[PORT, $proxyEnv], [STUB_PORT, $commonEnv], [BARE_PORT, $bareEnv]] as [$port, $env]) {
    $servers[] = proc_open(
        [PHP_BIN, '-d', 'variables_order=EGPCS', '-S', HOST . ':' . $port, '-t', DOC_ROOT],
        [1 => ['file', $nullDev, 'w'], 2 => ['file', $nullDev, 'w']],
        $pipes,
        DOC_ROOT,
        $env
    );
}

register_shutdown_function(function () use ($servers) {
    foreach ($servers as $server) {
        if (is_resource($server)) {
            proc_terminate($server);
        }
    }
});

foreach ([PORT, STUB_PORT, BARE_PORT] as $port) {
    $ready = false;
    for ($i = 0; $i < 50; $i++) {
        $sock = @fsockopen(HOST, $port, $errno, $errstr, 0.2);
        if ($sock) {
            fclose($sock);
            $ready = true;
            break;
        }
        usleep(100_000);
    }
    if (!$ready) {
        fwrite(STDERR, "Built-in PHP server did not start on port $port\n");
        exit(1);
    }
}

// ------------------------------------------------------------------
//  Tests
// ------------------------------------------------------------------

echo "vrata proxy\n";

// The original exploit: a bare GET with the key in the URL must never unlock.
$res = request('GET', API . '?key=' . VRATA_KEY);
check('GET with key in URL is 405', $res['status'] === 405, "got {$res['status']}");
check('no wildcard CORS header', !hasHeader($res['headers'], 'Access-Control-Allow-Origin'));
check('denied GET reaches Tuya zero times', stubCalls() === [], json_encode(stubCalls()));

$res = request('GET', API);
check('plain GET is 405', $res['status'] === 405, "got {$res['status']}");

// The key is only read from the body: a correct key in the URL of a POST
// counts as no key at all.
$res = postJson(API . '?key=' . VRATA_KEY, []);
check('POST with key only in URL is 401', $res['status'] === 401, "got {$res['status']}");

// CSRF backstops: JSON bodies only, same origin only.
$res = request('POST', API, null, 'key=' . VRATA_KEY, ['Content-Type: application/x-www-form-urlencoded']);
check('form-encoded POST is 415', $res['status'] === 415, "got {$res['status']}");

$res = postJson(API, ['key' => VRATA_KEY], null, ['Origin: https://evil.example']);
check('cross-origin POST is 403', $res['status'] === 403, "got {$res['status']}");

// Anonymous with no key: 401. Signed in without a role and no key: 403.
$res = postJson(API, []);
check('anonymous POST without key is 401', $res['status'] === 401, "got {$res['status']}");

$res = postJson(API, [], $GUEST_SID);
check('role-less session without key is 403', $res['status'] === 403, "got {$res['status']}");

check('nothing has reached Tuya so far', stubCalls() === [], json_encode(stubCalls()));

// Wrong keys are rejected and rate limited (VRATA_MAX_ATTEMPTS=3 here).
$res = postJson(API, ['key' => 'wrong-key']);
check('wrong key is 403', $res['status'] === 403, "got {$res['status']}");
postJson(API, ['key' => 'wrong-key']);
postJson(API, ['key' => 'wrong-key']);
$res = postJson(API, ['key' => 'wrong-key']);
check('4th wrong key is 429', $res['status'] === 429, "got {$res['status']}");
$res = postJson(API, ['key' => VRATA_KEY]);
check('even the correct key is 429 while locked out', $res['status'] === 429, "got {$res['status']}");
check('locked-out attempts reach Tuya zero times', stubCalls() === [], json_encode(stubCalls()));

// Reset the limiter and take the happy path: unlock with the shared key.
@unlink($attemptsFile);
$res = postJson(API, ['key' => VRATA_KEY]);
check('correct key unlock is 200', $res['status'] === 200, "got {$res['status']} " . json_encode($res['body']));
check('unlock responds ok', ($res['body']['ok'] ?? false) === true, json_encode($res['body']));
$calls = stubCalls();
check('unlock calls Tuya token then commands', count($calls) === 2
    && str_contains($calls[0]['path'] ?? '', '/token')
    && str_contains($calls[1]['path'] ?? '', '/commands'), json_encode($calls));
check('unlock sends switch_1 true', str_contains($calls[1]['body'] ?? '', 'switch_1'));

// The camera stream works the same way (key in body, POST).
clearStubLog();
$res = postJson(API, ['key' => VRATA_KEY, 'action' => 'stream']);
check('stream with key is 200', $res['status'] === 200, "got {$res['status']} " . json_encode($res['body']));
check('stream returns the HLS url', str_ends_with($res['body']['url'] ?? '', '/hls/cam.m3u8'), json_encode($res['body']));
$calls = stubCalls();
check('stream allocates type hls (the live page plays it in the browser)',
    str_contains((string) ($calls[1]['body'] ?? ''), '"hls"'), json_encode($calls));

/** The type the proxy asked Tuya to allocate on its last stream call. */
function allocatedTypes(): array
{
    $types = [];
    foreach (stubCalls() as $c) {
        if (str_contains((string) $c['path'], '/stream/')) {
            $types[] = json_decode((string) $c['body'], true)['type'] ?? null;
        }
    }
    return $types;
}

// The capture pipeline end to end: the proxy allocates an RTSP stream (on
// prod that is rtsps:// on 443, the one stream port the egress firewall
// allows) and ffmpeg pulls one frame from it over the network. The stub
// answers with an http URL to a short clip, since PHP cannot serve RTSP.
// Skipped where there is no ffmpeg, which is a local-environment fact, not a
// failure of the proxy.
if (vrataTestFfmpeg() === null) {
    echo "  ..  snapshot pipeline skipped (no ffmpeg on this machine)\n";
} else {
    clearStubLog();
    $res = postJson(API, ['key' => VRATA_KEY, 'action' => 'snapshot']);
    check('snapshot with key is 200', $res['status'] === 200, "got {$res['status']} " . json_encode($res['body']));
    check('snapshot allocates type rtsp, never hls (8080 is blocked on prod)',
        allocatedTypes() === ['rtsp'], json_encode(allocatedTypes()));
    check('ffmpeg pulled the stream itself',
        count(array_filter(array_column(stubCalls(), 'path'), fn($p) => str_contains((string) $p, '/media/cam.ts'))) >= 1,
        json_encode(array_column(stubCalls(), 'path')));

    $file = $res['body']['file'] ?? '';
    check('snapshot returns a random shot filename',
        preg_match('#^shots/shot-[0-9a-f]{32}\.jpg$#', $file) === 1, json_encode($res['body']));
    check('snapshot reports a non-blank frame', ($res['body']['blank'] ?? true) === false, json_encode($res['body']));

    $onDisk = $shotsDir . '/' . basename($file);
    check('snapshot wrote the file to disk', is_file($onDisk), $onDisk);
    check('snapshot wrote a real JPEG',
        is_file($onDisk) && str_starts_with((string) file_get_contents($onDisk), "\xFF\xD8\xFF"),
        is_file($onDisk) ? bin2hex(substr((string) file_get_contents($onDisk), 0, 3)) : 'missing');

    // A second capture replaces the first: one still on disk, under a new name.
    $res2 = postJson(API, ['key' => VRATA_KEY, 'action' => 'snapshot']);
    $file2 = $res2['body']['file'] ?? '';
    check('second snapshot is 200 under a new name',
        $res2['status'] === 200 && $file2 !== '' && $file2 !== $file, json_encode($res2['body']));
    check('only the newest still is kept',
        array_map('basename', shotsOnDisk()) === [basename($file2)], json_encode(array_map('basename', shotsOnDisk())));
    check('no temp capture file is left behind', (glob($shotsDir . '/.capture-*') ?: []) === [],
        json_encode(glob($shotsDir . '/.capture-*')));

    // A dead stream fails as capture_failed, keeps the last good still, and
    // never echoes the signed stream URL from ffmpeg's error output.
    setScenario('broken');
    $res = postJson(API, ['key' => VRATA_KEY, 'action' => 'snapshot']);
    setScenario(null);
    $raw = json_encode($res['body']);
    check('dead stream is 502 capture_failed', $res['status'] === 502
        && ($res['body']['error'] ?? '') === 'capture_failed', "got {$res['status']} $raw");
    check('failure output does not leak the signed url',
        !str_contains($raw, 'stub-secret-signature') && !str_contains($raw, 'missing.ts'), $raw);
    // There is no shell on the host: the response is the whole diagnosis.
    check('a dead stream is explained, not just reported',
        ($res['body']['stage'] ?? '') === 'capture'
        && ($res['body']['reason'] ?? '') === 'stream_not_found'
        && ($res['body']['detail'] ?? '') !== '' && ($res['body']['hint'] ?? '') !== '', $raw);
    check('a failed capture keeps the last good still',
        array_map('basename', shotsOnDisk()) === [basename($file2)], json_encode(array_map('basename', shotsOnDisk())));

    // ffmpeg's -i also reads local files; a non-stream URL must never reach it.
    setScenario('file');
    $res = postJson(API, ['key' => VRATA_KEY, 'action' => 'snapshot']);
    setScenario(null);
    check('a file:// stream url is refused before ffmpeg runs',
        $res['status'] === 502 && str_contains(json_encode($res['body']), 'refused stream scheme')
        && ($res['body']['reason'] ?? '') === 'bad_stream_url',
        "got {$res['status']} " . json_encode($res['body']));
}

// Tuya's own refusals carry its code and message plus what to do, and stop
// before any capture is attempted.
setScenario('token_denied');
$res = postJson(API, ['key' => VRATA_KEY, 'action' => 'snapshot']);
check('a refused token says which setting to check',
    $res['status'] === 502 && ($res['body']['error'] ?? '') === 'token_failed'
    && ($res['body']['stage'] ?? '') === 'tuya'
    && str_contains($res['body']['detail'] ?? '', '1004')
    && str_contains($res['body']['hint'] ?? '', 'TUYA_SECRET'),
    "got {$res['status']} " . json_encode($res['body']));
// diag keeps going without Tuya: the local layers are still worth seeing.
$res = postJson(API, ['key' => VRATA_KEY, 'action' => 'diag']);
check('diag still reports the local layers when Tuya fails',
    $res['status'] === 200 && ($res['body']['tuya']['ok'] ?? null) === false
    && isset($res['body']['php']['exec'], $res['body']['storage']['writable'])
    && ($res['body']['verdict']['ok'] ?? null) === false,
    "got {$res['status']} " . json_encode($res['body']));
setScenario('offline');
$res = postJson(API, ['key' => VRATA_KEY, 'action' => 'snapshot']);
check('an offline camera is named as such',
    $res['status'] === 502 && ($res['body']['error'] ?? '') === 'stream_failed'
    && str_contains($res['body']['hint'] ?? '', 'offline'),
    "got {$res['status']} " . json_encode($res['body']));
setScenario(null);

// Bad uploads of the ffmpeg binary, the likeliest way the first deploy goes
// wrong. Each is caught from the file's header before anything runs it.
$hostMachine = match (strtolower(php_uname('m'))) {
    'x86_64', 'amd64'  => 62,
    'aarch64', 'arm64' => 183,
    default            => null,
};
/** A 64-byte ELF64 header for $machine whose section table ends at $tableEnd. */
function fakeElf(int $machine, int $tableEnd): string
{
    $h = "\x7fELF" . chr(2) . chr(1) . chr(1) . str_repeat("\0", 9);
    $h .= pack('v', 2) . pack('v', $machine) . pack('V', 1);
    $h .= pack('P', 0) . pack('P', 64) . pack('P', $tableEnd - 64 * 10);
    $h .= pack('V', 0) . pack('v', 64) . pack('v', 56) . pack('v', 0) . pack('v', 64) . pack('v', 10) . pack('v', 0);
    return $h;
}
$plant = function (string $bytes) use ($fakeBin): void {
    file_put_contents($fakeBin, $bytes);
    @chmod($fakeBin, 0755);
};
$uploads = [
    'a zip'               => ["PK\x03\x04" . str_repeat("\0", 200), 'ffmpeg_bad_binary', 'zip'],
    'the .tar.xz'         => ["\xFD7zXZ\0" . str_repeat("\0", 200), 'ffmpeg_bad_binary', 'tar.xz'],
    'a Windows .exe'      => ['MZ' . str_repeat("\0", 200), 'ffmpeg_bad_binary', 'Windows'],
    'a cut-short upload'  => $hostMachine === null ? null
        : [str_pad(fakeElf($hostMachine, 100000), 4096, "\0"), 'ffmpeg_truncated', 'should be 100000'],
    'the wrong CPU build' => $hostMachine === null ? null
        : [str_pad(fakeElf($hostMachine === 62 ? 183 : 62, 4096), 4096, "\0"), 'ffmpeg_wrong_arch', 'built for'],
];
// A system ffmpeg at a hard-coded path wins over a bad upload, so none of
// this is reachable on such a machine.
$systemFfmpeg = PHP_OS_FAMILY !== 'Windows'
    && (is_executable('/usr/bin/ffmpeg') || is_executable('/usr/local/bin/ffmpeg') || is_executable('/opt/bin/ffmpeg'));
if ($systemFfmpeg) {
    echo "  SKIP  bad-upload checks: a system ffmpeg is installed\n";
} else {
    foreach ($uploads as $label => $case) {
        if ($case === null) continue;
        [$bytes, $error, $needle] = $case;
        $plant($bytes);
        $res = postJson(BARE_API, ['key' => VRATA_KEY, 'action' => 'snapshot']);
        check("an upload that is $label is named before it runs",
            $res['status'] === 502 && ($res['body']['error'] ?? '') === $error
            && str_contains($res['body']['detail'] ?? '', $needle) && ($res['body']['hint'] ?? '') !== '',
            "got {$res['status']} " . json_encode($res['body']));
    }

    @unlink($fakeBin);
    $res = postJson(BARE_API, ['key' => VRATA_KEY, 'action' => 'snapshot']);
    check('no upload at all says where to put it',
        $res['status'] === 502 && ($res['body']['error'] ?? '') === 'ffmpeg_missing'
        && str_contains($res['body']['hint'] ?? '', 'app/bin/ffmpeg'),
        "got {$res['status']} " . json_encode($res['body']));

    $plant("PK\x03\x04" . str_repeat("\0", 200));
    $res = postJson(BARE_API, ['key' => VRATA_KEY, 'action' => 'diag']);
    check('diag puts a bad upload first in its verdict',
        $res['status'] === 200 && ($res['body']['verdict']['reason'] ?? '') === 'ffmpeg_bad_binary'
        && ($res['body']['bundled']['present'] ?? false) === true,
        "got {$res['status']} " . json_encode($res['body']));
    @unlink($fakeBin);
}

// The diagnostic action. It carries the same gate as everything else, and it
// reports each layer between the server and the camera separately: a blocked
// egress port, an expired URL and an unrunnable binary are otherwise all the
// same "capture_failed" on a host with no shell to check.
$res = postJson(API, ['action' => 'diag']);
check('diag without key is 401', $res['status'] === 401, "got {$res['status']}");

clearStubLog();
$res = postJson(API, ['key' => VRATA_KEY, 'action' => 'diag']);
check('diag with key is 200', $res['status'] === 200, "got {$res['status']} " . json_encode($res['body']));check('diag diagnoses the rtsp stream', allocatedTypes() === ['rtsp'], json_encode(allocatedTypes()));
check('diag reports the stream host', ($res['body']['host'] ?? '') === HOST, json_encode($res['body']));
check('diag probes the stream port', isset($res['body']['tcp'][(string) STUB_PORT]['ok']), json_encode($res['body']['tcp'] ?? null));
check('diag runs a real capture',
    array_key_exists('stopped_at', $res['body']['capture'] ?? []), json_encode($res['body']['capture'] ?? null));
check('diag reports ffmpeg and its tls support',
    array_key_exists('bin', $res['body']['ffmpeg'] ?? [])
    && ($res['body']['ffmpeg']['bin'] === null || array_key_exists('tls', $res['body']['ffmpeg'])),
    json_encode($res['body']['ffmpeg'] ?? null));
// The allocated URL is signed: host and port may be reported, the URL never.
check('diag does not leak the signed url', !str_contains(json_encode($res['body']), 'cam.ts'), json_encode($res['body']));

$res = postJson(API, ['key' => VRATA_KEY, 'action' => 'reboot']);
check('unknown action is 400', $res['status'] === 400, "got {$res['status']}");

// Session path: a role in the vrata project unlocks without any key.
$pdo->prepare('INSERT INTO user_project_roles (user_id, project_id, role) VALUES (?, ?, ?)')
    ->execute([$guestId, $projectId, 'user']);

clearStubLog();
$res = postJson(API, [], $GUEST_SID);
check('vrata-role session without key is 200', $res['status'] === 200, "got {$res['status']} " . json_encode($res['body']));
check('role unlock responds ok', ($res['body']['ok'] ?? false) === true);

$res = postJson(API, [], $ADMIN_SID);
check('admin session without key is 200 (implicit project access)', $res['status'] === 200, "got {$res['status']}");

echo "\n$passed passed, $failed failed\n";
exit($failed === 0 ? 0 : 1);
