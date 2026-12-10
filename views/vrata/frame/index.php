<?php
declare(strict_types=1);

// Still-image variant of ../index.html, built for the car. The Tesla browser
// only paints <video> (and anything decoded from it) while parked, so this
// page never touches the stream: the server grabs one frame from the camera's
// RTSPS feed with ffmpeg (app/proxys/vrata.php, action 'snapshot') and the
// page shows it as an ordinary <img>, which loads while driving.
//
// The filename is printed into the markup here rather than assigned by JS, so
// the picture does not depend on scripting at all. Only the newest capture is
// kept, under a fresh random name each time, which doubles as cache busting
// and keeps the still off a guessable URL. No "taken X ago" label: the camera
// burns its own clock into the top-left corner of every frame.
//
// There is no console in the car, so failures are explained on the page: the
// error card prints the server's detail and hint.
//
// A successful Odpri starts a short countdown and then grabs a fresh still, so
// you see the door after it opened. The countdown is a JS timer read off the
// clock (logic.js countdown()); the draining bar is plain CSS decoration on top.
// The car blocks video decoding while driving, not page animation, but if
// animation were ever frozen the number still counts and the refresh still runs.

$shotsDir = __DIR__ . '/shots';
$shots = glob($shotsDir . '/shot-*.jpg') ?: [];
usort($shots, fn($a, $b) => filemtime($b) <=> filemtime($a));

$latest = $shots === [] ? null : 'shots/' . basename($shots[0]);

// The HTML must never be cached: it carries the current filename.
header('Cache-Control: no-store');
?>
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
    <meta name="robots" content="noindex, nofollow">
    <meta name="referrer" content="no-referrer">
    <meta name="theme-color" content="#0a0a0a">
    <title>Vrata (frame)</title>
    <link rel="icon" type="image/x-icon" href="../../../assets/favicon.ico" />
    <meta name="mobile-web-app-capable" content="yes">
    <meta name="apple-mobile-web-app-capable" content="yes">
    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
    <meta name="apple-mobile-web-app-title" content="Vrata">
    <link rel="apple-touch-icon" href="../icon-192.png">
    <script src="https://cdn.tailwindcss.com"></script>
    <style>
        /* vh first: the car's Chromium may predate dvh. */
        body { min-height: 100vh; min-height: 100dvh; }

        /* The column is as wide as a 16:9 still can be while the bar above
           and the Odpri button below still fit on one screen. On a wide, short
           display (the car, a landscape tablet) height decides; on a phone,
           width does. 17rem is everything that is not the picture. */
        .frame-col {
            width: min(100%, 60rem, max(22rem, calc((100vh - 17rem) * 16 / 9)));
            width: min(100%, 60rem, max(22rem, calc((100dvh - 17rem) * 16 / 9)));
        }

        /* The countdown bar empties left to right over the wait. Its length is
           set from JS so it always matches REFRESH_DELAY_MS. */
        @keyframes drain { from { transform: scaleX(1); } to { transform: scaleX(0); } }
        .is-draining { animation: drain linear forwards; }
        @media (prefers-reduced-motion: reduce) {
            /* Step once a second with the number instead of sliding.
               10 steps because REFRESH_DELAY_MS is 10000; keep them together. */
            .is-draining { animation-timing-function: steps(10, end); }
        }
    </style>
