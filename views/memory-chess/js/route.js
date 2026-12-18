/* Part 3 (walk a piece to a square) and Part 4 (hunt the queen). body[data-drill] says which. */
document.addEventListener('DOMContentLoaded', () => {
  const { $, h } = UI;
  const hunt = document.body.dataset.drill === 'hunt';
  const drill = hunt ? 'hunt' : 'route';
  const input = $('#answer'), submit = $('#submit'), path = $('#path');
  const undo = $('#undo'), reveal = $('#reveal');
  const feedback = new UI.Feedback($('#feedback'));
  const board = new UI.Board($('#board'), { onSquare: step });
  const aids = new UI.Aids($('#aids'), drill, board, render);
  const pad = new UI.Pad($('#pad'), input);
  let puzzle, walked = [], mistakes = 0, done = false, gaveUp = false, askedAt = 0;

  let picker = null;
  if (!hunt) {
    picker = UI.choice({
      legend: 'Piece', name: 'piece', value: Store.read('piece:route', 'knight'),
      options: ['knight', 'bishop', 'rook', 'queen', 'king', 'random']
        .map(p => ({ value: p, label: UI.title(p) })),
      onchange: value => { Store.write('piece:route', value); ask(); },
    });
    $('#picker').append(picker.node);
  }

  const code = () => 'w' + (puzzle.piece === 'knight' ? 'N' : puzzle.piece[0].toUpperCase());

  function ask() {
    const piece = hunt ? 'knight' : picker.value === 'random'
      ? Drills.pick(['knight', 'bishop', 'rook', 'queen', 'king'], Math.random) : picker.value;
    puzzle = hunt ? Drills.huntPuzzle() : Drills.routePuzzle(piece);
    aids.reset();
    walked = [puzzle.from]; mistakes = 0; done = false; gaveUp = false; askedAt = performance.now();
    $('#prompt').replaceChildren(
      h('span', { class: 'prompt-piece' }, UI.pieceImage(code()),
        h('span', {}, `${UI.title(puzzle.piece)} `, h('strong', {}, puzzle.from))),
      h('span', { class: 'prompt-piece' }, hunt ? UI.pieceImage('bQ') : UI.icon('next'),
        h('span', {}, hunt ? 'Queen ' : 'to ', h('strong', {}, puzzle.to))));
    input.value = '';
    feedback.clear();
    render();
    if (UI.hasMouse()) input.focus({ preventScroll: true });
  }

  function render() {
    aids.apply(done);
    const here = walked[walked.length - 1];
    board.setPieces({ ...(hunt ? { [puzzle.to]: 'bQ' } : {}), [here]: code() });
    const marks = Object.fromEntries(walked.slice(0, -1).map(s => [s, 'from']));
    if (!hunt || done) marks[puzzle.to] = done && !gaveUp ? 'good' : 'target';
    board.mark(marks);
    path.replaceChildren(...walked.map((s, i) => h('li', {
      class: i === walked.length - 1 ? 'here' : null,
      'aria-current': i === walked.length - 1 ? 'step' : null,
    }, s)));
    input.disabled = done; pad.disable(done);
    undo.disabled = done || walked.length < 2;
    reveal.disabled = done;
    submit.textContent = done ? (hunt ? 'Next hunt' : 'Next route') : 'Move';
  }

  function finish(ok) {
    done = true;
    Store.record(drill, {
      ok, piece: puzzle.piece, aid: aids.used, ms: Math.round(performance.now() - askedAt),
      extra: gaveUp ? null : walked.length - puzzle.best.length, gaveUp: gaveUp || undefined,
    });
    UI.tally($('#tally'), drill);
    render();
    submit.focus({ preventScroll: true });
  }

  function step(square) {
    if (done) return;
    const here = walked[walked.length - 1];
    if (square === here) { feedback.say(`The ${puzzle.piece} is already on ${here}`); return; }
    if (!Drills.movesFrom(puzzle.piece, here).includes(square)) {
      mistakes++;
      feedback.say(`A ${puzzle.piece} on ${here} can't reach ${square}`, 'bad');
      return;
    }
    if (puzzle.forbidden.has(square)) {
      mistakes++;
      walked = [puzzle.from];
      render();
      feedback.say(`The queen takes on ${square}. Back to ${puzzle.from}`, 'bad');
      return;
    }
    walked.push(square);
    feedback.clear();
    if (square !== puzzle.to) { render(); return; }

    const moves = walked.length - 1, best = puzzle.best.length - 1;
    finish(!mistakes);
    const won = hunt ? 'Queen captured' : 'You made it';
    const length = moves === best ? `in ${moves} moves, the shortest way` : `in ${moves} moves. It can be done in ${best}`;
    const slips = mistakes ? `, after ${UI.plural(mistakes, 'mistake')}` : '';
    feedback.say(`${won}${slips} ${length}`, mistakes ? 'plain' : 'good');
  }

  input.addEventListener('input', () => {
    const match = /([a-h][1-8])\W*$/i.exec(input.value);
    if (!match) return;
    input.value = '';
    step(match[1].toLowerCase());
  });
  $('#form').addEventListener('submit', event => {
    event.preventDefault();
    if (done) ask();
    else if (input.value.trim()) feedback.say(`"${input.value.trim()}" isn't a square. Try something like e4`, 'bad');
    else feedback.say('Type the next square, like e4');
  });
  undo.addEventListener('click', () => { walked.pop(); feedback.clear(); render(); });
  reveal.addEventListener('click', () => {
    gaveUp = true;
    walked = [...puzzle.best];
    finish(false);
    feedback.say(`One shortest way: ${UI.plural(puzzle.best.length - 1, 'move')}`);
  });

  UI.tally($('#tally'), drill);
  ask();
});
