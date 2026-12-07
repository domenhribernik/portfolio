<?php
declare(strict_types=1);

// Fake Tuya cloud for tests/vrata.test.php. The suite boots a second PHP
// built-in server with TUYA_BASE_URL pointed at this file, so the proxy's
// outbound calls land here instead of the real door. Records every call to
// the TUYA_STUB_LOG file (one JSON line each) and answers canned success
// payloads. Loopback only, so it is inert if it ever reaches a real host.

if (($_SERVER['REMOTE_ADDR'] ?? '') !== '127.0.0.1') {
    http_response_code(403);
    exit;
}

$entry = [
    'path'   => $_SERVER['PATH_INFO'] ?? ($_SERVER['REQUEST_URI'] ?? ''),
    'method' => $_SERVER['REQUEST_METHOD'],
    'body'   => file_get_contents('php://input'),
];
$log = getenv('TUYA_STUB_LOG');
if (is_string($log) && $log !== '') {
    file_put_contents($log, json_encode($entry) . "\n", FILE_APPEND | LOCK_EX);
}

$path = (string) $entry['path'];
$self = 'http://' . ($_SERVER['HTTP_HOST'] ?? '127.0.0.1') . ($_SERVER['SCRIPT_NAME'] ?? '');

// The suite writes a scenario word to this file to make the next stream
// allocation misbehave; no file means the normal path.
$scenarioFile = getenv('TUYA_STUB_SCENARIO');
$scenario = is_string($scenarioFile) && is_file($scenarioFile) ? trim((string) file_get_contents($scenarioFile)) : '';

// This file doubles as the stream edge. Real Tuya answers an 'rtsp'
// allocation with rtsps://...:443, which a PHP stub cannot serve, so the stub
// hands back an http URL to a short MPEG-TS clip instead: ffmpeg still pulls
// the frame over the network, which is the part the proxy owns.
if (str_contains($path, '/media/cam.ts')) {
    header('Content-Type: video/mp2t');
    readfile(__DIR__ . '/vrata-seg.ts');
    exit;
}
if (str_contains($path, '/media/')) {
    http_response_code(404);
    exit;
}

header('Content-Type: application/json; charset=utf-8');
if (str_contains($path, '/token') && $scenario === 'token_denied') {
    // Tuya's real answer to a wrong TUYA_SECRET.
    echo json_encode(['success' => false, 'code' => 1004, 'msg' => 'sign invalid']);
} elseif (str_contains($path, '/token')) {
    echo json_encode(['success' => true, 'result' => ['access_token' => 'stub-token']]);
} elseif (str_contains($path, '/stream/') && $scenario === 'offline') {
    echo json_encode(['success' => false, 'code' => 2001, 'msg' => 'device is offline']);
} elseif (str_contains($path, '/stream/')) {
    $type = json_decode((string) $entry['body'], true)['type'] ?? '';
    $url = match (true) {
        $type !== 'rtsp'       => $self . '/hls/cam.m3u8',
        // A dead stream whose URL carries a fake signature: the proxy's error
        // output must not echo it back to the client.
        $scenario === 'broken' => $self . '/media/missing.ts?sign=stub-secret-signature',
        // A URL that is not a stream at all: ffmpeg must never be pointed at it.
        $scenario === 'file'   => 'file:///etc/passwd',
        default                => $self . '/media/cam.ts',
    };
    echo json_encode(['success' => true, 'result' => ['url' => $url]]);
} else {
    echo json_encode(['success' => true]);
}