</head>
<body class="bg-neutral-950 text-neutral-100 font-sans antialiased flex flex-col items-center p-4 sm:p-6"
      style="padding-top: max(1rem, env(safe-area-inset-top)); padding-bottom: max(1rem, env(safe-area-inset-bottom));">

    <main class="my-auto w-full flex flex-col items-center gap-4">

        <!-- Key entry view -->
        <section id="keyView" class="hidden w-full max-w-sm sm:max-w-md bg-neutral-900 border border-neutral-800 rounded-2xl p-5 sm:p-6 shadow-xl">
            <h1 class="text-lg font-medium mb-1">Enter key</h1>
            <p class="text-sm text-neutral-400 mb-4">Stored locally on this device only.</p>
            <form id="keyForm" autocomplete="off" novalidate>
                <input
                    id="keyInput"
                    type="password"
                    inputmode="text"
                    autocomplete="off"
                    autocapitalize="off"
                    autocorrect="off"
                    spellcheck="false"
                    name="k"
                    class="w-full bg-neutral-950 border border-neutral-800 rounded-lg px-3 py-3 text-base font-mono tracking-tight outline-none focus:border-neutral-600 focus:ring-1 focus:ring-neutral-600"
                    aria-label="Access key"
                    required>
                <button
                    type="submit"
                    class="mt-3 w-full bg-neutral-100 text-neutral-900 font-medium rounded-lg py-3 text-base hover:bg-white active:bg-neutral-200 transition">
                    Save
                </button>
            </form>
        </section>

        <!-- Action view -->
        <section id="actionView" class="hidden frame-col flex flex-col gap-5">

            <!-- Top bar -->
            <div class="flex items-center justify-between gap-2">
                <button
                    id="refreshBtn"
                    type="button"
                    aria-label="Osveži sliko"
                    class="inline-flex items-center gap-2 text-sm text-neutral-200 hover:text-white active:text-white disabled:opacity-50 disabled:cursor-not-allowed transition px-4 py-3 rounded-xl bg-neutral-900 border border-neutral-800 hover:border-neutral-700">
                    <svg id="refreshIcon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none"
                         stroke="currentColor" stroke-width="2" class="w-5 h-5">
                        <path stroke-linecap="round" stroke-linejoin="round"
                              d="M16.023 9.348h4.992V4.356m-4.992 4.992-1.65-1.65a7.5 7.5 0 1 0 1.35 8.577"/>
                    </svg>
                    <span id="refreshLabel">Osveži</span>
                </button>

                <button
                    id="forgetBtn"
                    type="button"
                    aria-label="Odjavi se"
                    class="shrink-0 whitespace-nowrap inline-flex items-center gap-1.5 text-xs text-neutral-400 hover:text-neutral-100 active:text-white transition px-3 py-2 rounded-lg hover:bg-neutral-900 border border-transparent hover:border-neutral-800">
                    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none"
                         stroke="currentColor" stroke-width="2" class="w-4 h-4">
                        <path stroke-linecap="round" stroke-linejoin="round"
                              d="M15.75 9V5.25A2.25 2.25 0 0 0 13.5 3h-6a2.25 2.25 0 0 0-2.25 2.25v13.5A2.25 2.25 0 0 0 7.5 21h6a2.25 2.25 0 0 0 2.25-2.25V15M12 9l-3 3m0 0 3 3m-3-3h12.75"/>
                    </svg>
                    <span>Odjavi se</span>
                </button>
            </div>

            <!-- Camera still -->
            <div class="bg-neutral-900 border border-neutral-800 rounded-2xl overflow-hidden shadow-xl">
                <div class="relative w-full aspect-video bg-neutral-950">
<?php if ($latest !== null): ?>
                    <img id="doorImg" src="<?= htmlspecialchars($latest, ENT_QUOTES) ?>" alt="Kamera pri vratih"
                         class="absolute inset-0 w-full h-full object-cover">
<?php else: ?>
                    <img id="doorImg" alt="Kamera pri vratih"
                         class="absolute inset-0 w-full h-full object-cover hidden">
