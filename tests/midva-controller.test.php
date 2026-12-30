<?php
declare(strict_types=1);

// Integration tests for app/controllers/midva-controller.php (views/midva).
//
// Four contracts:
//
//   NOBODY PEEKS. Until both people press Done, the raw bytes of a person's
//   response never say that their own character exists, let alone what it is.
//
//   A COUPLE IS ONLY ITS TWO PEOPLE. Everyone else is 403, site admins included.
//
//   YOU DRAW YOUR PARTNER, THEN ONLY YOURSELF. The server decides whose
//   character a save lands on, and refuses one that was meant for the other.
//
//   THE SENDER NEVER LEARNS IT WAS OPENED. Their response is byte-identical
//   before and after, and their data export does not say either.
//
// Runs ONLY against the local scratch DB (127.0.0.1/portfolio): the DB_* env
// overrides below make database.php skip loading app/.env (which points at the
// remote production database). Never run these against prod.
//
// Requires the seeded test users in the local DB:
//   admin@test.local  session token = 64 x 'a'
//   guest@test.local  session token = 64 x 'b'
// The outsider is created here and removed again, along with everything else.
//
// Run: /opt/lampp/bin/php tests/midva-controller.test.php

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('CLI only');
}

const DB_DSN   = 'mysql:host=127.0.0.1;port=3306;dbname=portfolio;charset=utf8mb4';
const DB_USER  = 'portfolio_dev';
const DB_PASS  = 'R2miswz1pNKOxdl4';
const DOC_ROOT = __DIR__ . '/..';
const HOST     = '127.0.0.1';
const PORT     = 8974;
const STUB     = '127.0.0.1:8975'; // stands in for Apple, nothing leaves this machine
const API      = 'http://' . HOST . ':' . PORT . '/app/controllers/midva-controller.php';

$A = str_repeat('a', 64);
$B = str_repeat('b', 64);
$OUTSIDER = str_repeat('d', 64);

$passed = 0;
$failed = 0;

function check(string $name, bool $cond, string $detail = ''): void
{
    global $passed, $failed;
    $cond ? $passed++ : $failed++;
    echo $cond ? "  ok  $name\n" : "FAIL  $name" . ($detail !== '' ? "  ($detail)" : '') . "\n";
}

/** @return array{status:int, body:mixed, raw:string, headers:string} */
function request(string $method, ?string $sid = null, mixed $body = null, array $extra = [], string $query = ''): array
{
    $headers = $extra;
    if ($sid !== null) $headers[] = 'Cookie: portfolio_sid=' . $sid;
    $opts = ['method' => $method, 'ignore_errors' => true, 'timeout' => 15];
    if ($body !== null) {
        $headers[] = 'Content-Type: application/json';
        $opts['content'] = is_string($body) ? $body : json_encode($body);
    }
    $opts['header'] = implode("\r\n", $headers);
    $raw = (string) @file_get_contents(API . $query, false, stream_context_create(['http' => $opts]));
    $head = implode("\n", $http_response_header ?? []);
    preg_match('#^HTTP/\S+\s+(\d{3})#', $head, $m);
    return ['status' => (int) ($m[1] ?? 0), 'body' => json_decode($raw, true), 'raw' => $raw, 'headers' => $head];
}

