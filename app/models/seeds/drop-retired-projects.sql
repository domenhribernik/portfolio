-- One-off teardown, 2026-12-11: removes what the retired projects left in the
-- database. The views, controllers, model files and tests are already gone
-- from the repo. Run manually in phpMyAdmin, on prod and on the local scratch
-- DB. Safe to re-run: every statement is IF EXISTS or a DELETE that finds
-- nothing the second time.
--
-- Retired: bearing, dnd, narek, peal, quizz, stocks, store (Everbloom),
-- tanken, trails, trips, wildflowers. Of those, only bearing, stocks, store,
-- tanken, trails and trips ever had tables; the rest were browser-only or
-- file-backed.
--
-- THIS DESTROYS DATA. Export first anything you might want back:
--   stocks_transactions, stocks_alerts, stocks_dividends  your LJSE portfolio
--   store_waitlist                                        Everbloom signups (emails)
--   trails_flights                                        recorded flights
--   trips, trips_places, trips_photos                     trip albums (the photo
--                                                         files themselves are in
--                                                         assets/uploads/trips/)
-- phpMyAdmin: select the tables, Export, SQL, Go.

-- ------------------------------------------------------------------
-- Bearing. Every child is foreign-keyed to bearing_rooms (and events to
-- players), so children go before the parent.
-- ------------------------------------------------------------------
DROP TABLE IF EXISTS bearing_events;
DROP TABLE IF EXISTS bearing_intercepts;
DROP TABLE IF EXISTS bearing_animals;
DROP TABLE IF EXISTS bearing_players;
DROP TABLE IF EXISTS bearing_rooms;

-- ------------------------------------------------------------------
-- Stocks (Borza LJSE). prices, transactions, dividends and alerts all
-- reference stocks_instruments.
-- ------------------------------------------------------------------
DROP TABLE IF EXISTS stocks_alerts;
DROP TABLE IF EXISTS stocks_transactions;
DROP TABLE IF EXISTS stocks_dividends;
DROP TABLE IF EXISTS stocks_prices;
DROP TABLE IF EXISTS stocks_instruments;

-- ------------------------------------------------------------------
-- Everbloom (views/store) waitlist. The privacy page promised to keep these
-- "until the idea is abandoned"; it now is.
-- ------------------------------------------------------------------
DROP TABLE IF EXISTS store_waitlist;

-- ------------------------------------------------------------------
-- Tanken. current_prices references stations.
-- ------------------------------------------------------------------
DROP TABLE IF EXISTS tanken_current_prices;
DROP TABLE IF EXISTS tanken_stations;
DROP TABLE IF EXISTS tanken_poll_state;

-- ------------------------------------------------------------------
-- Trails. shares references flights.
-- ------------------------------------------------------------------
DROP TABLE IF EXISTS trails_shares;
DROP TABLE IF EXISTS trails_flights;

-- ------------------------------------------------------------------
-- Trips. Each photo is a trips_photos row plus TWO images rows (display and
-- thumb). The foreign key runs trips_photos -> images, so dropping the photo
-- table leaves the images rows behind: they are deleted by folder afterwards.
-- The files those rows point at live in assets/uploads/trips/ and go over FTP.
-- ------------------------------------------------------------------
DROP TABLE IF EXISTS trips_photos;
DROP TABLE IF EXISTS trips_places;
DROP TABLE IF EXISTS trips_members;
DROP TABLE IF EXISTS trips_tombstones;
DROP TABLE IF EXISTS trips;

DELETE FROM images WHERE folder = 'trips';

-- ------------------------------------------------------------------
-- Dashboard tiles. dashboard_user_apps is ON DELETE CASCADE from
-- dashboard_apps, so every user's shelf placement goes with the tile.
-- Matched by url, so a tile added or renamed by hand in the admin panel is
-- caught too, including for the projects that never had a seeded tile.
-- ------------------------------------------------------------------
DELETE FROM dashboard_apps
WHERE url LIKE '/views/bearing%'
   OR url LIKE '/views/dnd%'
   OR url LIKE '/views/narek%'
   OR url LIKE '/views/peal%'
   OR url LIKE '/views/quizz%'
   OR url LIKE '/views/stocks%'
   OR url LIKE '/views/store%'
   OR url LIKE '/views/tanken%'
   OR url LIKE '/views/trails%'
   OR url LIKE '/views/trips%'
   OR url LIKE '/views/wildflowers%';

-- ------------------------------------------------------------------
-- The auth registry. user_project_roles is ON DELETE CASCADE from projects,
-- so any role grants (e.g. an `investor` on stocks) go with these rows. Only
-- bearing and stocks were seeded; the rest are listed in case one was
-- registered by hand.
-- ------------------------------------------------------------------
DELETE FROM projects
WHERE project_key IN ('bearing', 'dnd', 'narek', 'peal', 'quizz', 'stocks',
                      'store', 'tanken', 'trails', 'trips', 'wildflowers');