<?php endif; ?>

                    <div id="frameOverlay"
                         class="<?= $latest === null ? '' : 'hidden ' ?>absolute inset-0 flex items-center justify-center bg-neutral-950/70 text-sm text-neutral-300 text-center px-4">
                        <div id="frameSpinner"
                             class="hidden w-16 h-16 rounded-full border-4 border-neutral-500/50 border-t-neutral-100 animate-spin"
                             role="status" aria-label="Zajemam sliko"></div>
                        <span id="frameMsg"><?= $latest === null ? 'Slike še ni. Pritisni Osveži.' : '' ?></span>
                    </div>

                    <!-- After Odpri: how long until the fresh still is taken.
                         Top right, clear of the clock the camera burns in at
                         the top left. -->
                    <div id="countdown" class="hidden absolute top-3 right-3 flex items-baseline gap-2 rounded-xl bg-neutral-950/80 border border-emerald-400/40 px-4 py-2 text-emerald-100"
                         role="status">
                        <span class="text-sm">Nova slika čez</span>
                        <span id="countdownNum" class="text-3xl font-semibold leading-none tabular-nums text-emerald-300">10</span>
                        <span class="text-sm">s</span>
                    </div>
                    <div id="countdownTrack" class="hidden absolute inset-x-0 bottom-0 h-2 bg-neutral-950/60">
                        <div id="countdownBar" class="h-full w-full origin-left bg-emerald-400"></div>
                    </div>
                </div>
            </div>

            <!-- Why the last request failed: the server's detail and hint. -->
            <section id="errorCard" class="hidden bg-red-950/40 border border-red-900/60 rounded-2xl p-4 text-sm" aria-live="polite">
                <p id="errTitle" class="font-medium text-red-200"></p>
                <p id="errDetail" class="mt-2 text-neutral-200 break-words"></p>
                <p id="errHint" class="mt-2 text-neutral-400 break-words"></p>
                <p id="errCode" class="mt-3 font-mono text-xs text-neutral-500 break-all"></p>
            </section>

            <!-- Unlock -->
            <div class="w-full max-w-sm sm:max-w-md mx-auto flex flex-col items-center px-8">
                <button
                    id="openBtn"
                    type="button"
                    class="w-full bg-emerald-500 hover:bg-emerald-400 active:bg-emerald-600 disabled:bg-neutral-700 disabled:cursor-not-allowed disabled:shadow-none text-neutral-950 font-semibold rounded-2xl py-5 sm:py-6 text-lg sm:text-xl tracking-wide transition-all shadow-lg shadow-emerald-500/30 hover:shadow-xl hover:shadow-emerald-500/40 ring-1 ring-emerald-400/30 flex items-center justify-center gap-2.5">
                    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none"
                         stroke="currentColor" stroke-width="2" class="w-6 h-6">
                        <path stroke-linecap="round" stroke-linejoin="round"
                              d="M13.5 10.5V6.75a4.5 4.5 0 1 1 9 0v3.75M3.75 21.75h10.5a2.25 2.25 0 0 0 2.25-2.25v-6.75a2.25 2.25 0 0 0-2.25-2.25H3.75a2.25 2.25 0 0 0-2.25 2.25v6.75a2.25 2.25 0 0 0 2.25 2.25Z"/>
                    </svg>
                    <span id="openLabel">Odpri</span>
                </button>
                <p id="statusMsg" class="mt-3 text-sm text-center text-neutral-400 min-h-[1.25rem] break-words" aria-live="polite"></p>
            </div>

        </section>

    </main>

