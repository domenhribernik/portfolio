/*
 * Saved progress. Everything stays in this browser's localStorage.
 *
 * A drill attempt is { t, ok, ms, aid, ... }: when, whether it was right, how long it
 * took, and whether the board was showing. A game is
 * { t, mode, level, color, result, moves, run, looks, illegal }.
 */
const Store = (() => {
  'use strict';

  const PREFIX = 'memory-chess:';
  const LIMIT = 3000; // attempts kept per drill, newest win
  const DRILLS = ['squares', 'moves', 'route', 'hunt'];
  let memory = {}; // used when storage is blocked or full, so the app still runs

  function read(key, fallback) {
    if (key in memory) return memory[key];
    try {
      const raw = localStorage.getItem(PREFIX + key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch {
      return fallback;
    }
  }

  function write(key, value) {
    try {
      localStorage.setItem(PREFIX + key, JSON.stringify(value));
      delete memory[key];
    } catch {
      memory[key] = value;
    }
  }

  function remove(key) {
    delete memory[key];
    try { localStorage.removeItem(PREFIX + key); } catch { /* nothing was saved */ }
  }

  const attempts = drill => {
    const list = read('log:' + drill, []);
    return Array.isArray(list) ? list : [];
  };

  function record(drill, attempt) {
    const entry = { t: Date.now(), ...attempt };
    write('log:' + drill, [...attempts(drill), entry].slice(-LIMIT));
    if (drill !== 'games') {
      const { now = 0, best = 0 } = read('streak:' + drill, {});
      const next = entry.ok ? now + 1 : 0;
      write('streak:' + drill, { now: next, best: Math.max(best, next) });
    }
    return entry;
  }

  const streak = drill => ({ now: 0, best: 0, ...read('streak:' + drill, {}) });

  const median = list => {
    if (!list.length) return null;
    const s = [...list].sort((a, b) => a - b), mid = s.length >> 1;
    return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  };

  /** Totals for a list of attempts. accuracy runs 0 to 1, or null with no data. */
  function summarize(list) {
    const right = list.filter(a => a.ok).length;
    return {
      total: list.length,
      right,
      accuracy: list.length ? right / list.length : null,
      ms: median(list.filter(a => a.ok && a.ms).map(a => a.ms)),
    };
  }

  const dayKey = t => {
    const d = new Date(t);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  /** One summary per day that had practice, oldest first. */
  function byDay(list, days = 14) {
    const groups = new Map();
    for (const a of list) {
      const k = dayKey(a.t);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(a);
    }
    return [...groups].sort((a, b) => (a[0] < b[0] ? -1 : 1)).slice(-days)
      .map(([day, items]) => ({ day, ...summarize(items) }));
  }

  /** Accuracy for each square that has come up in Part 1. */
  function bySquare(list) {
    const out = {};
    for (const a of list) if (a.sq) (out[a.sq] = out[a.sq] || []).push(a);
    return Object.fromEntries(Object.entries(out).map(([sq, items]) => [sq, summarize(items)]));
  }

  function clearStats() {
    for (const drill of DRILLS) { remove('log:' + drill); remove('streak:' + drill); }
    remove('log:games');
  }

  return { DRILLS, read, write, remove, attempts, record, streak, summarize, byDay, bySquare, clearStats };
})();

if (typeof module !== 'undefined') module.exports = Store;
