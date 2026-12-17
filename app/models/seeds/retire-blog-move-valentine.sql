-- One-off cleanup, 2026-12-17: the blog was retired and valentine moved under
-- iliana (/views/valentine/ is now /views/iliana/valentine/). The view, its
-- generator support and its tests are already gone from the repo. Run manually
-- in phpMyAdmin, on prod and on the local scratch DB. Safe to re-run: every
-- statement finds nothing the second time.
--
-- The blog never had tables of its own (posts were markdown files in the
-- repo), so nothing here destroys content.

-- ------------------------------------------------------------------
-- Dashboard tiles. dashboard_user_apps is ON DELETE CASCADE from
-- dashboard_apps, so every user's shelf placement goes with the tile.
-- Matched by url, so a tile added or renamed by hand is caught too.
-- ------------------------------------------------------------------
DELETE FROM dashboard_apps WHERE url LIKE '/views/blog%';

-- A valentine tile, if one was ever added by hand, follows the page.
UPDATE dashboard_apps
SET url = REPLACE(url, '/views/valentine', '/views/iliana/valentine')
WHERE url LIKE '/views/valentine%';

-- ------------------------------------------------------------------
-- The auth registry. user_project_roles is ON DELETE CASCADE from projects,
-- so any role grants on the blog go with the row.
-- ------------------------------------------------------------------
DELETE FROM projects WHERE project_key = 'blog';