<script type="module">
    // Nothing here decodes video. Refresh POSTs 'snapshot', the proxy has
    // ffmpeg pull one frame from the camera's RTSPS stream, replaces the
    // previous still with a new randomly named one, and we point the <img> at
    // the filename it returns. A grab normally takes 4 to 6 seconds. Key
    // handling and the unlock call are unchanged from ../index.html.
    import { SHOT_RE, explainFailure, countdown } from './logic.js';

    const STORAGE_KEY = '_dk';
    const ENDPOINT = '../../../app/proxys/vrata.php';
    const REQUEST_TIMEOUT_MS = 20000;
    const SNAPSHOT_TIMEOUT_MS = 75000;  // worst case: three slow grabs on the server
    const REFRESH_DELAY_MS = 10000;     // after Odpri, wait this long, then grab a fresh still

    const $ = (id) => document.getElementById(id);
    const keyView = $('keyView'), actionView = $('actionView');
    const keyForm = $('keyForm'), keyInput = $('keyInput');
    const openBtn = $('openBtn'), openLabel = $('openLabel'), forgetBtn = $('forgetBtn');
    const refreshBtn = $('refreshBtn'), refreshIcon = $('refreshIcon'), refreshLabel = $('refreshLabel');
    const statusMsg = $('statusMsg');
    const doorImg = $('doorImg'), frameOverlay = $('frameOverlay'), frameSpinner = $('frameSpinner'), frameMsg = $('frameMsg');
    const errorCard = $('errorCard'), errTitle = $('errTitle'), errDetail = $('errDetail'), errHint = $('errHint'), errCode = $('errCode');
    const countdownBox = $('countdown'), countdownNum = $('countdownNum');
    const countdownTrack = $('countdownTrack'), countdownBar = $('countdownBar');

    let inFlight = false;
    let capturing = false;
    let countdownTimer = null;

    const safeGetKey = () => { try { return localStorage.getItem(STORAGE_KEY); } catch { return null; } };
    const safeSetKey = (v) => { try { localStorage.setItem(STORAGE_KEY, v); return true; } catch { return false; } };
    const safeClearKey = () => { try { localStorage.removeItem(STORAGE_KEY); } catch {} };

    // The overlay carries either the spinner or a message, never both.
    const setOverlay = (text) => {
        frameMsg.textContent = text || '';
        frameSpinner.classList.add('hidden');
        frameOverlay.classList.toggle('hidden', !text);
    };
    const setBusy = () => {
        frameMsg.textContent = '';
        frameSpinner.classList.remove('hidden');
        frameOverlay.classList.remove('hidden');
    };

    // The overlay gets the short title; the card underneath says why.
    const showError = (card) => {
        setOverlay(card.title);
        errTitle.textContent = card.title;
        errDetail.textContent = card.detail || '';
        errHint.textContent = card.hint || '';
        errCode.textContent = card.code || '';
        errDetail.classList.toggle('hidden', !card.detail);
        errHint.classList.toggle('hidden', !card.hint);
        errorCard.classList.remove('hidden');
    };
    const clearError = () => errorCard.classList.add('hidden');

    // Only ever accept a filename the server just handed us.
    const showShot = (file) => {
        if (!SHOT_RE.test(file || '')) return false;
        doorImg.src = file;
        doorImg.classList.remove('hidden');
        return true;
    };

    doorImg.addEventListener('error', () => showError({
        title: 'Slike ni bilo mogoče naložiti.',
        detail: 'The server saved the photo, but this browser could not load it.',
        hint: 'The shots folder may not be readable over the web. Reload the page; if it persists, check the folder permissions on the server.',
        code: 'image_load_failed',
    }));

    const showView = (which) => {
        keyView.classList.toggle('hidden', which !== 'key');
        actionView.classList.toggle('hidden', which !== 'action');
        if (which === 'key') {
            keyInput.value = '';
            setTimeout(() => keyInput.focus(), 0);
        }
    };

    // The key is sent in the JSON body of a POST, never in the URL: query
    // strings leak into logs/history/Referer and a GET would let link-preview
    // and prefetch bots trip the door (SEC-03). credentials:'same-origin' so
    // the session cookie flows, letting a signed-in user with the vrata role
    // work even without a key.
    //
    // Always resolves: { ok, status, body, text } for any answer (body is null
    // when it was not JSON, e.g. a host's own error page), or
    // { timedOut } / { offline } when no answer came.
    const request = async (payload, timeoutMs) => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
            const res = await fetch(ENDPOINT, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ...payload, key: safeGetKey() || '' }),
                credentials: 'same-origin',
                cache: 'no-store',
                redirect: 'error',
                referrerPolicy: 'no-referrer',
                signal: controller.signal,
            });
            const text = await res.text();
            let body = null;
            try { body = JSON.parse(text); } catch {}
            return { ok: res.ok, status: res.status, body, text };
        } catch (err) {
            return err && err.name === 'AbortError' ? { timedOut: true, timeoutMs } : { offline: true };
        } finally {
            clearTimeout(timer);
        }
    };

    // Only the proxy's own refusal means the key is wrong. A 403 page from
    // the host's firewall must not wipe a good key off the device.
    const keyRejected = (r) => (r.status === 401 || r.status === 403)
        && r.body && ['forbidden', 'auth_required'].includes(r.body.error);

    const tooMany = {
        title: 'Preveč poskusov.',
        detail: 'Too many wrong keys from this network in the last 15 minutes.',
        hint: 'Wait a few minutes, then try again.',
        code: 'too_many_attempts · HTTP 429',
    };

    const setStatus = (text, tone) => {
        statusMsg.textContent = text || '';
        statusMsg.className = 'mt-3 text-sm text-center min-h-[1.25rem] break-words ' + (
            tone === 'ok'  ? 'text-emerald-400' :
            tone === 'err' ? 'text-red-400'     :
                             'text-neutral-400'
        );
    };

    const capture = async () => {
        if (capturing) return;
        capturing = true;
        refreshBtn.disabled = true;
        refreshIcon.classList.add('animate-spin');
        refreshLabel.textContent = 'Zajemam…';
        setBusy();

        try {
            const r = await request({ action: 'snapshot' }, SNAPSHOT_TIMEOUT_MS);
            if (keyRejected(r)) {
                safeClearKey();
                showView('key');
                return;
            }
            if (r.status === 429) return showError(tooMany);
            if (!r.ok || !r.body || !showShot(r.body.file)) return showError(explainFailure(r));

            clearError();
            setOverlay(r.body.blank ? 'Kamera se še prebuja. Poskusi znova.' : '');
        } finally {
            capturing = false;
            refreshBtn.disabled = false;
            refreshIcon.classList.remove('animate-spin');
            refreshLabel.textContent = 'Osveži';
        }
    };

    const stopCountdown = () => {
        clearInterval(countdownTimer);
        countdownTimer = null;
        countdownBox.classList.add('hidden');
        countdownTrack.classList.add('hidden');
        countdownBar.classList.remove('is-draining');
    };

    // The number is recomputed from the clock on every tick, so a late or
    // throttled timer never shows a wrong count or skips the refresh. If a
    // grab is already running when the wait ends, hold until it finishes and
    // take the post-unlock still after it, not instead of it.
    const startCountdown = () => {
        stopCountdown();
        const startedAt = Date.now();
        countdownBox.classList.remove('hidden');
        countdownTrack.classList.remove('hidden');
        countdownBar.style.animationDuration = REFRESH_DELAY_MS + 'ms';
        void countdownBar.offsetWidth;   // restart the bar if Odpri is pressed again
        countdownBar.classList.add('is-draining');

        const tick = () => {
            const c = countdown(Date.now() - startedAt, REFRESH_DELAY_MS);
            countdownNum.textContent = String(c.secondsLeft);
            if (!c.done) return;
            countdownBox.classList.add('hidden');
            countdownTrack.classList.add('hidden');
            if (capturing) return;
            stopCountdown();
            capture();
        };
        tick();
        countdownTimer = setInterval(tick, 100);
    };

    keyForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const v = keyInput.value.trim();
        if (!v) return;
        if (!safeSetKey(v)) {
            setStatus('Could not save key on this device.', 'err');
            return;
        }
        keyInput.value = '';
        showView('action');
        setStatus('', null);
        capture();
    });

    forgetBtn.addEventListener('click', () => {
        stopCountdown();
        safeClearKey();
        setStatus('', null);
        showView('key');
    });

    // Osveži during the countdown skips the rest of the wait.
    refreshBtn.addEventListener('click', () => {
        stopCountdown();
        capture();
    });

    openBtn.addEventListener('click', async () => {
        if (inFlight) return;
        inFlight = true;
        openBtn.disabled = true;
        openLabel.textContent = 'Odpiranje...';
        setStatus('', null);

        try {
            const r = await request({}, REQUEST_TIMEOUT_MS);
            if (keyRejected(r)) {
                stopCountdown();
                setStatus('Key rejected.', 'err');
                safeClearKey();
                showView('key');
                return;
            }
            if (r.status === 429) return setStatus('Too many attempts. Wait a few minutes.', 'err');
            if (!r.ok) {
                const card = explainFailure(r);
                return setStatus([card.title, card.detail, card.hint].filter(Boolean).join(' '), 'err');
            }
            setStatus('Unlocked.', 'ok');
            startCountdown();
        } finally {
            inFlight = false;
            openBtn.disabled = false;
            openLabel.textContent = 'Odpri';
        }
    });

    // The server already rendered the newest still, so there is something on
    // screen while this fresh grab runs.
    if (safeGetKey()) {
        showView('action');
        capture();
    } else {
        showView('key');
    }
</script>
</body>
</html>