$pdo = new PDO(DB_DSN, DB_USER, DB_PASS, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
$adminId = (int) $pdo->query("SELECT id FROM users WHERE email = 'admin@test.local'")->fetchColumn();
$guestId = (int) $pdo->query("SELECT id FROM users WHERE email = 'guest@test.local'")->fetchColumn();
if ($adminId === 0 || $guestId === 0) {
    fwrite(STDERR, "Missing admin/guest fixture users in local DB\n");
    exit(1);
}
$sql = preg_replace('/^\s*--.*$/m', '', (string) file_get_contents(DOC_ROOT . '/app/models/midva-model.sql'));
foreach (array_filter(array_map('trim', explode(';', $sql))) as $stmt) $pdo->exec($stmt);

// A scratch DB may hold a couple someone is trying the page out with. Refuse
// rather than take the fixture users away from it.
if ($pdo->query("SELECT 1 FROM midva_members WHERE user_id IN ($adminId, $guestId)")->fetchColumn()) {
    fwrite(STDERR, "The fixture users are already in a couple on this database. Use a separate one.\n");
    exit(1);
}

$pdo->exec("INSERT INTO users (email, display_name, is_admin) VALUES ('midva-outsider@test.local', 'Out Sider', 1)");
$outsiderId = (int) $pdo->lastInsertId();
$pdo->exec("INSERT INTO users (email, display_name, is_admin) VALUES ('midva-outsider2@test.local', 'Other Pair', 0)");
$otherId = (int) $pdo->lastInsertId();
$pdo->prepare('INSERT INTO sessions (user_id, token_hash, expires_at) VALUES (?, ?, NOW() + INTERVAL 1 DAY)')
    ->execute([$outsiderId, hash('sha256', $OUTSIDER)]);
$names = $pdo->query("SELECT id, display_name FROM users WHERE id IN ($adminId, $guestId)")->fetchAll(PDO::FETCH_KEY_PAIR);
$rename = $pdo->prepare('UPDATE users SET display_name = ? WHERE id = ?');
$rename->execute(['Ada Prva', $adminId]);
$rename->execute([null, $guestId]);
$pdo->exec('INSERT INTO midva_couples () VALUES ()');
$coupleId = (int) $pdo->lastInsertId();
$pdo->exec("INSERT INTO midva_members (couple_id, user_id, slot) VALUES ($coupleId, $adminId, 'a')");

$stubLog = tempnam(sys_get_temp_dir(), 'midva-push-');
$phone = openssl_pkey_new(['private_key_type' => OPENSSL_KEYTYPE_EC, 'curve_name' => 'prime256v1']);
$env = array_merge(getenv(), [
    'VAPID_PRIVATE_KEY' => rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '='),
    'WEB_PUSH_ALLOW' => STUB, 'MIDVA_URL' => 'https://midva.test/views/midva/',
    'STUB_DSN' => DB_DSN, 'STUB_USER' => DB_USER, 'STUB_PASS' => DB_PASS, 'STUB_LOG' => $stubLog,
    'DB_HOST' => '127.0.0.1', 'DB_PORT' => '3306', 'DB_NAME' => 'portfolio', 'DB_CHARSET' => 'utf8mb4',
    'DB_USER_W' => DB_USER, 'DB_PASS_W' => DB_PASS, 'DB_USER_R' => DB_USER, 'DB_PASS_R' => DB_PASS,
]);
$server = proc_open(
    [PHP_BINARY, '-d', 'variables_order=EGPCS', '-S', HOST . ':' . PORT, '-t', DOC_ROOT],
    [1 => ['file', '/dev/null', 'w'], 2 => ['file', '/dev/null', 'w']],
    $pipes, null, $env
);
$stub = proc_open(
    [PHP_BINARY, '-d', 'variables_order=EGPCS', '-S', STUB, __DIR__ . '/fixtures/push-stub.php'],
    [1 => ['file', '/dev/null', 'w'], 2 => ['file', '/dev/null', 'w']],
    $stubPipes, null, $env
);
$otherCouple = null;
register_shutdown_function(function () use ($pdo, $server, $stub, $stubLog, $coupleId, &$otherCouple, $outsiderId, $otherId, $names, $rename) {
    proc_terminate($server);
    proc_terminate($stub);
    @unlink($stubLog);
    $pdo->exec("DELETE FROM midva_push_subscriptions WHERE push_endpoint LIKE 'http://" . STUB . "/%'");
    $pdo->exec("DELETE FROM midva_couples WHERE id IN ($coupleId, " . (int) $otherCouple . ')');
    $pdo->exec("DELETE FROM users WHERE id IN ($outsiderId, $otherId)");
    foreach ($names as $id => $name) $rename->execute([$name, $id]);
});
for ($i = 0; $i < 50 && !(@fsockopen(HOST, PORT) && @fsockopen('127.0.0.1', 8975)); $i++) usleep(100000);

$ada = [
    'skin' => 'tone-2', 'face' => 'round', 'hair' => 'long-side', 'hairColor' => 'auburn',
    'eyes' => 'round', 'eyeColor' => 'green', 'brows' => 'soft', 'nose' => 'small',
    'mouth' => 'wide', 'topColor' => 'tomato', 'beard' => null, 'glasses' => null, 'extras' => ['freckles'],
];
$ben = array_merge($ada, ['hair' => 'short-curly', 'glasses' => 'round', 'extras' => []]);
$row = fn (int $id) => $pdo->query("SELECT * FROM midva_characters WHERE user_id = $id")->fetch(PDO::FETCH_ASSOC);

