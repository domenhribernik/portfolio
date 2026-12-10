<?php
declare(strict_types=1);
define('SECURE_ACCESS', true);

// Backend for the standalone views/vrata PWA: unlocks a physical door and
// allocates the camera's HLS stream via the Tuya cloud.
//
// SEC-03 hardening: the unlock is a state-changing, real-world action, so it
// is POST-only (a bare GET from a link-preview/prefetch bot must never open
// the door), the shared key is read from the JSON body only (never the URL,
// where it would leak into access logs, history, Referer and prefetch), it is
// same-origin gated, and failed key attempts are rate limited per IP. A
// signed-in user with a role in the 'vrata' project (admins implicitly) is
// authorized without needing the key at all.

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
// No Access-Control-Allow-Origin: this opens a door; every consumer is the
// same-origin PWA and wildcard CORS is incompatible with that.

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'OPTIONS') {
    http_response_code(204);
    exit;
}

require_once __DIR__ . '/../config/dev-mode.php';
require_once __DIR__ . '/../config/database.php'; // also loads .env (Tuya + VRATA_KEY)
require_once __DIR__ . '/../config/auth.php';

function vrata_respond(int $code, array $payload): never
{
    http_response_code($code);
    // Payloads can carry ffmpeg output and OS error strings, which are not
    // always UTF-8; an encode failure would otherwise send an empty body.
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE | JSON_PARTIAL_OUTPUT_ON_ERROR);
    exit;
}

function vrata_env(string $name): string
{
    $v = $_ENV[$name] ?? getenv($name);
    return is_string($v) ? $v : '';
}

/**
 * Every failure names the layer that broke (`stage`), what happened there
 * (`detail`) and what to do about it (`hint`). The host has no shell and no
 * log we can read, so this response is the only diagnostic channel there is,
 * and the frame page prints all three.
 */
function vrata_fail(int $code, string $error, string $stage, string $detail, string $hint, array $extra = []): never
{
    vrata_respond($code, ['error' => $error, 'stage' => $stage, 'detail' => $detail, 'hint' => $hint] + $extra);
}

// A fatal error (the host's time limit, a missing extension) would otherwise
// end the request with an empty or HTML body, which the page could only call
// "something went wrong". Turn it into the same JSON shape.
register_shutdown_function(static function (): void {
    $e = error_get_last();
    if ($e === null || !in_array($e['type'], [E_ERROR, E_PARSE, E_CORE_ERROR, E_COMPILE_ERROR], true)) return;
    if (!headers_sent()) {
        http_response_code(500);
        header('Content-Type: application/json; charset=utf-8');
    }
    $limit = str_contains((string) $e['message'], 'Maximum execution time');
    echo json_encode([
        'error'  => $limit ? 'php_time_limit' : 'php_fatal',
        'stage'  => 'php',
        'detail' => vrata_redact((string) $e['message']) . ' (' . basename((string) $e['file']) . ':' . $e['line'] . ')',
        'hint'   => $limit
            ? 'PHP\'s max_execution_time (' . ini_get('max_execution_time') . ' s) ended the request while it waited on the camera. Raise it in the hosting panel\'s PHP settings.'
            : 'PHP itself crashed; the detail is the error message.',
    ], JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE | JSON_PARTIAL_OUTPUT_ON_ERROR);
});

// ------------------------------------------------------------------
//  Per-IP rate limiting for shared-key attempts (a file of timestamps)
// ------------------------------------------------------------------

function vrata_attempts_file(): string
{
    $override = getenv('VRATA_ATTEMPTS_FILE');
    return is_string($override) && $override !== ''
        ? $override
        : __DIR__ . '/../cache/vrata-attempts.json';
}

function vrata_window(): int
{
    $w = (int) (getenv('VRATA_ATTEMPT_WINDOW') ?: 900);
    return $w > 0 ? $w : 900;
}

function vrata_max_attempts(): int
{
    $m = (int) (getenv('VRATA_MAX_ATTEMPTS') ?: 10);
    return $m > 0 ? $m : 10;
}

function vrata_load_attempts(): array
{
    $file = vrata_attempts_file();
    if (!is_file($file)) return [];
    $data = json_decode((string) file_get_contents($file), true);
    return is_array($data) ? $data : [];
}

function vrata_save_attempts(array $data): void
{
    file_put_contents(vrata_attempts_file(), json_encode($data), LOCK_EX);
}

/** Timestamps of this IP's failed attempts still inside the window. */
function vrata_recent_failures(string $ip): array
{
    $cutoff = time() - vrata_window();
    $all = vrata_load_attempts();
    return array_values(array_filter(
        $all[$ip] ?? [],
        fn($t) => (int) $t >= $cutoff
    ));
}

function vrata_locked_out(string $ip): bool
{
    return count(vrata_recent_failures($ip)) >= vrata_max_attempts();
}

function vrata_record_failure(string $ip): void
{
    $all = vrata_load_attempts();
    $recent = vrata_recent_failures($ip);
    $recent[] = time();
    $all[$ip] = $recent;
    vrata_save_attempts($all);
}

function vrata_clear_failures(string $ip): void
{
    $all = vrata_load_attempts();
    unset($all[$ip]);
    vrata_save_attempts($all);
}

// ------------------------------------------------------------------
//  Server-side still capture
// ------------------------------------------------------------------
//
// The Tesla browser only paints <video>, and anything decoded from it, while
// the car is in Park, so views/vrata/frame never touches the stream. It asks
// for a snapshot instead: ffmpeg pulls one frame here and writes it under
// shots/ for the page to point a plain <img> at, which loads in Drive.
//
// The frame comes from the camera's RTSP stream, not its HLS one. Tuya hands
// out HLS (and FLV) on port 8080 and RTMP on 1935, which prod's egress
// firewall refuses; RTSP comes back as rtsps:// on 443, which it allows.
// RTSP also skips the ~6 s black 1080p placeholder Tuya puts at the head of
// every HLS stream: its first frame is already the camera's real picture.
//
// Only the newest still is kept, under a fresh random name each time: never
// at a guessable URL (it shows the inside of the garage), and never a name
// the browser could have cached.

/** Where published stills land. Overridable so tests never touch the real one. */
function vrata_snapshot_dir(): string
{
    $override = getenv('VRATA_SNAPSHOT_DIR');
    return is_string($override) && $override !== ''
        ? $override
        : __DIR__ . '/../../views/vrata/frame/shots';
}

