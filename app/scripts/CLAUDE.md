# app/scripts

Standalone cron/CLI scripts. These run **via cron or by hand, not from PHP**, with one
exception noted at the bottom.

## Telegram

`notify.py` sends an ad-hoc Telegram message from the command line, with `telegram.py` as
its helper.

## The exception: analyze_audio.py

`analyze_audio.py` (MP3 musical analysis for [views/music](../../views/music/), numpy +
ffmpeg) **IS** invoked from PHP, by `music-controller.php` via `exec()`.

**XAMPP `exec()` gotcha:** XAMPP's Apache exports `LD_LIBRARY_PATH=/opt/lampp/lib`, whose
bundled (ancient) libstdc++ breaks system binaries launched from PHP (`ffmpeg` fails with
`CXXABI` / `GLIBCXX` version errors). Any `exec()` of a system tool must strip it, e.g.
`exec('env -u LD_LIBRARY_PATH ...')`. `analyze_audio.py` strips it again before spawning
ffmpeg.