echo "Who gets in\n";
check('signed out is 401', request('GET')['status'] === 401);
check('a site admin outside the couple is 403', request('GET', $OUTSIDER)['status'] === 403);
check('and cannot write either', request('PUT', $OUTSIDER, ['for' => 'partner', 'recipe' => $ada])['status'] === 403);
$r = request('GET', $A);
check('a couple of one loads, with no partner', $r['status'] === 200 && $r['body']['partner'] === null, $r['raw']);
check('and there is nobody to draw yet', request('PUT', $A, ['for' => 'partner', 'recipe' => $ben])['status'] === 409);
$pdo->exec("INSERT INTO midva_members (couple_id, user_id, slot) VALUES ($coupleId, $guestId, 'b')");
$third = false;
try {
    $pdo->exec("INSERT INTO midva_members (couple_id, user_id, slot) VALUES ($coupleId, $outsiderId, 'b')");
} catch (PDOException) {
    $third = true;
}
check('the database refuses a third person', $third);
$r = request('GET', $B);
check('no wildcard CORS, never cached', stripos($r['headers'], 'Access-Control-Allow-Origin') === false && stripos($r['headers'], 'no-store') !== false);
check('only a first name is shared', $r['body']['partner']['name'] === 'Ada' && !str_contains($r['raw'], 'Prva') && !str_contains($r['raw'], '@'), $r['raw']);
check('a missing name is null', $r['body']['me']['name'] === null);
check('a cross-origin write is refused', request('PUT', $A, ['for' => 'partner', 'recipe' => $ben], ['Origin: https://evil.example'])['status'] === 403);

echo "Drawing your partner\n";
$before = request('GET', $B)['raw'];
$r = request('PUT', $A, ['for' => 'partner', 'recipe' => $ben]);
check('A saves a draft of B', $r['status'] === 200 && $r['body']['partner']['character'] === $ben, $r['raw']);
check('it is stored as B, not A', $row($guestId) !== false && $row($adminId) === false);
check('a draft is not ready', $r['body']['partner']['ready'] === false);
check('B sees exactly what they saw before', request('GET', $B)['raw'] === $before);
check('A cannot draw themselves yet', request('PUT', $A, ['for' => 'me', 'recipe' => $ada])['status'] === 409);
$r = request('PUT', $A, ['for' => 'partner', 'recipe' => $ben, 'done' => true]);
check('Done makes it ready, not revealed', $r['body']['partner']['ready'] === true && $r['body']['revealed'] === false);
check('B still sees exactly what they saw before', request('GET', $B)['raw'] === $before);
$r = request('PUT', $A, ['for' => 'partner', 'recipe' => array_merge($ben, ['beard' => 'full'])]);
check('a change after Done keeps it done', $r['body']['partner']['ready'] === true && $r['body']['partner']['character']['beard'] === 'full');

echo "What a recipe may hold\n";
$put = fn (mixed $recipe) => request('PUT', $A, ['for' => 'partner', 'recipe' => $recipe])['status'];
check('an unknown part is 422', $put(array_merge($ben, ['hair' => '<svg onload=alert(1)>'])) === 422);
check('an unknown extra is 422', $put(array_merge($ben, ['extras' => ['freckles', 'horns']])) === 422);
check('a missing required part is 422', $put(array_diff_key($ben, ['eyes' => 1])) === 422);
check('a part of the wrong type is 422', $put(array_merge($ben, ['extras' => 'freckles', 'skin' => ['tone-1']])) === 422);
check('no recipe at all is 422', $put(null) === 422);
$put(array_merge($ben, ['note' => 'hello', 'extras' => ['mole', 'mole']]));
$stored = json_decode($row($guestId)['recipe'], true);
check('unknown fields are dropped, repeats collapse', !isset($stored['note']) && $stored['extras'] === ['mole']);
check('broken JSON is 400', request('PUT', $A, '{nope')['status'] === 400);
check('an oversized body is 413', request('PUT', $A, str_repeat('x', 5000))['status'] === 413);
check('other methods are 405', request('DELETE', $A)['status'] === 405);