const VRATA_SNAPSHOT_TRIES = 3;      // grabs before accepting a black frame
const VRATA_SNAPSHOT_GAP = 2;        // seconds between grabs
const VRATA_SNAPSHOT_TIMEOUT = 20;   // hard kill for one ffmpeg run
const VRATA_SNAPSHOT_BUDGET = 40;    // seconds after which no new grab starts
const VRATA_IO_TIMEOUT_US = 10000000; // ffmpeg's own socket timeout, for hosts without `timeout`
const VRATA_BLANK_LUMA = 6;          // mean luma below this counts as black
const VRATA_PROBE_TIMEOUT = 3;       // seconds for one TCP reachability probe

/** True when PHP is actually allowed to run external commands. */
function vrata_exec_available(): bool
{
    if (!function_exists('exec')) return false;
    $disabled = array_map('trim', explode(',', (string) ini_get('disable_functions')));
    return !in_array('exec', $disabled, true);
}

/**
 * Where a hand-uploaded ffmpeg lives: app/bin/ffmpeg in the site root.
 * Overridable so the tests can plant broken uploads without touching it.
 */
function vrata_bundled_ffmpeg(): string
{
    $override = getenv('VRATA_FFMPEG_BUNDLED');
    return is_string($override) && $override !== '' ? $override : dirname(__DIR__) . '/bin/ffmpeg';
}

/** A server path as seen from the site root, the way an SFTP client shows it. */
function vrata_site_path(string $path): string
{
    $root = str_replace('\\', '/', dirname(__DIR__, 2));
    // Fold "a/../" segments without realpath(), which fails on a missing path.
    $parts = [];
    foreach (explode('/', str_replace('\\', '/', $path)) as $i => $seg) {
        if ($seg === '..' && $parts !== [] && end($parts) !== '') array_pop($parts);
        elseif ($seg !== '.' && ($seg !== '' || $i === 0)) $parts[] = $seg;
    }
    $path = implode('/', $parts);
    return str_starts_with($path, $root . '/') ? substr($path, strlen($root) + 1) : $path;
}

/**
 * Resolves an ffmpeg to run. Shared hosting rarely has one on PATH, so a
 * static build dropped at app/bin/ffmpeg over SFTP is picked up with no
 * configuration; FFMPEG_BIN in .env still wins if set.
 */
function vrata_ffmpeg_bin(): ?string
{
    static $resolved = false;
    static $bin = null;
    if ($resolved) return $bin;
    $resolved = true;

    // A configured path is preferred but still verified: an FFMPEG_BIN typo
    // must not send us into the retry loop only to fail later.
    $env = $_ENV['FFMPEG_BIN'] ?? getenv('FFMPEG_BIN');
    if (is_string($env) && $env !== '') {
        if (str_contains($env, '/') || str_contains($env, '\\')) {
            if (is_executable($env)) return $bin = $env;
        } elseif (($found = vrata_which($env)) !== null) {
            return $bin = $found;
        }
    }

    $bundled = vrata_bundled_ffmpeg();
    if (is_file($bundled)) {
        // SFTP uploads usually drop the executable bit; restore it once.
        if (!is_executable($bundled)) @chmod($bundled, 0755);
        if (is_executable($bundled)) return $bin = $bundled;
    }

    if (($found = vrata_which('ffmpeg')) !== null) {
        return $bin = $found;
    }

    foreach (['/usr/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/opt/bin/ffmpeg'] as $path) {
        if (is_executable($path)) return $bin = $path;
    }

    return $bin = null;
}

/** Resolves a bare command name on PATH, or null. */
function vrata_which(string $name): ?string
{
    if (!vrata_exec_available() || PHP_OS_FAMILY === 'Windows') return null;
    // No `env` wrapper: `command` is a shell builtin, so env would try to exec
    // a binary by that name and always report 127.
    exec('command -v ' . escapeshellarg($name) . ' 2>/dev/null', $out, $code);
    return $code === 0 && isset($out[0]) && $out[0] !== '' ? $out[0] : null;
}

/**
 * Last ffmpeg exit code and output, kept so a failure can explain itself.
 * There is no console on shared hosting and no log we can read.
 */
function vrata_last_error(?array $set = null): array
{
    static $last = ['code' => null, 'out' => []];
    if ($set !== null) $last = $set;
    return $last;
}

/**
 * Wrapper commands to put in front of a binary, where the host has them.
 * Both are optional: managed hosting sometimes ships neither, and a missing
 * one would make every run fail with 127.
 *
 * env: XAMPP exports LD_LIBRARY_PATH=/opt/lampp/lib, whose old libstdc++
 * breaks the system ffmpeg, so it is unset where possible.
 * timeout: a stalled RTSP read must not hold the request forever.
 * -frames:v 1 normally returns within a few seconds regardless.
 */
function vrata_cmd_prefix(int $seconds): string
{
    $prefix = '';
    if (vrata_which('env') !== null) {
        $prefix .= 'env -u LD_LIBRARY_PATH ';
    }
    if (vrata_which('timeout') !== null) {
        $prefix .= 'timeout -k 3 ' . $seconds . ' ';
    }
    return $prefix;
}

/**
 * Replaces every URL in ffmpeg's output with its scheme, host and port. The
 * stream URL is signed (it is a credential), and ffmpeg echoes it in errors.
 */
function vrata_redact(string $line): string
{
    return (string) preg_replace_callback('#\b([a-z][a-z0-9+.-]*)://([^/\s:?]+)(:\d+)?\S*#i',
        fn($m) => $m[1] . '://' . $m[2] . ($m[3] ?? '') . '/<redacted>', $line);
}

/** The port a URL actually connects on. */
function vrata_url_port(string $url): int
{
    $p = parse_url($url);
    if (isset($p['port'])) return (int) $p['port'];
    return match (strtolower($p['scheme'] ?? 'https')) {
        'http' => 80,
        'rtsp' => 554,
        default => 443,   // https, rtsps
    };
}

/**
 * Pulls one frame from a stream URL straight into $dest. Only the schemes a
 * camera stream uses are accepted: the URL is Tuya's, but it still lands in
 * ffmpeg's -i, which would otherwise read local files too.
 */
