# app/proxys

External API proxies (to hide API keys from the client) and small server-side endpoints.

Anything here that authenticates by cookie must **not** send `Access-Control-Allow-Origin: *`
(invalid with credentials, and dangerous). All consumers are same-origin.

## The catalogue

| File | What it does |
|---|---|
| `apod-proxy.php` | NASA Astronomy Picture of the Day, mapped by `apod-source.php` |
| `otd-proxy.php` | On This Day |
| `tabs-proxy.php` | Songsterr tab search for [views/music](../../views/music/); Songsterr has no CORS. 30-day cache in `app/cache/tabs-cache.json` |
| `stats-proxy.php` | Codebase line/file counts for the homepage stat |
| `vrata.php` | Backend for the private `vrata` door/camera tool |
| `tarok.php`, `flowers.php` | Share-link stores for the tarok scorekeeper and the flowers bouquets |
| `download.php` | Backend for the local-only [views/download](../../views/download/) ripper (never deployed) |
| `contact.php` | Public homepage contact form |
| `map-config.php` | Prints `CARTO_KEY` from `.env` as `window.CARTO_KEY` for [components/map-tiles.js](../../components/map-tiles.js). Not a tile proxy: CARTO's terms forbid server-side tile fetching, so the key is public by nature |
| `language-mcp.php` | MCP server (Streamable HTTP, stateless JSON-RPC) letting an AI save lesson **drafts** for [views/language](../../views/language/). Bearer-token auth, not the cookie. See [views/language/CLAUDE.md](../../views/language/CLAUDE.md) |

## Per-endpoint notes worth knowing before you edit

**`stats-proxy.php`** excludes dev tooling (`.claude/`, `tests/`, `tools/`) so the public
number means "code the site is built from". It is cached **per day AND per counting-rules
version**, so changing the rules corrects the public number on the first request after
deploy instead of waiting out the day. Bump the version stamp when you change what counts.

**`apod-proxy.php`** reads the science.nasa.gov WordPress feed first (keyless; APOD moved
there and `apod.nasa.gov` day pages now 301 to its landing page). `api.nasa.gov/planetary/apod`
has timed out for every key, `DEMO_KEY` included, since late November 2026 while the
gateway's other endpoints answer, so it is only the fallback. The post body is loose HTML
read by its labels ("Explanation:", "Tomorrow's picture:", "Credit & Copyright"), which
come with or without colons; `apod-source.php` holds that mapping, tested in
`apod-source.test.php` and checked against 60 real posts when written. The cache file must
be writable by Apache's user, or every visit refetches (it logs that).

**`tarok.php` / `flowers.php`** store each item as a JSON file under `app/cache/<name>/`
and prune anything older than 7 days on every save. **No auth**, share links are public
by design.

**`download.php`** shells out to yt-dlp/ffmpeg, writing media plus JSON sidecars to
`app/cache/download/`, pruned after 3 hours. That directory **must pre-exist
world-writable**: Apache's daemon user cannot create directories under `app/cache/`.

**`contact.php`** validates a POSTed name/email/message mirroring
`views/homepage/contact-logic.js`, stores a durable row in `contact_messages`, and fires a
best-effort Telegram alert via `TELEGRAM_BOT_TOKEN` / `TELEGRAM_CHAT_ID`. No auth; a
hidden `website` honeypot silently drops bots. Delivery is **intentionally
Telegram-not-email**, the host has no MTA. Page logic:
`views/homepage/contact-form.js`.

**`vrata.php`**'s `snapshot` action captures a still server-side because the Tesla browser
only paints video while parked (`views/vrata/frame` shows it as a plain `<img>`). **The
stream type is the whole trick.** Tuya allocates HLS and FLV on port 8080 and RTMP on
1935, which prod's egress firewall refuses, but RTSP comes back as `rtsps://` on **443**,
so `snapshot` and `diag` allocate `rtsp` and ffmpeg reads it directly (`-rtsp_transport
tcp`). Only the live page's `stream` action stays on HLS, because the visitor's browser
plays that, not the server. HLS also opens with ~6 s of black 1080p placeholder; RTSP's
first frame is already the real picture. The `diag` action (same auth, POST
`{"action":"diag"}`) reports DNS, a TCP probe of the stream port, whether ffmpeg has the
`tls` protocol and `rtsp` demuxer that `rtsps://` needs, and one real grab, which is the
only way to tell those apart on a host with no shell. ffmpeg echoes the signed stream URL
in its errors, so everything returned goes through `vrata_redact()`.

**Every vrata failure is `{error, stage, detail, hint}`** (via `vrata_fail()`), because the
response is the only diagnostic channel: the frame page prints all of it and has a
Diagnostika button that renders `diag` as a checklist (logic in
`views/vrata/frame/logic.js`). Keep that shape when adding a failure. `vrata_explain_grab()`
maps ffmpeg's exit code and output to a `reason` and decides whether a retry could help;
`vrata_check_binary()` reads the uploaded `app/bin/ffmpeg`'s ELF header to name a wrong
file, a wrong CPU or a cut-short upload before anything runs it. `diag` still answers when
Tuya fails, so the local layers stay visible. Prod has no system ffmpeg: it is uploaded by
hand to `app/bin/ffmpeg` (gitignored, never touched by the deploy).

**`language-mcp.php`** must never gain a publish tool: an AI only ever writes a draft,
and a signed-in author publishes from the page. Apache can drop the `Authorization`
header before PHP sees it (prod's `.htaccess` is untracked), so the endpoint also reads
`REDIRECT_HTTP_AUTHORIZATION`, `getallheaders()` and an `X-Language-Token` header. It
re-checks the `author` role on every call, so revoking the role kills all of that
person's tokens at once.

Dead ends, do not retry: Tuya's `/v1.0/cameras/{id}/actions/capture` returns a command
`sn` and delivers the image over Pulsar (port 7285, blocked). The end-user variant
(`/v1.0/end-user/ipc/{id}/capture/allocate` + `/resolve`, polled over 443 with an `sk-`
key from tuya.ai) accepts the request, but this camera never uploads (`OBJECT_NOT_READY`
for 85 s, tried 2026-11-30), almost certainly because it has no Tuya cloud storage plan;
the project token is rejected there (1010).

## Privacy convention

Endpoints that record a submitter's IP store only `ip_hash` (daily-salted sha256), never a
raw address, and never return it to any client. Precedents: `contact_messages`,
`pricing_quotes`.

## Tests

`flowers-share.test.php`, `download.test.php`, `stats-proxy.test.php`, `contact.test.php`,
`vrata.test.php`, `apod-source.test.php`, `map-config.test.php`. See [tests/CLAUDE.md](../../tests/CLAUDE.md).