echo "The reveal\n";
$r = request('PUT', $B, ['for' => 'partner', 'recipe' => $ada, 'done' => true]);
check('the second Done reveals both', $r['body']['revealed'] === true && $r['body']['me']['character']['extras'] === ['mole'] && $r['body']['partner']['character'] === $ada, $r['raw']);
$r = request('GET', $A);
check('A sees both too', $r['body']['revealed'] === true && $r['body']['me']['character'] === $ada);
check('a late save for the partner is refused', request('PUT', $A, ['for' => 'partner', 'recipe' => $ada])['status'] === 409);
check('and changed nothing', json_decode($row($guestId)['recipe'], true)['extras'] === ['mole']);
$r = request('PUT', $A, ['for' => 'me', 'recipe' => array_merge($ada, ['hair' => 'bun'])]);
check('now A changes only A', $r['status'] === 200 && $r['body']['me']['character']['hair'] === 'bun' && json_decode($row($guestId)['recipe'], true)['hair'] === 'short-curly');
check('B sees the change', request('GET', $B)['body']['partner']['character']['hair'] === 'bun');

echo "Sending\n";
$key = fn (string $c) => str_repeat($c, 32);
$rows = fn () => $pdo->query("SELECT * FROM midva_moments WHERE couple_id = $coupleId ORDER BY id")->fetchAll(PDO::FETCH_ASSOC);
check('nothing has been sent yet', $r['body']['received'] === null && $r['body']['sent'] === null && $rows() === []);
check('the page is told which moments there are', array_column(request('GET', $A)['body']['moments'], 'id') === ['flowers']);
check('signed out cannot send', request('POST', null, ['type' => 'flowers', 'key' => $key('1')])['status'] === 401);
check('an outsider cannot send', request('POST', $OUTSIDER, ['type' => 'flowers', 'key' => $key('1')])['status'] === 403);
check('an unknown moment is 422', request('POST', $A, ['type' => 'horns', 'key' => $key('1')])['status'] === 422);
check('a moment of the wrong type is 422', request('POST', $A, ['type' => ['flowers'], 'key' => $key('1')])['status'] === 422);
check('a missing or odd key is 422', request('POST', $A, ['type' => 'flowers'])['status'] === 422
    && request('POST', $A, ['type' => 'flowers', 'key' => $key('1') . "\n"])['status'] === 422);
check('a cross-origin send is refused', request('POST', $A, ['type' => 'flowers', 'key' => $key('1')], ['Origin: https://evil.example'])['status'] === 403);
check('none of those left anything behind', $rows() === []);

$r = request('POST', $A, ['type' => 'flowers', 'key' => $key('1')]);
$saved = $rows();
check('R1: it is saved by the time A is told', $r['status'] === 200 && count($saved) === 1 && (int) $saved[0]['sender_id'] === $adminId, $r['raw']);
check('A sees that it was sent, and nothing more', array_keys($r['body']['sent']) === ['type', 'sentAt'] && $r['body']['received'] === null, $r['raw']);
check('the time is UTC and now', abs(strtotime($r['body']['sent']['sentAt']) - time()) < 5 && str_ends_with($r['body']['sent']['sentAt'], 'Z'), $r['raw']);
check('it lasts 24 hours', strtotime($saved[0]['expires_at']) - strtotime($saved[0]['sent_at']) === 86400);
check('R4: the same press again changes nothing', request('POST', $A, ['type' => 'flowers', 'key' => $key('1')])['raw'] === $r['raw'] && count($rows()) === 1);

// Four presses on the wire before the first is answered. This server takes them in
// turn; the unique key is what holds when a real one takes them side by side.
$burst = [];
$body = json_encode(['type' => 'flowers', 'key' => $key('2')]);
for ($i = 0; $i < 4; $i++) {
    $burst[$i] = stream_socket_client('tcp://' . HOST . ':' . PORT, $n, $m, 5);
    fwrite($burst[$i], "POST /app/controllers/midva-controller.php HTTP/1.0\r\nHost: " . HOST . ':' . PORT
        . "\r\nCookie: portfolio_sid=$A\r\nContent-Type: application/json\r\nContent-Length: " . strlen($body) . "\r\n\r\n$body");
}
$answers = array_map(fn ($s) => (string) stream_get_contents($s), $burst);
check('R4: four at once are one moment', count($rows()) === 2 && count(array_filter($answers, fn ($a) => str_contains($a, ' 200 '))) === 4, count($rows()) . ' rows');