function vrata_grab_frame(string $source, string $dest): bool
{
    $ffmpeg = vrata_ffmpeg_bin();
    if ($ffmpeg === null || !vrata_exec_available()) return false;

    $scheme = strtolower((string) parse_url($source, PHP_URL_SCHEME));
    if (!in_array($scheme, ['rtsps', 'rtsp', 'https', 'http'], true)) {
        vrata_last_error(['code' => null, 'out' => ['refused stream scheme: ' . $scheme], 'refused' => true]);
        return false;
    }
    // Interleaved TCP: UDP would need inbound ports, which no host opens.
    // ffmpeg's own socket timeout as well as the `timeout` wrapper: shared
    // hosts often lack the wrapper, and a stalled read would then hang until
    // the web server gave up, with no error to show for it.
    $input = str_starts_with($scheme, 'rtsp')
        ? ' -rtsp_transport tcp -timeout ' . VRATA_IO_TIMEOUT_US
        : ' -rw_timeout ' . VRATA_IO_TIMEOUT_US;
    $quiet = PHP_OS_FAMILY === 'Windows' ? '' : ' </dev/null';

    $cmd = vrata_cmd_prefix(VRATA_SNAPSHOT_TIMEOUT)
        . escapeshellarg($ffmpeg) . ' -y -loglevel error -nostdin'
        . $input . ' -i ' . escapeshellarg($source)
        . ' -frames:v 1 -update 1 -q:v 4 ' . escapeshellarg($dest)
        . $quiet . ' 2>&1';
    $out = [];
    $code = -1;
    if (@exec($cmd, $out, $code) === false) {
        vrata_last_error(['code' => null, 'out' => ['exec() itself failed: the host would not start a process']]);
        return false;
    }
    // Retries reuse $dest, so the cached size would be the previous frame's.
    clearstatcache(true, $dest);
    $ok = $code === 0 && is_file($dest) && filesize($dest) > 0;
    if (!$ok) {
        $tail = array_map('vrata_redact', array_slice($out, -4));
        if ($code === 0) $tail[] = 'ffmpeg exited cleanly but wrote no image';
        vrata_last_error(['code' => $code, 'out' => $tail]);
    }
    return $ok;
}

/** Mean luma 0-255 of a JPEG, or null if it can't be read (no GD). */
function vrata_mean_luma(string $file): ?float
{
    if (!function_exists('imagecreatefromjpeg')) return null;
    $img = @imagecreatefromjpeg($file);
    if (!$img) return null;

    $w = imagesx($img);
    $h = imagesy($img);
    $stepX = max(1, (int) ($w / 32));
    $stepY = max(1, (int) ($h / 18));
    $sum = 0.0;
    $n = 0;
    for ($y = 0; $y < $h; $y += $stepY) {
        for ($x = 0; $x < $w; $x += $stepX) {
            $rgb = imagecolorat($img, $x, $y);
            $sum += 0.299 * (($rgb >> 16) & 0xFF)
                  + 0.587 * (($rgb >> 8) & 0xFF)
                  + 0.114 * ($rgb & 0xFF);
            $n++;
        }
    }
    imagedestroy($img);
    return $n > 0 ? $sum / $n : null;
}

/** The shape every ffmpeg-layer failure takes; see vrata_fail(). */
function vrata_problem(string $error, string $detail, string $hint, array $extra = []): array
{
    return ['error' => $error, 'stage' => 'ffmpeg', 'detail' => $detail, 'hint' => $hint] + $extra;
}

/**
 * Checks that an uploaded file really is a runnable ffmpeg for this server,
 * before running it turns every mistake into the same bare exit code. Reads
 * only the 64-byte ELF header. Null when it looks right.
 */
function vrata_check_binary(string $file): ?array
{
    $where = vrata_site_path($file);
    clearstatcache(true, $file);
    $size = (int) @filesize($file);
    $head = (string) @file_get_contents($file, false, null, 0, 64);
    $reupload = 'Upload the Linux ffmpeg again: the single file named ffmpeg, about 146 MB, in binary mode.';

    if (strlen($head) < 64) {
        return vrata_problem('ffmpeg_bad_binary', "$where is only $size bytes, so it is not ffmpeg.", $reupload);
    }
    if (!str_starts_with($head, "\x7fELF")) {
        $kind = match (true) {
            str_starts_with($head, 'MZ')           => 'a Windows program (.exe)',
            str_starts_with($head, "\xFD7zXZ")     => 'still the compressed .tar.xz download',
            str_starts_with($head, 'PK')           => 'a zip archive',
            str_starts_with($head, "\x1F\x8B")     => 'a .gz archive',
            str_starts_with(ltrim($head), '<')     => 'an HTML page (a download that saved an error page)',
            default                                => 'not a program at all',
        };
        return vrata_problem('ffmpeg_bad_binary', "$where is $kind, not a Linux program.", $reupload);
    }

    $machine = unpack('v', substr($head, 0x12, 2))[1];
    $names = [62 => 'x86-64 (amd64)', 183 => 'ARM64', 3 => '32-bit x86', 40 => '32-bit ARM'];
    $host = strtolower(php_uname('m'));
    $want = match (true) {
        in_array($host, ['x86_64', 'amd64'], true)  => 62,
        in_array($host, ['aarch64', 'arm64'], true) => 183,
        default                                     => null,
    };
    if (ord($head[4]) !== 2 || ($want !== null && $machine !== $want)) {
        return vrata_problem('ffmpeg_wrong_arch',
            "$where is built for " . ($names[$machine] ?? "machine type $machine") . ", but this server is $host.",
            'Upload the ' . ($want === 183 ? 'linuxarm64' : 'linux64') . ' build instead.');
    }

    // The section table is the last thing in the file, so its end is the
    // file's true length. Shorter means the upload stopped early, or went in
    // text (ASCII) mode, which rewrites line-ending bytes inside the binary.
    $shoff = unpack('P', substr($head, 0x28, 8))[1];
    $need = $shoff + unpack('v', substr($head, 0x3A, 2))[1] * unpack('v', substr($head, 0x3C, 2))[1];
    if ($shoff > 0 && $size < $need) {
        return vrata_problem('ffmpeg_truncated',
            "$where is $size bytes, but its own header says it should be $need: the upload was cut short or sent in text (ASCII) mode.",
            'Upload it again in binary mode and wait for the transfer to finish completely.');
    }
    return null;
}

/** The reason this host cannot run ffmpeg at all, or null when it can. */
function vrata_ffmpeg_problem(): ?array
{
    if (!vrata_exec_available()) {
        $disabled = array_values(array_filter(array_map('trim', explode(',', (string) ini_get('disable_functions')))));
        return vrata_problem('exec_disabled',
            'PHP is not allowed to start programs on this host: exec() is '
                . (function_exists('exec') ? 'listed in disable_functions (' . implode(', ', $disabled) . ').' : 'not available.'),
            'Look for disable_functions in the hosting panel\'s PHP settings and remove exec from it. If the plan does not allow that, this server can never run ffmpeg and the capture has to happen somewhere else.');
    }

    $bin = vrata_ffmpeg_bin();
    $bundled = vrata_bundled_ffmpeg();
    // FFMPEG_BIN or a system ffmpeg won: the uploaded file is not in play.
    if ($bin !== null && $bin !== $bundled) return null;

    if (is_file($bundled)) {
        if (($bad = vrata_check_binary($bundled)) !== null) return $bad;
        if ($bin === $bundled) return null;
        // The common SFTP case: the file arrived without its executable bit
        // and PHP could not set it, usually because it belongs to another user.
        $perms = substr(sprintf('%o', (int) @fileperms($bundled)), -4);
        $who = function_exists('posix_geteuid')
            ? ' (the file belongs to user ' . @fileowner($bundled) . ', PHP runs as user ' . posix_geteuid() . ')'
            : '';
        return vrata_problem('ffmpeg_not_executable',
            vrata_site_path($bundled) . " is in place with permissions $perms, but PHP may not run it and could not change that itself$who.",
            'In your SFTP client, right-click app/bin/ffmpeg, open Permissions and set 755 (owner read/write/execute, everyone else read/execute).');
    }

    return vrata_problem('ffmpeg_missing',
        'There is no ffmpeg on this server: nothing at ' . vrata_site_path($bundled) . ', FFMPEG_BIN is not set, and none is installed system-wide.',
        'Upload the Linux ffmpeg as app/bin/ffmpeg inside the site root (on this server: ' . $bundled . '). Create the bin folder if it is missing; the file name is exactly ffmpeg, with no extension.');
}

