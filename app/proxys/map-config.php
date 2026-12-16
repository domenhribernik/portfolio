<?php
declare(strict_types=1);

// Hands the CARTO basemap key from .env to the browser, as one line of
// JavaScript that components/map-tiles.js reads:
//
//     <script src="../../app/proxys/map-config.php"></script>
//     <script src="../../components/map-tiles.js"></script>
//
// Not a proxy on purpose: CARTO's terms forbid fetching or caching tiles
// server-side, so the visitor's browser must send the key itself and it is
// public by nature, like any map key. This only keeps it out of the repo and
// in one place (CARTO_KEY in app/.env, and in the prod .env).
//
// A missing or malformed key yields an empty string: the maps still render,
// with CARTO's "API KEY REQUIRED" watermark, and the error log says why.
// Test seam: CARTO_ENV_DIR points the .env lookup at another folder, so
// tests/map-config.test.php never reads (or prints) the real key.

require_once __DIR__ . '/../config/dev-mode.php';

function cartoKey(): string
{
    global $DEV_MODE;
    $key = getenv('CARTO_KEY');

    if ($key === false) {
        $basePath   = getenv('CARTO_ENV_DIR') ?: ($DEV_MODE ? dirname(__DIR__) : '/usr/home/meuhdy');
        $vendorPath = $DEV_MODE ? dirname(__DIR__) . '/vendor' : '/usr/home/meuhdy/vendor';
        if (file_exists("$vendorPath/autoload.php") && file_exists("$basePath/.env")) {
            require_once "$vendorPath/autoload.php";
            try {
                Dotenv\Dotenv::createImmutable($basePath)->safeLoad();
            } catch (Exception $e) {
                error_log('map-config: ' . $e->getMessage());
            }
        }
        $key = $_ENV['CARTO_KEY'] ?? '';
    }

    $key = trim((string) $key);
    if ($key === '') {
        error_log('map-config: CARTO_KEY is not set; maps will show the watermark');
        return '';
    }
    // It goes into a script and a URL: allow only what a key looks like.
    if (!preg_match('/^[A-Za-z0-9_-]{8,128}$/', $key)) {
        error_log('map-config: CARTO_KEY has unexpected characters; ignored');
        return '';
    }
    return $key;
}

header('Content-Type: application/javascript; charset=utf-8');
header('Cache-Control: public, max-age=86400');
header('X-Content-Type-Options: nosniff');

echo 'window.CARTO_KEY = ' . json_encode(cartoKey()) . ";\n";
