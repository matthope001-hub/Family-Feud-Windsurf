'use strict';
(() => {
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const shuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };

  // unique ids so two host tabs (or a reloaded host) never collide
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  let S = Feud.load() || Feud.initial();
  let bank = Feud.loadBank();
  const used = Feud.loadUsed();
  const history = [];
  let tab = 'round', search = '';
  const openRoster = new Set();

  /* ---------- state ---------- */
  function commit(fn, fx) {
    history.push(JSON.stringify(S));
    if (history.length > 80) history.shift();
    fn(S);
    S.rev++;
    S.stamp = uid();
    if (fx) S.fx = { id: uid(), ...fx };
    Feud.save(S);
    render();
    checkWin();
  }
  function undo() {
    if (!history.length) return toast('Nothing to undo');
    const prev = JSON.parse(history.pop());
    prev.rev = S.rev + 1;
    prev.stamp = uid();
    prev.fx = S.fx; // never replay a sound on undo
    S = prev;
    Feud.save(S);
    render();
    toast('Undone');
  }

  // auto winner: after a bank is awarded, if a team reached the target, show the winner screen
  let winTimer = null;
  const leader = () => {
    const t = S.target ?? 300, [a, b] = S.teams;
    if (Math.max(a.score, b.score) < t || a.score === b.score) return null;
    return a.score > b.score ? 0 : 1;
  };
  function checkWin() {
    if (winTimer || S.winner != null || S.screen !== 'round' || S.round.phase !== 'done') return;
    const t = leader();
    if (t == null) return;
    toast(`${S.teams[t].name} reached ${S.target ?? 300}! Showing winner…`);
    winTimer = setTimeout(() => {
      winTimer = null;
      if (S.winner == null && S.screen === 'round' && leader() === t) A.winner({ t });
    }, 3000);
  }

  let toastT;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg; t.classList.add('on');
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 2200);
  }

  /* ---------- questions ---------- */
  const markUsed = qs => { qs.forEach(q => used.add(q.id)); Feud.saveUsed(used); };
  function pick(n, exclude = new Set()) {
    let pool = bank.filter(q => !used.has(q.id) && !exclude.has(q.id));
    if (pool.length < n) { pool = bank.filter(q => !exclude.has(q.id)); if (pool.length >= n) toast('All questions used — repeating'); }
    return shuffle(pool).slice(0, n);
  }
  function loadQ(q) {
    if (!q) return toast('Question bank is empty');
    markUsed([q]);
    tab = 'round';
    commit(s => {
      s.round = {
        ...Feud.newRound(), id: q.id, q: q.q, mult: s.round.mult, phase: 'faceoff',
        fo: [s.foTurn || 0, s.foTurn || 0], turn: 0,
        answers: q.a.map(([text, pts]) => ({ text, pts, shown: false }))
      };
      s.screen = 'round';
      s.foTurn = (s.foTurn || 0) + 1; // next question brings up the next pair
    });
  }
  function addToBank(list) {
    if (!list.length) return toast('No questions found — check the format');
    const replace = document.querySelector('input[name=mode]:checked').value === 'replace';
    if (replace && !confirm(`Replace all ${bank.length} questions with ${list.length} imported ones?`)) return;
    const before = bank.length;
    bank = Feud.dedupe(replace ? list : [...bank, ...list]);
    Feud.saveBank(bank);
    toast(replace ? `Bank replaced: ${bank.length} questions` : `Added ${bank.length - before} new questions`);
    renderQList();
  }

  /* ---------- round rules ---------- */
  const fmTotal = f => f.players.reduce((n, p) => n + p.rows.reduce((m, r) => m + (r.showPts ? r.pts : 0), 0), 0);
  function award(s, t) {
    const r = s.round;
    if (r.phase === 'done' || t == null || !r.q) return;
    s.teams[t].score += r.bank;
    r.winner = t;
    r.phase = 'done';
  }

  /* ---------- actions (data-act) ---------- */
  const A = {
    tab: ({ v }) => { tab = v; render(); },
    undo,
    openBoard: () => window.open('board.html', 'feud-board', 'popup,width=1280,height=720'),
    newGame: () => {
      if (!confirm('Start a new game? Scores, the current round and Fast Money will be cleared.')) return;
      commit(s => {
        const keep = { rev: s.rev, title: s.title, target: s.target ?? 300, teams: s.teams.map(t => ({ name: t.name, score: 0, players: t.players || ['', '', '', '', ''] })) };
        Object.assign(s, Feud.initial(), keep);
      });
    },
    screen: ({ v }) => {
      if (v === 'winner') return A.winner({ t: S.teams[1].score > S.teams[0].score ? 1 : 0 });
      if (v === 'round' || v === 'fm') tab = v; // keep the host tab on what the board shows
      commit(s => { s.screen = v; });
    },
    winner: ({ t }) => commit(s => { s.winner = +t; s.screen = 'winner'; }, { type: 'winner' }),
    score: ({ t, d }) => commit(s => { s.teams[t].score = Math.max(0, s.teams[t].score + +d); }),
    sound: ({ v }) => commit(() => {}, { type: 'sound', name: v }),
    stop: () => commit(() => {}, { type: 'stop' }),

    // main round
    randomQ: () => loadQ(pick(1)[0]),
    load: ({ id }) => loadQ(bank.find(q => q.id === id)),
    reveal: ({ i }) => {
      i = +i;
      const r = S.round, a = r.answers[i];
      if (!a || a.shown) return;
      const scoring = r.phase !== 'done';
      commit(s => {
        const r = s.round;
        r.answers[i].shown = true;
        if (scoring) r.bank += a.pts * r.mult;
        if (r.phase === 'play') r.turn = (r.turn || 0) + 1;
        if (r.phase === 'play' && r.answers.every(x => x.shown)) award(s, r.control);
      }, { type: 'reveal', top: i === 0 });
    },
    strike: () => {
      const r = S.round;
      if (r.phase === 'idle') return;
      if (r.phase === 'steal') return A.steal({ ok: '0' });
      if (r.phase === 'play') {
        const n = r.strikes + 1;
        return commit(s => { const r = s.round; r.strikes = n; r.turn = (r.turn || 0) + 1; if (n >= 3) r.phase = 'steal'; }, { type: 'strike', n });
      }
      commit(() => {}, { type: 'strike', n: 1 }); // face-off miss or after the round: X only
    },
    control: ({ t }) => commit(s => {
      const r = s.round;
      r.control = +t;
      r.turn = ((r.fo || [0, 0])[r.control]) + 1; // play starts with the player after the face-off player
      if (r.phase === 'faceoff') r.phase = 'play';
    }),
    steal: ({ ok }) => {
      const r = S.round;
      if (r.phase !== 'steal') return;
      const success = ok === '1';
      commit(s => award(s, success ? 1 - r.control : r.control), success ? { type: 'award' } : { type: 'strike', n: 1 });
    },
    award: ({ t }) => {
      if (S.round.phase === 'done' || !S.round.q) return;
      commit(s => award(s, +t), { type: 'award' });
    },
    skip: () => commit(s => {
      const r = s.round;
      if (r.phase === 'faceoff') r.fo = (r.fo || [0, 0]).map(x => x + 1);
      else if (r.phase === 'play') r.turn = (r.turn || 0) + 1;
    }),
    roster: ({ t }) => { openRoster.has(t) ? openRoster.delete(t) : openRoster.add(t); render(); },
    fmUseTeam: ({ t }) => {
      const p = Feud.roster(S.teams[t]);
      if (p.length < 2) return toast(`Add at least 2 players to ${S.teams[t].name} first`);
      commit(s => { s.fm.players[0].name = p[0]; s.fm.players[1].name = p[1]; });
    },
    mult: ({ v }) => commit(s => {
      const r = s.round;
      r.mult = +v;
      if (r.phase !== 'done') r.bank = r.answers.reduce((n, a) => n + (a.shown ? a.pts : 0), 0) * r.mult;
    }),

    // fast money
    fmPick: () => {
      if (S.fm.qs.length && !confirm('Pick 5 new questions? Current Fast Money answers will be cleared.')) return;
      const qs = pick(5);
      if (qs.length < 5) return toast('Need at least 5 questions in the bank');
      markUsed(qs);
      commit(s => {
        const f = s.fm;
        f.qs = qs.map(q => ({ id: q.id, q: q.q, a: q.a }));
        f.players.forEach(p => { p.rows = qs.map(() => Feud.fmRow()); });
        f.active = 0; f.hideP1 = false;
        const lead = Feud.roster(s.teams[s.teams[1].score > s.teams[0].score ? 1 : 0]);
        if (lead.length >= 2 && /^Player [12]$/.test(f.players[0].name) && /^Player [12]$/.test(f.players[1].name)) {
          f.players[0].name = lead[0]; f.players[1].name = lead[1];
        }
        Object.assign(f.timer, { left: f.timer.dur[0], running: false, endsAt: 0 });
        s.screen = 'fm';
      });
      tab = 'fm'; render();
    },
    fmSwap: ({ i }) => {
      const q = pick(1, new Set(S.fm.qs.map(x => x.id)))[0];
      if (!q) return;
      markUsed([q]);
      commit(s => { s.fm.qs[i] = { id: q.id, q: q.q, a: q.a }; s.fm.players.forEach(p => { p.rows[i] = Feud.fmRow(); }); });
    },
    fmPlayer: ({ p }) => commit(s => {
      const f = s.fm;
      f.active = +p;
      f.hideP1 = +p === 1;
      Object.assign(f.timer, { left: f.timer.dur[+p], running: false, endsAt: 0 });
    }),
    fmText: ({ i }) => commit(s => { const r = s.fm.players[s.fm.active].rows[i]; r.showText = !r.showText; }),
    fmPts: ({ i }) => {
      const f = S.fm, row = f.players[f.active].rows[i];
      if (row.showPts) return commit(s => { s.fm.players[s.fm.active].rows[i].showPts = false; });
      const before = fmTotal(f);
      const won = before < f.target && before + row.pts >= f.target;
      commit(s => { const r = s.fm.players[s.fm.active].rows[i]; r.showText = true; r.showPts = true; },
        won ? { type: 'fmWin' } : { type: 'fmPts', zero: !row.pts });
    },
    fmTimer: () => commit(s => {
      const t = s.fm.timer;
      if (t.running) { t.left = Math.max(0, Math.ceil((t.endsAt - Date.now()) / 1000)); t.running = false; }
      else { if (t.left <= 0) t.left = t.dur[s.fm.active]; t.endsAt = Date.now() + t.left * 1000; t.running = true; }
    }),
    fmReset: () => commit(s => { const t = s.fm.timer; t.running = false; t.left = t.dur[s.fm.active]; }),
    fmDup: () => commit(() => {}, { type: 'sound', name: 'tryAgain' }),

    // question bank
    resetUsed: () => { if (!confirm('Mark every question as unused?')) return; used.clear(); Feud.saveUsed(used); renderQList(); toast('All questions unused'); },
    sampleBank: () => {
      if (!confirm(`Replace your ${bank.length} questions with the starter set?`)) return;
      bank = Feud.dedupe(self.SAMPLE_QUESTIONS.map(q => Feud.parseQuestions(JSON.stringify([q]))[0]).filter(Boolean));
      Feud.saveBank(bank); renderQList(); toast('Starter questions restored');
    },
    importPaste: () => {
      try { addToBank(Feud.parseQuestions($('#paste').value)); $('#paste').value = ''; }
      catch (e) { toast('Could not read that: ' + e.message); }
    },
    importSheet: async () => {
      const url = $('#sheet-url').value.trim();
      if (!url) return toast('Paste a Google Sheet link first');
      toast('Loading sheet…');
      try {
        const res = await fetch(Feud.sheetCsvUrl(url));
        if (!res.ok) throw new Error('HTTP ' + res.status);
        addToBank(Feud.parseQuestions(await res.text()));
      } catch (e) {
        toast('Sheet failed to load — is it shared as "anyone with the link"?');
      }
    }
  };

  /* ---------- field edits (data-set, on change) ---------- */
  const F = {
    title: v => commit(s => { s.title = v.trim() || s.title; }),
    teamName: (v, { t }) => commit(s => { s.teams[t].name = v.trim() || `Team ${+t + 1}`; }),
    player: (v, { t, k }) => commit(s => {
      const p = s.teams[t].players || (s.teams[t].players = ['', '', '', '', '']);
      p[k] = v.trim();
    }),
    target: v => commit(s => { s.target = Math.max(1, parseInt(v, 10) || 300); }),
    teamScore: (v, { t }) => commit(s => { s.teams[t].score = Math.max(0, parseInt(v, 10) || 0); }),
    showQ: (v, d, el) => commit(s => { s.showQ = el.checked; }),
    hideP1: (v, d, el) => commit(s => { s.fm.hideP1 = el.checked; }),
    fmName: (v, { p }) => commit(s => { s.fm.players[p].name = v.trim() || `Player ${+p + 1}`; }),
    fmDur: (v, { p }) => commit(s => {
      const t = s.fm.timer;
      t.dur[p] = Math.max(5, parseInt(v, 10) || 30);
      if (!t.running && s.fm.active === +p) t.left = t.dur[p];
    }),
    fmTarget: v => commit(s => { s.fm.target = Math.max(1, parseInt(v, 10) || 200); }),
    fmSaid: (v, { i }) => commit(s => {
      const f = s.fm, row = f.players[f.active].rows[i], said = v.trim();
      row.said = said;
      if (said && row.match < 0) { // auto-match the survey answer
        const n = norm(said);
        const k = f.qs[i].a.findIndex(([a]) => { const m = norm(a); return m === n || m.includes(n) || n.includes(m); });
        if (k >= 0) { row.match = k; row.pts = f.qs[i].a[k][1]; }
      }
    }),
    fmMatch: (v, { i }) => commit(s => {
      const f = s.fm, row = f.players[f.active].rows[i];
      row.match = +v;
      row.pts = +v >= 0 ? f.qs[i].a[+v][1] : 0;
    }),
    fmPtsIn: (v, { i }) => commit(s => { s.fm.players[s.fm.active].rows[i].pts = Math.max(0, parseInt(v, 10) || 0); })
  };

  /* ---------- render ---------- */
  function renderTeams() {
    const r = S.round, live = r.phase === 'play' || r.phase === 'steal';
    const canAward = r.q && r.phase !== 'done';
    return `<div class="row between"><h3>Teams</h3><label class="check">First to <input id="win-target" class="dur" data-set="target" value="${S.target ?? 300}" inputmode="numeric"></label></div>` + S.teams.map((t, i) => `
      <div class="team ${live && r.control === i ? 'has-control' : ''}">
        <input id="team-name-${i}" class="team-name" data-set="teamName" data-t="${i}" value="${esc(t.name)}" aria-label="Team ${i + 1} name">
        <div class="team-score-row">
          <button data-act="score" data-t="${i}" data-d="-5">−5</button>
          <input id="team-score-${i}" class="score-in" data-set="teamScore" data-t="${i}" value="${t.score}" inputmode="numeric" aria-label="Team ${i + 1} score">
          <button data-act="score" data-t="${i}" data-d="5">+5</button>
        </div>
        <div class="row">
          <button data-act="award" data-t="${i}" ${canAward ? '' : 'disabled'}>Give bank (${r.bank})</button>
          <button data-act="winner" data-t="${i}" class="quiet">Winner</button>
        </div>
        <button class="quiet roster-toggle" data-act="roster" data-t="${i}">Players (${Feud.roster(t).length}) ${openRoster.has(String(i)) ? '▴' : '▾'}</button>
        ${openRoster.has(String(i)) ? `<div class="roster">${[0, 1, 2, 3, 4].map(k => `<input id="pl-${i}-${k}" data-set="player" data-t="${i}" data-k="${k}" value="${esc((t.players || [])[k] || '')}" placeholder="Player ${k + 1}${k === 0 ? ' (captain)' : ''}">`).join('')}</div>` : ''}
      </div>`).join('');
  }

  function upStrip() {
    const r = S.round, T = S.teams, u = Feud.upNow(S, true);
    if (r.phase === 'faceoff') return `<div class="upnow"><span class="label">Face-off</span>
      <b>${esc(u.names[0])}</b> <span class="muted">${esc(T[0].name)}</span> <span class="vs">vs</span>
      <b>${esc(u.names[1])}</b> <span class="muted">${esc(T[1].name)}</span>
      <button class="quiet" data-act="skip">Next pair ›</button></div>`;
    if (r.phase === 'play') return `<div class="upnow"><span class="label">Up now</span>
      <b>${esc(u.names[r.control])}</b> <span class="muted">${esc(T[r.control].name)}</span>
      <button class="quiet" data-act="skip">Skip player ›</button></div>`;
    if (r.phase === 'steal') return `<div class="upnow"><span class="label">Steal</span>
      <span class="muted">${esc(T[1 - r.control].name)} confers —</span> <b>${esc(u.names[1 - r.control])}</b> <span class="muted">answers</span></div>`;
    return '';
  }

  function renderRound() {
    const r = S.round, T = S.teams;
    const ctrl = r.control != null ? T[r.control].name : '';
    const other = r.control != null ? T[1 - r.control].name : '';
    const phases = {
      idle: ['No question', 'Load a question to start.'],
      faceoff: ['Face-off', 'Reveal what each player says. Miss = X. Then give control to the team that plays.'],
      play: ['Playing', `${ctrl} has control. Reveal right answers; X for wrong. 3 strikes → steal.`],
      steal: ['Steal', `${other} gets one guess. If it's on the board, reveal it first, then pick the result.`],
      done: ['Round over', `${r.winner != null ? T[r.winner].name : ''} won the bank. Reveal the rest, then load the next question.`]
    };
    const [pName, pHelp] = phases[r.phase];
    let actions = '';
    if (r.phase === 'idle') actions = `<button class="primary big" data-act="randomQ">Load random question</button><button data-act="tab" data-v="q">Browse bank</button>`;
    if (r.phase === 'faceoff') actions = `<button class="strike big" data-act="strike">✕ Miss (X)</button><span class="sep"></span>` +
      T.map((t, i) => `<button class="primary big" data-act="control" data-t="${i}">${esc(t.name)} plays</button>`).join('');
    if (r.phase === 'play') actions = `<button class="strike big" data-act="strike">✕ Strike (X)</button><span class="sep"></span>` +
      `<button data-act="control" data-t="${1 - r.control}">Switch control to ${esc(other)}</button>`;
    if (r.phase === 'steal') actions = `<button class="go big" data-act="steal" data-ok="1">Steal succeeds → ${esc(other)}</button>` +
      `<button class="strike big" data-act="steal" data-ok="0">Steal fails → ${esc(ctrl)}</button>`;
    if (r.phase === 'done') actions = `<button class="primary big" data-act="randomQ">Next question</button><button data-act="tab" data-v="q">Browse bank</button>`;

    const answers = [...Array(8)].map((_, i) => {
      const a = r.answers[i];
      if (!a) return `<button class="ans blank" disabled></button>`;
      return `<button class="ans ${a.shown ? 'shown' : ''}" data-act="reveal" data-i="${i}" ${a.shown ? 'aria-pressed="true"' : ''}>
        <kbd>${i + 1}</kbd><span class="t">${esc(a.text)}</span><span class="p">${a.pts}</span></button>`;
    }).join('');

    return `<div class="card">
      <div class="row between">
        <div class="grow">
          <div class="label">Question</div>
          <h2 class="q ${r.q ? '' : 'none'}">${r.q ? esc(r.q) : 'No question loaded'}</h2>
        </div>
        <div class="row">
          <div class="seg">${[1, 2, 3].map(m => `<button data-act="mult" data-v="${m}" class="${r.mult === m ? 'on' : ''}">×${m}</button>`).join('')}</div>
          <label class="check"><input id="showQ" type="checkbox" data-set="showQ" ${S.showQ ? 'checked' : ''}> Show question on board</label>
        </div>
      </div>
      ${upStrip()}
      ${r.q ? `<div class="answers">${answers}</div>` : ''}
      <div class="status">
        <div class="stat"><span class="label">Bank</span><b>${r.bank}</b></div>
        <div class="stat"><span class="label">Strikes</span><div class="dots">${[0, 1, 2].map(i => `<i class="${i < r.strikes ? 'on' : ''}">✕</i>`).join('')}</div></div>
        <div class="phase"><b>${pName}</b><p>${esc(pHelp)}</p></div>
      </div>
      <div class="actions">${actions}</div>
    </div>`;
  }

  function renderFM() {
    const f = S.fm, t = f.timer, p = f.active;
    if (!f.qs.length) return `<div class="card"><h3>Fast Money</h3>
      <p class="hint">Picks 5 unused questions and switches the board to Fast Money.</p>
      <button class="primary big" data-act="fmPick">Set up Fast Money</button></div>`;
    const total = fmTotal(f);
    const rows = f.qs.map((q, i) => {
      const row = f.players[p].rows[i], p1 = f.players[0].rows[i];
      return `<tr>
        <td class="fq">${esc(q.q)} <button class="quiet" data-act="fmSwap" data-i="${i}" title="Swap question">↻</button>
          ${p === 1 && (p1.said || p1.match >= 0) ? `<div class="p1-said">P1: ${esc(p1.said || q.a[p1.match][0])}</div>` : ''}</td>
        <td><input id="said-${p}-${i}" data-set="fmSaid" data-i="${i}" value="${esc(row.said)}" placeholder="What they said"></td>
        <td><select id="match-${p}-${i}" data-set="fmMatch" data-i="${i}">
          <option value="-1">— Not on board (0)</option>
          ${q.a.map(([a, n], k) => `<option value="${k}" ${row.match === k ? 'selected' : ''}>${esc(a)} (${n})</option>`).join('')}
        </select></td>
        <td><input id="pts-${p}-${i}" class="pts-in" data-set="fmPtsIn" data-i="${i}" value="${row.pts}" inputmode="numeric"></td>
        <td class="btns">
          <button data-act="fmText" data-i="${i}" class="${row.showText ? 'on' : ''}">Answer</button>
          <button data-act="fmPts" data-i="${i}" class="${row.showPts ? 'on' : ''}">Points</button>
        </td></tr>`;
    }).join('');

    return `<div class="card">
      <div class="fm-head">
        <div class="seg">${f.players.map((pl, i) => `<button data-act="fmPlayer" data-p="${i}" class="${p === i ? 'on' : ''}">${esc(pl.name)}</button>`).join('')}</div>
        <div id="fm-clock" class="clock ${t.running ? 'run' : ''}">${t.left}</div>
        <button class="primary big" data-act="fmTimer">${t.running ? 'Pause' : 'Start'} timer</button>
        <button data-act="fmReset">Reset</button>
        <button data-act="fmDup">Duplicate!</button>
        <label class="check"><input id="hideP1" type="checkbox" data-set="hideP1" ${f.hideP1 ? 'checked' : ''}> Hide ${esc(f.players[0].name)}'s answers</label>
        <span class="grow"></span>
        <div><span class="label">Total</span><div class="total ${total >= f.target ? 'win' : ''}">${total} / ${f.target}</div></div>
      </div>
      <table class="fm-table">
        <thead><tr><th>Question</th><th>Said</th><th>Survey match</th><th>Pts</th><th>Show on board</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
    <div class="card">
      <h3>Setup</h3>
      <div class="row">
        ${f.players.map((pl, i) => `<input id="fm-name-${i}" data-set="fmName" data-p="${i}" value="${esc(pl.name)}" aria-label="Player ${i + 1} name">
          <input id="fm-dur-${i}" class="dur" data-set="fmDur" data-p="${i}" value="${t.dur[i]}" inputmode="numeric" title="Seconds"> s`).join('<span class="sep"></span>')}
        <span>Target</span><input id="fm-target" class="dur" data-set="fmTarget" value="${f.target}" inputmode="numeric">
        ${S.teams.map((tm, i) => `<button class="quiet" data-act="fmUseTeam" data-t="${i}">Use ${esc(tm.name)} players</button>`).join('')}
        <button class="quiet" data-act="fmPick">New 5 questions</button>
      </div>
    </div>`;
  }

  function renderQList() {
    const q = norm(search);
    const list = q ? bank.filter(x => norm(x.q).includes(q) || norm(x.cat || '').includes(q)) : bank;
    $('#bank-stats').textContent = `Question bank · ${bank.length} total · ${bank.filter(x => !used.has(x.id)).length} unused`;
    $('#qlist').innerHTML = list.slice(0, 250).map(x => `
      <button class="qrow ${used.has(x.id) ? 'used' : ''} ${S.round.id === x.id ? 'current' : ''}" data-act="load" data-id="${x.id}">
        <span>${esc(x.q)}</span>
        <span class="meta">${x.cat ? esc(x.cat) + ' · ' : ''}${x.a.length} answers${used.has(x.id) ? ' · used' : ''}</span>
      </button>`).join('') + (list.length > 250 ? `<p class="hint" style="padding:10px">Showing 250 of ${list.length}. Search to narrow.</p>` : '')
      || '<p class="hint" style="padding:10px">No matches.</p>';
  }

  function render() {
    // keep focus/caret across re-renders
    const a = document.activeElement, id = a && a.id;
    const sel = a && 'selectionStart' in a ? [a.selectionStart, a.selectionEnd] : null;

    document.body.dataset.tab = tab;
    document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.v === tab));
    document.querySelectorAll('#screens button').forEach(b => b.classList.toggle('on', b.dataset.v === S.screen));
    if (document.activeElement !== $('#title')) $('#title').value = S.title;
    document.title = `${S.title} — Host`;
    $('#teams').innerHTML = renderTeams();
    if (tab === 'round') $('#tab-round').innerHTML = renderRound();
    if (tab === 'fm') $('#tab-fm').innerHTML = renderFM();
    if (tab === 'q') renderQList();

    if (id && document.activeElement !== a) {
      const el = document.getElementById(id);
      if (el) { el.focus(); if (sel && el.setSelectionRange) try { el.setSelectionRange(...sel); } catch {} }
    }
  }

  /* ---------- events ---------- */
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-act]');
    if (b && !b.disabled && A[b.dataset.act]) A[b.dataset.act]({ ...b.dataset });
  });
  document.addEventListener('change', e => {
    const el = e.target;
    if (el.id === 'file-in' && el.files[0]) {
      el.files[0].text().then(t => { try { addToBank(Feud.parseQuestions(t)); } catch (err) { toast('Could not read file: ' + err.message); } el.value = ''; });
      return;
    }
    if (el.dataset.set && F[el.dataset.set]) F[el.dataset.set](el.value, { ...el.dataset }, el);
  });
  // shortcuts work from the host window or (relayed) from the board window
  function hotkey(k) {
    if ((k.ctrl || k.meta) && k.key.toLowerCase() === 'z') return undo(), true;
    if (k.ctrl || k.meta || k.alt) return false;
    const onRound = tab === 'round' || S.screen === 'round';
    const onFM = tab === 'fm' || S.screen === 'fm';
    if (onRound && /^[1-8]$/.test(k.key)) return A.reveal({ i: +k.key - 1 }), true;
    if (onRound && k.key.toLowerCase() === 'x') return A.strike(), true;
    if (onFM && k.code === 'Space') return A.fmTimer(), true;
    return false;
  }
  document.addEventListener('keydown', e => {
    const typing = e.target instanceof Element && e.target.closest('input:not([type=checkbox]):not([type=radio]), textarea, select');
    if (typing) {
      if (e.key === 'Enter' && e.target.matches('input[data-set]')) e.target.blur();
      return;
    }
    if (hotkey({ key: e.key, code: e.code, ctrl: e.ctrlKey, meta: e.metaKey, alt: e.altKey })) e.preventDefault();
  });
  // only the host tab used most recently answers keys pressed on the board
  const me = uid();
  const claim = () => { try { localStorage.setItem('feud.activeHost', me); } catch {} };
  claim();
  addEventListener('focus', claim);
  document.addEventListener('pointerdown', claim);
  Feud.onKey(k => { if (localStorage.getItem('feud.activeHost') === me) hotkey(k); });

  $('#q-search').addEventListener('input', e => { search = e.target.value; renderQList(); });

  // live clock on the host
  setInterval(() => {
    const el = $('#fm-clock'), t = S.fm.timer;
    if (!el || !t.running) return;
    const left = Math.max(0, Math.ceil((t.endsAt - Date.now()) / 1000));
    el.textContent = left;
  }, 200);

  // keep any other open host tab in sync instead of overwriting it
  Feud.subscribe(next => {
    if (!next || next.stamp === S.stamp) return;
    S = next;
    render();
  });

  render();
})();
