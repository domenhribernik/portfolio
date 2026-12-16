// Pure, DOM-free logic for the homepage APOD section. Imported by both
// apod.js (the page renderer) and tests/homepage-apod.test.mjs.

// `file` marks a video that is a plain media file (NASA hosts some days as
// .mp4 on its asset server) rather than an embeddable player page (YouTube,
// Vimeo): a file plays in a <video>, a player page in an <iframe>.
export function resolveMedia(d) {
    if (d.media_type === 'video') {
        return { kind: 'video', src: d.url, full: d.url, file: /\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(d.url || '') };
    }
    return { kind: 'image', src: d.url, full: d.hdurl || d.url };
}

// Where "read more" goes. The proxy sends the day's own science.nasa.gov page
// as `link`; an older cached payload has none, so fall back to the
// apod.nasa.gov address for that date (which now redirects to the APOD home).
export function apodLink(d) {
    if (typeof d.link === 'string' && /^https:\/\//.test(d.link)) return d.link;
    return `https://apod.nasa.gov/apod/ap${String(d.date || '').replace(/-/g, '').slice(2)}.html`;
}

export function classifyAspect(width, height) {
    const r = width / height;
    if (!(r > 0) || !isFinite(r)) return 'landscape';
    if (r < 0.8) return 'portrait';
    if (r < 1.25) return 'square';
    if (r <= 2.2) return 'landscape';
    return 'panorama';
}
