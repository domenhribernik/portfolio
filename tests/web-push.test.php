<?php
declare(strict_types=1);

// app/services/web-push-service.php against the published examples and the
// addresses it must refuse. Pure: no server, no network, no database.
//
// Run: /opt/lampp/bin/php tests/web-push.test.php

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('CLI only');
}
require __DIR__ . '/../app/services/web-push-service.php';

$passed = 0;
$failed = 0;
function check(string $name, bool $cond): void
{
    global $passed, $failed;
    $cond ? $passed++ : $failed++;
    echo $cond ? "  ok  $name\n" : "FAIL  $name\n";
}

// RFC 8291, section 5 and appendix A.
const UA_PUBLIC  = 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4';
const AUTH       = 'BTBZMqHH6r4Tts7J_aSIgg';
const AS_PRIVATE = 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw';
const AS_PUBLIC  = 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8';
const SEALED     = 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN';

$sealed = WebPushService::encrypt('When I grow up, I want to be a watermelon', UA_PUBLIC, AUTH,
    WebPushService::decode('DGv6ra1nlYgDCS1FRnbzlw'), WebPushService::decode(AS_PRIVATE));
check('the RFC 8291 example comes out byte for byte', WebPushService::encode($sealed) === SEALED);
check('two messages never share a salt or a key',
    substr(WebPushService::encrypt('a', UA_PUBLIC, AUTH), 0, 86) !== substr(WebPushService::encrypt('a', UA_PUBLIC, AUTH), 0, 86));

foreach (['', 'REPLACE_ME', 'c2hvcnQ', str_repeat('A', 43)] as $bad) {
    $_ENV['VAPID_PRIVATE_KEY'] = $bad;
    check("no notifications with the key '" . substr($bad, 0, 10) . "'", WebPushService::fromEnv() === null);
}
$_ENV['VAPID_PRIVATE_KEY'] = AS_PRIVATE;
$push = WebPushService::fromEnv();
check('the public key follows from the private one', $push?->publicKey() === AS_PUBLIC);

$token = $push->token('https://web.push.apple.com/some/device');
[$head, $claims, $signature] = explode('.', $token);
$claims = json_decode(WebPushService::decode($claims), true);
check('the token names the push service, not the device', $claims['aud'] === 'https://web.push.apple.com');
check('it lasts less than a day and has a contact', $claims['exp'] > time() + 3600 && $claims['exp'] < time() + 86400 && str_starts_with($claims['sub'], 'https://'));
$allGood = true;
$pem = new ReflectionMethod(WebPushService::class, 'publicPem');
for ($i = 0; $i < 300; $i++) { // enough to meet signatures with leading zeros
    [$h, $c, $s] = explode('.', $push->token('https://web.push.apple.com'));
    $raw = WebPushService::decode($s);
    $int = function (string $n): string {
        $n = ltrim($n, "\0");
        if (ord($n[0]) > 127) $n = "\0$n";
        return "\x02" . chr(strlen($n)) . $n;
    };
    $pair = strlen($raw) === 64 ? $int(substr($raw, 0, 32)) . $int(substr($raw, 32)) : '';
    $allGood = $allGood && openssl_verify("$h.$c", "\x30" . chr(strlen($pair)) . $pair, $pem->invoke(null, WebPushService::decode(AS_PUBLIC)), OPENSSL_ALGO_SHA256) === 1;
}
check('300 tokens all verify against the public key', $allGood);

$valid = fn (mixed $endpoint, mixed $key = UA_PUBLIC, mixed $auth = AUTH) => WebPushService::isValid($endpoint, $key, $auth);
foreach (['https://web.push.apple.com/QOY', 'https://fcm.googleapis.com/fcm/send/x', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://wns2-am3p.notify.windows.com/w/?token=x'] as $url) {
    check('accepts ' . parse_url($url, PHP_URL_HOST), $valid($url));
}
foreach ([
    'http://web.push.apple.com/x', 'https://127.0.0.1/x', 'https://localhost/x', 'https://evil.example/x', 'https://web.push.apple.com.evil.example/x',
    'https://evilpush.apple.com/x', 'https://web.push.apple.com:8443/x', 'https://web.push.apple.com@evil.example/x', 'https://a@web.push.apple.com/x',
    "https://web.push.apple.com/x\r\nX: y", 'file:///etc/passwd', '', 'https://web.push.apple.com/' . str_repeat('x', 1100), null, ['https://web.push.apple.com/x'],
] as $url) {
    check('refuses ' . substr((string) json_encode($url, JSON_UNESCAPED_SLASHES), 0, 60), !$valid($url));
}
check('refuses a key that is not on the curve', !$valid('https://web.push.apple.com/x', WebPushService::encode("\x04" . str_repeat("\x01", 64))));
check('refuses a short key and a short secret', !$valid('https://web.push.apple.com/x', 'BCVx') && !$valid('https://web.push.apple.com/x', UA_PUBLIC, 'BTBZ'));

echo "\n$passed passed, $failed failed\n";
exit($failed === 0 ? 0 : 1);
