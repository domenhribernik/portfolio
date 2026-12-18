/* The list of parts, with how far you have got in each. */
document.addEventListener('DOMContentLoaded', () => {
  const drills = { squares: 'answer', moves: 'piece', route: 'route', hunt: 'hunt' };

  function progress(drill, word) {
    const list = Store.attempts(drill);
    if (!list.length) return 'Not started';
    const right = UI.percent(Store.summarize(list.slice(-50)).accuracy);
    return list.length > 50 ? `${right} right, last 50 ${word}s` : `${right} right, ${UI.plural(list.length, word)}`;
  }

  function games(mode) {
    const saved = Store.read('game:' + mode, null);
    if (saved) return `Game in progress, move ${Math.floor(saved.moves.length / 2) + 1}`;
    const played = Store.attempts('games').filter(g => g.mode === mode);
    if (!played.length) return 'Not started';
    const won = played.filter(g => g.result === (g.color === 'w' ? '1-0' : '0-1')).length;
    return `${UI.plural(played.length, 'game')}, ${won} won`;
  }

  function render() {
    for (const [drill, word] of Object.entries(drills)) {
      UI.$(`[data-progress="${drill}"]`).textContent = progress(drill, word);
    }
    for (const mode of ['partial', 'help', 'blind']) {
      UI.$(`[data-progress="${mode}"]`).textContent = games(mode);
    }
  }

  render();
  // The back arrow can restore this page as it was left, so count again.
  addEventListener('pageshow', event => { if (event.persisted) render(); });
});
