<?php
header('Content-Type: application/json');
header('Access-Control-Allow-Origin: *'); // Or your specific domain

// NASA Astronomy Picture of the Day for the homepage.
//
// Source order: the science.nasa.gov WordPress feed (keyless, where APOD lives
// now; mapping in apod-source.php), then the old api.nasa.gov endpoint as a
// fallback in case it comes back (it has timed out for every key since late
// November 2026), then whatever is cached, however old. Without ?refresh the
// cache is served immediately; the page asks for ?refresh in the background
// when the cached day is not today.

require_once __DIR__ . '/../config/dev-mode.php';
require_once __DIR__ . '/apod-source.php';

function fetchUrl(string $url, int $timeout = 10)
{
    $ch = curl_init();
    curl_setopt($ch, CURLOPT_URL, $url);
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_TIMEOUT, $timeout);
    curl_setopt($ch, CURLOPT_SSL_VERIFYPEER, true);
    curl_setopt($ch, CURLOPT_USERAGENT, 'portfolio-apod/1.0');

    $response = curl_exec($ch);

    if (curl_errno($ch)) {
        error_log('cURL error: ' . curl_error($ch));
        curl_close($ch);
        return false;
    }

    $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);

    if ($httpCode !== 200) {
        error_log("APOD source $url returned HTTP $httpCode");
        return false;
    }

    return $response;
}

// The NASA key is only needed for the fallback, so a missing .env or vendor
// folder degrades to "no fallback" instead of killing the response.
function nasaApiKey(): ?string
{
    global $DEV_MODE;
    $basePath   = $DEV_MODE ? dirname(__DIR__) : '/usr/home/meuhdy';
    $vendorPath = $DEV_MODE ? dirname(__DIR__) . '/vendor' : '/usr/home/meuhdy/vendor';
    if (!file_exists("$vendorPath/autoload.php") || !file_exists("$basePath/.env")) return null;

    require_once "$vendorPath/autoload.php";
    Dotenv\Dotenv::createImmutable($basePath)->safeLoad();
    return $_ENV['NASA_API_KEY'] ?? null;
}

function fetchFromScienceNasa(): ?array
{
    $response = fetchUrl(APOD_WP_URL, 12);
    return $response ? apod_pick_latest(json_decode($response, true)) : null;
}

function fetchFromNasaApi(): ?array
{
    $key = nasaApiKey();
    if (!$key) return null;
    foreach ([date('Y-m-d'), date('Y-m-d', strtotime('-1 day'))] as $date) {
        $response = fetchUrl('https://api.nasa.gov/planetary/apod?api_key=' . urlencode($key) . "&date=$date", 6);
        $data = $response ? json_decode($response, true) : null;
        if (isset($data['date'])) return $data;
    }
    return null;
}

$cacheFile  = __DIR__ . '/../cache/apod-cache.json';
$cachedData = file_exists($cacheFile) ? json_decode(file_get_contents($cacheFile), true) : null;
$refresh    = isset($_GET['refresh']);

// Without ?refresh, serve the cache immediately if it exists (even if stale)
if (!$refresh && $cachedData) {
    echo json_encode($cachedData);
    exit;
}

$fresh = fetchFromScienceNasa() ?? fetchFromNasaApi();
if ($fresh) {
    if (@file_put_contents($cacheFile, json_encode($fresh)) === false) {
        error_log("APOD: cannot write $cacheFile; every visit will refetch");
    }
    echo json_encode($fresh);
    exit;
}

// Every source failed: serve stale cache if available
if ($cachedData) {
    echo json_encode($cachedData);
    exit;
}

http_response_code(503);
echo json_encode(['error' => 'Failed to fetch APOD data']);
