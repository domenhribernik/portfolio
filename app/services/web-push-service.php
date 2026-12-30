<?php
declare(strict_types=1);

/**
 * Web Push without a library: VAPID (RFC 8292) plus message encryption (RFC 8291).
 *
 * One secret in .env, VAPID_PRIVATE_KEY: 32 random bytes, base64url. The public
 * key is worked out from it. Changing it breaks every existing subscription,
 * though each page makes a new one the next time it is opened.
 *
 * Does NOT touch the database, that is the controller's responsibility. Never
 * log what passes through here: a subscription is enough to reach someone's phone.
 *
 * Usage:
 *   $push = WebPushService::fromEnv();      // null when no key is configured
 *   $status = $push->send($subscription, $json, $ttlSeconds, 'topic', $jwt);
 */
class WebPushService
{
    /** Push services must be able to reach whoever runs this. An https address is allowed. */
    private const CONTACT = 'https://domenhribernik.com';
    private const TOKEN_LIFETIME = 20 * 3600; // Apple refuses more than a day
    /** The address to post to comes from a browser, so only real push services are ever called. */
    private const HOSTS = '/(^|\.)(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/D';

    private function __construct(private string $secret, private string $public) {}

    public static function fromEnv(): ?self
    {
        $secret = self::decode((string) ($_ENV['VAPID_PRIVATE_KEY'] ?? ''));
        if ($secret === null || strlen($secret) !== 32) {
            return null;
        }
        $public = self::publicPoint($secret);
        return $public === null ? null : new self($secret, $public);
    }

    /** What the page hands to pushManager.subscribe(). */
    public function publicKey(): string
    {
        return self::encode($this->public);
    }

    /** Whether something a browser sent us is a subscription we can use. */
    public static function isValid(mixed $endpoint, mixed $p256dh, mixed $auth): bool
    {
        if (!is_string($endpoint) || !is_string($p256dh) || !is_string($auth)) {
            return false;
        }
        $point = self::decode($p256dh);
        return strlen($endpoint) <= 1024 && self::isPushService($endpoint)
            && $point !== null && strlen($point) === 65 && self::publicPem($point) !== null
            && strlen(self::decode($auth) ?? '') === 16;
    }

    private static function isPushService(string $endpoint): bool
    {
        if (!preg_match('/^[\x21-\x7e]+$/D', $endpoint)) {
            return false;
        }
        $url  = parse_url($endpoint);
        $host = strtolower((string) ($url['host'] ?? ''));
        // A test names its own stand-in, exactly. Unset everywhere else.
        $allow = getenv('WEB_PUSH_ALLOW') ?: '';
        if ($allow !== '' && $host . ':' . ($url['port'] ?? '') === $allow) {
            return true;
        }
        return ($url['scheme'] ?? '') === 'https' && !isset($url['port']) && !isset($url['user'])
            && preg_match(self::HOSTS, $host) === 1;
    }

    /** A signed token for one push service. Keep it: Apple asks for a new one at most hourly. */
    public function token(string $endpoint): string
    {
        $url = parse_url($endpoint);
        $audience = $url['scheme'] . '://' . $url['host'] . (isset($url['port']) ? ':' . $url['port'] : '');
        $text = self::encode((string) json_encode(['typ' => 'JWT', 'alg' => 'ES256'])) . '.'
            . self::encode((string) json_encode([
                'aud' => $audience, 'exp' => time() + self::TOKEN_LIFETIME, 'sub' => self::CONTACT,
            ], JSON_UNESCAPED_SLASHES));
        if (!openssl_sign($text, $der, self::privatePem($this->secret), OPENSSL_ALGO_SHA256)) {
            throw new RuntimeException('Could not sign the push token');
        }
        return $text . '.' . self::encode(self::rawSignature($der));
    }