/**
 * Turns one failed grab (exit code plus ffmpeg's last lines) into a reason a
 * person can act on. `retry` says whether another attempt could go
 * differently: a blocked port or a missing library will not.
 *
 * @return array{reason:string, detail:string, hint:string, retry:bool}
 */
function vrata_explain_grab(array $last): array
{
    $code = $last['code'];
    $out = implode("\n", $last['out'] ?? []);
    $tail = trim((string) end($last['out'])) ?: '(no output)';
    $has = fn(string ...$needles) => array_reduce($needles, fn($c, $n) => $c || stripos($out, $n) !== false, false);
    $why = fn(string $reason, string $detail, string $hint, bool $retry = false) =>
        ['reason' => $reason, 'detail' => $detail, 'hint' => $hint, 'retry' => $retry];

    if (!empty($last['refused'])) {
        return $why('bad_stream_url', 'Tuya returned a stream address ffmpeg must not open (' . $tail . ').',
            'Tuya changed what it hands out for an rtsp stream; send this to Claude.');
    }
    if ($code === null) {
        return $why('exec_failed', $tail, 'The host refused to start ffmpeg as a process. Ask the host whether running programs from PHP is allowed on this plan.');
    }
    if ($has('GLIBC_', 'GLIBCXX_', 'CXXABI_')) {
        return $why('ffmpeg_glibc', 'This server\'s system libraries are older than the ffmpeg build needs: ' . $tail,
            'Tell Claude: a build for an older Linux (or a fully static one) is needed.');
    }
    if ($code === 126) {
        return $why('ffmpeg_cannot_run', 'The system refused to execute ffmpeg (exit 126): ' . $tail,
            'Usually the web space is mounted "noexec", so no uploaded program can run there. Ask the host whether programs may be run from your web space.');
    }
    if ($code === 127) {
        return $why('ffmpeg_cannot_run', 'ffmpeg, a library it needs or a helper command could not be found (exit 127): ' . $tail,
            'Check that the uploaded ffmpeg is a complete, dynamically linked build for this server\'s processor.');
    }
    if ($code === 124 || $code === 137) {
        return $why('stream_timeout', 'No frame arrived within ' . VRATA_SNAPSHOT_TIMEOUT . ' s, so ffmpeg was stopped.',
            'The camera is slow to answer or offline. Try again; if it keeps happening, check the camera in the Tuya app.', true);
    }
    if ($has('Protocol not found', 'https protocol not found', 'tls protocol not found')) {
        return $why('ffmpeg_no_tls', 'This ffmpeg was built without TLS, so it cannot open the rtsps:// stream: ' . $tail,
            'Upload an ffmpeg build that includes TLS (the BtbN linux64 build does).');
    }
    if ($has('Name or service not known', 'Temporary failure in name resolution', 'Failed to resolve', 'getaddrinfo', 'No address associated')) {
        return $why('dns_failed', 'The server could not look up the camera stream\'s host name: ' . $tail,
            'DNS lookups from programs fail on this host. Static ffmpeg builds often cannot resolve names; use a dynamically linked build.', false);
    }
    if ($has('Connection refused')) {
        return $why('connection_refused', 'The connection to the camera stream was refused: ' . $tail,
            'The host\'s firewall rejects outgoing connections on that port. Ask the host to allow outgoing TCP to the camera.');
    }
    if ($has('Network is unreachable', 'No route to host')) {
        return $why('network_unreachable', 'The server has no route to the camera stream: ' . $tail,
            'Outgoing connections are blocked on this host. Ask the host to allow outgoing TCP to port 443.');
    }
    if ($has('timed out', 'Connection timed out')) {
        return $why('stream_timeout', 'The camera stream did not answer in time: ' . $tail,
            'The camera may be asleep or offline. Try again; if it keeps happening, check the camera in the Tuya app.', true);
    }
    if ($has('401', '403', 'Unauthorized', 'Forbidden')) {
        return $why('stream_rejected', 'Tuya\'s stream server rejected the signed address: ' . $tail,
            'The address expires quickly, so this is usually a slow server. Try again.', true);
    }
    if ($has('404', 'Not Found')) {
        return $why('stream_not_found', 'Tuya\'s stream server does not know this stream: ' . $tail,
            'The camera may have dropped off Tuya\'s cloud. Check it in the Tuya app, then try again.', true);
    }
    if ($has('Permission denied')) {
        return $why('permission_denied', 'ffmpeg was not allowed to write the photo: ' . $tail,
            'Make views/vrata/frame/shots writable (permissions 775) in your SFTP client.');
    }
    if ($has('Invalid data', 'End of file', 'Input/output error', 'Error in the pull function', 'Connection reset')) {
        return $why('stream_dropped', 'The camera stream broke off before a whole frame arrived: ' . $tail,
            'Usually a hiccup on the camera\'s side. Try again.', true);
    }
    return $why('ffmpeg_error', "ffmpeg failed (exit $code): $tail",
        'Not a failure this page recognises. Send the detail and output to Claude.', true);
}

/**
 * Grabs a frame from the stream and publishes it as the one current still,
 * retrying briefly if the camera answers with black. Never returns.
 */
