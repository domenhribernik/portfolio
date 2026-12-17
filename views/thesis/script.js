window.addEventListener('DOMContentLoaded', () => {
    setupVideo(window.matchMedia('(prefers-reduced-motion: reduce)').matches);
});

//? The recording plays only while it is on screen, and never on its own for
//  anyone who asked for reduced motion: they get the poster and the Play button.
function setupVideo(reduced) {
    const video = document.getElementById('runVideo');
    const toggle = document.getElementById('videoToggle');
    if (!video || !toggle) return;

    const label = toggle.querySelector('span');
    const icon = toggle.querySelector('i');

    // Set once the visitor presses Pause, so scrolling back never overrides them.
    let pausedByUser = reduced;

    const render = () => {
        const playing = !video.paused;
        label.textContent = playing ? 'Pause' : 'Play';
        icon.className = playing ? 'fas fa-pause' : 'fas fa-play';
    };

    const play = () => video.play().catch(() => render());

    toggle.hidden = false;
    video.addEventListener('play', render);
    video.addEventListener('pause', render);
    render();

    toggle.addEventListener('click', () => {
        if (video.paused) {
            pausedByUser = false;
            play();
        } else {
            pausedByUser = true;
            video.pause();
        }
    });

    new IntersectionObserver(([entry]) => {
        if (entry.isIntersecting && !pausedByUser) play();
        else if (!entry.isIntersecting && !video.paused) video.pause();
    }, { threshold: 0.35 }).observe(video);
}