    /**
     * Sends one message and returns the HTTP status, 0 if nobody answered.
     * 404 and 410 mean the subscription is gone for good and should be deleted.
     *
     * @param array{endpoint:string, p256dh:string, auth:string} $to
     */
    public function send(array $to, string $message, int $ttl, string $topic, string $token, int $timeout = 6): int
    {
        if (!self::isPushService($to['endpoint'])) {
            return 0;
        }
        $ch = curl_init($to['endpoint']);
        curl_setopt_array($ch, [
            CURLOPT_POST           => true,
            CURLOPT_POSTFIELDS     => self::encrypt($message, $to['p256dh'], $to['auth']),
            CURLOPT_HTTPHEADER     => [
                "Authorization: vapid t=$token, k=" . $this->publicKey(),
                'Content-Type: application/octet-stream',
                'Content-Encoding: aes128gcm',
                "TTL: $ttl",
                'Urgency: high',
                "Topic: $topic",
                'Expect:',
            ],
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_CONNECTTIMEOUT => min(3, $timeout),
            CURLOPT_TIMEOUT        => $timeout,
            CURLOPT_NOSIGNAL       => true,
        ]);
        $answered = curl_exec($ch) !== false;
        $status = $answered ? (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE) : 0;
        curl_close($ch);
        return $status;
    }

    /** The encrypted body. $salt and $secret are fixed only by the test that checks RFC 8291's example. */
    public static function encrypt(string $message, string $p256dh, string $auth, ?string $salt = null, ?string $secret = null): string
    {
        $salt   ??= random_bytes(16);
        $secret ??= random_bytes(32);
        $theirs = (string) self::decode($p256dh);
        $ours   = (string) self::publicPoint($secret);
        $shared = openssl_pkey_derive((string) self::publicPem($theirs), self::privatePem($secret), 32);
        if ($shared === false || strlen($ours) !== 65) {
            throw new RuntimeException('Could not encrypt the push message');
        }
        $input = hash_hkdf('sha256', $shared, 32, "WebPush: info\0" . $theirs . $ours, (string) self::decode($auth));
        $key   = hash_hkdf('sha256', $input, 16, "Content-Encoding: aes128gcm\0", $salt);
        $nonce = hash_hkdf('sha256', $input, 12, "Content-Encoding: nonce\0", $salt);
        $sealed = openssl_encrypt($message . "\x02", 'aes-128-gcm', $key, OPENSSL_RAW_DATA, $nonce, $tag);
        return $salt . pack('N', 4096) . chr(65) . $ours . $sealed . $tag;
    }

    // --- Keys. OpenSSL wants them wrapped, browsers want them bare. ---

    private static function privatePem(string $secret): string
    {
        return self::pem('EC PRIVATE KEY', hex2bin('30310201010420') . $secret . hex2bin('a00a06082a8648ce3d030107'));
    }

    /** Null when the point is not on the curve. */
    private static function publicPem(string $point): ?string
    {
        $pem = self::pem('PUBLIC KEY', hex2bin('3059301306072a8648ce3d020106082a8648ce3d030107034200') . $point);
        $valid = openssl_pkey_get_public($pem) !== false;
        while (openssl_error_string() !== false) { /* a refused key is an answer, not an error to leave behind */ }
        return $valid ? $pem : null;
    }

    private static function publicPoint(string $secret): ?string
    {
        $key = openssl_pkey_get_private(self::privatePem($secret));
        $ec  = $key === false ? null : (openssl_pkey_get_details($key)['ec'] ?? null);
        return !isset($ec['x'], $ec['y']) ? null // openssl reads a key of zeros, then has no point for it
            : "\x04" . str_pad($ec['x'], 32, "\0", STR_PAD_LEFT) . str_pad($ec['y'], 32, "\0", STR_PAD_LEFT);
    }

    private static function pem(string $name, string $der): string
    {
        return "-----BEGIN $name-----\n" . chunk_split(base64_encode($der), 64, "\n") . "-----END $name-----\n";
    }

    /** OpenSSL's ASN.1 signature as the 64 bytes a JWT holds. */
    private static function rawSignature(string $der): string
    {
        $raw = '';
        $at  = 2;
        for ($i = 0; $i < 2; $i++) {
            $length = ord($der[$at + 1]);
            $raw .= str_pad(ltrim(substr($der, $at + 2, $length), "\0"), 32, "\0", STR_PAD_LEFT);
            $at += 2 + $length;
        }
        return $raw;
    }

    public static function encode(string $bytes): string
    {
        return rtrim(strtr(base64_encode($bytes), '+/', '-_'), '=');
    }

    public static function decode(string $text): ?string
    {
        $bytes = base64_decode(strtr($text, '-_', '+/'), true);
        return $bytes === false || $bytes === '' ? null : $bytes;
    }
}