echo "Opening\n";
$r = request('GET', $B);
$got = $r['body']['received'];
check('R3: B gets the newest one, unopened', $got['id'] === (int) $rows()[1]['id'] && $got['type'] === 'flowers' && $got['opened'] === false, $r['raw']);
$before = request('GET', $A)['raw'];
$patch = fn (?string $sid, mixed $id) => request('PATCH', $sid, ['opened' => $id])['status'];
check('signed out cannot open it', $patch(null, $got['id']) === 401);
check('an outsider cannot open it', $patch($OUTSIDER, $got['id']) === 403);
check('the sender cannot open it', $patch($A, $got['id']) === 404);
check('nor can B open what is not there', $patch($B, 99999999) === 404 && $patch($B, (string) $got['id']) === 404 && $patch($B, null) === 404);
check('still unopened after all that', request('GET', $B)['body']['received']['opened'] === false);
$r = request('PATCH', $B, ['opened' => $got['id']]);
check('B opens it', $r['status'] === 200 && $r['body']['received']['opened'] === true, $r['raw']);
check('R5: A sees exactly what they saw before', request('GET', $A)['raw'] === $before);
$first = $rows()[1]['opened_at'];
$pdo->exec("UPDATE midva_moments SET opened_at = opened_at - INTERVAL 1 HOUR WHERE id = {$got['id']}");
$patch($B, $got['id']);
check('watching it again does not move the time', strtotime($first) - strtotime($rows()[1]['opened_at']) === 3600);

$export = (string) file_get_contents('http://' . HOST . ':' . PORT . '/app/controllers/auth-controller.php?action=export', false,
    stream_context_create(['http' => ['header' => "Cookie: portfolio_sid=$A", 'ignore_errors' => true]]));
check('R5: A finds their moments in their export, but not that it was opened',
    count(json_decode($export, true)['data']['midva_moments'] ?? []) === 2 && !str_contains($export, 'opened_at'));

echo "One replaces another\n";
request('POST', $A, ['type' => 'flowers', 'key' => $key('3')]);
$now = request('GET', $B)['body']['received'];
check('R3: a newer one takes its place, unopened', $now['id'] > $got['id'] && $now['opened'] === false);
check('R3: the older ones are kept', count($rows()) === 3);
$r = request('POST', $B, ['type' => 'flowers', 'key' => $key('1')]);
check('both can send, and a key is only the sender\'s own', $r['body']['sent'] !== null && $r['body']['received']['id'] === $now['id'] && count($rows()) === 4, $r['raw']);
$pdo->exec("UPDATE midva_moments SET expires_at = UTC_TIMESTAMP() WHERE id = {$now['id']}");
check('when it ends it is gone, and the older one does not come back', request('GET', $B)['body']['received'] === null);
check('for the sender too', request('GET', $A)['body']['sent'] === null);
check('one that has ended can still be opened', $patch($B, $now['id']) === 200);

echo "R18: another couple\n";
$pdo->exec('INSERT INTO midva_couples () VALUES ()');
$otherCouple = (int) $pdo->lastInsertId();
$pdo->exec("INSERT INTO midva_members (couple_id, user_id, slot) VALUES ($otherCouple, $outsiderId, 'a'), ($otherCouple, $otherId, 'b')");
$pdo->exec("INSERT INTO midva_characters (couple_id, user_id, recipe) VALUES ($otherCouple, $outsiderId, '{}'), ($otherCouple, $otherId, '{}')");
check('nobody sends before the reveal', request('POST', $OUTSIDER, ['type' => 'flowers', 'key' => $key('4')])['status'] === 409);
$pdo->exec("UPDATE midva_characters SET ready_at = UTC_TIMESTAMP() WHERE couple_id = $otherCouple");
request('POST', $A, ['type' => 'flowers', 'key' => $key('5')]);
$newest = (int) $rows()[4]['id'];
$r = request('GET', $OUTSIDER);
check('they see none of it', $r['status'] === 200 && $r['body']['received'] === null && $r['body']['sent'] === null, $r['raw']);
check('and cannot open it by guessing its number', $patch($OUTSIDER, $newest) === 404 && $rows()[4]['opened_at'] === null);
request('POST', $OUTSIDER, ['type' => 'flowers', 'key' => $key('5')]);
check('what they send stays with them', request('GET', $A)['body']['received']['id'] === (int) $rows()[3]['id'] && count($rows()) === 5);

