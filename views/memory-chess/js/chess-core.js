/*
 * Chess rules and the computer opponent.
 *
 * Everything lives inside one self-contained factory so the same source can run
 * on the page, in Node tests, and (through toString) in a blob Worker. A blob
 * Worker is used because browsers refuse file:// workers, and the app should
 * work by simply opening the HTML files.
 */
function createChessCore() {
  'use strict';

  const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const WHITE = 0, BLACK = 1;
  const PAWN = 1, KNIGHT = 2, BISHOP = 3, ROOK = 4, QUEEN = 5, KING = 6;
  const LETTERS = ' PNBRQK';
  const FLAG_DOUBLE = 1, FLAG_EP = 2, FLAG_CASTLE = 4;

  // Squares use 0x88 indexing: a1 = 0, h1 = 7, a8 = 112. Black pieces have bit 8 set.
  const KNIGHT_STEPS = [33, 31, 18, 14, -14, -18, -31, -33];
  const KING_STEPS = [1, -1, 16, -16, 17, 15, -15, -17];
  const BISHOP_STEPS = [17, 15, -15, -17];
  const ROOK_STEPS = [1, -1, 16, -16];
  const STEPS = [null, null, KNIGHT_STEPS, BISHOP_STEPS, ROOK_STEPS, KING_STEPS, KING_STEPS];

  const squareName = sq => 'abcdefgh'[sq & 7] + ((sq >> 4) + 1);
  const squareIndex = name => (name.charCodeAt(1) - 49) * 16 + name.charCodeAt(0) - 97;

  // Moves are packed in one integer: from, to, captured piece, promotion, flags.
  const pack = (from, to, captured, promo, flag) =>
    from | (to << 7) | (captured << 14) | (promo << 18) | (flag << 21);
  const moveFrom = m => m & 127;
  const moveTo = m => (m >> 7) & 127;
  const moveCaptured = m => (m >> 14) & 15;
  const movePromo = m => (m >> 18) & 7;
  const moveFlag = m => (m >> 21) & 7;
  const uci = m => squareName(moveFrom(m)) + squareName(moveTo(m)) +
    (movePromo(m) ? LETTERS[movePromo(m)].toLowerCase() : '');

  // Castling rights that survive a move touching each square.
  const CASTLE_MASK = new Uint8Array(128).fill(15);
  CASTLE_MASK[4] = 12; CASTLE_MASK[0] = 13; CASTLE_MASK[7] = 14;
  CASTLE_MASK[116] = 3; CASTLE_MASK[112] = 7; CASTLE_MASK[119] = 11;

  // Zobrist keys (two 32-bit halves), from a fixed seed so hashes are repeatable.
  let seed = 0x2f6e2b1;
  const rand32 = () => {
    seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
    return seed | 0;
  };
  const keys = n => Int32Array.from({ length: n }, rand32);
  const PIECE_LO = keys(16 * 128), PIECE_HI = keys(16 * 128);
  const CASTLE_LO = keys(16), CASTLE_HI = keys(16);
  const EP_LO = keys(128), EP_HI = keys(128);
  const TURN_LO = rand32(), TURN_HI = rand32();

  class Game {
    constructor(fen) {
      this.load(fen || START_FEN);
    }

    load(fen) {
      const [placement, turn, castling, ep, half, full] = fen.trim().split(/\s+/);
      this.board = new Uint8Array(128);
      this.kings = [-1, -1];
      placement.split('/').forEach((row, r) => {
        let file = 0;
        for (const ch of row) {
          if (ch >= '1' && ch <= '8') { file += +ch; continue; }
          const type = LETTERS.indexOf(ch.toUpperCase());
          const color = ch === ch.toUpperCase() ? WHITE : BLACK;
          const sq = (7 - r) * 16 + file++;
          this.board[sq] = type | (color << 3);
          if (type === KING) this.kings[color] = sq;
        }
      });
      this.turn = turn === 'b' ? BLACK : WHITE;
      this.castling = 0;
      for (const ch of castling || '-') {
        const i = 'KQkq'.indexOf(ch);
        if (i >= 0) this.castling |= 1 << i;
      }
      this.half = +half || 0;
      this.full = +full || 1;
      this.ep = ep && ep !== '-' ? squareIndex(ep) : -1;
      if (this.ep >= 0 && !this.epCapturable(this.ep, this.turn)) this.ep = -1;
      this.stack = [];
      this.rehash();
    }

    rehash() {
      let lo = CASTLE_LO[this.castling], hi = CASTLE_HI[this.castling];
      for (let sq = 0; sq < 128; sq++) {
        if (sq & 0x88 || !this.board[sq]) continue;
        const k = this.board[sq] * 128 + sq;
        lo ^= PIECE_LO[k]; hi ^= PIECE_HI[k];
      }
      if (this.ep >= 0) { lo ^= EP_LO[this.ep]; hi ^= EP_HI[this.ep]; }
      if (this.turn) { lo ^= TURN_LO; hi ^= TURN_HI; }
      this.lo = lo; this.hi = hi;
    }

    fen() {
      const rows = [];
      for (let r = 7; r >= 0; r--) {
        let row = '', empty = 0;
        for (let f = 0; f < 8; f++) {
          const p = this.board[r * 16 + f];
          if (!p) { empty++; continue; }
          if (empty) { row += empty; empty = 0; }
          row += p >> 3 ? LETTERS[p & 7].toLowerCase() : LETTERS[p & 7];
        }
        rows.push(row + (empty || ''));
      }
      const castling = [...'KQkq'].filter((_, i) => this.castling & (1 << i)).join('') || '-';
      const ep = this.ep >= 0 ? squareName(this.ep) : '-';
      return `${rows.join('/')} ${this.turn ? 'b' : 'w'} ${castling} ${ep} ${this.half} ${this.full}`;
    }

    /** Occupied squares as { e1: 'wK', ... }, matching the asset file names. */
    position() {
      const out = {};
      for (let sq = 0; sq < 128; sq++) {
        const p = this.board[sq];
        if (!(sq & 0x88) && p) out[squareName(sq)] = (p >> 3 ? 'b' : 'w') + LETTERS[p & 7];
      }
      return out;
    }

    epCapturable(ep, by) {
      const pawn = PAWN | (by << 3);
      const back = by === WHITE ? -16 : 16;
      return [ep + back - 1, ep + back + 1].some(sq => !(sq & 0x88) && this.board[sq] === pawn);
    }

    attacked(sq, by) {
      const b = this.board, side = by << 3;
      const back = by === WHITE ? -16 : 16;
      let s = sq + back - 1;
      if (!(s & 0x88) && b[s] === (PAWN | side)) return true;
      s = sq + back + 1;
      if (!(s & 0x88) && b[s] === (PAWN | side)) return true;
      for (let i = 0; i < 8; i++) {
        s = sq + KNIGHT_STEPS[i];
        if (!(s & 0x88) && b[s] === (KNIGHT | side)) return true;
        const step = KING_STEPS[i];
        const slider = i < 4 ? ROOK : BISHOP;
        s = sq + step;
        if (!(s & 0x88) && b[s] === (KING | side)) return true;
        while (!(s & 0x88)) {
          const p = b[s];
          if (p) {
            if (p === (slider | side) || p === (QUEEN | side)) return true;
            break;
          }
          s += step;
        }
      }
      return false;
    }

    inCheck(color = this.turn) {
      return this.kings[color] >= 0 && this.attacked(this.kings[color], color ^ 1);
    }

    /** Moves that may still leave the king in check; make() has the final say. */
    pseudoMoves(capturesOnly) {
      const b = this.board, us = this.turn, side = us << 3, out = [];
      const forward = us === WHITE ? 16 : -16;
      const homeRank = us === WHITE ? 1 : 6, lastRank = us === WHITE ? 7 : 0;

      const pawnMove = (from, to, captured, flag) => {
        if (to >> 4 === lastRank) {
          for (let promo = QUEEN; promo >= KNIGHT; promo--) out.push(pack(from, to, captured, promo, flag));
        } else out.push(pack(from, to, captured, 0, flag));
      };

      for (let from = 0; from < 120; from++) {
        if (from & 0x88) { from += 7; continue; }
        const p = b[from];
        if (!p || (p & 8) !== side) continue;
        const type = p & 7;

        if (type === PAWN) {
          const one = from + forward;
          if (!(one & 0x88) && !b[one] && (!capturesOnly || one >> 4 === lastRank)) {
            pawnMove(from, one, 0, 0);
            const two = one + forward;
            if (from >> 4 === homeRank && !b[two]) pawnMove(from, two, 0, FLAG_DOUBLE);
          }
          for (let d = -1; d <= 1; d += 2) {
            const to = one + d;
            if (to & 0x88) continue;
            if (b[to] && (b[to] & 8) !== side) pawnMove(from, to, b[to], 0);
            else if (to === this.ep) pawnMove(from, to, PAWN | (side ^ 8), FLAG_EP);
          }
          continue;
        }

        const slides = type === BISHOP || type === ROOK || type === QUEEN;
        for (const step of STEPS[type]) {
          let to = from + step;
          while (!(to & 0x88)) {
            const target = b[to];
            if (!target) {
              if (!capturesOnly) out.push(pack(from, to, 0, 0, 0));
            } else {
              if ((target & 8) !== side) out.push(pack(from, to, target, 0, 0));
              break;
            }
            if (!slides) break;
            to += step;
          }
        }

        if (type === KING && !capturesOnly) {
          const rights = us === WHITE ? this.castling : this.castling >> 2;
          if (rights & 3 && !this.attacked(from, us ^ 1)) {
            if (rights & 1 && !b[from + 1] && !b[from + 2] && !this.attacked(from + 1, us ^ 1)) {
              out.push(pack(from, from + 2, 0, 0, FLAG_CASTLE));
            }
            if (rights & 2 && !b[from - 1] && !b[from - 2] && !b[from - 3] && !this.attacked(from - 1, us ^ 1)) {
              out.push(pack(from, from - 2, 0, 0, FLAG_CASTLE));
            }
          }
        }
      }
      return out;
    }

    put(sq, p) {
      this.board[sq] = p;
      const k = p * 128 + sq;
      this.lo ^= PIECE_LO[k]; this.hi ^= PIECE_HI[k];
    }

    clear(sq) {
      const k = this.board[sq] * 128 + sq;
      this.lo ^= PIECE_LO[k]; this.hi ^= PIECE_HI[k];
      this.board[sq] = 0;
    }

    /** Plays a pseudo-legal move. Returns false, with nothing changed, if it is illegal. */
    make(m) {
      const from = moveFrom(m), to = moveTo(m), flag = moveFlag(m), promo = movePromo(m);
      const us = this.turn, p = this.board[from];
      this.stack.push({
        m, castling: this.castling, ep: this.ep, half: this.half, lo: this.lo, hi: this.hi,
      });

      if (this.ep >= 0) { this.lo ^= EP_LO[this.ep]; this.hi ^= EP_HI[this.ep]; this.ep = -1; }
      if (flag === FLAG_EP) this.clear(to + (us === WHITE ? -16 : 16));
      else if (moveCaptured(m)) this.clear(to);
      this.clear(from);
      this.put(to, promo ? promo | (us << 3) : p);

      if (flag === FLAG_CASTLE) {
        const kingside = to > from;
        this.clear(kingside ? to + 1 : to - 2);
        this.put(kingside ? to - 1 : to + 1, ROOK | (us << 3));
      }
      if ((p & 7) === KING) this.kings[us] = to;

      const rights = this.castling & CASTLE_MASK[from] & CASTLE_MASK[to];
      if (rights !== this.castling) {
        this.lo ^= CASTLE_LO[this.castling] ^ CASTLE_LO[rights];
        this.hi ^= CASTLE_HI[this.castling] ^ CASTLE_HI[rights];
        this.castling = rights;
      }
      if (flag === FLAG_DOUBLE) {
        const ep = (from + to) >> 1;
        if (this.epCapturable(ep, us ^ 1)) {
          this.ep = ep; this.lo ^= EP_LO[ep]; this.hi ^= EP_HI[ep];
        }
      }
      this.half = (p & 7) === PAWN || moveCaptured(m) ? 0 : this.half + 1;
      if (us === BLACK) this.full++;
      this.turn = us ^ 1;
      this.lo ^= TURN_LO; this.hi ^= TURN_HI;

      if (this.attacked(this.kings[us], us ^ 1)) { this.undo(); return false; }
      return true;
    }

    undo() {
      const u = this.stack.pop();
      if (!u) return null;
      const from = moveFrom(u.m), to = moveTo(u.m), flag = moveFlag(u.m), captured = moveCaptured(u.m);
      const us = this.turn ^ 1, b = this.board;
      b[from] = movePromo(u.m) ? PAWN | (us << 3) : b[to];
      b[to] = 0;
      if (flag === FLAG_EP) b[to + (us === WHITE ? -16 : 16)] = captured;
      else if (captured) b[to] = captured;
      if (flag === FLAG_CASTLE) {
        const kingside = to > from;
        b[kingside ? to + 1 : to - 2] = ROOK | (us << 3);
        b[kingside ? to - 1 : to + 1] = 0;
      }
      if ((b[from] & 7) === KING) this.kings[us] = from;
      this.castling = u.castling; this.ep = u.ep; this.half = u.half;
      this.lo = u.lo; this.hi = u.hi;
      if (us === BLACK) this.full--;
      this.turn = us;
      return u.m;
    }

    legalMoves() {
      return this.pseudoMoves(false).filter(m => {
        if (!this.make(m)) return false;
        this.undo();
        return true;
      });
    }

    /** How many times the current position has occurred, counting now. */
    repetitions() {
      let n = 1;
      const first = Math.max(0, this.stack.length - this.half);
      for (let i = this.stack.length - 2; i >= first; i -= 2) {
        if (this.stack[i].lo === this.lo && this.stack[i].hi === this.hi) n++;
      }
      return n;
    }

    insufficientMaterial() {
      let minors = 0, knights = 0;
      const bishopShades = new Set();
      for (let sq = 0; sq < 128; sq++) {
        if (sq & 0x88) continue;
        const type = this.board[sq] & 7;
        if (!type || type === KING) continue;
        if (type === KNIGHT) { minors++; knights++; }
        else if (type === BISHOP) { minors++; bishopShades.add(((sq >> 4) + sq) & 1); }
        else return false;
      }
      return minors <= 1 || (knights === 0 && bishopShades.size === 1);
    }

    /** null while the game goes on, else { result: '1-0' | '0-1' | '1/2-1/2', reason }. */
    outcome() {
      if (!this.legalMoves().length) {
        if (this.inCheck()) return { result: this.turn ? '1-0' : '0-1', reason: 'checkmate' };
        return { result: '1/2-1/2', reason: 'stalemate' };
      }
      if (this.insufficientMaterial()) return { result: '1/2-1/2', reason: 'insufficient material' };
      if (this.repetitions() >= 3) return { result: '1/2-1/2', reason: 'threefold repetition' };
      if (this.half >= 100) return { result: '1/2-1/2', reason: 'the fifty-move rule' };
      return null;
    }

    san(m, legal = this.legalMoves()) {
      const from = moveFrom(m), to = moveTo(m), type = this.board[from] & 7;
      let text;
      if (moveFlag(m) === FLAG_CASTLE) text = to > from ? 'O-O' : 'O-O-O';
      else if (type === PAWN) {
        text = (moveCaptured(m) ? 'abcdefgh'[from & 7] + 'x' : '') + squareName(to);
        if (movePromo(m)) text += '=' + LETTERS[movePromo(m)];
      } else {
        const rivals = legal.filter(o => moveTo(o) === to && moveFrom(o) !== from &&
          (this.board[moveFrom(o)] & 7) === type);
        let hint = '';
        if (rivals.length) {
          if (!rivals.some(o => (moveFrom(o) & 7) === (from & 7))) hint = squareName(from)[0];
          else if (!rivals.some(o => moveFrom(o) >> 4 === from >> 4)) hint = squareName(from)[1];
          else hint = squareName(from);
        }
        text = LETTERS[type] + hint + (moveCaptured(m) ? 'x' : '') + squareName(to);
      }
      this.make(m);
      if (this.inCheck()) text += this.legalMoves().length ? '+' : '#';
      this.undo();
      return text;
    }

    /**
     * Reads a typed move: SAN ("Nf3", "exd5", "O-O"), or squares ("g1f3").
     * Returns { kind: 'move', move, san }
     *       | { kind: 'choose', reason: 'promotion' | 'ambiguous', options: [san] }
     *       | { kind: 'illegal' } | { kind: 'unreadable' }
     */
    parse(input) {
      const text = input.trim().replace(/[+#!?.\s]+$/, '').replace(/\s+/g, '');
      const legal = this.legalMoves();
      const typeOf = m => this.board[moveFrom(m)] & 7;

      const settle = matches => {
        if (!matches.length) return { kind: 'illegal' };
        if (matches.length === 1) return { kind: 'move', move: matches[0], san: this.san(matches[0], legal) };
        const promotion = matches.every(m => movePromo(m) && moveFrom(m) === moveFrom(matches[0]));
        return {
          kind: 'choose',
          reason: promotion ? 'promotion' : 'ambiguous',
          options: matches.map(m => this.san(m, legal)),
        };
      };

      const castle = /^[o0]-?[o0](-?[o0])?$/i.exec(text);
      if (castle) {
        return settle(legal.filter(m => moveFlag(m) === FLAG_CASTLE &&
          (moveTo(m) < moveFrom(m)) === Boolean(castle[1])));
      }

      const coords = /^([a-h][1-8])[-x]?([a-h][1-8])=?([qrbn])?$/i.exec(text);
      if (coords) {
        const from = squareIndex(coords[1].toLowerCase()), to = squareIndex(coords[2].toLowerCase());
        const promo = coords[3] ? LETTERS.indexOf(coords[3].toUpperCase()) : 0;
        return settle(legal.filter(m => moveFrom(m) === from && moveTo(m) === to &&
          (!promo || movePromo(m) === promo)));
      }

      const bySan = (piece, rest) => {
        const s = /^([a-h])?([1-8])?(x)?([a-h][1-8])(?:=?([qrbn]))?$/i.exec(rest);
        if (!s) return null;
        const type = piece ? LETTERS.indexOf(piece.toUpperCase()) : PAWN;
        const file = s[1] ? s[1].toLowerCase().charCodeAt(0) - 97 : -1;
        const rank = s[2] ? +s[2] - 1 : -1;
        const to = squareIndex(s[4].toLowerCase());
        const promo = s[5] ? LETTERS.indexOf(s[5].toUpperCase()) : 0;
        return legal.filter(m => typeOf(m) === type && moveTo(m) === to &&
          (file < 0 || (moveFrom(m) & 7) === file) && (rank < 0 || moveFrom(m) >> 4 === rank) &&
          (!s[3] || moveCaptured(m)) && (!promo || movePromo(m) === promo) &&
          // A bare "d5" means a pawn push; a pawn capture has to name its file.
          (type !== PAWN || file >= 0 || !moveCaptured(m)));
      };

      if (/^[KQRBN]/.test(text) || /^[kqrn]/.test(text)) {
        const matches = bySan(text[0], text.slice(1));
        return matches ? settle(matches) : { kind: 'unreadable' };
      }
      const pawn = bySan('', text);
      if (pawn && pawn.length) return settle(pawn);
      // "bc4" is how people type Bc4 without reaching for shift. "bxc4" stays a pawn capture.
      const bishop = text[0] === 'b' && !text.includes('x') ? bySan('B', text.slice(1)) : null;
      if (bishop && bishop.length) return settle(bishop);
      return pawn || bishop ? { kind: 'illegal' } : { kind: 'unreadable' };
    }

    /** Plays a move given as SAN or squares. Returns its SAN, or null if it can't be played. */
    play(text) {
      const r = this.parse(text);
      if (r.kind !== 'move') return null;
      this.make(r.move);
      return r.san;
    }
  }

  /* ---------- Computer opponent ---------- */

  const VALUE = [0, 100, 320, 330, 500, 900, 0];
  // Piece-square tables from White's side, rank 8 first.
  const PST = [null,
    [0, 0, 0, 0, 0, 0, 0, 0, 50, 50, 50, 50, 50, 50, 50, 50, 10, 10, 20, 30, 30, 20, 10, 10, 5, 5, 10, 25, 25, 10, 5, 5,
      0, 0, 0, 20, 20, 0, 0, 0, 5, -5, -10, 0, 0, -10, -5, 5, 5, 10, 10, -20, -20, 10, 10, 5, 0, 0, 0, 0, 0, 0, 0, 0],
    [-50, -40, -30, -30, -30, -30, -40, -50, -40, -20, 0, 0, 0, 0, -20, -40, -30, 0, 10, 15, 15, 10, 0, -30,
      -30, 5, 15, 20, 20, 15, 5, -30, -30, 0, 15, 20, 20, 15, 0, -30, -30, 5, 10, 15, 15, 10, 5, -30,
      -40, -20, 0, 5, 5, 0, -20, -40, -50, -40, -30, -30, -30, -30, -40, -50],
    [-20, -10, -10, -10, -10, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 10, 10, 5, 0, -10,
      -10, 5, 5, 10, 10, 5, 5, -10, -10, 0, 10, 10, 10, 10, 0, -10, -10, 10, 10, 10, 10, 10, 10, -10,
      -10, 5, 0, 0, 0, 0, 5, -10, -20, -10, -10, -10, -10, -10, -10, -20],
    [0, 0, 0, 0, 0, 0, 0, 0, 5, 10, 10, 10, 10, 10, 10, 5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5,
      -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, 0, 0, 0, 5, 5, 0, 0, 0],
    [-20, -10, -10, -5, -5, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 5, 5, 5, 0, -10, -5, 0, 5, 5, 5, 5, 0, -5,
      0, 0, 5, 5, 5, 5, 0, -5, -10, 5, 5, 5, 5, 5, 0, -10, -10, 0, 5, 0, 0, 0, 0, -10, -20, -10, -10, -5, -5, -10, -10, -20],
    [-30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30,
      -30, -40, -40, -50, -50, -40, -40, -30, -20, -30, -30, -40, -40, -30, -30, -20, -10, -20, -20, -20, -20, -20, -20, -10,
      20, 20, 0, 0, 0, 0, 20, 20, 20, 30, 10, 0, 0, 10, 30, 20],
  ];
  const KING_ENDGAME = [-50, -40, -30, -20, -20, -30, -40, -50, -30, -20, -10, 0, 0, -10, -20, -30,
    -30, -10, 20, 30, 30, 20, -10, -30, -30, -10, 30, 40, 40, 30, -10, -30, -30, -10, 30, 40, 40, 30, -10, -30,
    -30, -10, 20, 30, 30, 20, -10, -30, -30, -30, 0, 0, 0, 0, -30, -30, -50, -30, -30, -30, -30, -30, -30, -50];

  const centerDistance = sq => Math.max(3 - (sq & 7), (sq & 7) - 4) + Math.max(3 - (sq >> 4), (sq >> 4) - 4);

  /** Static score in centipawns from the side to move's point of view. */
  function evaluate(g) {
    const score = [0, 0], army = [0, 0], bishops = [0, 0];
    for (let sq = 0; sq < 120; sq++) {
      if (sq & 0x88) { sq += 7; continue; }
      const p = g.board[sq];
      if (!p) continue;
      const type = p & 7, color = p >> 3;
      if (type === KING) continue;
      const i = color ? (sq >> 4) * 8 + (sq & 7) : (7 - (sq >> 4)) * 8 + (sq & 7);
      score[color] += VALUE[type] + PST[type][i];
      if (type !== PAWN) army[color] += VALUE[type];
      if (type === BISHOP) bishops[color]++;
    }
    const endgame = army[0] + army[1] <= 2600;
    for (let color = 0; color < 2; color++) {
      const sq = g.kings[color];
      const i = color ? (sq >> 4) * 8 + (sq & 7) : (7 - (sq >> 4)) * 8 + (sq & 7);
      score[color] += (endgame ? KING_ENDGAME : PST[KING])[i];
      if (bishops[color] >= 2) score[color] += 30;
      // With a won endgame, herd the bare king to the edge so mate gets found.
      if (army[color] >= 500 && !army[color ^ 1]) {
        const enemy = g.kings[color ^ 1];
        const gap = Math.abs((sq & 7) - (enemy & 7)) + Math.abs((sq >> 4) - (enemy >> 4));
        score[color] += centerDistance(enemy) * 12 + (14 - gap) * 5;
      }
    }
    return score[g.turn] - score[g.turn ^ 1];
  }

  const MATE = 30000, INF = 32000, OUT_OF_TIME = { timeout: true };
  const TT_SIZE = 1 << 18;

  class Search {
    constructor(game, ms) {
      this.g = game;
      this.deadline = Date.now() + ms;
      this.nodes = 0;
      this.ttKey = new Int32Array(TT_SIZE);
      this.ttMove = new Int32Array(TT_SIZE);
      this.ttScore = new Int16Array(TT_SIZE);
      this.ttInfo = new Uint8Array(TT_SIZE); // depth * 4 + bound (1 exact, 2 lower, 3 upper)
      this.killers = new Int32Array(128);
      this.history = new Int32Array(16 * 128);
    }

    tick() {
      if ((++this.nodes & 1023) === 0 && Date.now() > this.deadline) throw OUT_OF_TIME;
    }

    order(moves, best, ply) {
      const score = m => {
        if (m === best) return 1e9;
        if (moveCaptured(m)) return 1e8 + (moveCaptured(m) & 7) * 100 - (this.g.board[moveFrom(m)] & 7);
        if (movePromo(m)) return 9e7 + movePromo(m);
        if (m === this.killers[ply]) return 8e7;
        return Math.min(7e7, this.history[this.g.board[moveFrom(m)] * 128 + moveTo(m)]);
      };
      return moves.map(m => [score(m), m]).sort((a, b) => b[0] - a[0]).map(x => x[1]);
    }

    quiesce(alpha, beta, ply) {
      this.tick();
      const g = this.g;
      const stand = evaluate(g);
      if (stand >= beta || ply > 60) return stand;
      let best = stand;
      if (stand > alpha) alpha = stand;
      for (const m of this.order(g.pseudoMoves(true), 0, ply)) {
        if (stand + VALUE[moveCaptured(m) & 7] + (movePromo(m) ? 800 : 0) + 150 < alpha) continue;
        if (!g.make(m)) continue;
        const s = -this.quiesce(-beta, -alpha, ply + 1);
        g.undo();
        if (s > best) best = s;
        if (s > alpha) alpha = s;
        if (alpha >= beta) break;
      }
      return best;
    }

    negamax(depth, alpha, beta, ply) {
      this.tick();
      const g = this.g;
      if (ply > 0 && (g.half >= 100 || g.repetitions() >= 2 || g.insufficientMaterial())) return 0;
      const check = g.inCheck();
      if (check && ply < 60) depth++;
      if (depth <= 0) return this.quiesce(alpha, beta, ply);

      const slot = g.lo & (TT_SIZE - 1);
      const hit = this.ttKey[slot] === g.hi && this.ttInfo[slot] ? this.ttMove[slot] : 0;
      if (hit && ply > 0 && this.ttInfo[slot] >> 2 >= depth) {
        const s = this.ttScore[slot], bound = this.ttInfo[slot] & 3;
        if (bound === 1 || (bound === 2 && s >= beta) || (bound === 3 && s <= alpha)) return s;
      }

      const start = alpha;
      let best = -INF, bestMove = 0, played = 0;
      for (const m of this.order(g.pseudoMoves(false), hit, ply)) {
        if (!g.make(m)) continue;
        played++;
        let s;
        if (played === 1) s = -this.negamax(depth - 1, -beta, -alpha, ply + 1);
        else {
          // Later, quiet moves get a cheap look first and a full one only if they surprise.
          const reduce = depth >= 3 && played > 4 && !check && !moveCaptured(m) && !movePromo(m) ? 1 : 0;
          s = -this.negamax(depth - 1 - reduce, -alpha - 1, -alpha, ply + 1);
          if (s > alpha && (reduce || s < beta)) s = -this.negamax(depth - 1, -beta, -alpha, ply + 1);
        }
        g.undo();
        if (s > best) { best = s; bestMove = m; }
        if (s > alpha) alpha = s;
        if (alpha >= beta) {
          if (!moveCaptured(m)) {
            this.killers[ply] = m;
            this.history[g.board[moveFrom(m)] * 128 + moveTo(m)] += depth * depth;
          }
          break;
        }
      }
      if (!played) return check ? ply - MATE : 0;
      // Mate scores depend on distance from the root, so they are not reusable.
      if (Math.abs(best) < MATE - 200) {
        this.ttKey[slot] = g.hi; this.ttMove[slot] = bestMove; this.ttScore[slot] = best;
        this.ttInfo[slot] = (Math.min(depth, 63) << 2) | (best >= beta ? 2 : best > start ? 1 : 3);
      }
      return best;
    }
  }

  const LEVELS = [
    { name: 'Beginner', hint: 'Misses a lot', depth: 1, noise: 220, ms: 400 },
    { name: 'Casual', hint: 'Grabs loose pieces', depth: 2, noise: 90, ms: 800 },
    { name: 'Club', hint: 'Sees short tactics', depth: 3, noise: 35, ms: 1500 },
    { name: 'Strong', hint: 'Few free gifts', depth: 5, noise: 0, ms: 1200 },
    { name: 'Expert', hint: 'Takes its time', depth: 30, noise: 0, ms: 2500 },
  ];

  /** Picks the computer's move for the side to move, as a packed move (0 if none). */
  function chooseMove(game, levelIndex, random = Math.random) {
    const level = LEVELS[levelIndex];
    const legal = game.legalMoves();
    if (legal.length < 2) return legal[0] || 0;
    const search = new Search(game, level.ms);
    const baseline = game.stack.length;
    const opening = game.full <= 4;

    // Weaker levels, and everyone in the first few moves, judge each move on its own and
    // add some noise. That makes mistakes plausible and keeps openings varied.
    const noisy = (depth, noise) => {
      let pick = legal[0], top = -INF * 2;
      for (const m of legal) {
        game.make(m);
        let s = game.repetitions() >= 3 ? 0 : -search.negamax(depth - 1, -INF, INF, 1);
        game.undo();
        if (s < MATE - 200) s += (random() + random() - 1) * noise;
        if (s > top) { top = s; pick = m; }
      }
      return pick;
    };

    let best = legal[0];
    try {
      if (level.noise) return noisy(level.depth, level.noise);
      if (opening) return noisy(3, 25);
      let ordered = legal;
      for (let depth = 1; depth <= level.depth; depth++) {
        let alpha = -INF, bestNow = 0;
        for (const m of ordered) {
          game.make(m);
          let s;
          if (!bestNow) s = -search.negamax(depth - 1, -INF, -alpha, 1);
          else {
            s = -search.negamax(depth - 1, -alpha - 1, -alpha, 1);
            if (s > alpha) s = -search.negamax(depth - 1, -INF, -alpha, 1);
          }
          game.undo();
          if (s > alpha) { alpha = s; bestNow = m; best = m; }
        }
        ordered = [best, ...ordered.filter(m => m !== best)];
        if (Math.abs(alpha) > MATE - 200) break;
      }
    } catch (e) {
      if (e !== OUT_OF_TIME) throw e;
      while (game.stack.length > baseline) game.undo();
    }
    return best;
  }

  return { START_FEN, LEVELS, Game, chooseMove, evaluate, uci };
}

const ChessCore = createChessCore();

/** Runs the computer opponent off the main thread, so typing never stutters. */
class Opponent {
  constructor() {
    this.worker = null;
    this.pending = null;
    if (typeof Worker === 'undefined' || typeof Blob === 'undefined') return;
    try {
      const source = `const core = (${createChessCore.toString()})();
        onmessage = ({ data }) => {
          const g = new core.Game();
          data.moves.forEach(m => g.play(m));
          postMessage({ id: data.id, move: core.uci(core.chooseMove(g, data.level)) });
        };`;
      const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
      this.worker = new Worker(url);
      URL.revokeObjectURL(url);
      this.worker.onmessage = ({ data }) => {
        if (this.pending && this.pending.id === data.id) this.settle(data.move);
      };
      this.worker.onerror = () => {
        // No worker here (a strict browser, say): think on the page instead.
        this.worker = null;
        if (this.pending) this.settle(this.thinkHere(this.pending.moves, this.pending.level));
      };
    } catch {
      this.worker = null;
    }
  }

  settle(move) {
    const { resolve } = this.pending;
    this.pending = null;
    resolve(move);
  }

  thinkHere(moves, level) {
    const g = new ChessCore.Game();
    moves.forEach(m => g.play(m));
    return ChessCore.uci(ChessCore.chooseMove(g, level));
  }

  /** Resolves to the reply, e.g. "g8f6". A newer call or cancel() drops the older one. */
  reply(moves, level) {
    const id = (this.lastId = (this.lastId || 0) + 1);
    return new Promise(resolve => {
      this.pending = { id, moves, level, resolve };
      if (this.worker) this.worker.postMessage({ id, moves, level });
      else setTimeout(() => {
        if (this.pending && this.pending.id === id) this.settle(this.thinkHere(moves, level));
      }, 20);
    });
  }

  cancel() {
    this.pending = null;
  }
}

if (typeof module !== 'undefined') module.exports = { createChessCore, ChessCore, Opponent };
