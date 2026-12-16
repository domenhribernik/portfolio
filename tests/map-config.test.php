<?php
declare(strict_types=1);

// Unit tests for app/proxys/map-config.php, which prints the CARTO basemap key
// from .env as `window.CARTO_KEY = "...";` for components/map-tiles.js.
//
// Runs the endpoint through the PHP CLI with CARTO_ENV_DIR pointed at a temp
// folder holding a fixture .env, so the real key in app/.env is never read.
// Failure output names the shape of what came back, never its value, so a
// regression that does reach the real .env still cannot print the key.
// No server, no network, no DB.
//
// Run: /opt/lampp/bin/php tests/map-config.test.php

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('CLI only');
}

const ENDPOINT = __DIR__ . '/../app/proxys/map-config.php';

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
        echo "  FAIL  $name" . ($detail !== '' ? "\n        $detail" : '') . "\n";
    }
}

$dir = sys_get_temp_dir() . '/map-config-test-' . getmypid();
@mkdir($dir);
register_shutdown_function(function () use ($dir) {
    @unlink("$dir/.env");
    @rmdir($dir);
});

// Runs the endpoint against a fixture .env (null = no .env file at all).
function run(?string $envLine): string
{
    global $dir;
    @unlink("$dir/.env");
    if ($envLine !== null) file_put_contents("$dir/.env", $envLine . "\n");

    $env = getenv();
    unset($env['CARTO_KEY']);
    $env['CARTO_ENV_DIR'] = $dir;
    $cmd = [PHP_BINARY, '-d', 'log_errors=0', '-d', 'display_errors=0', ENDPOINT];
    $proc = proc_open($cmd, [1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes, null, $env);
    $out = stream_get_contents($pipes[1]);
    fclose($pipes[1]);
    fclose($pipes[2]);
    proc_close($proc);
    return $out;
}

function shape(string $out): string
{
    return 'got ' . strlen($out) . ' bytes' . (preg_match('/^window\.CARTO_KEY = "([^"]*)";$/', trim($out), $m)
        ? ', a key of length ' . strlen($m[1]) : ', not the expected line');
}

const EMPTY_LINE = "window.CARTO_KEY = \"\";\n";

echo "map-config\n";

$out = run('CARTO_KEY=abcDEF123_-xyz');
check('a valid key from .env is printed as a JS string on window.CARTO_KEY', $out === "window.CARTO_KEY = \"abcDEF123_-xyz\";\n", shape($out));

$out = run('CARTO_KEY="quoted1234"');
check('a quoted .env value is unquoted', $out === "window.CARTO_KEY = \"quoted1234\";\n", shape($out));

$out = run('CARTO_KEY=');
check('an empty key prints an empty string, never undefined', $out === EMPTY_LINE, shape($out));

$out = run('OTHER_SETTING=1');
check('a .env without CARTO_KEY prints an empty string', $out === EMPTY_LINE, shape($out));

$out = run(null);
check('no .env at all prints an empty string', $out === EMPTY_LINE, shape($out));

$out = run('CARTO_KEY="</script><script>alert(1)</script>"');
check('a key that could break out of the script is refused', $out === EMPTY_LINE, shape($out));

$out = run('CARTO_KEY="has spaces in it"');
check('a key with characters a key never has is refused', $out === EMPTY_LINE, shape($out));

echo "\n$passed passed, $failed failed\n";
exit($failed === 0 ? 0 : 1);
