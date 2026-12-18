/*
 * Parts 5 to 7: a game against the computer. body[data-mode] sets how blind it is.
 *   partial  the board comes back after every few moves
 *   help     the board comes back when you ask for it
 *   blind    the board stays away until the game is over
 */
document.addEventListener('DOMContentLoaded', () => {
  const { $, h } = UI;
  const mode = document.body.dataset.mode;
  const SAVE = 'game:' + mode, SETUP = 'setup:' + mode;
  const views = { setup: $('#setup'), play: $('#play') };
  const input = $('#answer'), submit = $('#submit');
  const feedback = new UI.Feedback($('#feedback'));
  const opponent = new Opponent();
  const board = new UI.Board($('#board'), { onSquare: tapSquare });
  const pad = new UI.Pad($('#pad'), input, { pieces: true });

  let s = null;         // the saved game, see start()
  let game = null;      // its position
  let thinking = false, tapped = '', ply = 0;

  /* ---------- Setup ---------- */

  const prefs = {
    level: 1, color: 'w', every: 5, grid: mode !== 'blind', list: mode !== 'blind',
    ...Store.read(SETUP, {}),
  };
  const savePrefs = () => Store.write(SETUP, prefs);

  const levelHint = h('p', { class: 'hint', id: 'level-hint' });
  const level = UI.choice({
    legend: 'Opponent', name: 'level', value: prefs.level,
    options: ChessCore.LEVELS.map((l, i) => ({ value: i, label: l.name })),
    onchange: v => { prefs.level = Number(v); levelHint.textContent = ChessCore.LEVELS[prefs.level].hint; savePrefs(); },
  });
  levelHint.textContent = ChessCore.LEVELS[prefs.level].hint;
  level.node.append(levelHint);
  const color = UI.choice({
    legend: 'You play', name: 'color', value: prefs.color,
    options: [{ value: 'w', label: 'White' }, { value: 'b', label: 'Black' }, { value: 'random', label: 'Random' }],
    onchange: v => { prefs.color = v; savePrefs(); },
  });
  const fields = [level.node, color.node];

  if (mode === 'partial') {
    const count = h('output', { id: 'every', 'aria-live': 'polite' });
    const less = h('button', { type: 'button', class: 'key', 'aria-label': 'Fewer blind moves', onclick: () => setEvery(-1) }, '−');
    const more = h('button', { type: 'button', class: 'key', 'aria-label': 'More blind moves', onclick: () => setEvery(1) }, '+');
    const setEvery = by => {
      prefs.every = Math.min(30, Math.max(1, prefs.every + by));
      count.textContent = UI.plural(prefs.every, 'move');
      less.disabled = prefs.every === 1; more.disabled = prefs.every === 30;
      if (by) savePrefs();
    };
    setEvery(0);
    fields.push(h('fieldset', { class: 'choice' }, h('legend', {}, 'Blind moves between looks'),
      h('div', { class: 'stepper' }, less, count, more)));
  }
  if (mode !== 'blind') {
    const toggle = (key, text) => h('label', { class: 'chip-toggle' }, h('input', {
      type: 'checkbox', checked: prefs[key],
      onchange: event => { prefs[key] = event.target.checked; savePrefs(); },
    }), h('span', {}, text));
    fields.push(h('fieldset', { class: 'aids' }, h('legend', {}, 'While blind, show'),
      toggle('grid', 'Empty board'), toggle('list', 'Move list')));
  }
  $('#setup-fields').append(...fields);

  function showSetup() {
    const saved = Store.read(SAVE, null);
    const resume = $('#resume');
    resume.hidden = !saved;
    if (saved) {
      $('#resume-text').textContent = `You have a game going as ${saved.color === 'w' ? 'White' : 'Black'} against ` +
        `${ChessCore.LEVELS[saved.level].name}, on move ${Math.floor(saved.moves.length / 2) + 1}.`;
    }
    views.setup.hidden = false; views.play.hidden = true;
  }

  $('#setup').addEventListener('submit', event => { event.preventDefault(); start(); });
  $('#resume-button').addEventListener('click', () => {
    s = Store.read(SAVE, null);
    open();
  });

  function start() {
    s = {
      level: prefs.level,
      color: prefs.color === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : prefs.color,
      every: prefs.every, grid: prefs.grid, list: prefs.list,
      moves: [],
      since: 0,        // your moves since you last saw the board
      run: 0,          // longest such stretch
      looks: 0, illegal: 0, looking: false, result: null, reason: '',
    };
    save();
    open();
  }

  const save = () => Store.write(SAVE, s);

  /* ---------- Play ---------- */

  function open() {
    game = new ChessCore.Game();
    s.moves.forEach(m => game.play(m));
    thinking = false; tapped = '';
    board.flip(s.color === 'b');
    views.setup.hidden = true; views.play.hidden = false;
    input.value = '';
    feedback.clear(); $('#options').replaceChildren(); askResign(false);
    $('#review').hidden = true;
    render();
    window.scrollTo(0, 0);
    if (!myTurn()) replyNow(); else focusInput();
  }

  const myTurn = () => s.color === (game.turn ? 'b' : 'w');
  const focusInput = () => { if (UI.hasMouse() && !s.result) input.focus({ preventScroll: true }); };
  const numbered = (i, san) => `${Math.floor(i / 2) + 1}${i % 2 ? '...' : '.'} ${san}`;

  function render() {
    const over = Boolean(s.result);
    const visible = over || s.looking;
    const last = s.moves.length - 1;
    const mine = i => (i % 2 ? 'b' : 'w') === s.color;

    // What just happened, in the place your eyes already are.
    const headline = $('#headline');
    const detail = $('#detail');
    if (over) {
      const won = s.result === (s.color === 'w' ? '1-0' : '0-1');
      headline.textContent = s.result === '1/2-1/2' ? 'Draw' : won ? 'You won' : 'You lost';
      detail.textContent = `By ${s.reason}, in ${UI.plural(Math.ceil(s.moves.length / 2), 'move')}`;
    } else if (thinking) {
      headline.textContent = last >= 0 ? numbered(last, s.moves[last]) : '1.';
      detail.textContent = `${ChessCore.LEVELS[s.level].name} is thinking`;
    } else {
      headline.textContent = last >= 0 ? numbered(last, s.moves[last]) : 'Your move';
      detail.textContent = last < 0 ? 'You open the game as White'
        : last > 0 && mine(last - 1) ? `Their reply to your ${s.moves[last - 1]}. Your move` : 'Their first move. Your turn';
    }
    headline.classList.toggle('waiting', thinking);

    board.show({ board: visible || s.grid, labels: true });
    if (visible) {
      ply = over && !$('#review').hidden ? ply : s.moves.length;
      showPly(ply);
    } else {
      board.setPieces({});
      board.mark(tapped ? { [tapped]: 'picked' } : {});
    }

    const status = $('#blind-status');
    status.hidden = over;
    if (mode === 'partial') {
      status.textContent = s.looking ? `Board showing. Next look after ${UI.plural(s.every, 'move')}`
        : `Blind move ${Math.min(s.since + 1, s.every)} of ${s.every}`;
    } else if (mode === 'help') {
      status.textContent = s.looking ? 'Board showing' : `${UI.plural(s.since, 'move')} without looking, ${UI.plural(s.looks, 'look')} so far`;
    } else status.textContent = `${UI.plural(s.since, 'move')} played blind`;

    $('#entry').hidden = over;
    $('#game-actions').hidden = over;
    $('#over-actions').hidden = !over;
    $('#hide-board').hidden = !s.looking;
    $('#show-board').hidden = mode !== 'help' || s.looking;
    submit.disabled = thinking; pad.disable(thinking);

    const list = $('#moves');
    $('#move-list').hidden = !(over || s.list) || !s.moves.length;
    list.replaceChildren();
    for (let i = 0; i < s.moves.length; i += 2) {
      const item = j => s.moves[j] && (over
        ? h('button', { type: 'button', 'data-ply': j + 1, 'aria-current': ply === j + 1 ? 'true' : null, onclick: () => review(j + 1) }, s.moves[j])
        : h('span', {}, s.moves[j]));
      list.append(h('li', {}, item(i), item(i + 1)));
    }
    const scroller = list;
    if (!over) scroller.scrollTop = scroller.scrollHeight;
  }

  function showPly(n) {
    const g = new ChessCore.Game();
    let from = '', to = '';
    s.moves.slice(0, n).forEach((m, i) => {
      if (i === n - 1) [, from, to] = /^(..)(..)/.exec(ChessCore.uci(g.parse(m).move));
      g.play(m);
    });
    board.setPieces(g.position());
    board.mark({ ...(from ? { [from]: 'from', [to]: 'last' } : {}), ...(tapped ? { [tapped]: 'picked' } : {}) });
  }

  function offer(title, options) {
    $('#options').replaceChildren(h('span', {}, title), ...options.map(san =>
      h('button', { type: 'button', class: 'button', onclick: () => tryMove(san) }, san)));
  }

  function tryMove(text) {
    if (s.result || thinking || !myTurn()) return;
    $('#options').replaceChildren();
    tapped = '';
    const typed = text.trim();
    if (!typed) { feedback.say('Type a move, like Nf3 or e4'); render(); return; }
    const r = game.parse(typed);
    input.value = '';
    if (r.kind === 'unreadable') {
      feedback.say(`Couldn't read "${typed}". Try Nf3, exd5, O-O or g1f3`, 'bad');
    } else if (r.kind === 'illegal') {
      s.illegal++;
      save();
      feedback.say(`${typed} isn't legal here${game.inCheck() ? '. You are in check' : ''}`, 'bad');
    } else if (r.kind === 'choose') {
      feedback.clear();
      offer(r.reason === 'promotion' ? 'Promote to' : 'Which one?', r.options);
    } else {
      feedback.clear();
      game.make(r.move);
      s.moves.push(r.san);
      s.looking = false;
      s.since++;
      s.run = Math.max(s.run, s.since);
      save();
      if (!endIfOver()) { replyNow(); return; }
    }
    render();
    focusInput();
  }

  async function replyNow() {
    thinking = true;
    render();
    const current = s, count = s.moves.length;
    // A short beat keeps fast replies from landing before you have registered your own move.
    const [move] = await Promise.all([opponent.reply(s.moves, s.level), new Promise(r => setTimeout(r, 450))]);
    if (s !== current || s.result || s.moves.length !== count) return;
    s.moves.push(game.play(move));
    thinking = false;
    if (!endIfOver() && mode === 'partial' && s.since >= s.every) look();
    save();
    render();
    focusInput();
  }

  function look() {
    s.looking = true;
    s.looks++;
    s.since = 0;
  }

  function endIfOver() {
    const end = game.outcome();
    if (end) finish(end.result, end.reason);
    return Boolean(end);
  }

  function finish(result, reason) {
    s.result = result; s.reason = reason; s.looking = false;
    thinking = false;
    opponent.cancel();
    Store.record('games', {
      mode, level: s.level, color: s.color, result, reason,
      moves: Math.ceil(s.moves.length / 2), run: s.run, looks: s.looks, illegal: s.illegal,
    });
    Store.remove(SAVE);
    ply = s.moves.length;
    $('#review').hidden = !s.moves.length;
    const facts = [`Longest blind stretch: ${UI.plural(s.run, 'move')}`];
    if (mode !== 'blind') facts.push(`Looks: ${s.looks}`);
    facts.push(`Illegal tries: ${s.illegal}`);
    $('#facts').replaceChildren(...facts.map(f => h('li', {}, f)));
    updateReview();
  }

  function tapSquare(square) {
    if (s.result || thinking) return;
    if (!tapped) tapped = square;
    else if (tapped === square) tapped = '';
    else { tryMove(tapped + square); return; }
    feedback.clear();
    if (tapped) feedback.say(`From ${tapped}. Tap where it goes`);
    render();
  }

  input.addEventListener('input', () => { feedback.clear(); $('#options').replaceChildren(); });
  $('#form').addEventListener('submit', event => { event.preventDefault(); tryMove(input.value); });
  $('#show-board').addEventListener('click', () => { look(); save(); render(); focusInput(); });
  $('#hide-board').addEventListener('click', () => { s.looking = false; tapped = ''; save(); render(); focusInput(); });

  function askResign(asking) {
    $('#resign').hidden = asking;
    $('#resign-confirm').hidden = !asking;
  }
  $('#resign').addEventListener('click', () => { askResign(true); $('#resign-no').focus(); });
  $('#resign-no').addEventListener('click', () => { askResign(false); $('#resign').focus(); });
  $('#resign-yes').addEventListener('click', () => {
    askResign(false);
    finish(s.color === 'w' ? '0-1' : '1-0', 'resignation');
    feedback.clear(); $('#options').replaceChildren();
    render();
    $('#again').focus();
  });
  $('#again').addEventListener('click', start);
  $('#change').addEventListener('click', showSetup);

  /* ---------- Looking back over a finished game ---------- */

  function updateReview() {
    $('#prev').disabled = ply === 0;
    $('#next').disabled = ply === s.moves.length;
    $('#ply').textContent = ply ? numbered(ply - 1, s.moves[ply - 1]) : 'Start';
  }
  function review(n) {
    ply = Math.min(s.moves.length, Math.max(0, n));
    showPly(ply);
    updateReview();
    document.querySelectorAll('#moves button').forEach(b => {
      if (Number(b.dataset.ply) === ply) b.setAttribute('aria-current', 'true');
      else b.removeAttribute('aria-current');
    });
  }
  $('#prev').addEventListener('click', () => review(ply - 1));
  $('#next').addEventListener('click', () => review(ply + 1));
  document.addEventListener('keydown', event => {
    if (!s || !s.result || views.play.hidden) return;
    if (event.key === 'ArrowLeft') review(ply - 1);
    else if (event.key === 'ArrowRight') review(ply + 1);
  });

  showSetup();
});
