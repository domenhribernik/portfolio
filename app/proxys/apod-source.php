<?php
declare(strict_types=1);

// Maps a science.nasa.gov WordPress "image-article" post into the APOD shape the
// homepage renderer reads (the old api.nasa.gov/planetary/apod fields: date,
// title, explanation, media_type, url, hdurl, copyright) plus `link`, the post's
// permalink.
//
// Why this exists: APOD moved to science.nasa.gov/apod, apod.nasa.gov now 301s
// every day page to that landing page, and the planetary/apod API behind
// api.nasa.gov started timing out (503 "upstream connect error") at the end of
// November 2026 for every key, DEMO_KEY included, while the gateway's other
// endpoints kept answering. The daily posts are public on the WordPress REST API
// (APOD_WP_URL below), no key needed.
//
// The post body is loose HTML, so this reads it by its stable labels
// ("Explanation:", "Credit:", "Date:") rather than by CSS classes, which are the
// theme's and change. Pure functions, no I/O: tests/apod-source.test.php.

const APOD_WP_URL = 'https://science.nasa.gov/wp-json/wp/v2/image-article'
    . '?search=apod&per_page=10&_fields=date,slug,link,title,content';

// HTML to one line of plain text. Block-level boundaries become spaces so
// "<td>A</td><td>B</td>" doesn't read as "AB"; inline tags (links) vanish
// without a space so "<a>System</a>." stays "System.".
function apod_text(string $html): string
{
    $html = preg_replace('#<(script|style)\b.*?</\1>#is', '', $html) ?? '';
    $html = preg_replace('#<(br|/?p|/?div|/?t[dhr]|/?li|/?h[1-6]|/?figure|/?figcaption|/?table)\b[^>]*>#i', ' ', $html) ?? '';
    $text = html_entity_decode(strip_tags($html), ENT_QUOTES | ENT_HTML5, 'UTF-8');
    $text = str_replace(["\u{200B}", "\u{FEFF}"], '', $text);   // zero-width spaces in credits
    $text = preg_replace('/[\s\x{00A0}]+/u', ' ', $text) ?? '';
    return trim($text);
}

// The media of the day: a NASA-hosted video file, an embedded player (YouTube,
// Vimeo), or the picture. Images are only taken from NASA's asset host, so a
// theme logo or a tracking pixel can never be mistaken for it.
function apod_media(string $html): ?array
{
    $attr = fn(string $s) => html_entity_decode($s, ENT_QUOTES | ENT_HTML5, 'UTF-8');

    if (preg_match('#<video\b.*?<source\b[^>]*\bsrc="([^"]+)"#is', $html, $m)) {
        return ['media_type' => 'video', 'url' => $attr($m[1])];
    }
    if (preg_match('#<iframe\b[^>]*\bsrc="(https://[^"]+)"#i', $html, $m)) {
        return ['media_type' => 'video', 'url' => $attr($m[1])];
    }
    if (preg_match_all('#<img\b[^>]*\bsrc="([^"]+)"#i', $html, $all)) {
        $urls = array_map($attr, $all[1]);
        // Prefer the APOD asset folder; Webb and Hubble days reuse the
        // mission's own asset instead, still on NASA's asset host.
        $pick = current(array_filter($urls, fn($u) => str_contains($u, '/cds/apod/')))
            ?: current(array_filter($urls, fn($u) => str_starts_with($u, 'https://assets.science.nasa.gov/')));
        if ($pick) return ['media_type' => 'image', 'url' => $pick, 'hdurl' => strtok($pick, '?')];
    }
    return null;
}

function apod_from_wp_post(array $post): ?array
{
    $title   = $post['title']['rendered'] ?? null;
    $content = $post['content']['rendered'] ?? null;
    $date    = substr((string) ($post['date'] ?? ''), 0, 10);
    if (!is_string($title) || !is_string($content) || !preg_match('/^\d{4}-\d{2}-\d{2}$/', $date)) {
        return null;
    }

    $title = html_entity_decode($title, ENT_QUOTES | ENT_HTML5, 'UTF-8');
    if (!str_starts_with($title, 'APOD:')) return null;   // other image articles match the search too
    $title = trim(preg_replace('/^APOD:\s*((?:\d{4}\s+\p{L}+\s+\d{1,2}|\d{1,2}\s+\p{L}+\s+\d{4})\s*[\x{2013}\x{2014}:-]\s*)?/u', '', $title) ?? '');

    $media = apod_media($content);
    if ($media === null) return null;

    // The labels after the explanation come from a table that is not always
    // filled in the same way ("Date:" or "Date", "Credit & Copyright:" with or
    // without the colon), but a "Tomorrow's picture/image/Picture:" or bare
    // "Tomorrow:" line always comes first, so that is the main stop.
    $text = apod_text($content);
    $stop = '(?=\s*(?:Tomorrow(?:.s\s+\p{L}+)?\s*:|Date:|Credit(?:\s*&\s*Copyright)?\s*:|Credit\s+Credit|Authors\s*&\s*editors|$))';
    if (!preg_match('/Explanation:\s*(.+?)' . $stop . '/su', $text, $m, PREG_OFFSET_CAPTURE)) return null;
    $explanation = trim($m[1][0]);
    if ($explanation === '') return null;

    $out = ['date' => $date, 'title' => $title, 'explanation' => $explanation] + $media;

    // The old API only sent `copyright` for images that are not public domain,
    // and the page prints it after a ©, so only a "Credit & Copyright" label
    // counts. Read past the explanation only: prose can say "Credit" too.
    $after = substr($text, $m[1][1] + strlen($m[1][0]));
    if (preg_match('/\bCredit\s*(?:&|and)\s*Copyright\s*:?\s*(.+?)(?=\s*(?:Acknowledg\w*:?|Authors\s*&\s*editors|A service of|$))/su', $after, $c)) {
        $who = trim(preg_replace('/^(Credit\s*:\s*)+/u', '', $c[1]) ?? '');
        if ($who !== '') $out['copyright'] = $who;
    }

    if (isset($post['link']) && is_string($post['link'])) $out['link'] = $post['link'];
    return $out;
}

// The REST search also returns non-APOD image articles; take the newest post
// that maps. Anything that is not a list of posts (an error object) is null.
function apod_pick_latest(mixed $posts): ?array
{
    if (!is_array($posts) || !array_is_list($posts)) return null;
    foreach ($posts as $post) {
        if (is_array($post) && ($apod = apod_from_wp_post($post)) !== null) return $apod;
    }
    return null;
}
