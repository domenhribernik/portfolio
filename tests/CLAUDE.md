# tests

Zero-dependency suites. No npm packages, no framework, keeping the repo's no-build-system
rule. The root `package.json` is **only** a `"type": "module"` marker so node parses `.js`
ES modules; never add dependencies to it.

```bash
node --test tests/                              # all JS unit suites
/opt/lampp/bin/php tests/<name>.test.php        # one PHP integration suite
python3 tests/stocks-sync-py.test.py            # the cron wrapper
```

On Windows the bare directory form fails, use `node --test "tests/**/*.test.mjs"`, and run
the PHP suites with `C:\xampp\php\php.exe`. They spawn whatever interpreter runs them.

## Conventions that transfer to new suites

- **Name browser-imported modules `.js`, not `.mjs`.** Apache serves `.mjs` without a MIME
  type and browsers block it. Test files themselves are `.test.mjs` (never loaded by a
  browser).
- **Extract before you test.** When a view's script grows non-trivial decision logic, pull
  it into a DOM-free `logic.js` the page imports, and test that here, rather than leaving
  it tangled in DOM code.
- **A classic script is testable too.** `back-link.test.mjs` cannot import
  `components/back-link.js` (no exports, loaded with a bare `<script src>`), so it runs the
  real file in a `node:vm` context against stub `document` / `history` / `location` globals
  and drives the listeners it registered. Reach for this only when a file genuinely cannot
  be a module; `logic.js` extraction is still the first answer.
- **The prod-DB guard.** PHP suites that need a database boot a PHP built-in server with
  `DB_*` env overrides pointing at the LOCAL scratch DB (`127.0.0.1` / `portfolio`). Those
  overrides make `database.php` skip `app/.env`, which points at the **remote production
  database**. This is the single most important thing to preserve when writing a new PHP
  suite: without it, a test run writes to prod.
- **Fixture users.** Suites with the guard require the seeded `admin@test.local` and
  `guest@test.local` users with their known session tokens in the local DB.
- **Clean up after yourself.** Teardown deletes only what the run created, usually via an
  id baseline taken at setup, so a scratch DB with real data survives a run.

## PHP integration suites

