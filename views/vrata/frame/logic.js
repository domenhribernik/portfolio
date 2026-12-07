// Decisions behind the frame page's error card and diagnostics checklist,
// kept free of the DOM so tests/vrata-frame-logic.test.mjs can hold them.
//
// The server (app/proxys/vrata.php) answers every failure with
// { error, stage, detail, hint }: which layer broke, what happened there and
// what to do. This file only turns that, or the absence of it, into what the
// card shows. There is no console in the car, so the card is the diagnosis.

export const SHOT_RE = /^shots\/shot-[0-9a-f]{32}\.jpg$/;

// Short Slovenian headlines over the server's English detail and hint.
// Anything unmapped still shows its raw code rather than a shrug.
export const TITLES = {
    stream_failed:         'Kamera ni vrnila povezave.',
    token_failed:          'Tuya ni sprejela prijave.',
    unlock_failed:         'Tuya ni potrdila odpiranja.',
    not_configured:        'Strežniku manjkajo nastavitve.',
    camera_not_configured: 'Kamera ni nastavljena.',
    capture_failed:        'Zajem slike ni uspel.',
    exec_disabled:         'Strežnik ne sme zaganjati programov.',
    ffmpeg_missing:        'Na strežniku ni ffmpeg.',
    ffmpeg_not_executable: 'ffmpeg na strežniku ni izvršljiv.',
    ffmpeg_bad_binary:     'Naložena datoteka ni ffmpeg.',
    ffmpeg_truncated:      'ffmpeg ni bil v celoti naložen.',
    ffmpeg_wrong_arch:     'ffmpeg je za napačen procesor.',
    write_failed:          'Slike ni bilo mogoče shraniti.',
    php_time_limit:        'Strežnik je prekinil zahtevo (časovna omejitev).',
    php_fatal:             'PHP se je zrušil.',
};

/** Visible text of an HTML error page, trimmed for a card. */
export function textSnippet(text, max = 160) {
    const plain = String(text || '')
        .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    return plain.length > max ? plain.slice(0, max - 1) + '…' : plain;
}

/**
 * What the error card says for one failed request.
 *
 * @param {object} f
 * @param {number} [f.status]   HTTP status, when a response arrived
 * @param {object} [f.body]     parsed JSON body, when it was JSON
 * @param {string} [f.text]     raw body, when it was not
 * @param {boolean} [f.timedOut]
 * @param {number} [f.timeoutMs]
 * @param {boolean} [f.offline] the fetch itself failed
 * @returns {{title:string, detail:string, hint:string, code:string}}
 */
export function explainFailure(f) {
    if (f.timedOut) {
        return {
            title: 'Zajem je potekel.',
            detail: `No answer from the server within ${Math.round((f.timeoutMs || 0) / 1000)} s.`,
            hint: 'The server may still be waiting on the camera. Run Diagnostika to see which step is slow.',
            code: 'client_timeout',
        };
    }
    if (f.offline) {
        return {
            title: 'Ni povezave s strežnikom.',
            detail: 'The request never got an answer: this device is offline, or the site is unreachable.',
            hint: 'Check the internet connection, then try again.',
            code: 'network_error',
        };
    }

    const body = f.body && typeof f.body === 'object' ? f.body : null;
    if (body && body.error) {
        const code = [body.error, body.reason, body.stage, f.status ? 'HTTP ' + f.status : '']
            .filter((x, i, all) => x && all.indexOf(x) === i)
            .join(' · ');
        return {
            title: TITLES[body.error] || `Napaka: ${body.error}`,
            detail: body.detail || '',
            hint: body.hint || '',
            code,
        };
    }

    // No JSON: something in front of PHP answered, or PHP died before it could.
    const snippet = textSnippet(f.text);
    const status = f.status || 0;
    let hint = '';
    if (status === 502 || status === 503 || status === 504) {
        hint = 'This came from the web server in front of PHP, not from the app: usually the request ran longer than the host allows. Run Diagnostika.';
    } else if (status >= 500) {
        hint = 'PHP failed before it could answer. Run Diagnostika; if it fails the same way, the PHP error log in the hosting panel has the reason.';
    } else if (status === 404) {
        hint = 'app/proxys/vrata.php is not on the server: the deploy has not run, or it went to another folder.';
    }
    return {
        title: 'Strežnik je vrnil nepričakovan odgovor.',
        detail: `HTTP ${status || '?'}` + (snippet ? `: ${snippet}` : ', empty body.'),
        hint,
        code: status ? 'HTTP ' + status : 'no_json',
    };
}

