-- Adds the Memory Chess tile to the Dashboard launcher (views/dashboard).
-- Run manually in phpMyAdmin. Safe to re-run: the insert is guarded on the url.
--
-- Memory Chess is a PUBLIC view with no backend at all, so project_id stays
-- NULL, which is what lets every signed-in user pick the tile. is_default = 0:
-- it touches nobody's shelf. Same shape as dashboard-tile-seam.sql.

INSERT INTO dashboard_apps (name, icon, gradient, url, sort_order, project_id, is_default)
SELECT 'Memory Chess', 'fas fa-chess-knight',
       -- Same gradient as the memoryChess card in components/project-data.js.
       'linear-gradient(45deg, #2f4f4f 0%, #daa520 100%)', '/views/memory-chess/', 240,
       NULL, 0 FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM dashboard_apps d WHERE d.url LIKE '/views/memory-chess%')
ON DUPLICATE KEY UPDATE dashboard_apps.name = dashboard_apps.name;