| Suite | Covers | Non-obvious setup |
|---|---|---|
| `dashboard-controller.test.php` | Shelf semantics (picked AND permitted, dormant rows), `?shelf=1` add/remove, `?manage=1` picker, `is_default` seeding, `PUT ?layout=1` (temp-id reconciliation via `created`, cross-user folder refs rejected 400, empty-folder dissolve vs. survival with a dormant member) | Setup migrates/creates the `dashboard_*` schema idempotently, RENAMEing from the old `hub_*` tables if present, so it runs against a fresh, pre-rework, or migrated scratch DB. Seeding is called in-process, the Google signup flow cannot run without a real ID token |
| `admin-roles.test.php` | The "All users" bulk grant (`user_id: "all"`): active users only, held roles never overwritten, `granted` count, guards | |
| `stocks-controller.test.php` | The `requireProjectRole('stocks')` gate on every branch, overview payload, history, per-user CRUD with cross-user 404s, dividend calendar | Quote assertions use throwaway TSTX/TSTY/TSTZ instruments, so real synced rows never break it |
| `stocks-sync.test.php` | Price upserts and idempotence, new-listing discovery, segment filtering, the once-per-market-day alert throttle (`last_fired_date`), staleness TTL, graceful failure, backfill | A **second** built-in server runs `fixtures/ljse-stub.php`, a fake ljse.si + Telegram driven by scenario JSON the suite writes. A missing scenario file doubles as the exchange-down case. Seams: `LJSE_BASE_URL`, `TELEGRAM_API_BASE`, `STOCKS_SYNC_TTL` |
| `medication-controller.test.php` | `requireAdmin()` on every branch (a signed-in non-admin is 403 on **reads** too), medication CRUD with soft-delete reads, the shared validation rules as 422s, the idempotent `PUT ?resource=dose` toggle, slots outside a medication's schedule | Applies `medication-model.sql` if absent; dose rows cascade off the medications, so an id baseline on `medication_meds` cleans up both tables | `pricing-controller.test.php` | Public POST create, IP privacy (stores only `ip_hash`, never returned), admin-gated list and hard DELETE | id-baseline teardown |
| `contact.test.php` | Accept+persist, per-field 422s, over-length caps, 405/400 guards, honeypot silent-drop | Leaves `TELEGRAM_*` unset, making the alert a no-op. Creates `contact_messages` if absent |
| `rocks-controller.test.php` | GET and per-rock actions stay public, destructive `clear` is admin-gated, no wildcard CORS | Backs up and restores `app/data/rocks.json` |
| `iliana-photos-controller.test.php` | Public reads, writes gated by `requireProjectRole('iliana', 'editor')`, `added_by` derived from the session (body values ignored, spoof-tested) | Real multipart upload through `ImageService`, **needs GD**; asserts the file appears on and disappears from disk |
| `music-controller.test.php` | Public reads, writes gated by `requireProjectRole('music', 'editor')`, analysis concurrency lock (fresh → 429, stale ignored) | Seam `MUSIC_ANALYSIS_LOCK`. Cases stop at the gate/lock/validation, so no Python or ffmpeg ever runs |
| `vrata.test.php` | The SEC-03 contract: POST-only (bare GET → 405), key from the JSON body only (URL key ignored), same-origin + content-type backstops, per-IP rate limiting, session-role bypass, happy-path unlock/stream. Then the snapshot: it allocates `rtsp`, never `hls` (8080 is blocked on prod), keeps exactly one still, never echoes the signed stream URL in errors, and refuses a `file://` URL before ffmpeg runs. Every failure carries `stage`/`detail`/`hint` (Tuya refusals with their code, a dead stream with its `reason`), and bad uploads of the ffmpeg binary (zip, `.tar.xz`, Windows exe, cut short, wrong CPU, missing) are each named | A **third** server on port **8972** has no ffmpeg and `VRATA_FFMPEG_BUNDLED` pointed at a file the suite rewrites per case (skipped where a system ffmpeg sits at a hard-coded path). The stub's scenario file also takes `token_denied` and `offline`. A **second** server runs `fixtures/tuya-stub.php`, a fake Tuya that logs every call, with `TUYA_BASE_URL` pointed at it, so no real door is touched and denied requests can be asserted to reach Tuya **zero** times. The stub cannot serve RTSP, so an `rtsp` allocation gets an http URL to a short clip; a scenario file (`TUYA_STUB_SCENARIO`) makes it hand back a dead or `file://` URL instead. The capture cases skip without ffmpeg (`FFMPEG_BIN`, or `where ffmpeg` on Windows). Seams: `VRATA_MAX_ATTEMPTS`, `VRATA_ATTEMPT_WINDOW`, `VRATA_ATTEMPTS_FILE`, `VRATA_SNAPSHOT_DIR` |
| `list-controller.test.php` | The two contracts of the shared lists: A LIST IS PRIVATE TO ITS GRANTS (a member without a grant is 403 on reads and writes and never sees the name in any listing) and ATTRIBUTION COMES FROM THE SESSION (spoofed `added_by` / `checked_by` in the body are ignored on create and patch). Then label CRUD and the closed kind set, the cross-collection label rejection, archive-on-clear with text snapshots, the 24h auto-archive, history paging, and the poll version bumping on a same-second check | Port **8965**. Setup applies `list-model.sql` on a fresh DB or `seeds/list-rework-2026-09.sql` on a pre-rework one, so running the suite against an old scratch DB **rehearses the production migration**. The auto-archive is tested by backdating `checked_at`, never by sleeping |
| `workout-controller.test.php` | Per-user rows, soft-delete reads, type immutability | |
| `beseda-controller.test.php` | The streak merge (re-upload is idempotent, a merge adds rather than replaces), `requireLogin` on both verbs, day validation (junk skipped without failing the request, today+1 allowed, far future and ancient dropped), cross-user isolation | Creates `beseda_activity` if absent. No project row or role: the feature is open to anyone, so there is no gate to test |
| `flowers-share.test.php` | Save/load/validation/pruning of the share endpoint | **No database.** Boots against the repo root, unlinks everything it created in `app/cache/flowers/` |
| `download.test.php` | Graceful 503s, health booleans, URL validation, ffmpeg fail-fast, full prepare/file/cleanup lifecycle, python3 fallback, per-host cache cap | **No network, no yt-dlp, no ffmpeg, no DB.** Boots once per host flavor with `YTDLP_BIN` / `FFMPEG_BIN` / `DOWNLOAD_CACHE_MAX_MB` injected: dead paths, `/bin/false`, generated shell and python stubs, a `disable_functions=exec` boot |
| `stats-proxy.test.php` | Exact per-extension counting, dev-tooling exclusions, same-day cache, the version stamp that busts it | **No database.** `STATS_ROOT` / `STATS_CACHE` point at a generated fixture tree; the proxy reads them via `getenv()` for exactly this reason |
| `trips-controller.test.php` | The three rules Trips rests on: A TRIP IS PRIVATE TO ITS MEMBERS (an outsider's 404 is indistinguishable from no trip, the raw bytes are grepped for the name, and that includes the photo bytes served through the controller), EVERY CREATE IS IDEMPOTENT BY ITS UUID (a replayed upload returns the same row and stores no second file) and A DELETED THING STAYS DELETED (a queued create for a tombstoned uuid gets 410). Then the role matrix, invite links (only the hash stored, reset and remove stop a rejoin), the showcase (no traveller names, admin only), the images endpoint refusing to list or delete trip photos, and account deletion purging files while leaving the person's photos in other people's trips unattributed | Port **8968**. Applies `trips-model.sql` from the real file. Creates a third user `tripstest-c@test.local` (token 64 x 'c') and deletes it through `delete-account`. Boots with `TRIPS_QUOTA_BYTES=400000` so the quota is reachable with one noisy GD image. Needs GD; writes to and cleans `assets/uploads/trips/` |
| `battleship-controller.test.php` | The two rules the game rests on: A FLEET IS A SECRET (the raw bytes of every payload are grepped for the other fleet, during placement, mid battle and after the verdict) and THE SERVER OWNS BOTH PLOTS (a body reporting its own hits, bank, plot and outcome is read straight past). Then the chain (an aimed hit or popped buoy keeps the turn, area fire never does), the unlock ladder, sonar privacy, the barrage not surveying while the charge does, the behind bonus, buoys, repositioning, the verdict and rematch, seat reclaim, abandonment | Port **8963**. Applies `battleship-model.sql` itself. `arm()` forces a seat's salvage and scuttles its own hulls, because most tools are gated on your own wrecks and a legitimately reached test state would take forty turns to set up. Reclaim is tested by backdating `last_seen` rather than sleeping |
| `wishlist-controller.test.php` | The three rules of the wish list: ANYONE CAN CLAIM, ONLY THE TOKEN CAN UNCLAIM (the raw bytes of every read are searched for the stored hash and the token), ONLY EDITORS CHANGE THE LIST (admin or the `write` role; signed out 401, anyone else 403) and A GUEST NEVER LOADS A THIRD-PARTY PICTURE (a saved `image_url` becomes a local JPEG, WebP included; the fetcher refuses private, loopback and IPv6-loopback addresses and redirects to them; tracking pixels are refused). Then the race-safe quantity, the honeypot, soft delete and restore, `source_key` idempotence, the Amazon captcha and URL fallback, and the poll version | Ports **8969** and **8970**: the second runs `fixtures/wishlist-shop-stub.php`, a fake shop, and `WISHLIST_FETCH_ALLOW=127.0.0.1:8970` lets exactly that host through the SSRF guard so the other refusals stay live in the same boot. Boots with `-d extension=gd` when GD is not loaded (it is commented out in XAMPP's php.ini), and in that case also boots the app WITHOUT GD on port **8971** to hold the stock-XAMPP case: the item saves, its picture does not, and the warning names GD. The stub's `/flaky.jpg` hangs once to test the fetcher's single retry. Applies `images-model.sql` and `wishlist-model.sql` if absent |

## Python

`beseda-build.test.py` unit-tests the content pipeline `tools/beseda/build.py`: the
orthography fold (Wiktionary stores Slovene participles in a pronunciation spelling, and
folding it wrong silently strips the gloss off every past tense in the corpus), lookup
precedence when one spelling is several words, and the append-only merges that stop a
rebuild from re-dating a word someone already saw. Stdlib `unittest`, no network and no
large fixtures. The generated output is checked separately by `beseda-data.test.mjs`.

`music-analysis-py.test.py` unit-tests the analysis engine `app/scripts/music_analysis.py`
from synthesized audio: chord progressions rendered as plucked strings over a drum bed, so
the key, the loop and the tempo are known exactly. Covers the parts that were silently
wrong before (a relative pair told apart by structure, N.C. meaning "nothing is playing"
rather than "dense mix", loop detection surviving a seventh relabelled mid-song, a
third-less chord not claiming a mode) plus the payload contract the analysis page reads.
Stdlib `unittest` + numpy, no audio files, ~30s.

`music-corpus-py.test.py` is the accuracy corpus and is **opt-in**: `MUSIC_CORPUS=1`,
because it decodes the whole local track library (~20s) and needs ffmpeg plus the MP3s.
Ground truth is in `fixtures/music-corpus.json`, written from published chord charts and
**never from the analyzer's own output** (that would be a test that can only agree with
itself). Assertions are hit rates, not per-song, so one oddly mastered recording cannot
wedge the build while a regression still fails it. A song whose key cannot be settled
independently is left out of the file rather than guessed at.

`stocks-sync-py.test.py` unit-tests the cron wrapper `app/scripts/stocks-sync.py`: secret
scrubbing (the report lands in the web root, so redaction is a **security property**), PHP
binary choice (newest 8+ with `pdo_mysql` wins, 7.x never), and log trimming. Stdlib
`unittest`, no dependencies, no network, no DB. Sync *behaviour* belongs to
`stocks-sync.test.php` instead.

### list

`list-logic.test.mjs` holds the decisions a person sees the consequence of in a shop: that
a shop filter keeps items naming no shop (hide those and you go home without them), that
the list walks in store order with unplaced items last, that only labels still in play
become filter chips, and that a remembered filter survives a reload that has not loaded
its items yet. It also greps the PHP twice, for the two rules that exist in both
languages: `nameKey` (drift there splits "Mleko" and "mleko" in the history) and the
default label vocabulary.

`list-page.test.mjs` is the one **browser** suite: the real page in headless Chrome at
phone size, driven over the DevTools protocol with Node 22's global `WebSocket` (still no
dependencies). A Node server serves the repo and answers the auth and list controllers from
in-memory fixtures, so there is **no PHP and no database** and no route to prod. It holds
what only a render can get wrong: picking a list actually switches, no field is under 16px
(iOS focus zoom), and rows sit on one measured grid. It **skips with a reason** when there
is no Chrome (`CHROME_BIN` overrides the lookup), no global `WebSocket` (CI's Node 20), or
no network for the Tailwind CDN. Note that Node 22 rejects the bare `node --test tests/`
directory form; use the glob.

### bearing

`bearing-logic.test.mjs` holds the instrument. Two tests are the point of the
suite: bracketing at half power must beat naive peak-reading by 2x, and a
badly set gate must be worse than not bracketing at all. If either stops being
true the instrument has stopped being a skill and is back to being a dice roll.
Two more guard the SNR gate, without which the loudest noise sample counts as a
lobe and the instrument reports a confident bearing off hiss. It also greps the
PHP for the constants that exist twice, in two homes: the valley's own
dimensions are in `app/controllers/bearing/valley.php`, everything else in
`bearing-controller.php`.

`bearing-sim.test.php` is the balance suite, and it holds the chain the whole
game rests on: bracket well, get a tight fix, see the animal's shape, predict
where she goes. It runs the real movement model over hundreds of seeds and plays
the intercept, measuring how far the call landed in metres. Two properties must
hold: **a night of half-power brackets lands more intercepts than the same night
of naive peak reads** (the instrument feeds the game), and **reading the shape
beats extrapolating in a straight line** (the behaviour profiles earn their
place). It also checks nothing walks off the plate, nothing freezes, and the
generator still makes ridges worth having. **No database and no server**: it
requires the two pure modules under `app/controllers/bearing/` and calls straight
into them, which is why neither may gain a side effect on include.

`bearing-controller.test.php` (port **8964**) holds the room rules: AN ANIMAL'S
SECRETS (the raw response bytes are searched for every collar's true cell, its
hidden profile, its den and its track, during the night and after it), A FORGED
COMMIT CHANGES NOTHING, and AN INTERCEPT NEEDS TWO SEATS (a call one player makes
and seconds alone must not be able to score, however good the guess). It also
runs a whole night to dawn. Note the deliberate non-secret: a sweep returns the
full 360-sample trace, because reading it is the game and there is no opponent to
cheat against.
### wishlist

`wishlist-logic.test.mjs` holds what a guest or editor sees the consequence of: whether an
item wanted twice is still open after one claim, that a claim held by this browser offers
Undo, that an item you just claimed stays put until the next visit (it would otherwise jump
out from under your thumb), what an editor may save (a link must be http(s), because it
becomes an href for every guest), how a shop title is cut to a name, and that forgotten
tokens are pruned. It also greps the controller for the four field caps that exist in both
languages.

