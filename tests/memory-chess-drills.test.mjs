/* views/memory-chess: the puzzles behind Parts 1 to 4. */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from './fixtures/memory-chess-load.mjs';

const D = load('drills');
const { ChessCore } = load('chess-core');

test('square colours', () => {
  for (const s of ['a1', 'h8', 'd4', 'f6']) assert.equal(D.isDark(s), true, s);
  for (const s of ['h1', 'a8', 'e4', 'd1']) assert.equal(D.isDark(s), false, s);
  assert.equal(D.SQUARES.filter(D.isDark).length, 32);
});

test('moves on an empty board agree with the rules engine for every piece and square', () => {
  const letter = { knight: 'N', bishop: 'B', rook: 'R', queen: 'Q' };
  for (const [piece, l] of Object.entries(letter)) {
    for (const square of D.SQUARES) {
      const file = square.charCodeAt(0) - 97;
      const rows = Array(8).fill('8');
      rows[8 - square[1]] = `${file || ''}${l}${7 - file || ''}`;
      const game = new ChessCore.Game(`${rows.join('/')} w - - 0 1`);
      const expected = game.pseudoMoves(false).map(m => ChessCore.uci(m).slice(2, 4)).sort();
      assert.deepEqual(D.movesFrom(piece, square).sort(), expected, `${piece} ${square}`);
    }
  }
  assert.deepEqual(D.movesFrom('king', 'a1').sort(), ['a2', 'b1', 'b2']);
  assert.equal(D.movesFrom('king', 'e4').length, 8);
  assert.deepEqual(D.movesFrom('pawn', 'e2'), ['e3', 'e4']);
  assert.deepEqual(D.movesFrom('pawn', 'e3'), ['e4']);
});

test('shortest routes', () => {
  assert.equal(D.shortestRoute('knight', 'a1', 'b2').length - 1, 4);
  assert.equal(D.shortestRoute('knight', 'a1', 'h8').length - 1, 6);
  assert.equal(D.shortestRoute('king', 'a1', 'h8').length - 1, 7);
  assert.equal(D.shortestRoute('bishop', 'a1', 'a2'), null);
});

test('route puzzles are solvable and never one move long', () => {
  for (const piece of ['knight', 'bishop', 'rook', 'queen', 'king']) {
    for (let i = 0; i < 200; i++) {
      const p = D.routePuzzle(piece);
      assert.ok(p.best.length >= 3);
      assert.deepEqual([p.best[0], p.best.at(-1)], [p.from, p.to]);
    }
  }
});

test('hunt puzzles have a safe route to the queen', () => {
  for (let i = 0; i < 500; i++) {
    const p = D.huntPuzzle();
    const queen = new Set(D.movesFrom('queen', p.to));
    assert.ok(p.best.length >= 3);
    for (const [n, s] of p.best.entries()) {
      assert.ok(!queen.has(s), `${s} is attacked by the queen on ${p.to}`);
      if (n) assert.ok(D.movesFrom('knight', p.best[n - 1]).includes(s));
    }
  }
});

test('pawns are placed where white pawns can stand', () => {
  for (let i = 0; i < 300; i++) assert.match(D.placePiece('pawn').square, /[a-h][2-7]/);
});