function vrata_snapshot(string $url): never
{
    @set_time_limit(90);

    if (($problem = vrata_ffmpeg_problem()) !== null) {
        vrata_respond(502, $problem);
    }

    $dir = vrata_snapshot_dir();
    $where = vrata_site_path($dir);
    $writeHint = "In your SFTP client, create the folder $where if it is missing and set its permissions to 775 (777 if 775 is not enough).";
    if (!is_dir($dir) && !@mkdir($dir, 0775, true) && !is_dir($dir)) {
        vrata_fail(500, 'write_failed', 'storage', "PHP could not create the folder $where for the photos.", $writeHint);
    }

    // One capture at a time: with a single still kept, a second capture
    // finishing first would prune the file the first one is about to return.
    $lock = @fopen($dir . '/.lock', 'c');
    if ($lock === false || !flock($lock, LOCK_EX)) {
        vrata_fail(500, 'write_failed', 'storage', "PHP cannot write into $where.", $writeHint);
    }

    // The temp file sits beside its final name, so the publish is a rename:
    // atomic on one filesystem, and the car never loads a half-written JPEG.
    // Its name does not match shot-*.jpg, so nothing can serve or prune it.
    $tmpJpg = $dir . '/.capture-' . bin2hex(random_bytes(8)) . '.jpg';

    $got = false;
    $blank = false;
    $failure = null;
    $tries = 0;
    $t0 = microtime(true);
    for ($i = 0; $i < VRATA_SNAPSHOT_TRIES; $i++) {
        if ($i > 0) {
            // Keep the whole request inside what a web server will wait for.
            if (microtime(true) - $t0 > VRATA_SNAPSHOT_BUDGET) break;
            sleep(VRATA_SNAPSHOT_GAP);
        }
        $tries++;

        if (!vrata_grab_frame($url, $tmpJpg)) {
            $failure = vrata_explain_grab(vrata_last_error());
            // A blocked port or a binary that cannot run fails the same way
            // every time; only stream hiccups are worth another try.
            if (!$failure['retry']) break;
            continue;
        }

        $got = true;
        $luma = vrata_mean_luma($tmpJpg);
        // Unreadable luma (no GD) means we cannot tell, so take what we have.
        $blank = $luma !== null && $luma < VRATA_BLANK_LUMA;
        if (!$blank) break;
    }

    if (!$got) {
        @unlink($tmpJpg);
        $last = vrata_last_error();
        $failure ??= vrata_explain_grab($last);
        vrata_fail(502, 'capture_failed', 'capture', $failure['detail'], $failure['hint'], [
            'reason' => $failure['reason'],
            'exit'   => $last['code'],
            'output' => $last['out'],
            'tries'  => $tries,
            'ms'     => (int) round((microtime(true) - $t0) * 1000),
        ]);
    }

    $name = 'shot-' . bin2hex(random_bytes(16)) . '.jpg';
    if (!@rename($tmpJpg, $dir . '/' . $name)) {
        @unlink($tmpJpg);
        vrata_fail(500, 'write_failed', 'storage', "The photo was captured but could not be moved into $where.", $writeHint);
    }
    @chmod($dir . '/' . $name, 0664);
    vrata_prune_snapshots($name);

    vrata_respond(200, [
        'ok' => true,
        'ts' => time(),
        'file' => 'shots/' . $name,
        // True when every grab came back black, so the page can say
        // "camera still waking" instead of showing a black box as news.
        'blank' => $blank,
    ]);
}

/**
 * Deletes every still but the one just published (and sweeps temp files a
 * crash left behind). Kept by name, not by mtime: two captures in the same
 * second share an mtime, and sorting on it once deleted the new file and kept
 * the old one. Runs under the capture lock, so nothing else is publishing.
 */
function vrata_prune_snapshots(string $keep): void
{
    foreach (glob(vrata_snapshot_dir() . '/shot-*.jpg') ?: [] as $file) {
        if (basename($file) !== $keep) @unlink($file);
    }
    foreach (glob(vrata_snapshot_dir() . '/.capture-*.jpg') ?: [] as $tmp) {
        if (filemtime($tmp) < time() - 300) @unlink($tmp);
    }
}

// ------------------------------------------------------------------
//  Diagnostics
// ------------------------------------------------------------------
//
// There is no shell on the host and no log we can read, so a failed capture
// is otherwise unattributable: a blocked port, an expired URL and a binary
// that cannot run all reduce to the same "it didn't work". The 'diag' action
// allocates a real stream and reports every layer separately.

/** @return array{ok:bool, errno:int, error:string, ms:int} */
function vrata_probe(string $host, int $port): array
{
    $t0 = microtime(true);
    $errno = 0;
    $errstr = '';
    $sock = @stream_socket_client('tcp://' . $host . ':' . $port, $errno, $errstr, VRATA_PROBE_TIMEOUT);
    $ms = (int) round((microtime(true) - $t0) * 1000);
    if ($sock !== false) {
        fclose($sock);
        return ['ok' => true, 'errno' => 0, 'error' => '', 'ms' => $ms];
    }
    return ['ok' => false, 'errno' => $errno, 'error' => $errstr, 'ms' => $ms];
}

/** @return array{a:string[], aaaa:string[]} */
function vrata_dns(string $host): array
{
    $a = @gethostbynamel($host) ?: [];
    $aaaa = [];
    if (function_exists('dns_get_record')) {
        foreach (@dns_get_record($host, DNS_AAAA) ?: [] as $rec) {
            if (isset($rec['ipv6'])) $aaaa[] = $rec['ipv6'];
        }
    }
    return ['a' => array_values($a), 'aaaa' => $aaaa];
}

/**
 * What ffmpeg this host resolves, whether it runs, and whether it can open
 * rtsps:// at all: that needs the rtsp demuxer plus a TLS protocol, and a
 * minimal static build can lack the latter.
 */
function vrata_ffmpeg_report(): array
{
    $problem = vrata_ffmpeg_problem();
    $bin = vrata_ffmpeg_bin();
    if ($problem !== null || $bin === null) {
        return ['bin' => null, 'exec' => vrata_exec_available(), 'problem' => $problem];
    }
    $prefix = vrata_cmd_prefix(5);
    $version = [];
    $code = -1;
    exec($prefix . escapeshellarg($bin) . ' -hide_banner -version 2>&1', $version, $code);
    $report = [
        'bin'     => vrata_site_path($bin),
        'exec'    => true,
        'exit'    => $code,
        'version' => $version[0] ?? '',
    ];
    if ($code !== 0) {
        // It is there and looks right, but will not start: say why.
        $report['problem'] = ['stage' => 'ffmpeg', 'error' => 'ffmpeg_cannot_run']
            + vrata_explain_grab(['code' => $code, 'out' => array_map('vrata_redact', array_slice($version, -4))]);
        return $report;
    }
    $protocols = [];
    exec($prefix . escapeshellarg($bin) . ' -hide_banner -protocols 2>&1', $protocols);
    $demuxers = [];
    exec($prefix . escapeshellarg($bin) . ' -hide_banner -demuxers 2>&1', $demuxers);
    // rtsps:// needs both: TLS is a protocol, RTSP is a demuxer.
    $report['tls'] = in_array('tls', array_map('trim', $protocols), true);
    $report['rtsp'] = preg_match('/^\s*D\S*\s+rtsp\s/m', implode("\n", $demuxers)) === 1;
    return $report;
}

