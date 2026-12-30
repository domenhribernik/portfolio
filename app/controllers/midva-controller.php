<?php
declare(strict_types=1);
define('SECURE_ACCESS', true);

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
// Deliberately no Access-Control-Allow-Origin: cookie auth is same-origin only.

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}

require_once __DIR__ . '/../config/dev-mode.php';
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../config/auth.php';
require_once __DIR__ . '/../services/web-push-service.php';

/** The parts a recipe may use. The page draws the same ids, and a test holds the two together. */
const PARTS_FILE = __DIR__ . '/../../views/midva/parts.json';
/** Every moment there is. A new one is an entry in this file, nothing here changes. */
const MOMENTS_FILE = __DIR__ . '/../../views/midva/moments.json';
const MAX_BODY_BYTES = 4096;
/** Most phones and browsers one person is notified on, newest first. */
const MAX_DEVICES = 10;

// The gate is membership of a couple, not a project role. A site admin passes
// every role check, and must still never see into a couple they are not in.
$user   = Auth::requireLogin();
$couple = null;

try {
    $couple = findCouple((int) $user['id']);
    if ($couple === null) {
        sendError('This page is not set up for your account', 403);
    }
    switch ($_SERVER['REQUEST_METHOD']) {
        case 'GET':
            sendJson(coupleState($couple) + askedMoment($couple));
            // no break: sendJson exits
        case 'PUT':
            saveCharacter($couple);
            // no break: saveCharacter exits
        case 'POST':
            if (($_GET['resource'] ?? null) === 'push') {
                saveSubscription($couple);
            }
            sendMoment($couple);
            // no break: sendMoment exits
        case 'PATCH':
            openMoment($couple);
            // no break: openMoment exits
        default:
            sendError('Method not allowed', 405);
    }
} catch (\Throwable $e) {
    error_log('Midva controller: ' . $e->getMessage());
    sendError('Internal server error', 500);
}

// --- Helpers ---

function sendJson(mixed $data, int $code = 200): void
{
    http_response_code($code);
    echo json_encode($data, JSON_UNESCAPED_UNICODE);
    exit;
}

function sendError(string $message, int $code = 400): void
{
    sendJson(['error' => $message], $code);
}

/** @return array{id:int, me:array, partner:?array}|null */
function findCouple(int $userId): ?array
{
    // The write connection, because a save reads its own state straight back.
    $stmt = Database::write()->prepare(
        'SELECT m.couple_id, m.user_id, u.display_name
         FROM midva_members mine
         JOIN midva_members m ON m.couple_id = mine.couple_id
         JOIN users u ON u.id = m.user_id
         WHERE mine.user_id = ?'
    );
    $stmt->execute([$userId]);
    $couple = null;
    foreach ($stmt->fetchAll() as $row) {
        $couple ??= ['id' => (int) $row['couple_id'], 'me' => null, 'partner' => null];
        $who = (int) $row['user_id'] === $userId ? 'me' : 'partner';
        $couple[$who] = ['id' => (int) $row['user_id'], 'name' => firstName($row['display_name'])];
    }
    return $couple;
}

function firstName(?string $displayName): ?string
{
    $first = preg_split('/\s+/u', trim((string) $displayName))[0] ?? '';
    return $first === '' ? null : $first;
}

/**
 * What this person may know. Before the reveal they get the character they are
 * making for their partner and nothing about their own: not the drawing, not
 * that it exists, not that it is finished.
 */
