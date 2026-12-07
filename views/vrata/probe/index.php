<?php
declare(strict_types=1);

// Throwaway test page for the Tesla browser: does an image refreshed on a tap
// keep working in Drive? No Tuya, no key, no video. Delete this folder once
// the answer is in.

$shots = glob(__DIR__ . '/../frame/shots/shot-*.jpg') ?: [];
usort($shots, fn($a, $b) => filemtime($b) <=> filemtime($a));
$latestShot = $shots === [] ? null : '../frame/shots/' . basename($shots[0]);

header('Cache-Control: no-store');
?>
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <meta name="robots" content="noindex, nofollow">
    <meta name="referrer" content="no-referrer">
    <title>Vrata probe</title>
    <style>
        body { background: #0a0a0a; color: #e5e5e5; font: 18px/1.4 system-ui, sans-serif; margin: 0; padding: 16px; }
        button { font: inherit; padding: 16px 20px; margin: 0 8px 8px 0; border-radius: 12px; border: 1px solid #444; background: #1f1f1f; color: #fff; }
        img, canvas { display: block; max-width: 100%; background: #222; margin: 8px 0 16px; }
        #ua { font: 13px monospace; color: #999; word-break: break-all; }
        #log { font: 15px monospace; white-space: pre-wrap; }
    </style>
</head>
<body>
    <p id="ua"></p>

    <button id="btnImg">1. img.src</button>
    <button id="btnCanvas">2. fetch to canvas</button>
    <button id="btnShot"<?= $latestShot === null ? ' disabled' : '' ?>>3. real camera still</button>

    <p>1. img.src</p>
    <img id="img" alt="">
    <p>2. fetch to canvas</p>
    <canvas id="cv" width="640" height="160"></canvas>
    <p>3. real camera still</p>
    <img id="shot" alt="">

    <div id="log"></div>

<script>
(() => {
    'use strict';
    const latestShot = <?= json_encode($latestShot) ?>;
    const logEl = document.getElementById('log');
    const log = (m) => {
        logEl.textContent = new Date().toLocaleTimeString() + '  ' + m + '\n' + logEl.textContent;
    };
    document.getElementById('ua').textContent = navigator.userAgent;

    const timed = (img, label) => {
        const t0 = performance.now();
        img.onload = () => log(label + ' ok, ' + Math.round(performance.now() - t0) + ' ms');
        img.onerror = () => log(label + ' ERROR');
    };

    const img = document.getElementById('img');
    document.getElementById('btnImg').onclick = () => {
        timed(img, '1 img');
        img.src = 'probe.php?t=' + Date.now();
    };

    document.getElementById('btnCanvas').onclick = async () => {
        const t0 = performance.now();
        try {
            const r = await fetch('probe.php?t=' + Date.now(), { cache: 'no-store' });
            const blob = await r.blob();
            let src, how;
            try {
                src = await createImageBitmap(blob);   // JPEG decodes here
                how = 'bitmap';
            } catch {
                // createImageBitmap rejects SVG blobs; an Image element does not.
                src = await new Promise((ok, fail) => {
                    const im = new Image();
                    im.onload = () => ok(im);
                    im.onerror = () => fail(new Error('Image decode failed'));
                    im.src = URL.createObjectURL(blob);
                });
                how = 'Image';
            }
            document.getElementById('cv').getContext('2d').drawImage(src, 0, 0);
            log('2 canvas ok via ' + how + ' (' + (r.headers.get('X-Probe-Format') || '?') + '), HTTP '
                + r.status + ', ' + Math.round(performance.now() - t0) + ' ms');
        } catch (e) {
            log('2 canvas FAILED: ' + e);
        }
    };

    const shot = document.getElementById('shot');
    document.getElementById('btnShot').onclick = () => {
        timed(shot, '3 shot');
        shot.src = latestShot + '?t=' + Date.now();
    };

    log('page loaded');
})();
</script>
</body>
</html>