/** What PHP on this host may do; the usual suspects on shared hosting. */
function vrata_php_report(): array
{
    $disabled = array_values(array_filter(array_map('trim', explode(',', (string) ini_get('disable_functions')))));
    return [
        'version'            => PHP_VERSION,
        'sapi'               => PHP_SAPI,
        'os'                 => PHP_OS_FAMILY,
        'machine'            => php_uname('m'),
        'exec'               => vrata_exec_available(),
        // If exec is off but one of these is on, there is still a way in.
        'disabled_process_functions' => array_values(array_intersect(
            $disabled, ['exec', 'shell_exec', 'system', 'passthru', 'proc_open', 'popen'])),
        'max_execution_time' => (int) ini_get('max_execution_time'),
        'open_basedir'       => (string) ini_get('open_basedir'),
        'gd'                 => function_exists('imagecreatefromjpeg'),
    ];
}

/** The uploaded binary as a file, before anything tries to run it. */
function vrata_bundled_report(): array
{
    $file = vrata_bundled_ffmpeg();
    clearstatcache(true, $file);
    if (!is_file($file)) {
        return ['path' => vrata_site_path($file), 'server_path' => $file, 'present' => false];
    }
    return [
        'path'        => vrata_site_path($file),
        'server_path' => $file,
        'present'     => true,
        'bytes'       => (int) filesize($file),
        'perms'       => substr(sprintf('%o', (int) fileperms($file)), -4),
        'executable'  => is_executable($file),
        'problem'     => vrata_check_binary($file),
    ];
}

/** Whether the photo folder can be written. */
function vrata_storage_report(): array
{
    $dir = vrata_snapshot_dir();
    $exists = is_dir($dir);
    return [
        'dir'      => vrata_site_path($dir),
        'exists'   => $exists,
        'writable' => $exists ? is_writable($dir) : is_writable(dirname($dir)),
    ];
}

/** Runs one real grab and reports how it went. */
function vrata_capture_report(string $url): array
{
    if (($problem = vrata_ffmpeg_problem()) !== null) {
        return ['stopped_at' => 'ffmpeg'] + $problem;
    }
    // The shots folder, not the system temp dir: it is the one place this
    // host is known to let PHP write, and the .capture- name is never served
    // or pruned as a still.
    $dir = vrata_snapshot_dir();
    if (!is_dir($dir) && !@mkdir($dir, 0775, true) && !is_dir($dir)) {
        return ['stopped_at' => 'write', 'dir_writable' => false];
    }
    $jpg = $dir . '/.capture-diag-' . bin2hex(random_bytes(8)) . '.jpg';

    $t0 = microtime(true);
    $ok = vrata_grab_frame($url, $jpg);
    $report = [
        'stopped_at' => $ok ? null : 'grab',
        'ms'         => (int) round((microtime(true) - $t0) * 1000),
        'jpeg_bytes' => $ok ? filesize($jpg) : 0,
        'luma'       => $ok ? vrata_mean_luma($jpg) : null,
    ];
    if (!$ok) {
        $last = vrata_last_error();
        $report['why'] = $last;
        $report += vrata_explain_grab($last);
    }
    @unlink($jpg);
    return $report;
}

/**
 * The first layer that fails, walking outward from PHP to the camera, as
 * {ok, stage, reason, detail, hint}. Everything after the first failure is
 * still in the report, but this is the one to fix first.
 */
function vrata_verdict(array $r): array
{
    $bad = fn(array $p) => ['ok' => false, 'stage' => $p['stage'] ?? '', 'reason' => $p['reason'] ?? ($p['error'] ?? ''),
                            'detail' => $p['detail'] ?? '', 'hint' => $p['hint'] ?? ''];

    if (isset($r['ffmpeg']['problem'])) return $bad($r['ffmpeg']['problem']);
    if (($r['ffmpeg']['tls'] ?? true) === false) {
        return $bad(['stage' => 'ffmpeg', 'reason' => 'ffmpeg_no_tls',
            'detail' => 'This ffmpeg has no TLS support, so it cannot open the camera\'s rtsps:// stream.',
            'hint' => 'Upload an ffmpeg build that includes TLS (the BtbN linux64 build does).']);
    }
    if (($r['ffmpeg']['rtsp'] ?? true) === false) {
        return $bad(['stage' => 'ffmpeg', 'reason' => 'ffmpeg_no_rtsp',
            'detail' => 'This ffmpeg cannot read RTSP streams.', 'hint' => 'Upload a full ffmpeg build (the BtbN linux64 build).']);
    }
    if (!$r['storage']['writable']) {
        return $bad(['stage' => 'storage', 'reason' => 'write_failed',
            'detail' => 'PHP cannot write the photo folder ' . $r['storage']['dir'] . '.',
            'hint' => 'In your SFTP client, create that folder if it is missing and set its permissions to 775.']);
    }
    if (!$r['tuya']['ok']) return $bad($r['tuya']);
    if (($r['dns']['a'] ?? []) === [] && ($r['dns']['aaaa'] ?? []) === []) {
        return $bad(['stage' => 'network', 'reason' => 'dns_failed',
            'detail' => 'This server cannot look up the stream host ' . $r['host'] . '.',
            'hint' => 'The host\'s DNS is not working for outgoing requests. Ask the host.']);
    }
    $probe = reset($r['tcp']);
    if (!$probe['ok']) {
        return $bad(['stage' => 'network', 'reason' => 'port_blocked',
            'detail' => 'This server cannot open a connection to ' . $r['host'] . ':' . $r['port'] . ' (' . ($probe['error'] ?: 'no answer') . ').',
            'hint' => 'The host\'s firewall blocks outgoing connections on port ' . $r['port'] . '. Ask the host to allow outgoing TCP to it.']);
    }
    if ($r['capture']['stopped_at'] !== null) return $bad(['stage' => 'capture'] + $r['capture']);
    if ($r['capture']['luma'] !== null && $r['capture']['luma'] < VRATA_BLANK_LUMA) {
        return $bad(['stage' => 'camera', 'reason' => 'camera_blank',
            'detail' => 'The capture worked, but the frame was black.',
            'hint' => 'The camera may be waking up, or it is dark with night vision off. Try again in a moment.']);
    }
    return ['ok' => true, 'stage' => '', 'reason' => '',
        'detail' => 'Everything works: a ' . round($r['capture']['jpeg_bytes'] / 1024) . ' kB photo in ' . $r['capture']['ms'] . ' ms.',
        'hint' => ''];
}

