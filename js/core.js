'use strict';
/* Shared state, sync, sound and question parsing. Host owns state; board renders it. */
const Feud = (() => {
  const KEY = 'feud.state.v2';
  const BANK_KEY = 'feud.bank.v2';
  const USED_KEY = 'feud.used.v2';
  const bc = 'BroadcastChannel' in self ? new BroadcastChannel('feud.v2') : null;

  // Swap file names here if a sound doesn't match.
  const SOUNDS = {
    reveal: 'sounds/family-feud-good-answer.mp3',
    top: 'sounds/family-feud-yes-ding.mp3',
    strike: 'sounds/wrong-answer-family-feud-strike.mp3',
    buzz: 'sounds/family-feud-buzzer.mp3',
    tryAgain: 'sounds/try-again.mp3',
    faceoff: 'sounds/face-off.mp3',
    fmReveal: 'sounds/fast-money-answer-reveal.mp3',
    win: 'sounds/correct-answer.mp3',
    theme: 'sounds/family-feud-theme-feud-audio.mp3'
  };

  const newRound = () => ({ id: null, q: '', answers: [], strikes: 0, control: null, phase: 'idle', bank: 0, mult: 1, winner: null });
  const fmRow = () => ({ said: '', match: -1, pts: 0, showText: false, showPts: false });
  const newFM = () => ({
    qs: [],
    players: [{ name: 'Player 1', rows: [] }, { name: 'Player 2', rows: [] }],
    active: 0, hideP1: false, target: 200,
    timer: { dur: [30, 35], left: 30, endsAt: 0, running: false }
  });
  const initial = () => ({
    v: 2, rev: 0, title: "Natalie's Feuding Family", screen: 'title', showQ: true, target: 300,
    teams: [{ name: 'Team 1', score: 0, players: ['', '', '', '', ''] }, { name: 'Team 2', score: 0, players: ['', '', '', '', ''] }],
    foTurn: 0,
    round: newRound(), fm: newFM(), winner: null, fx: null
  });

  /* ---------- who's up ---------- */
  const DEFAULT_PLAYERS = ['Player 1', 'Player 2', 'Player 3', 'Player 4', 'Player 5'];
  const roster = (t, fallback) => {
    const p = (t.players || []).map(x => String(x).trim()).filter(Boolean);
    return p.length ? p : fallback ? DEFAULT_PLAYERS : [];
  };
  // names: [team0, team1] (null = nobody shown), active: team whose player is answering
  function upNow(S, fallback = false) {
    const r = S.round, out = { names: [null, null], active: null };
    const pick = (t, i) => { const p = roster(S.teams[t], fallback); return p.length ? p[((i % p.length) + p.length) % p.length] : null; };
    if (r.phase === 'faceoff') out.names = [0, 1].map(t => pick(t, (r.fo || [0, 0])[t]));
    else if (r.phase === 'play' && r.control != null) { out.names[r.control] = pick(r.control, r.turn || 0); out.active = r.control; }
    else if (r.phase === 'steal' && r.control != null) { const t = 1 - r.control; out.names[t] = pick(t, 0); out.active = t; }
    return out;
  }

  const read = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

  const load = () => { const s = read(KEY); return s && s.v === 2 ? s : null; };
  const save = s => { write(KEY, s); if (bc) bc.postMessage(s); };
  const subscribe = fn => {
    if (bc) bc.addEventListener('message', e => fn(e.data));
    addEventListener('storage', e => { if (e.key === KEY && e.newValue) fn(JSON.parse(e.newValue)); });
  };

  /* ---------- keys pressed on the board, relayed to the host ---------- */
  const kc = 'BroadcastChannel' in self ? new BroadcastChannel('feud.keys') : null;
  const sendKey = k => { if (kc) kc.postMessage(k); };
  const onKey = fn => { if (kc) kc.addEventListener('message', e => fn(e.data)); };

  /* ---------- sound (board only) ---------- */
  const cache = {};
  const audio = n => cache[n] || (cache[n] = Object.assign(new Audio(SOUNDS[n]), { preload: 'auto' }));
  const play = n => { if (!SOUNDS[n]) return; const a = audio(n); a.currentTime = 0; a.play().catch(() => {}); };
  const stop = n => { const a = cache[n]; if (a) { a.pause(); a.currentTime = 0; } };
  const stopAll = () => Object.values(cache).forEach(a => { a.pause(); a.currentTime = 0; });
  const preload = () => Object.keys(SOUNDS).forEach(audio);

  /* ---------- questions ---------- */
  const hash = s => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return 'q' + (h >>> 0).toString(36); };
  const toInt = v => { const n = parseInt(String(v).replace(/[^\d-]/g, ''), 10); return Number.isFinite(n) ? n : NaN; };

  function clean(item) {
    const q = String(item.q || '').trim();
    const a = (item.a || [])
      .map(([t, p]) => [String(t || '').trim(), toInt(p)])
      .filter(([t, p]) => t && p > 0)
      .sort((x, y) => y[1] - x[1])
      .slice(0, 8);
    return q && a.length >= 2 ? { id: hash(q.toLowerCase()), q, a, cat: item.cat || '' } : null;
  }

  function parseDelimited(text) {
    const d = text.includes('\t') ? '\t' : ',';
    const rows = []; let row = [], f = '', inQ = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (inQ) {
        if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else inQ = false; }
        else f += c;
      } else if (c === '"') inQ = true;
      else if (c === d) { row.push(f); f = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(f); rows.push(row); row = []; f = '';
      } else f += c;
    }
    if (f || row.length) { row.push(f); rows.push(row); }
    return rows.map(r => r.map(s => s.trim())).filter(r => r.some(Boolean));
  }

  // Accepts: wide rows  [cat?, question, ans, pts, ans, pts, ...]
  //          long rows  [question, ans, pts]  (question repeated per answer)
  function rowsToQuestions(rows) {
    const isNum = v => Number.isFinite(toInt(v)) && /\d/.test(v);
    const long = rows.filter(r => r.filter(Boolean).length === 3 && isNum(r[2])).length > rows.length * 0.6;
    const out = [];
    if (long) {
      const m = new Map();
      rows.forEach(r => { if (!isNum(r[2])) return; if (!m.has(r[0])) m.set(r[0], []); m.get(r[0]).push([r[1], r[2]]); });
      m.forEach((a, q) => out.push({ q, a }));
    } else {
      rows.forEach(r => {
        let best = { n: 0 };
        for (let off = 1; off <= 3; off++) {
          const a = [];
          for (let i = off; i + 1 < r.length; i += 2) if (r[i] && isNum(r[i + 1])) a.push([r[i], r[i + 1]]);
          if (a.length > best.n) best = { n: a.length, a, q: r[off - 1], cat: off > 1 ? r[0] : '' };
        }
        if (best.n) out.push(best);
      });
    }
    return out.map(clean).filter(Boolean);
  }

  function parseQuestions(text) {
    text = text.trim();
    if (text.startsWith('[') || text.startsWith('{')) {
      let data = JSON.parse(text);
      if (!Array.isArray(data)) data = data.questions || [];
      return data.map(x => clean({
        q: x.q || x.question,
        cat: x.cat || x.category,
        a: (x.a || x.answers || []).map(y => Array.isArray(y) ? y : [y.text || y.answer, y.points ?? y.pts])
      })).filter(Boolean);
    }
    return rowsToQuestions(parseDelimited(text));
  }

  // Google Sheet share link -> CSV (sheet must be "Anyone with the link can view")
  function sheetCsvUrl(url) {
    const id = (url.match(/\/d\/(?:e\/)?([\w-]+)/) || [])[1];
    if (!id) return url;
    const gid = (url.match(/[#&?]gid=(\d+)/) || [])[1] || '0';
    return `https://docs.google.com/spreadsheets/d/${id}/gviz/tq?tqx=out:csv&gid=${gid}`;
  }

  const dedupe = list => [...new Map(list.map(q => [q.id, q])).values()];
  const loadBank = () => {
    const b = read(BANK_KEY);
    return Array.isArray(b) && b.length ? b : dedupe((self.SAMPLE_QUESTIONS || []).map(clean).filter(Boolean));
  };
  const saveBank = b => write(BANK_KEY, dedupe(b));
  const loadUsed = () => new Set(read(USED_KEY) || []);
  const saveUsed = set => write(USED_KEY, [...set]);

  return {
    SOUNDS, initial, newRound, newFM, fmRow, load, save, subscribe, sendKey, onKey, roster, upNow,
    play, stop, stopAll, preload, parseQuestions, sheetCsvUrl, loadBank, saveBank, loadUsed, saveUsed, dedupe
  };
})();
