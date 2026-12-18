/* Shared interface pieces: the board, the tap pad, aids, feedback. */
const UI = (() => {
  'use strict';

  const PIECE_NAMES = { P: 'pawn', N: 'knight', B: 'bishop', R: 'rook', Q: 'queen', K: 'king' };
  const $ = (selector, root = document) => root.querySelector(selector);

  /** Builds an element. Keys starting with "on" become listeners, the rest attributes. */
  function h(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (value === undefined || value === null || value === false) continue;
      if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
      else node.setAttribute(key, value === true ? '' : value);
    }
    node.append(...children.flat().filter(c => c !== null && c !== undefined && c !== false));
    return node;
  }

  const ICONS = {
    back: 'M15 5l-7 7 7 7',
    next: 'M9 5l7 7-7 7',
    check: 'M5 12.5l4.5 4.5L19 7.5',
    cross: 'M6.5 6.5l11 11M17.5 6.5l-11 11',
    erase: 'M9 6h11v12H9l-5-6zM12 9.5l5 5M17 9.5l-5 5',
    hidden: 'M3.5 10c2.2 3 5 4.5 8.5 4.5s6.3-1.5 8.5-4.5M12 14.5V18M6.8 13.2L5 16M17.2 13.2L19 16',
    flag: 'M6 21V4M6 5h12l-3 4 3 4H6',
  };
  function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('class', 'icon');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', ICONS[name]);
    svg.append(path);
    return svg;
  }

  const pieceImage = (code, alt = '') => h('img', { src: `../pieces/${code}.svg`, alt, draggable: 'false' });
  const hasMouse = () => window.matchMedia('(hover: hover) and (pointer: fine)').matches;

  /**
   * The board and the blindfold over it. The board is only in the accessibility tree
   * and only tappable while it shows.
   */
  class Board {
    constructor(mount, { onSquare } = {}) {
      this.mount = mount;
      this.cells = {};
      this.flipped = false;
      this.pieces = {};
      this.grid = h('div', { class: 'board', role: 'group', 'aria-label': 'Chess board' });
      this.cover = h('div', { class: 'cover' }, icon('hidden'), h('span', {}, 'Board hidden'));
      mount.classList.add('board-slot');
      mount.append(this.cover, this.grid);
      this.grid.addEventListener('click', event => {
        const cell = event.target.closest('.square');
        if (cell && onSquare) onSquare(cell.dataset.square);
      });
      this.tappable = Boolean(onSquare);
      this.draw();
    }

    draw() {
      this.grid.replaceChildren();
      this.cells = {};
      const ranks = this.flipped ? [1, 2, 3, 4, 5, 6, 7, 8] : [8, 7, 6, 5, 4, 3, 2, 1];
      const files = this.flipped ? [...'hgfedcba'] : [...'abcdefgh'];
      for (const rank of ranks) {
        this.grid.append(h('span', { class: 'coord rank', 'aria-hidden': 'true' }, String(rank)));
        for (const file of files) {
          const name = file + rank;
          // Typing a square does the same job, so the 64 squares stay out of the tab order.
          const cell = h(this.tappable ? 'button' : 'div', {
            class: `square ${Drills.isDark(name) ? 'dark' : 'light'}`,
            'data-square': name,
            type: this.tappable && 'button',
            tabindex: this.tappable && '-1',
          });
          this.cells[name] = cell;
          this.grid.append(cell);
        }
      }
      this.grid.append(h('span'));
      for (const file of files) this.grid.append(h('span', { class: 'coord file', 'aria-hidden': 'true' }, file));
      this.setPieces(this.pieces);
    }

    flip(flipped) {
      if (flipped === this.flipped) return;
      this.flipped = flipped;
      this.draw();
    }

    /** { e1: 'wK' } */
    setPieces(pieces) {
      this.pieces = pieces;
      for (const [name, cell] of Object.entries(this.cells)) {
        const code = pieces[name];
        const label = code
          ? `${name}, ${code[0] === 'w' ? 'white' : 'black'} ${PIECE_NAMES[code[1]]}` : name;
        if (this.tappable) cell.setAttribute('aria-label', label);
        if (cell.dataset.piece === (code || '')) continue;
        cell.dataset.piece = code || '';
        cell.replaceChildren(...(code ? [pieceImage(code)] : []), h('span', { class: 'name' }, name));
      }
    }

    /** { e4: 'good' | 'missed' | 'bad' | 'last' | 'from' | 'target' } */
    mark(marks = {}) {
      for (const [name, cell] of Object.entries(this.cells)) {
        if (marks[name]) cell.dataset.mark = marks[name];
        else delete cell.dataset.mark;
      }
    }

    show({ board, labels = true, names = false }) {
      this.mount.classList.toggle('is-hidden', !board);
      this.grid.classList.toggle('no-coords', !labels);
      this.grid.classList.toggle('with-names', names);
      this.grid.inert = !board;
    }
  }

  /** The Board / Labels / Squares switches. Remembered separately for each part. */
  class Aids {
    constructor(mount, key, board, onChange = () => {}) {
      this.key = 'aids:' + key;
      this.board = board;
      this.state = { board: true, labels: true, names: false, ...Store.read(this.key, {}) };
      this.used = false; // has the board been visible at any point in this question?
      this.boxes = {};
      const box = (name, text) => {
        const input = h('input', {
          type: 'checkbox',
          onchange: () => { this.set(name, input.checked); onChange(); },
        });
        this.boxes[name] = input;
        return h('label', { class: 'chip-toggle' }, input, h('span', {}, text));
      };
      mount.append(h('fieldset', { class: 'aids' },
        h('legend', {}, 'Show'), box('board', 'Board'), box('labels', 'Labels'), box('names', 'Squares')));
      this.apply();
    }

    set(name, on) {
      this.state[name] = on;
      // Labels and names live on the board, so they bring it along; hiding it hides them.
      if (name !== 'board' && on) this.state.board = true;
      if (name === 'board' && !on) { this.state.labels = false; this.state.names = false; }
      Store.write(this.key, this.state);
      this.apply();
    }

    /** Call when a new question starts. */
    reset() { this.used = this.state.board; }

    apply(forceBoard = false) {
      if (this.state.board) this.used = true;
      for (const [name, input] of Object.entries(this.boxes)) input.checked = this.state[name];
      this.board.show(forceBoard ? { ...this.state, board: true, labels: true } : this.state);
    }
  }

  /** Tap keys for typing squares and moves without a phone keyboard. They write into an input. */
  class Pad {
    constructor(mount, input, { pieces = false } = {}) {
      this.input = input;
      this.keys = [];
      const key = (label, insert = label, name) => {
        const button = h('button', {
          type: 'button', class: 'key', 'aria-label': name,
          onclick: () => this.type(insert),
        }, label);
        this.keys.push(button);
        return button;
      };
      const erase = h('button', {
        type: 'button', class: 'key', 'aria-label': 'Delete last character',
        onclick: () => { input.value = input.value.slice(0, -1); this.changed(); },
      }, icon('erase'));
      this.keys.push(erase);
      const rows = [];
      if (pieces) {
        rows.push([...['N', 'B', 'R', 'Q', 'K'].map(p => key(p, p, PIECE_NAMES[p])),
          key('O-O', 'O-O', 'Castle kingside'), key('O-O-O', 'O-O-O', 'Castle queenside'), erase]);
      }
      rows.push([...'abcdefgh'].map(f => key(f)), [...'12345678'].map(r => key(r)));
      mount.append(h('div', { class: 'pad', role: 'group', 'aria-label': 'Tap keys' },
        rows.map(row => h('div', { class: 'pad-row' }, row))));
    }

    type(text) {
      this.input.value = text.startsWith('O') ? text : this.input.value + text;
      this.changed();
    }

    changed() {
      this.input.dispatchEvent(new Event('input', { bubbles: true }));
    }

    disable(off) {
      this.keys.forEach(k => { k.disabled = off; });
    }
  }

  /** One line of feedback, announced to screen readers. tone: 'good' | 'bad' | 'plain' */
  class Feedback {
    constructor(mount) {
      this.node = mount;
      mount.classList.add('feedback');
      mount.setAttribute('role', 'status');
    }

    say(text, tone = 'plain') {
      const mark = tone === 'good' ? icon('check') : tone === 'bad' ? icon('cross') : null;
      const line = h('span', { class: `note ${tone}` }, mark, h('span', {}, text));
      this.node.replaceChildren(line);
    }

    clear() { this.node.replaceChildren(); }
  }

  const title = word => word[0].toUpperCase() + word.slice(1);
  const percent = x => (x === null ? 'none yet' : `${Math.round(x * 100)}%`);
  const seconds = ms => (ms === null ? 'none yet' : ms < 9950 ? `${(ms / 1000).toFixed(1)} s`
    : ms < 60000 ? `${Math.round(ms / 1000)} s` : `${Math.floor(ms / 60000)} min ${Math.round(ms % 60000 / 1000)} s`);
  const plural = (n, word, many = word + 's') => `${n} ${n === 1 ? word : many}`;

  /** The streak and accuracy line under a drill. Accuracy covers the last 50 answers. */
  function tally(mount, drill) {
    const { now, best } = Store.streak(drill);
    const recent = Store.summarize(Store.attempts(drill).slice(-50));
    const item = (label, value) => h('div', {}, h('dt', {}, label), h('dd', {}, value));
    mount.replaceChildren(
      item('Streak', String(now)), item('Best', String(best)),
      item('Last 50', recent.total ? percent(recent.accuracy) : 'none'));
    // On phones the instructions make way for the board once you know the drill.
    document.body.classList.toggle('practised', recent.total >= 3);
  }

  /** A row of radio buttons. Returns { node, value }. */
  function choice({ legend, name, options, value, onchange = () => {} }) {
    const node = h('fieldset', { class: 'choice' }, h('legend', {}, legend),
      h('div', { class: 'options' }, options.map(o => h('label', {},
        h('input', {
          type: 'radio', name, value: o.value, checked: String(o.value) === String(value),
          onchange: event => onchange(event.target.value),
        }),
        h('span', {}, o.label)))));
    return { node, get value() { return $('input:checked', node).value; } };
  }

  return {
    $, h, icon, pieceImage, hasMouse, Board, Aids, Pad, Feedback, tally, choice,
    title, percent, seconds, plural, PIECE_NAMES,
  };
})();