/**
 * Reports every layer between this server and the camera. Never returns.
 * Runs with a null URL too, when Tuya itself failed: the local layers
 * (PHP, ffmpeg, the photo folder) are still worth seeing then.
 */
function vrata_diag(?string $url, ?array $tuyaFailure = null): never
{
    @set_time_limit(90);

    $report = [
        'ok'      => true,
        'php'     => vrata_php_report(),
        'bundled' => vrata_bundled_report(),
        'ffmpeg'  => vrata_ffmpeg_report(),
        'storage' => vrata_storage_report(),
        'tuya'    => $url !== null ? ['ok' => true] : ['ok' => false] + ($tuyaFailure ?? []),
    ];

    if ($url !== null) {
        // Host and port are safe to report; the signed URL itself is a credential.
        $host = (string) (parse_url($url, PHP_URL_HOST) ?: '');
        $port = vrata_url_port($url);
        $report += [
            'scheme'  => parse_url($url, PHP_URL_SCHEME),
            'host'    => $host,
            'port'    => $port,
            'dns'     => vrata_dns($host),
            'tcp'     => [(string) $port => vrata_probe($host, $port)],
            // The real capture, run once: the answer when every layer above
            // looks fine but the frame page still gets nothing.
            'capture' => vrata_capture_report($url),
        ];
    }

    $report['verdict'] = vrata_verdict($report);
    vrata_respond(200, $report);
}

// ------------------------------------------------------------------
//  Request guards
// ------------------------------------------------------------------

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    vrata_respond(405, ['error' => 'method_not_allowed']);
}

// CSRF backstop, same convention as the auth system.
Auth::assertSameOrigin();

// JSON bodies only (blocks form-based CSRF; the PWA always posts JSON).
$contentType = $_SERVER['CONTENT_TYPE'] ?? ($_SERVER['HTTP_CONTENT_TYPE'] ?? '');
if (stripos($contentType, 'application/json') === false) {
    vrata_respond(415, ['error' => 'json_required']);
}

$body = json_decode((string) file_get_contents('php://input'), true);
if (!is_array($body)) $body = [];

// ------------------------------------------------------------------
//  Authorization: a vrata project role OR the shared key (body only)
// ------------------------------------------------------------------

$user = Auth::currentUser();

if ($user !== null && Auth::hasProjectRole('vrata')) {
    // Signed-in, authorized: no key required.
} else {
    $providedKey = isset($body['key']) && is_string($body['key']) ? $body['key'] : '';
    if ($providedKey === '') {
        // No key and no qualifying session: distinguish "sign in" from
        // "you don't have access" so the PWA can react sensibly.
        vrata_respond($user !== null ? 403 : 401, [
            'error' => $user !== null ? 'forbidden' : 'auth_required',
        ]);
    }

    $ip = $_SERVER['REMOTE_ADDR'] ?? 'unknown';
    if (vrata_locked_out($ip)) {
        vrata_respond(429, ['error' => 'too_many_attempts']);
    }

    $expectedKey = vrata_env('VRATA_KEY');
    if ($expectedKey === '' || !hash_equals($expectedKey, $providedKey)) {
        vrata_record_failure($ip);
        vrata_respond(403, ['error' => 'forbidden']);
    }
    vrata_clear_failures($ip);
}

$action = isset($body['action']) && is_string($body['action']) ? $body['action'] : 'unlock';
if (!in_array($action, ['unlock', 'stream', 'snapshot', 'diag'], true)) {
    vrata_respond(400, ['error' => 'unknown_action']);
}

// ------------------------------------------------------------------
//  Tuya cloud
// ------------------------------------------------------------------

$client_id = vrata_env('TUYA_CLIENT_ID');
$secret    = vrata_env('TUYA_SECRET');
$door_id   = vrata_env('TUYA_DOOR_ID');
$camera_id = vrata_env('TUYA_CAMERA_ID');
$base_url  = vrata_env('TUYA_BASE_URL');

/**
 * Runs a Tuya request and returns its decoded JSON, or a failure saying which
 * layer broke: the connection, the HTTP exchange, or Tuya's own verdict
 * (whose code and message are safe to show; they never carry the secret).
 *
 * @return array{data:?array, failure:?array{detail:string, hint:string, tuya_code?:mixed}}
 */
function vrata_tuya_call($ch, string $what): array
{
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_CONNECTTIMEOUT, 8);
    curl_setopt($ch, CURLOPT_TIMEOUT, 15);
    $raw = curl_exec($ch);
    $host = (string) parse_url((string) curl_getinfo($ch, CURLINFO_EFFECTIVE_URL), PHP_URL_HOST);

    if ($raw === false) {
        return ['data' => null, 'failure' => [
            'detail' => "Could not reach Tuya ($host) for $what: " . curl_error($ch) . '.',
            'hint'   => 'The server could not make an outgoing HTTPS connection to Tuya. Check TUYA_BASE_URL in the server\'s app/.env (for Europe: https://openapi.tuyaeu.com).',
        ]];
    }
    $data = json_decode((string) $raw, true);
    if (!is_array($data)) {
        return ['data' => null, 'failure' => [
            'detail' => "Tuya ($host) answered $what with HTTP " . curl_getinfo($ch, CURLINFO_HTTP_CODE) . ' and no JSON.',
            'hint'   => 'TUYA_BASE_URL in the server\'s app/.env probably points at the wrong address.',
        ]];
    }
    if (($data['success'] ?? null) === false) {
        $code = $data['code'] ?? '?';
        $msg = (string) ($data['msg'] ?? '');
        $hint = match (true) {
            (string) $code === '1004'                  => 'TUYA_CLIENT_ID or TUYA_SECRET in the server\'s app/.env does not match the Tuya cloud project.',
            (string) $code === '1013'                  => 'The server\'s clock is off; Tuya rejects requests timed more than a few minutes away.',
            (string) $code === '1010' || (string) $code === '1011' => 'Tuya did not accept the access token. Try again; if it repeats, the cloud project needs attention.',
            (string) $code === '1106'                  => 'The Tuya cloud project has no permission for this device: link the app account to the project, or check its API subscriptions.',
            (string) $code === '2001' || stripos($msg, 'offline') !== false => 'The device is offline. Check its power and Wi-Fi in the Tuya app.',
            stripos($msg, 'expire') !== false          => 'Tuya\'s cloud subscription has run out. Extend the IoT Core service at platform.tuya.com (Cloud, Cloud Services).',
            default                                    => 'Look this Tuya error code up, or send it to Claude.',
        };
        return ['data' => $data, 'failure' => [
            'detail'    => "Tuya refused $what: code $code" . ($msg !== '' ? ", \"$msg\"" : '') . '.',
            'hint'      => $hint,
            'tuya_code' => $code,
        ]];
    }
    return ['data' => $data, 'failure' => null];
}

