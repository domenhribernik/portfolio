<?php
declare(strict_types=1);

// Unit tests for app/proxys/apod-source.php: mapping a science.nasa.gov
// WordPress "image-article" post (where APOD has lived since the old
// api.nasa.gov/planetary/apod endpoint stopped answering, late 2026) into the
// shape the homepage renderer already expects from the old NASA API
// (date, title, explanation, media_type, url, hdurl, copyright) plus `link`.
//
// Pure functions, no network, no DB. Fixtures are trimmed copies of the real
// markup: the explanation/credit live in loose HTML inside content.rendered.
//
// Run: /opt/lampp/bin/php tests/apod-source.test.php

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('CLI only');
}

require __DIR__ . '/../app/proxys/apod-source.php';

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

function post(string $title, string $content, string $date = '2026-12-13T00:05:00'): array
{
    return [
        'date'    => $date,
        'slug'    => 'apod-2026-december-13-x',
        'link'    => 'https://science.nasa.gov/image-article/apod-2026-december-13-x/',
        'title'   => ['rendered' => $title],
        'content' => ['rendered' => $content],
    ];
}

const IMAGE_POST = <<<'HTML'
<div class="hds-apod"><p>APOD Astronomy Picture of the Day</p>
<figure><img decoding="async" width="1242" height="1280" src="https://assets.science.nasa.gov/dynamicimage/assets/science/cds/apod/apod/2026/december/Geminids_6000.jpg?w=1242&amp;h=1280&amp;fit=clip" alt="A starry sky"></figure>
<p><strong>Geminid Meteors over MAGIC Telescopes</strong></p>
<p><strong>Explanation:</strong> What&#8217;s crashing into Earth&#8217;s atmosphere? Dust from <a href="https://example.test/p">3200 Phaethon</a>, which produced the <a href="x">Geminid meteor shower</a>.</p>
<p>Tomorrow&#8217;s picture: wings beyond wings</p>
<table><tr><th>Date:</th><td>December 13, 2026</td></tr>
<tr><th>Credit &amp; Copyright:</th><td><a href="y">Marcin Rosadzi&#324;ski</a></td></tr>
<tr><th>Authors &amp; editors:</th><td>Robert Nemiroff, Jerry Bonnell</td></tr></table></div>
HTML;

const MP4_POST = <<<'HTML'
<video title="Exoplanet Transits" class="video-js"><source src="https://assets.science.nasa.gov/content/dam/science/cds/apod/apod/2026/december/transits_4K.mp4" type="video/mp4"><p class="vjs-no-js">To view this video please enable JavaScript</p></video>
<p><strong>Explanation:</strong> Stars dim as planets cross them.</p>
<table><tr><th>Credit</th><td>Credit: ESA/Gaia/DPAC &#8211; CC BY-SA 3.0 IGO&#8203;&#8203; Acknowledgement: Someone</td></tr>
<tr><th>Authors &amp; editors:</th><td>Robert Nemiroff</td></tr></table>
HTML;

const YOUTUBE_POST = <<<'HTML'
<figure><iframe title="Sonified Pillars" src="https://www.youtube.com/embed/DzrCEm1ZBRY?feature=oembed" allowfullscreen></iframe></figure>
<p><strong>Explanation:</strong> What would the pillars sound like?</p>
<p>Date: October 18, 2026</p><p>Credit: NASA, ESA</p>
HTML;

echo "apod-source\n";

// --- image day ---
$d = apod_from_wp_post(post('APOD: 2026 December 13 &#8211; Geminid Meteors over MAGIC Telescopes', IMAGE_POST));
check('image day maps', is_array($d));
check('date comes from the post date', ($d['date'] ?? null) === '2026-12-13', var_export($d['date'] ?? null, true));
check('title drops the "APOD: <date> –" prefix', ($d['title'] ?? null) === 'Geminid Meteors over MAGIC Telescopes', var_export($d['title'] ?? null, true));
check('media_type is image', ($d['media_type'] ?? null) === 'image');
check('url keeps the sized rendition, entities decoded',
    ($d['url'] ?? null) === 'https://assets.science.nasa.gov/dynamicimage/assets/science/cds/apod/apod/2026/december/Geminids_6000.jpg?w=1242&h=1280&fit=clip',
    var_export($d['url'] ?? null, true));
check('hdurl is the original asset without resize params',
    ($d['hdurl'] ?? null) === 'https://assets.science.nasa.gov/dynamicimage/assets/science/cds/apod/apod/2026/december/Geminids_6000.jpg',
    var_export($d['hdurl'] ?? null, true));
check('explanation is plain text, entities decoded, no glued words or stray spaces',
    ($d['explanation'] ?? null) === 'What’s crashing into Earth’s atmosphere? Dust from 3200 Phaethon, which produced the Geminid meteor shower.',
    var_export($d['explanation'] ?? null, true));
check('copyright is set when the label says Copyright', ($d['copyright'] ?? null) === 'Marcin Rosadziński', var_export($d['copyright'] ?? null, true));
check('link is the post permalink', ($d['link'] ?? null) === 'https://science.nasa.gov/image-article/apod-2026-december-13-x/');

