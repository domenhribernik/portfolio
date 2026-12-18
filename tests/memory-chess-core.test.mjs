/* views/memory-chess: the chess rules, reading typed moves, and the computer opponent. */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from './fixtures/memory-chess-load.mjs';

const { ChessCore } = load('chess-core');
const { Game, chooseMove, uci, LEVELS } = ChessCore;

const perft = (g, depth) => {
  if (!depth) return 1;
  let n = 0;
  for (const m of g.pseudoMoves(false)) {
    if (!g.make(m)) continue;
    n += perft(g, depth - 1);
    g.undo();
  }
  return n;
};

// Published node counts; any error in castling, en passant, promotion or pins breaks them.
const PERFT = [
  ['start', 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 4, 197281],
  ['kiwipete', 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', 3, 97862],
  ['en passant pins', '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', 5, 674624],
  ['promotions', 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', 4, 422333],
  ['position 5', 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', 3, 62379],
  ['position 6', 'r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10', 3, 89890],
];
for (const [name, fen, depth, nodes] of PERFT) {
  test(`move generation: ${name}`, () => assert.equal(perft(new Game(fen), depth), nodes));
}

test('make and undo restore the position and its hash', () => {
  const g = new Game(PERFT[1][1]);
  const before = [g.fen(), g.lo, g.hi];
  const walk = depth => {
    if (!depth) return;
    for (const m of g.legalMoves()) {
      g.make(m);
      const { lo, hi } = g;
      g.rehash();
      assert.deepEqual([g.lo, g.hi], [lo, hi], 'incremental hash matches a fresh one');
      walk(depth - 1);
      g.undo();
    }
  };
  walk(2);
  assert.deepEqual([g.fen(), g.lo, g.hi], before);
});

const after = (...moves) => {
  const g = new Game();
  moves.forEach(m => assert.ok(g.play(m), `${m} should be legal`));
  return g;
};

test('reads the ways people type moves', () => {
  const kind = (g, t) => g.parse(t).kind;
  const san = (g, t) => g.parse(t).san;
  const g = new Game();
  for (const t of ['Nf3', 'nf3', 'g1f3', 'g1-f3', ' Nf3 ', 'Ng1f3', 'Nf3!']) assert.equal(san(g, t), 'Nf3', t);
  for (const t of ['e4', 'E4', 'e2e4', 'e4.']) assert.equal(san(g, t), 'e4', t);
  assert.equal(kind(g, 'Nd4'), 'illegal');
  assert.equal(kind(g, 'e5'), 'illegal');
  assert.equal(kind(g, 'Nxf3'), 'illegal', 'nothing to capture there');
  for (const t of ['', 'hello', 'N', 'e9', 'Nf']) assert.equal(kind(g, t), 'unreadable', t);

  const it = after('e4', 'e5', 'Nf3', 'Nc6');
  assert.equal(san(it, 'bc4'), 'Bc4');
  it.play('Bc4'); it.play('Nf6');
  for (const t of ['O-O', '0-0', 'o-o', 'oo', 'e1g1']) assert.equal(san(it, t), 'O-O', t);
  assert.equal(kind(it, 'O-O-O'), 'illegal');

  const sc = after('e4', 'd5');
  for (const t of ['exd5', 'ed5', 'e4d5', 'e4xd5']) assert.equal(san(sc, t), 'exd5', t);
  assert.equal(kind(sc, 'd5'), 'illegal', 'a pawn capture names its file');
});

test('asks when a move is ambiguous or needs a promotion piece', () => {
  const two = new Game('4k3/8/8/8/8/8/8/1N2KN2 w - - 0 1');
  const r = two.parse('Nd2');
  assert.equal(r.reason, 'ambiguous');
  assert.deepEqual(r.options.sort(), ['Nbd2', 'Nfd2']);
  assert.equal(two.parse('Nbd2').san, 'Nbd2');

  const p = new Game('7k/P7/8/8/8/8/8/K7 w - - 0 1');
  assert.equal(p.parse('a8').reason, 'promotion');
  assert.deepEqual(p.parse('a7a8').options, ['a8=Q+', 'a8=R+', 'a8=B', 'a8=N']);
  for (const t of ['a8=N', 'a8N', 'a7a8n', 'a8=n']) assert.equal(p.parse(t).san, 'a8=N', t);
});

test('recognises how games end', () => {
  assert.deepEqual(after('f3', 'e5', 'g4', 'Qh4').outcome(), { result: '0-1', reason: 'checkmate' });
  assert.equal(after('f3', 'e5', 'g4').san(after('f3', 'e5', 'g4').parse('Qh4').move), 'Qh4#');
  assert.equal(new Game('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1').outcome().reason, 'stalemate');
  assert.equal(new Game('8/8/4k3/8/8/4K3/8/5B2 w - - 0 1').outcome().reason, 'insufficient material');
  assert.equal(new Game('8/8/4k3/8/8/4K3/8/5R2 w - - 0 1').outcome(), null);
  assert.equal(new Game('8/8/4k3/8/8/4K3/8/5R2 w - - 100 80').outcome().reason, 'the fifty-move rule');
  const shuffle = ['Nf3', 'Nf6', 'Ng1', 'Ng8'];
  assert.equal(after(...shuffle).outcome(), null);
  assert.equal(after(...shuffle, ...shuffle).outcome().reason, 'threefold repetition');
});

test('every level plays only legal moves and leaves the game untouched', () => {
  LEVELS.forEach((level, i) => {
    const g = after('e4', 'e5');
    const fen = g.fen();
    const move = uci(chooseMove(g, i));
    assert.equal(g.fen(), fen);
    assert.ok(g.play(move), `${level.name} played ${move}`);
  });
});

test('stronger levels find mates and win loose pieces', () => {
  const mate = '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 20';
  for (const i of [0, 1, 2, 3, 4]) {
    assert.equal(uci(chooseMove(new Game(mate), i)), 'a1a8', LEVELS[i].name);
  }
  const mateIn2 = 'kbK5/pp6/1P6/8/8/8/8/R7 w - - 0 20';
  assert.equal(uci(chooseMove(new Game(mateIn2), 3)), 'a1a6');
  const hanging = 'rnb1kbnr/pppp1ppp/8/4p1q1/4P3/3P4/PPP2PPP/RNBQKBNR w KQkq - 0 9';
  for (const i of [2, 3, 4]) assert.equal(uci(chooseMove(new Game(hanging), i)), 'c1g5');
});