function coupleState(array $couple): array
{
    $stmt = Database::write()->prepare(
        'SELECT user_id, recipe, ready_at FROM midva_characters WHERE couple_id = ?'
    );
    $stmt->execute([$couple['id']]);
    $rows = [];
    foreach ($stmt->fetchAll() as $row) {
        $rows[(int) $row['user_id']] = $row;
    }

    $mine     = $rows[$couple['me']['id']] ?? null;
    $theirs   = $couple['partner'] !== null ? ($rows[$couple['partner']['id']] ?? null) : null;
    $revealed = isset($mine['ready_at'], $theirs['ready_at']);

    $kinds = momentKinds();
    $sent  = $revealed ? latestMoment($couple, 'me') : null;

    return [
        'me' => [
            'name'      => $couple['me']['name'],
            'character' => $revealed ? json_decode($mine['recipe'], true) : null,
        ],
        'partner' => $couple['partner'] === null ? null : [
            'name'      => $couple['partner']['name'],
            'character' => $theirs !== null ? json_decode($theirs['recipe'], true) : null,
            'ready'     => isset($theirs['ready_at']),
        ],
        'revealed' => $revealed,
        'moments'  => array_values($kinds),
        'received' => $revealed ? latestMoment($couple, 'partner') : null,
        // Null when no key is configured, and the page then never offers notifications.
        'pushKey'  => WebPushService::fromEnv()?->publicKey(),
        // Only that it was sent. Whether it was opened is not the sender's to know.
        'sent'     => $sent === null ? null : ['type' => $sent['type'], 'sentAt' => $sent['sentAt']],
    ];
}

/** @return array<string, array> the definitions, by id */
function momentKinds(): array
{
    static $kinds = null;
    return $kinds ??= array_column(
        json_decode((string) file_get_contents(MOMENTS_FILE), true, 8, JSON_THROW_ON_ERROR),
        null,
        'id'
    );
}

/**
 * The newest moment from one of the two, if it is still going. A newer one
 * replaces an older one for good: when it ends, the older does not come back.
 */
function latestMoment(array $couple, string $from): ?array
{
    $stmt = Database::write()->prepare(
        "SELECT id, type, opened_at, expires_at > UTC_TIMESTAMP() AS active,
                DATE_FORMAT(sent_at, '%Y-%m-%dT%H:%i:%sZ') AS sent_at
         FROM midva_moments
         WHERE couple_id = ? AND sender_id = ?
         ORDER BY id DESC LIMIT 1"
    );
    $stmt->execute([$couple['id'], $couple[$from]['id']]);
    $row = $stmt->fetch();
    if (!$row || !(int) $row['active'] || !isset(momentKinds()[$row['type']])) {
        return null;
    }
    return [
        'id'     => (int) $row['id'],
        'type'   => $row['type'],
        'sentAt' => $row['sent_at'],
        'opened' => $row['opened_at'] !== null,
    ];
}

/**
 * ?moment=ID, from a tapped notification: that exact moment, even if it has
 * ended or been replaced since. Null if it was never for this person.
 */
function askedMoment(array $couple): array
{
    if (!isset($_GET['moment'])) {
        return [];
    }
    $id = filter_var($_GET['moment'], FILTER_VALIDATE_INT);
    if ($id === false || $couple['partner'] === null) {
        return ['asked' => null];
    }
    $stmt = Database::write()->prepare(
        'SELECT id, type, opened_at FROM midva_moments WHERE id = ? AND couple_id = ? AND sender_id = ?'
    );
    $stmt->execute([$id, $couple['id'], $couple['partner']['id']]);
    $row = $stmt->fetch();
    return ['asked' => !$row || !isset(momentKinds()[$row['type']]) ? null : [
        'id'     => (int) $row['id'],
        'type'   => $row['type'],
        'opened' => $row['opened_at'] !== null,
    ]];
}

function readBody(): array
{
    $raw = (string) file_get_contents('php://input', false, null, 0, MAX_BODY_BYTES + 1);
    if (strlen($raw) > MAX_BODY_BYTES) {
        sendError('Request too large', 413);
    }
    $body = json_decode($raw, true);
    if (!is_array($body)) {
        sendError('Invalid JSON', 400);
    }
    return $body;
}