// --- NASA-hosted mp4 day ---
$d = apod_from_wp_post(post('APOD: 2026 December 9 &#8211; Gaia Discovers Exoplanets', MP4_POST, '2026-12-09T00:05:00'));
check('mp4 day is a video', ($d['media_type'] ?? null) === 'video');
check('mp4 url is the <source> file', ($d['url'] ?? null) === 'https://assets.science.nasa.gov/content/dam/science/cds/apod/apod/2026/december/transits_4K.mp4');
check('explanation stops before the credit table', ($d['explanation'] ?? null) === 'Stars dim as planets cross them.', var_export($d['explanation'] ?? null, true));
check('a plain "Credit:" (no Copyright) sets no copyright', !isset($d['copyright']), var_export($d['copyright'] ?? null, true));

// --- YouTube day ---
$d = apod_from_wp_post(post('APOD: 2026 October 18 &#8211; Sonified Eagle Nebula Pillars', YOUTUBE_POST, '2026-10-18T00:05:00'));
check('youtube day is a video', ($d['media_type'] ?? null) === 'video');
check('youtube url is the embed src', ($d['url'] ?? null) === 'https://www.youtube.com/embed/DzrCEm1ZBRY?feature=oembed');
check('explanation stops at "Date:"', ($d['explanation'] ?? null) === 'What would the pillars sound like?', var_export($d['explanation'] ?? null, true));

// --- table labels without colons, image outside the /apod/ path (real Dec 7 / Nov 16 shapes) ---
const COLONLESS_POST = <<<'HTML'
<img width="2048" height="1320" src="https://assets.science.nasa.gov/dynamicimage/assets/science/missions/hubble/galaxies/irregular/NGC%204449.jpg?w=2048&amp;h=1320&amp;fit=clip" alt="A galaxy">
<p><strong>Explanation:</strong> Clouds surround Andromeda. Credit is due to patience.<br><br><strong>Tomorrow&#8217;s Picture: </strong>Roman Sees</p>
<table><tr><th>Date</th><td></td></tr><tr><th>Credit &amp; Copyright</th><td>Kay Ogetay</td></tr>
<tr><th>Authors &amp; editors:</th><td>Robert Nemiroff (MTU)</td></tr></table>
HTML;
$d = apod_from_wp_post(post('APOD: 2026 December 7 &#8211; Deep Andromeda', COLONLESS_POST, '2026-12-07T00:05:00'));
check('an image on a mission path (not /apod/) is still the picture', ($d['media_type'] ?? null) === 'image'
    && str_contains($d['url'] ?? '', 'NGC%204449.jpg'), var_export($d['url'] ?? null, true));
check('explanation stops at "Tomorrow’s Picture:" and keeps a prose "Credit"',
    ($d['explanation'] ?? null) === 'Clouds surround Andromeda. Credit is due to patience.', var_export($d['explanation'] ?? null, true));
check('a colon-less "Credit & Copyright" label still sets copyright', ($d['copyright'] ?? null) === 'Kay Ogetay', var_export($d['copyright'] ?? null, true));

$d = apod_from_wp_post(post('APOD: 2026 December 8 &#8211; Carina', str_replace('Tomorrow&#8217;s Picture: ', 'Tomorrow: ', COLONLESS_POST)));
check('a bare "Tomorrow:" label also ends the explanation', ($d['explanation'] ?? null) === 'Clouds surround Andromeda. Credit is due to patience.', var_export($d['explanation'] ?? null, true));

foreach ([
    'APOD: 2026 December 6: Parker: Sounds of the Solar Wind' => 'Parker: Sounds of the Solar Wind',
    'APOD: 29 October 2026 &#8211; The Horns of Venus'        => 'The Horns of Venus',
    'APOD: Untitled Day'                                      => 'Untitled Day',
] as $raw => $want) {
    $d = apod_from_wp_post(post($raw, IMAGE_POST));
    check("title prefix variant: $want", ($d['title'] ?? null) === $want, var_export($d['title'] ?? null, true));
}

// --- rejects ---
check('a post whose title is not "APOD:" is rejected', apod_from_wp_post(post('Chandra Confirms Black Hole Pair', IMAGE_POST)) === null);
check('a post with no media is rejected', apod_from_wp_post(post('APOD: 2026 December 1 &#8211; Nothing', '<p>Explanation: words</p>')) === null);
check('a post with no explanation is rejected', apod_from_wp_post(post('APOD: 2026 December 1 &#8211; Mute', '<img src="https://assets.science.nasa.gov/x/cds/apod/a.jpg">')) === null);
check('a malformed post is rejected, not fatal', apod_from_wp_post(['title' => 'x']) === null);

// --- picking the latest ---
$latest = apod_pick_latest([
    post('Not an APOD', IMAGE_POST, '2026-12-14T09:00:00'),
    post('APOD: 2026 December 13 &#8211; Geminid Meteors over MAGIC Telescopes', IMAGE_POST),
    post('APOD: 2026 December 12 &#8211; Older', IMAGE_POST, '2026-12-12T00:05:00'),
]);
check('pick_latest skips non-APOD posts and returns the first APOD', ($latest['date'] ?? null) === '2026-12-13');
check('pick_latest on an empty or non-list response is null', apod_pick_latest([]) === null && apod_pick_latest(['code' => 'rest_error']) === null);

echo "\n$passed passed, $failed failed\n";
exit($failed === 0 ? 0 : 1);