echo "Notifications\n";
$b64 = fn (string $s) => rtrim(strtr(base64_encode($s), '+/', '-_'), '=');
$ec = openssl_pkey_get_details($phone)['ec'];
$phonePublic = "\x04" . str_pad($ec['x'], 32, "\0", STR_PAD_LEFT) . str_pad($ec['y'], 32, "\0", STR_PAD_LEFT);
$phoneAuth = random_bytes(16);
$device = fn (string $path) => ['endpoint' => 'http://' . STUB . $path, 'expirationTime' => null, 'keys' => ['p256dh' => $b64($phonePublic), 'auth' => $b64($phoneAuth)]];
$subscribe = fn (?string $sid, mixed $body, array $extra = []) => request('POST', $sid, $body, $extra, '?resource=push');
$subs = fn () => $pdo->query("SELECT * FROM midva_push_subscriptions WHERE push_endpoint LIKE 'http://" . STUB . "/%' ORDER BY id")->fetchAll(PDO::FETCH_ASSOC);
$pushes = function () use ($stubLog) {
    $all = array_map(fn ($l) => json_decode($l, true), array_filter(explode("\n", (string) file_get_contents($stubLog))));
    file_put_contents($stubLog, '');
    return array_values($all);
};
$n = 0;
$sendFlowers = function (string $sid) use (&$n) {
    return request('POST', $sid, ['type' => 'flowers', 'key' => str_pad(dechex(++$n), 32, 'c', STR_PAD_LEFT)]);
};
/** What a phone does with it: RFC 8291 from the other side. */
$open = function (string $body) use ($phone, $phonePublic, $phoneAuth): ?array {
    $salt = substr($body, 0, 16);
    $theirs = substr($body, 21, 65);
    $pem = "-----BEGIN PUBLIC KEY-----\n" . chunk_split(base64_encode(hex2bin('3059301306072a8648ce3d020106082a8648ce3d030107034200') . $theirs)) . "-----END PUBLIC KEY-----\n";
    $ikm = hash_hkdf('sha256', openssl_pkey_derive($pem, $phone, 32), 32, "WebPush: info\0" . $phonePublic . $theirs, $phoneAuth);
    $plain = openssl_decrypt(substr($body, 86, -16), 'aes-128-gcm', hash_hkdf('sha256', $ikm, 16, "Content-Encoding: aes128gcm\0", $salt),
        OPENSSL_RAW_DATA, hash_hkdf('sha256', $ikm, 12, "Content-Encoding: nonce\0", $salt), substr($body, -16));
    return $plain === false ? null : json_decode(rtrim($plain, "\x02"), true);
};

check('signed out cannot subscribe', $subscribe(null, $device('/201/x'))['status'] === 401);
check('a cross-origin subscribe is refused', $subscribe($B, $device('/201/x'), ['Origin: https://evil.example'])['status'] === 403);
check('an address that is no push service is 422', $subscribe($B, ['endpoint' => 'http://127.0.0.1:3306/x'] + $device('/201/x'))['status'] === 422);
check('a body with no keys is 422', $subscribe($B, ['endpoint' => 'http://' . STUB . '/201/x'])['status'] === 422 && $subscribe($B, ['endpoint' => 'http://' . STUB . '/201/x', 'keys' => 'x'])['status'] === 422);
check('none of those were kept', $subs() === []);
check('R11: sending works with nobody subscribed', $sendFlowers($A)['status'] === 200 && $pushes() === []);

$r = $subscribe($B, $device('/201/phone'));
check('B turns them on, and nothing is echoed back', $r['status'] === 200 && $r['body'] === ['ok' => true], $r['raw']);
$subscribe($B, $device('/201/phone'));
check('saying so again on the next visit keeps one row', count($subs()) === 1);
$r = $sendFlowers($A);
$got = $pushes();
$id = (int) $pdo->query('SELECT MAX(id) FROM midva_moments')->fetchColumn();
$total = (int) $pdo->query('SELECT COUNT(*) FROM midva_moments')->fetchColumn();
check('A sends, and one push goes out', $r['status'] === 200 && count($got) === 1 && $got[0]['method'] === 'POST', (string) count($got));
check('R1: it was already saved when the push arrived', ($got[0]['saved'] ?? 0) === $total);
$message = $open(base64_decode($got[0]['body']));
check('B\'s phone can read it: who, and which moment', $message === ['web_push' => 8030, 'notification' => [
    'title' => 'Ada brought you something', 'navigate' => "https://midva.test/views/midva/?moment=$id", 'tag' => 'midva-moment',
]], (string) json_encode($message));
check('and nobody on the way can', !str_contains(base64_decode($got[0]['body']), 'Ada') && !str_contains(json_encode($got[0]['headers']), 'Ada'));
$h = $got[0]['headers'];
check('the headers are what Apple asks for', $h['ttl'] === '86400' && $h['urgency'] === 'high' && $h['content-encoding'] === 'aes128gcm'
    && preg_match('/^[A-Za-z0-9_-]{1,32}$/D', $h['topic']) && preg_match('/^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=[\w-]{87}$/D', $h['authorization']), json_encode($h));
