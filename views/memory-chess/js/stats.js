/* Progress for every part. */
document.addEventListener('DOMContentLoaded', () => {
  const { $, h } = UI;
  const NAMES = {
    squares: ['Memorize the Board', '../memory-board/', 'answer'],
    moves: ['Legal Moves', '../legal-moves/', 'piece'],
    route: ['Move the Piece', '../move-piece/', 'route'],
    hunt: ['Capture the Piece', '../capture-piece/', 'hunt'],
  };
  const MODES = { partial: 'Partial', help: 'With help', blind: 'Blindfold' };
  const tip = h('div', { class: 'tip', role: 'status', hidden: true });
  document.body.append(tip);

  /* One tooltip for every mark: shows on hover, focus and tap. */
  function explain(node, text) {
    node.setAttribute('aria-label', text);
    const show = () => {
      tip.textContent = text;
      tip.hidden = false;
      const at = node.getBoundingClientRect(), size = tip.getBoundingClientRect();
      const x = Math.min(innerWidth - size.width - 8, Math.max(8, at.left + at.width / 2 - size.width / 2));
      const y = at.top > size.height + 12 ? at.top - size.height - 6 : at.bottom + 6;
      tip.style.transform = `translate(${x}px, ${y}px)`;
    };
    const hide = () => { tip.hidden = true; };
    node.addEventListener('pointerenter', show);
    node.addEventListener('pointerleave', hide);
    node.addEventListener('focus', show);
    node.addEventListener('blur', hide);
  }
  addEventListener('scroll', () => { tip.hidden = true; }, { passive: true });

  const shortDay = day => new Date(day + 'T12:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

  /** Columns with a zero baseline. items: [{ value, text, label }] */
  function columns(items, { max, top, name }) {
    const plot = h('div', { class: 'plot', role: 'list', 'aria-label': name }, items.map((item, i) => {
      const bar = h('span', { class: 'bar', style: `height:${Math.max(item.value ? 2 : 0, item.value / max * 100)}%` });
      const slot = h('div', { class: 'slot', role: 'listitem', tabindex: '0' }, bar,
        i === items.length - 1 && h('span', { class: 'cap', style: `bottom:${item.value / max * 100}%` }, item.label));
      explain(slot, item.text);
      return slot;
    }));
    return h('div', { class: 'chart', style: `--n:${items.length}` },
      h('div', { class: 'axis', 'aria-hidden': 'true' }, h('span', {}, top), h('span', {}, '0')), plot,
      h('div', { class: 'ends', 'aria-hidden': 'true' }, h('span', {}, items[0].end),
        items.length > 1 && h('span', {}, items[items.length - 1].end)));
  }

  function drillRow(drill, filter) {
    const [name, href, word] = NAMES[drill];
    const list = Store.attempts(drill).filter(filter);
    const s = Store.summarize(list);
    const days = Store.byDay(list);
    const fact = (label, value) => h('div', {}, h('dt', {}, label), h('dd', {}, value));
    const extra = list.filter(a => a.ok && typeof a.extra === 'number');
    return h('section', { class: 'stat' },
      h('div', { class: 'stat-text' },
        h('h3', {}, h('a', { href }, name)),
        s.total ? h('dl', { class: 'facts' },
          fact('Right', UI.percent(s.accuracy)),
          fact('Typical time', UI.seconds(s.ms)),
          drill === 'route' || drill === 'hunt'
            ? fact('Shortest way', extra.length ? UI.percent(extra.filter(a => a.extra === 0).length / extra.length) : 'none yet')
            : fact('Best streak', String(Store.streak(drill).best)),
          fact('Total', UI.plural(s.total, word)))
          : h('p', { class: 'hint' }, 'Nothing here yet.')),
      days.length ? h('figure', {},
        h('figcaption', {}, days.length > 1 ? `Right per day, last ${days.length} days you practised` : `Right on ${shortDay(days[0].day)}`),
        columns(days.map(d => ({
          value: d.accuracy, label: UI.percent(d.accuracy), end: shortDay(d.day),
          text: `${shortDay(d.day)}: ${UI.percent(d.accuracy)} right, ${d.right} of ${d.total}`,
        })), { max: 1, top: '100%', name: `${name}: share right per day` })) : null);
  }

  function heatmap(filter) {
    const list = Store.attempts('squares').filter(filter);
    const seen = Store.bySquare(list);
    const cells = [];
    for (const rank of [8, 7, 6, 5, 4, 3, 2, 1]) {
      for (const file of 'abcdefgh') {
        const sq = file + rank, s = seen[sq];
        const step = s ? Math.min(4, Math.floor(s.accuracy * 5)) : 'none';
        const cell = h('div', { class: 'heat', 'data-step': step, role: 'listitem', tabindex: s ? '0' : null }, sq);
        explain(cell, s ? `${sq}: ${UI.percent(s.accuracy)} right, ${s.right} of ${s.total}` : `${sq}: not asked yet`);
        cells.push(cell);
      }
    }
    $('#heat').replaceChildren(...cells);
    const weak = Object.entries(seen).filter(([, s]) => s.accuracy < 1)
      .sort((a, b) => a[1].accuracy - b[1].accuracy || b[1].total - a[1].total).slice(0, 5);
    $('#weak').textContent = !list.length ? 'Answer some squares in Part 1 and this board fills in.'
      : weak.length ? `Worth another look: ${weak.map(([sq, s]) => `${sq} (${UI.percent(s.accuracy)})`).join(', ')}.`
        : `No misses so far, over ${UI.plural(Object.keys(seen).length, 'square')}.`;
  }

  function games() {
    const list = Store.attempts('games');
    const mount = $('#games');
    if (!list.length) {
      mount.replaceChildren(h('p', { class: 'hint' }, 'Finish a game in Part 5, 6 or 7 and it shows up here.'));
      return;
    }
    const outcome = g => (g.result === '1/2-1/2' ? 'Draw' : g.result === (g.color === 'w' ? '1-0' : '0-1') ? 'Won' : 'Lost');
    const recent = list.slice(-20);
    const max = Math.max(5, ...recent.map(g => g.run));
    const top = Math.ceil(max / 5) * 5;
    const row = g => h('tr', {},
      h('td', {}, new Date(g.t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })),
      h('td', {}, MODES[g.mode]), h('td', {}, ChessCore.LEVELS[g.level].name),
      h('td', {}, outcome(g)), h('td', { class: 'num' }, String(g.moves)), h('td', { class: 'num' }, String(g.run)),
      h('td', { class: 'num' }, String(g.looks)), h('td', { class: 'num' }, String(g.illegal)));
    const count = what => list.filter(g => outcome(g) === what).length;
    mount.replaceChildren(
      h('p', {}, `${UI.plural(list.length, 'game')}: ${count('Won')} won, ${count('Draw')} drawn, ${count('Lost')} lost. ` +
        `Longest blind stretch: ${UI.plural(Math.max(...list.map(g => g.run)), 'move')}.`),
      h('figure', {}, h('figcaption', {}, 'Longest blind stretch in each game, in moves'),
        columns(recent.map(g => ({
          value: g.run, label: String(g.run), end: shortDay(new Date(g.t).toLocaleDateString('sv')),
          text: `${shortDay(new Date(g.t).toLocaleDateString('sv'))}, ${MODES[g.mode]} against ${ChessCore.LEVELS[g.level].name}: ${UI.plural(g.run, 'move')} blind`,
        })), { max: top, top: String(top), name: 'Longest blind stretch per game' })),
      h('div', { class: 'table-scroll', tabindex: '0', role: 'region', 'aria-label': 'Last ten games' }, h('table', {},
        h('thead', {}, h('tr', {}, ['Date', 'Part', 'Opponent', 'Result'].map(t => h('th', { scope: 'col' }, t)),
          ['Moves', 'Blind', 'Looks', 'Illegal'].map(t => h('th', { scope: 'col', class: 'num' }, t)))),
        h('tbody', {}, list.slice(-10).reverse().map(row)))));
  }

  const FILTERS = { all: () => true, without: a => !a.aid, with: a => a.aid };
  const view = UI.choice({
    legend: 'Drill answers', name: 'view', value: Store.read('stats:view', 'all'),
    options: [{ value: 'all', label: 'All' }, { value: 'without', label: 'Board hidden' }, { value: 'with', label: 'Board showing' }],
    onchange: v => { Store.write('stats:view', v); render(); },
  });
  $('#filter').append(view.node);

  function render() {
    const filter = FILTERS[view.value];
    heatmap(filter);
    $('#drills').replaceChildren(...Store.DRILLS.map(d => drillRow(d, filter)));
    games();
    $('#clear').disabled = ![...Store.DRILLS, 'games'].some(d => Store.attempts(d).length);
  }

  const confirm = $('#clear-confirm');
  const ask = on => { confirm.hidden = !on; $('#clear').hidden = on; };
  $('#clear').addEventListener('click', () => { ask(true); $('#clear-no').focus(); });
  $('#clear-no').addEventListener('click', () => { ask(false); $('#clear').focus(); });
  $('#clear-yes').addEventListener('click', () => { Store.clearStats(); ask(false); render(); });

  render();
  // The back arrow can restore this page as it was left, so count again.
  addEventListener('pageshow', event => { if (event.persisted) render(); });
});
