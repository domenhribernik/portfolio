/* Part 1: is this square dark or light? */
document.addEventListener('DOMContentLoaded', () => {
  const { $ } = UI;
  const name = $('#square-name');
  const buttons = { dark: $('#dark'), light: $('#light') };
  const feedback = new UI.Feedback($('#feedback'));
  const board = new UI.Board($('#board'));
  const aids = new UI.Aids($('#aids'), 'squares', board);
  let deck = [], square = '', askedAt = 0;

  function ask() {
    if (!deck.length) {
      deck = Drills.shuffle(Drills.SQUARES);
      // Don't open a new round with the square that closed the last one.
      if (deck[deck.length - 1] === square) deck.reverse();
    }
    square = deck.pop();
    aids.reset();
    name.textContent = square;
    askedAt = performance.now();
  }

  function answer(shade) {
    const truth = Drills.isDark(square) ? 'dark' : 'light';
    const ok = shade === truth;
    Store.record('squares', {
      ok, sq: square, aid: aids.used, ms: Math.round(performance.now() - askedAt),
    });
    feedback.say(ok ? `${square} is ${truth}` : `${square} is ${truth}, not ${shade}`, ok ? 'good' : 'bad');
    board.mark({ [square]: ok ? 'good' : 'bad' });
    UI.tally($('#tally'), 'squares');
    ask();
  }

  buttons.dark.addEventListener('click', () => answer('dark'));
  buttons.light.addEventListener('click', () => answer('light'));
  document.addEventListener('keydown', event => {
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === 'ArrowLeft') answer('dark');
    else if (event.key === 'ArrowRight') answer('light');
    else return;
    event.preventDefault();
  });

  UI.tally($('#tally'), 'squares');
  ask();
});