const mb = (bytes) => (bytes / 1048576).toFixed(1) + ' MB';

/**
 * The diagnostics checklist, walking outward from PHP to the camera.
 * Each row is { label, state: 'ok' | 'fail' | 'skip', note }.
 */
export function diagRows(r) {
    const rows = [];
    const add = (label, state, note = '') => rows.push({ label, state, note });
    const php = r.php || {};
    const ff = r.ffmpeg || {};
    const up = r.bundled || {};

    add('PHP sme zaganjati programe', php.exec ? 'ok' : 'fail',
        php.exec ? `PHP ${php.version || ''}`.trim()
                 : 'exec() is disabled' + ((php.disabled_process_functions || []).length
                     ? ': ' + php.disabled_process_functions.join(', ') : ''));

    if (up.present) {
        add('Naložena datoteka ffmpeg', up.problem ? 'fail' : 'ok',
            up.problem ? up.problem.detail : `${up.path}, ${mb(up.bytes || 0)}, ${up.perms || ''}`.replace(/, $/, ''));
    } else {
        add('Naložena datoteka ffmpeg', ff.bin ? 'skip' : 'fail',
            ff.bin ? 'not needed, another ffmpeg is in use' : `nothing at ${up.path || 'app/bin/ffmpeg'}`);
    }

    if (ff.bin && !ff.problem) {
        add('ffmpeg se zažene', 'ok', ff.version || ff.bin);
        add('ffmpeg zna TLS in RTSP', ff.tls && ff.rtsp ? 'ok' : 'fail',
            ff.tls && ff.rtsp ? 'rtsps:// supported'
                : [ff.tls ? '' : 'no TLS', ff.rtsp ? '' : 'no RTSP'].filter(Boolean).join(', '));
    } else {
        add('ffmpeg se zažene', php.exec ? 'fail' : 'skip', ff.problem ? ff.problem.detail : '');
    }

    const st = r.storage || {};
    add('Mapa za slike', st.writable ? 'ok' : 'fail',
        st.writable ? st.dir : `${st.dir || 'shots'} is not writable`);

    const tuya = r.tuya || {};
    add('Tuya oblak', tuya.ok ? 'ok' : 'fail', tuya.ok ? 'token and stream allocated' : tuya.detail || '');

    if (r.host) {
        const ips = [...((r.dns && r.dns.a) || []), ...((r.dns && r.dns.aaaa) || [])];
        add('DNS strežnika kamere', ips.length ? 'ok' : 'fail', ips.length ? r.host : `cannot resolve ${r.host}`);
        const probe = (r.tcp && r.tcp[String(r.port)]) || {};
        add(`Povezava do kamere (port ${r.port})`, probe.ok ? 'ok' : 'fail',
            probe.ok ? `${probe.ms} ms` : probe.error || 'no answer');
    }

    const cap = r.capture;
    if (cap) {
        add('Zajem slike', cap.stopped_at === null ? 'ok' : 'fail',
            cap.stopped_at === null
                ? `${Math.round((cap.jpeg_bytes || 0) / 1024)} kB in ${cap.ms} ms`
                : cap.detail || `stopped at ${cap.stopped_at}`);
    } else {
        add('Zajem slike', 'skip', 'not attempted');
    }
    return rows;
}