$key1 = ['type' => 'flowers', 'key' => str_pad(dechex($n), 32, 'c', STR_PAD_LEFT)];
check('R4: pressing again does not notify again', request('POST', $A, $key1)['status'] === 200 && $pushes() === []);
$sendFlowers($A);
check('the token is reused, not made anew each time', $pushes()[0]['headers']['authorization'] === $h['authorization']);
$pdo->exec("UPDATE midva_push_subscriptions SET vapid_jwt_at = vapid_jwt_at - INTERVAL 13 HOUR WHERE push_endpoint LIKE 'http://" . STUB . "/%'");
$sendFlowers($A);
check('until it is old', $pushes()[0]['headers']['authorization'] !== $h['authorization']);
$r = $sendFlowers($B);
check('the sender is not notified of their own, and no name still reads well', $r['status'] === 200 && $pushes() === []);
$subscribe($A, $device('/201/tablet'));
$sendFlowers($B);
$got = $pushes();
check('A gets only what is A\'s, from "your partner"', count($got) === 1 && $got[0]['path'] === '/201/tablet' && $open(base64_decode($got[0]['body']))['notification']['title'] === 'Your partner brought you something');
$subscribe($B, $device('/201/tablet'));
check('a device belongs to whoever signed in on it last', count($subs()) === 2 && (int) $subs()[1]['user_id'] === $guestId);

echo "When a push service says no\n";
$subscribe($B, $device('/410/old'));
$subscribe($B, $device('/404/older'));
$subscribe($B, $device('/500/broken'));
$r = $sendFlowers($A);
$paths = array_column($subs(), 'push_endpoint');
check('R1: a push that fails does not lose the moment', $r['status'] === 200 && $r['body']['sent'] !== null && str_ends_with($r['raw'], '}'), $r['raw']);
check('all five were tried', count($pushes()) === 5);
check('R10: 404 and 410 are forgotten', !preg_grep('#/4\d\d/#', $paths));
check('a passing failure is not', count(preg_grep('#/500/#', $paths)) === 1);
$pdo->exec("UPDATE midva_push_subscriptions SET push_endpoint = 'http://127.0.0.1:9/dead' WHERE push_endpoint LIKE '%/500/broken'");
check('an address it would refuse today is never called', $sendFlowers($A)['status'] === 200 && count($pushes()) === 2);
$pdo->exec("DELETE FROM midva_push_subscriptions WHERE push_endpoint = 'http://127.0.0.1:9/dead'");
$export = (string) file_get_contents('http://' . HOST . ':' . PORT . '/app/controllers/auth-controller.php?action=export', false,
    stream_context_create(['http' => ['header' => "Cookie: portfolio_sid=$B", 'ignore_errors' => true]]));
check('the export lists the devices but holds nothing that could reach them', count(json_decode($export, true)['data']['midva_push_subscriptions'] ?? []) === 2
    && !str_contains($export, STUB) && !str_contains($export, $b64($phoneAuth)) && !str_contains($export, 'vapid') && !str_contains($export, $b64($phonePublic)));

echo "R9: opening the exact moment\n";
$ask = fn (string $sid, string $id) => request('GET', $sid, null, [], "?moment=$id")['body'];
$old = (int) $rows()[0]['id'];
$r = $ask($B, (string) $old);
check('an old one is still there for B', $r['asked'] === ['id' => $old, 'type' => 'flowers', 'opened' => false] && $r['received']['id'] !== $old, json_encode($r['asked']));
check('not for its sender, nor another couple', $ask($A, (string) $old)['asked'] === null && $ask($OUTSIDER, (string) $old)['asked'] === null);
check('a made up one is nothing', $ask($B, '99999999')['asked'] === null && $ask($B, 'x')['asked'] === null);
check('without the question there is no answer', !array_key_exists('asked', request('GET', $B)['body']));

echo "\n$passed passed, $failed failed\n";
exit($failed === 0 ? 0 : 1);