/** Ends the request on a Tuya failure; diag still reports the local layers. */
function vrata_tuya_fail(string $action, string $error, array $failure): never
{
    $failure = ['error' => $error, 'stage' => 'tuya', 'reason' => $error] + $failure;
    if ($action === 'diag') vrata_diag(null, $failure);
    vrata_fail(502, $error, 'tuya', $failure['detail'], $failure['hint'],
        isset($failure['tuya_code']) ? ['tuya_code' => $failure['tuya_code']] : []);
}

// The server's app/.env is never deployed (CI excludes it), so a value set
// locally can be missing on the server, and nothing else would say so.
$needed = ['TUYA_CLIENT_ID' => $client_id, 'TUYA_SECRET' => $secret, 'TUYA_BASE_URL' => $base_url];
$needed += $action === 'unlock' ? ['TUYA_DOOR_ID' => $door_id] : ['TUYA_CAMERA_ID' => $camera_id];
$missing = array_keys(array_filter($needed, fn($v) => $v === ''));
if ($missing !== []) {
    $failure = [
        'detail' => 'Missing from the server\'s app/.env: ' . implode(', ', $missing) . '.',
        'hint'   => 'app/.env is never uploaded by the deploy, so it has to be edited on the server itself, over SFTP.',
    ];
    if ($action === 'diag') vrata_diag(null, ['error' => 'not_configured', 'stage' => 'config', 'reason' => 'not_configured'] + $failure);
    vrata_fail(500, $missing === ['TUYA_CAMERA_ID'] ? 'camera_not_configured' : 'not_configured',
        'config', $failure['detail'], $failure['hint']);
}

// Step 1 — get an access token (shared by all actions).
$timestamp = round(microtime(true) * 1000);
$contentHash = hash('sha256', '');
$stringToSign = "GET\n" . $contentHash . "\n\n" . "/v1.0/token?grant_type=1";
$signStr = $client_id . $timestamp . $stringToSign;
$sign = strtoupper(hash_hmac('sha256', $signStr, $secret));

$ch = curl_init("$base_url/v1.0/token?grant_type=1");
curl_setopt($ch, CURLOPT_HTTPHEADER, [
    "client_id: $client_id",
    "sign: $sign",
    "t: $timestamp",
    "sign_method: HMAC-SHA256",
]);
$call = vrata_tuya_call($ch, 'the access token request');
$token = $call['data']['result']['access_token'] ?? null;

if (!$token) {
    vrata_tuya_fail($action, 'token_failed', $call['failure'] ?? [
        'detail' => 'Tuya answered the token request without an access token.',
        'hint'   => 'Check TUYA_CLIENT_ID and TUYA_SECRET in the server\'s app/.env.',
    ]);
}

/**
 * Allocates a fresh stream URL for the camera. 'hls' is for the live page,
 * which plays it in the visitor's browser; 'rtsp' is for server-side
 * capture, because Tuya serves it as rtsps:// on 443 while HLS sits on 8080,
 * which prod's egress firewall blocks.
 *
 * @return array{url:?string, failure:?array}
 */
function vrata_allocate_stream(string $client_id, string $secret, string $base_url, string $camera_id, string $token, string $type = 'hls'): array
{
    $timestamp = round(microtime(true) * 1000);
    $streamBody = json_encode(['type' => $type]);
    $path = "/v1.0/devices/$camera_id/stream/actions/allocate";
    $contentHash = hash('sha256', $streamBody);
    $stringToSign = "POST\n" . $contentHash . "\n\n" . $path;
    $signStr = $client_id . $token . $timestamp . $stringToSign;
    $sign = strtoupper(hash_hmac('sha256', $signStr, $secret));

    $ch = curl_init($base_url . $path);
    curl_setopt($ch, CURLOPT_POST, true);
    curl_setopt($ch, CURLOPT_POSTFIELDS, $streamBody);
    curl_setopt($ch, CURLOPT_HTTPHEADER, [
        "client_id: $client_id",
        "access_token: $token",
        "sign: $sign",
        "t: $timestamp",
        "sign_method: HMAC-SHA256",
        "Content-Type: application/json",
    ]);
    $call = vrata_tuya_call($ch, "the $type stream request");

    $url = $call['data']['result']['url'] ?? null;
    if (is_string($url) && $url !== '') return ['url' => $url, 'failure' => null];
    return ['url' => null, 'failure' => $call['failure'] ?? [
        'detail' => "Tuya accepted the $type stream request but returned no stream address.",
        'hint'   => 'The camera may be offline or not support this stream type. Check it in the Tuya app.',
    ]];
}

if ($action === 'stream' || $action === 'snapshot' || $action === 'diag') {
    $type = $action === 'stream' ? 'hls' : 'rtsp';
    $stream = vrata_allocate_stream($client_id, $secret, $base_url, $camera_id, $token, $type);
    $url = $stream['url'];
    if ($url === null) {
        vrata_tuya_fail($action, 'stream_failed', $stream['failure']);
    }

    if ($action === 'stream') {
        vrata_respond(200, ['url' => $url]);
    }
    if ($action === 'diag') {
        vrata_diag($url);   // never returns
    }

    vrata_snapshot($url);   // never returns
}

// Default action: unlock.
$timestamp = round(microtime(true) * 1000);
$cmdBody = json_encode(['commands' => [['code' => 'switch_1', 'value' => true]]]);
$contentHash = hash('sha256', $cmdBody);
$stringToSign = "POST\n" . $contentHash . "\n\n" . "/v1.0/iot-03/devices/$door_id/commands";
$signStr = $client_id . $token . $timestamp . $stringToSign;
$sign = strtoupper(hash_hmac('sha256', $signStr, $secret));

$ch = curl_init("$base_url/v1.0/iot-03/devices/$door_id/commands");
curl_setopt($ch, CURLOPT_POST, true);
curl_setopt($ch, CURLOPT_POSTFIELDS, $cmdBody);
curl_setopt($ch, CURLOPT_HTTPHEADER, [
    "client_id: $client_id",
    "access_token: $token",
    "sign: $sign",
    "t: $timestamp",
    "sign_method: HMAC-SHA256",
    "Content-Type: application/json",
]);
$call = vrata_tuya_call($ch, 'the unlock command');

if (($call['data']['success'] ?? false) !== true) {
    vrata_tuya_fail($action, 'unlock_failed', $call['failure'] ?? [
        'detail' => 'Tuya did not confirm the unlock command.',
        'hint'   => 'Check the door controller in the Tuya app.',
    ]);
}
vrata_respond(200, ['ok' => true]);
