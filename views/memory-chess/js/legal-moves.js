/* Part 2: name every square a piece can move to. */
document.addEventListener('DOMContentLoaded', () => {
  const { $, h } = UI;
  const input = $('#answer'), submit = $('#submit'), chips = $('#chips');
  const feedback = new UI.Feedback($('#feedback'));
  const board = new UI.Board($('#board'), { onSquare: toggle });
  const aids = new UI.Aids($('#aids'), 'moves', board, render);
  const pad = new UI.Pad($('#pad'), input);
  let puzzle, named = [], checked = false, askedAt = 0;

  const picker = UI.choice({
    legend: 'Piece', name: 'piece', value: Store.read('piece:moves', 'random'),
    options: [...Drills.PIECES, 'random'].map(p => ({ value: p, label: UI.title(p) })),
    onchange: value => { Store.write('piece:moves', value); ask(); },
  });
  $('#picker').append(picker.node);

  const code = () => 'w' + (puzzle.piece === 'knight' ? 'N' : puzzle.piece[0].toUpperCase());

  function ask() {
    const piece = picker.value === 'random' ? Drills.pick(Drills.PIECES, Math.random) : picker.value;
    const previous = puzzle;
    do puzzle = Drills.placePiece(piece);
    while (previous && previous.piece === puzzle.piece && previous.square === puzzle.square);
    aids.reset();
    named = []; checked = false; askedAt = performance.now();
    $('#prompt').replaceChildren(
      h('span', { class: 'prompt-piece' }, UI.pieceImage(code()),
        h('span', {}, `${UI.title(puzzle.piece)} on `, h('strong', {}, puzzle.square))));
    input.value = ''; input.disabled = false; pad.disable(false);
    submit.textContent = 'Check';
    feedback.clear();
    render();
    if (UI.hasMouse()) input.focus({ preventScroll: true });
  }

  function render() {
    aids.apply(checked);
    board.setPieces({ [puzzle.square]: code() });
    if (!checked) board.mark(Object.fromEntries(named.map(s => [s, 'picked'])));
    const all = checked ? result() : null;
    const list = checked
      ? [...all.right.map(s => [s, 'good']), ...all.missed.map(s => [s, 'missed']), ...all.wrong.map(s => [s, 'bad'])]
      : named.map(s => [s, '']);
    const words = { good: 'right', missed: 'missed', bad: 'wrong' };
    chips.replaceChildren(...list.map(([s, tone]) => h('li', {}, checked
      ? h('span', { class: `chip ${tone}` }, s, h('span', { class: 'sr-only' }, ` ${words[tone]}`))
      : h('button', { type: 'button', class: 'chip', 'aria-label': `Remove ${s}`, onclick: () => toggle(s) }, s))));
    chips.classList.toggle('empty', !list.length);
  }

  function result() {
    const truth = Drills.movesFrom(puzzle.piece, puzzle.square).sort();
    return {
      right: truth.filter(s => named.includes(s)),
      missed: truth.filter(s => !named.includes(s)),
      wrong: named.filter(s => !truth.includes(s)),
    };
  }

  function toggle(square) {
    if (checked) return;
    named = named.includes(square) ? named.filter(s => s !== square) : [...named, square];
    feedback.clear();
    render();
  }

  function check() {
    if (!named.length) { feedback.say('Name at least one square first'); return; }
    checked = true;
    const { right, missed, wrong } = result();
    const ok = !missed.length && !wrong.length;
    Store.record('moves', {
      ok, piece: puzzle.piece, aid: aids.used, ms: Math.round(performance.now() - askedAt),
    });
    const faults = [missed.length && `missed ${missed.length}`, wrong.length && `${wrong.length} wrong`].filter(Boolean);
    feedback.say(ok ? `All ${right.length === 1 ? 'done, only one move' : `${right.length} moves found`}`
      : `${right.length} right, ${faults.join(', ')}`, ok ? 'good' : 'bad');
    render();
    board.mark(Object.fromEntries([
      ...right.map(s => [s, 'good']), ...missed.map(s => [s, 'missed']), ...wrong.map(s => [s, 'bad'])]));
    input.value = ''; input.disabled = true; pad.disable(true);
    submit.textContent = 'Next piece';
    submit.focus({ preventScroll: true });
    UI.tally($('#tally'), 'moves');
  }

  input.addEventListener('input', () => {
    // "e4" goes in as soon as it is complete, with or without a piece letter in front.
    const match = /([a-h][1-8])\W*$/i.exec(input.value);
    if (!match) return;
    input.value = '';
    const square = match[1].toLowerCase();
    if (named.includes(square)) feedback.say(`${square} is already on your list`);
    else toggle(square);
  });
  input.addEventListener('keydown', event => {
    if (event.key === 'Backspace' && !input.value && named.length) toggle(named[named.length - 1]);
  });
  $('#form').addEventListener('submit', event => {
    event.preventDefault();
    if (checked) ask();
    else if (input.value.trim()) feedback.say(`"${input.value.trim()}" isn't a square. Try something like e4`, 'bad');
    else check();
  });

  UI.tally($('#tally'), 'moves');
  ask();
});
