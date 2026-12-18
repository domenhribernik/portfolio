/* The geometry behind Parts 1 to 4. No DOM in here, so it can be tested on its own. */
const Drills = (() => {
  'use strict';

  const FILES = 'abcdefgh';
  const PIECES = ['pawn', 'knight', 'bishop', 'rook', 'queen', 'king'];
  const SQUARES = [...FILES].flatMap(f => [1, 2, 3, 4, 5, 6, 7, 8].map(r => f + r));

  const DIAGONAL = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
  const STRAIGHT = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const JUMPS = [[2, 1], [2, -1], [-2, 1], [-2, -1], [1, 2], [1, -2], [-1, 2], [-1, -2]];
  const REACH = {
    knight: [JUMPS, 1],
    bishop: [DIAGONAL, 7],
    rook: [STRAIGHT, 7],
    queen: [[...STRAIGHT, ...DIAGONAL], 7],
    king: [[...STRAIGHT, ...DIAGONAL], 1],
  };

  const isDark = square => (FILES.indexOf(square[0]) + Number(square[1])) % 2 === 1;

  /** Where a lone white piece can go from a square on an empty board. */
  function movesFrom(piece, square) {
    const file = FILES.indexOf(square[0]), rank = Number(square[1]);
    if (piece === 'pawn') {
      const out = rank < 8 ? [square[0] + (rank + 1)] : [];
      if (rank === 2) out.push(square[0] + 4);
      return out;
    }
    const [directions, steps] = REACH[piece];
    const out = [];
    for (const [df, dr] of directions) {
      for (let i = 1; i <= steps; i++) {
        const f = file + df * i, r = rank + dr * i;
        if (f < 0 || f > 7 || r < 1 || r > 8) break;
        out.push(FILES[f] + r);
      }
    }
    return out;
  }

  /** Shortest route as a list of squares including both ends, or null if there is none. */
  function shortestRoute(piece, from, to, forbidden = new Set()) {
    const cameFrom = new Map([[from, null]]);
    const queue = [from];
    while (queue.length) {
      const here = queue.shift();
      if (here === to) {
        const route = [];
        for (let s = to; s; s = cameFrom.get(s)) route.unshift(s);
        return route;
      }
      for (const next of movesFrom(piece, here)) {
        if (cameFrom.has(next) || (forbidden.has(next) && next !== to)) continue;
        cameFrom.set(next, here);
        queue.push(next);
      }
    }
    return null;
  }

  const pick = (list, random) => list[Math.floor(random() * list.length)];

  function shuffle(list, random = Math.random) {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }

  /** Part 2: a piece on a square. Pawns only stand where a white pawn can. */
  function placePiece(piece, random = Math.random) {
    const allowed = piece === 'pawn' ? SQUARES.filter(s => s[1] > 1 && s[1] < 8) : SQUARES;
    return { piece, square: pick(allowed, random) };
  }

  /** Part 3: a start and an end at least two moves apart. */
  function routePuzzle(piece, random = Math.random) {
    for (;;) {
      const from = pick(SQUARES, random);
      const near = new Set([from, ...movesFrom(piece, from)]);
      const far = SQUARES.filter(s => !near.has(s) && shortestRoute(piece, from, s));
      if (!far.length) continue;
      const to = pick(far, random);
      return { piece, from, to, forbidden: new Set(), best: shortestRoute(piece, from, to) };
    }
  }

  /** Part 4: a knight hunts a queen that stays put but takes anything that lands in her reach. */
  function huntPuzzle(random = Math.random) {
    for (;;) {
      const to = pick(SQUARES, random);
      const forbidden = new Set(movesFrom('queen', to));
      const starts = SQUARES.filter(s => s !== to && !forbidden.has(s));
      const from = pick(starts, random);
      const best = shortestRoute('knight', from, to, forbidden);
      if (best && best.length > 2) return { piece: 'knight', from, to, forbidden, best };
    }
  }

  return { PIECES, SQUARES, isDark, movesFrom, shortestRoute, shuffle, placePiece, routePuzzle, huntPuzzle, pick };
})();

if (typeof module !== 'undefined') module.exports = Drills;