/** Body {type, key}. The same key twice is one moment, and answers the same both times. */
function sendMoment(array $couple): void
{
    $body = readBody();
    $type = $body['type'] ?? null;
    $kind = is_string($type) ? (momentKinds()[$type] ?? null) : null;
    if ($kind === null) {
        sendError('We do not have that moment', 422);
    }
    $key = $body['key'] ?? null;
    if (!is_string($key) || !preg_match('/^[a-f0-9]{32}$/D', $key)) {
        sendError('That did not come from the page', 422);
    }
    if (!coupleState($couple)['revealed']) {
        sendError('Finish making each other first', 409);
    }

    $hours = (int) $kind['expiresAfterHours'];
    $insert = Database::write()->prepare(
        "INSERT INTO midva_moments (couple_id, sender_id, type, client_key, sent_at, expires_at)
         VALUES (?, ?, ?, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP() + INTERVAL $hours HOUR)
         ON DUPLICATE KEY UPDATE id = id"
    );
    $insert->execute([$couple['id'], $couple['me']['id'], $type, $key]);
    $id = $insert->rowCount() === 1 ? (int) Database::write()->lastInsertId() : null;

    // It is saved and the sender is told. Only now does anyone try to notify,
    // and nothing that goes wrong there can reach this answer.
    ignore_user_abort(true);
    echo json_encode(coupleState($couple), JSON_UNESCAPED_UNICODE);
    if (function_exists('fastcgi_finish_request')) {
        fastcgi_finish_request();
    }
    if ($id !== null) {
        try {
            notifyPartner($couple, $kind, $id);
        } catch (\Throwable $e) {
            error_log('Midva push: ' . get_class($e));
        }
    }
    exit;
}

