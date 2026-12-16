// Basemap tiles for every Leaflet map on the site (views/ip, views/nebo).
//
// CARTO's basemaps (light_all, dark_all) stopped being anonymous: since the
// autumn 2026 terms, a request without a key gets an "API KEY REQUIRED"
// watermark tile instead of the map. The free non-commercial key comes from
// https://carto.com/basemaps/apikey (5M tile requests a month, attribution to
// OpenStreetMap and CARTO required, no server-side proxying).
//
// The key lives in app/.env as CARTO_KEY (and in the prod .env). Because the
// browser has to send it, app/proxys/map-config.php prints it as
// `window.CARTO_KEY`, read here when a map is built. Every page with a map
// loads both, in this order, before the code that builds the map:
//
//     <script src="../../app/proxys/map-config.php"></script>
//     <script src="../../components/map-tiles.js"></script>
//
// Without PHP (a plain static server) the key is simply absent and the map
// shows the watermark instead of breaking.
//
// A classic script, not a module, because views/ip/script.js is a classic
// script; views/nebo's module reads the same global.

(function () {
    const ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        + ' &copy; <a href="https://carto.com/attributions">CARTO</a>';

    // style: 'light_all' | 'dark_all' | 'voyager' (any CARTO raster style).
    // Returns the URL template and the options for L.tileLayer(url, options).
    window.cartoTiles = function cartoTiles(style) {
        const cartoKey = typeof window.CARTO_KEY === 'string' ? window.CARTO_KEY : '';
        const key = cartoKey ? `?key=${encodeURIComponent(cartoKey)}` : '';
        return {
            url: `https://basemaps.cartocdn.com/rastertiles/${style}/{z}/{x}/{y}{r}.png${key}`,
            options: { attribution: ATTRIBUTION, maxZoom: 20 },
        };
    };
})();