/** One notification on each device the partner turned them on for. */
function notifyPartner(array $couple, array $kind, int $momentId): void
{
    $push = WebPushService::fromEnv();
    if ($push === null) {
        return;
    }
    $db   = Database::write();
    $stmt = $db->prepare(
        'SELECT id, push_endpoint, p256dh, push_auth,
                IF(vapid_jwt_at > UTC_TIMESTAMP() - INTERVAL 12 HOUR, vapid_jwt, NULL) AS token
         FROM midva_push_subscriptions WHERE user_id = ? ORDER BY id DESC LIMIT ' . MAX_DEVICES
    );
    $stmt->execute([$couple['partner']['id']]);

    // This shape is what iOS 18.4 and later shows by itself. sw.js reads the same.
    $title   = str_replace('{name}', $couple['me']['name'] ?? 'your partner', $kind['notification']);
    $page    = getenv('MIDVA_URL') ?: 'https://domenhribernik.com/views/midva/';
    $message = (string) json_encode([
        'web_push'     => 8030,
        'notification' => [
            'title'    => mb_strtoupper(mb_substr($title, 0, 1)) . mb_substr($title, 1),
            'navigate' => $page . '?moment=' . $momentId,
            'tag'      => 'midva-moment',
        ],
    ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

    $deadline = time() + 12;
    foreach ($stmt->fetchAll() as $row) {
        if (time() >= $deadline) {
            break;
        }
        $token = $row['token'];
        if ($token === null) {
            $token = $push->token($row['push_endpoint']);
            $db->prepare('UPDATE midva_push_subscriptions SET vapid_jwt = ?, vapid_jwt_at = UTC_TIMESTAMP() WHERE id = ?')
                ->execute([$token, $row['id']]);
        }
        $status = $push->send(
            ['endpoint' => $row['push_endpoint'], 'p256dh' => $row['p256dh'], 'auth' => $row['push_auth']],
            $message,
            (int) $kind['expiresAfterHours'] * 3600,
            'midva-moment',
            $token
        );
        if ($status === 404 || $status === 410) {
            $db->prepare('DELETE FROM midva_push_subscriptions WHERE id = ?')->execute([$row['id']]);
        } elseif ($status < 200 || $status > 299) {
            error_log("Midva push: the push service answered $status");
        }
    }
}

/** Body: a browser's PushSubscription. A device belongs to whoever is signed in on it now. */
function saveSubscription(array $couple): void
{
    if (WebPushService::fromEnv() === null) {
        sendError('Notifications are not set up yet', 503);
    }
    $body     = readBody();
    $endpoint = $body['endpoint'] ?? null;
    $p256dh   = $body['keys']['p256dh'] ?? null;
    $auth     = $body['keys']['auth'] ?? null;
    if (!WebPushService::isValid($endpoint, $p256dh, $auth)) {
        sendError('This browser can’t be notified', 422);
    }
    // The page repeats this on every visit. Same keys means the token still holds.
    Database::write()->prepare(
        'INSERT INTO midva_push_subscriptions (user_id, endpoint_hash, push_endpoint, p256dh, push_auth)
         VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
             user_id = VALUES(user_id), p256dh = VALUES(p256dh), push_auth = VALUES(push_auth)'
    )->execute([$couple['me']['id'], hash('sha256', $endpoint), $endpoint, $p256dh, $auth]);
    sendJson(['ok' => true]);
}

/** Body {opened: id}. Only the person it was for can open it, and only the first time counts. */
function openMoment(array $couple): void
{
    $id = readBody()['opened'] ?? null;
    if (!is_int($id) || $couple['partner'] === null) {
        sendError('No such moment', 404);
    }
    $where = 'id = ? AND couple_id = ? AND sender_id = ?';
    $who   = [$id, $couple['id'], $couple['partner']['id']];
    $found = Database::write()->prepare("SELECT 1 FROM midva_moments WHERE $where");
    $found->execute($who);
    if (!$found->fetchColumn()) {
        sendError('No such moment', 404);
    }
    Database::write()
        ->prepare("UPDATE midva_moments SET opened_at = COALESCE(opened_at, UTC_TIMESTAMP()) WHERE $where")
        ->execute($who);
    sendJson(coupleState($couple));
}

/**
 * Before the reveal you draw your partner, after it you change only yourself.
 * The page says which one it means, so a save that was on its way when the
 * reveal happened is refused instead of landing on the wrong person.
 */
function saveCharacter(array $couple): void
{
    $body = readBody();
    if ($couple['partner'] === null) {
        sendError('Your partner is not connected yet', 409);
    }
    $allowed = coupleState($couple)['revealed'] ? 'me' : 'partner';
    if (($body['for'] ?? null) !== $allowed) {
        sendError('Reload to see what changed', 409);
    }
    $recipe = cleanRecipe($body['recipe'] ?? null);
    if ($recipe === null) {
        sendError('That character uses a part we do not have', 422);
    }

    $stmt = Database::write()->prepare(
        'INSERT INTO midva_characters (couple_id, user_id, recipe, ready_at)
         VALUES (?, ?, ?, IF(?, UTC_TIMESTAMP(), NULL))
         ON DUPLICATE KEY UPDATE
             recipe = VALUES(recipe),
             ready_at = COALESCE(ready_at, VALUES(ready_at))'
    );
    $stmt->execute([
        $couple['id'],
        $couple[$allowed]['id'],
        json_encode($recipe),
        ($body['done'] ?? false) === true ? 1 : 0,
    ]);
    sendJson(coupleState($couple));
}

/** A recipe holding only known fields and known parts, or null if it is not one. */
function cleanRecipe(mixed $recipe): ?array
{
    if (!is_array($recipe)) {
        return null;
    }
    $parts = json_decode((string) file_get_contents(PARTS_FILE), true, 8, JSON_THROW_ON_ERROR);
    $clean = [];
    foreach ($parts['one'] as $field => $ids) {
        if (!in_array($recipe[$field] ?? null, $ids, true)) {
            return null;
        }
        $clean[$field] = $recipe[$field];
    }
    foreach ($parts['optional'] as $field => $ids) {
        $value = $recipe[$field] ?? null;
        if ($value !== null && !in_array($value, $ids, true)) {
            return null;
        }
        $clean[$field] = $value;
    }
    foreach ($parts['many'] as $field => $ids) {
        $values = $recipe[$field] ?? [];
        if (!is_array($values)) {
            return null;
        }
        foreach ($values as $value) {
            if (!in_array($value, $ids, true)) {
                return null;
            }
        }
        $clean[$field] = array_values(array_unique($values));
    }
    return $clean;
}
