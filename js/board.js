'use strict';
(() => {
  const $ = s => document.querySelector(s);
  const stage = $('#stage');
  let S = null, lastStamp = null, lastScreen = null, lastFx = null, live = false, timerBuzzed = 0;

  /* ---------- scale 1920x1080 stage to any screen ---------- */
  const fit = () => {
    const k = Math.min(innerWidth / 1920, innerHeight / 1080);
    stage.style.transform = `translate(-50%, -50%) scale(${k})`;
  };
  addEventListener('resize', fit); fit();

  /* ---------- build static slots ---------- */
  const slots = [...Array(8)].map((_, i) => {
    const el = document.createElement('div');
    el.className = 'slot empty';
    el.innerHTML = `<div class="flip"><div class="face front"><span class="num">${i + 1}</span></div>` +
      `<div class="face back"><span class="txt"></span><span class="pts"></span></div></div>`;
    $('#answers').appendChild(el);
    return el;
  });
  const fmRows = [0, 1].map(p => [...Array(5)].map(() => {
    const el = document.createElement('div');
    el.className = 'fm-row';
    el.innerHTML = '<div class="txt"><span></span></div><div class="pts"><span></span></div>';
    $('#fm-p' + p).appendChild(el);
    return el;
  }));
  const X_SVG = '<svg viewBox="0 0 100 100"><path d="M18 18 82 82M82 18 18 82" stroke="#fff" stroke-width="26" stroke-linecap="round"/>' +
    '<path d="M18 18 82 82M82 18 18 82" stroke="#e3202b" stroke-width="17" stroke-linecap="round"/></svg>';

  /* ---------- helpers ---------- */
  const fitText = (el, max, min) => {
    let size = max;
    el.style.fontSize = size + 'px';
    while (el.scrollWidth > el.clientWidth && size > min) el.style.fontSize = (size -= 2) + 'px';
  };
  const tweens = new WeakMap();
  const setNum = (el, to) => {
    const from = +el.textContent || 0;
    if (from === to) return;
    cancelAnimationFrame(tweens.get(el));
    if (!live) { el.textContent = to; return; }
    const t0 = performance.now(), dur = 900;
    const step = t => {
      const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      el.textContent = Math.round(from + (to - from) * e);
      if (k < 1) tweens.set(el, requestAnimationFrame(step));
    };
    tweens.set(el, requestAnimationFrame(step));
  };
  const showX = n => {
    const xs = $('#xs');
    xs.innerHTML = X_SVG.repeat(Math.max(1, Math.min(3, n)));
    xs.classList.remove('show'); void xs.offsetWidth; xs.classList.add('show');
  };
  const sound = n => { if (live) Feud.play(n); };

  /* ---------- render ---------- */
  function render() {
    const r = S.round, f = S.fm;
    document.body.dataset.screen = S.screen;
    $('#title-text').textContent = S.title;
    document.title = S.title + ' — Board';

    const up = Feud.upNow(S);
    S.teams.forEach((t, i) => {
      const pl = $(`#t${i}-player`);
      if (pl.textContent !== (up.names[i] || '')) { pl.textContent = up.names[i] || ''; pl.parentElement.classList.remove('up'); }
      pl.parentElement.classList.toggle('up', up.active === i && !!up.names[i]);
      $(`#t${i}-name`).textContent = t.name;
      setNum($(`#t${i}-score`), t.score);
      $('#team' + i).classList.toggle('control', r.control === i && (r.phase === 'play' || r.phase === 'steal'));
    });
    setNum($('#bank'), r.bank);
    $('#mult').textContent = r.mult === 2 ? 'DOUBLE' : r.mult === 3 ? 'TRIPLE' : '';
    $('#question').textContent = S.showQ ? r.q : '';
    $('#banner').textContent = r.phase === 'steal' && r.control != null ? `${S.teams[1 - r.control].name} — STEAL!` : '';

    slots.forEach((el, i) => {
      const a = r.answers[i];
      el.classList.toggle('empty', !a);
      el.classList.toggle('shown', !!(a && a.shown));
      const txt = el.querySelector('.txt');
      if (a && txt.textContent !== a.text) {
        txt.textContent = a.text;
        el.querySelector('.pts').textContent = a.pts;
        fitText(txt, 60, 30);
      }
      if (!a) txt.textContent = '';
    });

    // fast money
    let total = 0;
    f.players.forEach((p, pi) => {
      $('#fm-n' + pi).textContent = p.name;
      fmRows[pi].forEach((el, i) => {
        const row = p.rows[i] || Feud.fmRow();
        const masked = pi === 0 && f.hideP1;
        const t = el.querySelector('.txt span'), pt = el.querySelector('.pts span');
        const text = row.said || (row.match >= 0 && f.qs[i] ? f.qs[i].a[row.match][0] : '');
        if (t.textContent !== text) { t.textContent = text; fitText(el.querySelector('.txt'), 52, 26); }
        pt.textContent = row.pts;
        t.classList.toggle('hidden', !row.showText || masked);
        pt.classList.toggle('hidden', !row.showPts || masked);
        if (row.showPts) total += row.pts;
      });
    });
    setNum($('#fm-total'), total);
    $('#fm-win').classList.toggle('on', total >= f.target && S.screen === 'fm');
    tickTimer();

    const w = S.winner != null ? S.teams[S.winner] : null;
    $('#w-name').textContent = w ? w.name : '';
    $('#w-score').textContent = w ? w.score : '';
  }

  /* ---------- one-shot effects ---------- */
  function handleFx(fx) {
    if (!fx || fx.id === lastFx) return;
    lastFx = fx.id;
    switch (fx.type) {
      case 'reveal': sound(fx.top ? 'top' : 'reveal'); break;
      case 'strike': showX(fx.n || 1); sound('strike'); break;
      case 'award': sound('win'); break;
      case 'fmPts': sound(fx.zero ? 'buzz' : 'fmReveal'); break;
      case 'fmWin': sound('theme'); break;
      case 'winner': sound('theme'); break;
      case 'sound': sound(fx.name); break;
      case 'stop': Feud.stopAll(); break;
    }
  }

  /* ---------- fast money timer (runs locally from endsAt) ---------- */
  function tickTimer() {
    if (!S) return;
    const t = S.fm.timer;
    const left = t.running ? Math.max(0, Math.ceil((t.endsAt - Date.now()) / 1000)) : t.left;
    const el = $('#fm-timer');
    if (el.textContent !== String(left)) el.textContent = left;
    el.classList.toggle('low', t.running && left <= 5 && left > 0);
    if (t.running && left === 0 && timerBuzzed !== t.endsAt) { timerBuzzed = t.endsAt; sound('buzz'); }
  }
  setInterval(tickTimer, 200);

  /* ---------- sync ---------- */
  function apply(next) {
    if (!next || (next.stamp && next.stamp === lastStamp)) return;
    lastStamp = next.stamp;
    S = next;
    render();
    handleFx(S.fx);
    screenMusic();
  }

  // theme plays whenever the title screen comes up, and stops when it leaves
  function screenMusic() {
    if (S.screen === lastScreen) return;
    const prev = lastScreen;
    lastScreen = S.screen;
    if (S.screen === 'title') sound('theme');
    else if (prev === 'title') Feud.stop('theme');
  }

  const first = Feud.load() || Feud.initial();
  lastFx = first.fx && first.fx.id; // don't replay the last effect on load
  apply(first);
  Feud.subscribe(apply);

  $('#gate').addEventListener('click', () => {
    live = true;
    Feud.preload();
    $('#gate').classList.add('off');
    if (S.screen === 'title') sound('theme');
  });
  // forward hotkeys to the host so they work while the board window has focus
  addEventListener('keydown', e => {
    if (!/^[1-8xX ]$/.test(e.key) && !((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z')) return;
    e.preventDefault();
    Feud.sendKey({ key: e.key, code: e.code, ctrl: e.ctrlKey, meta: e.metaKey, alt: e.altKey });
  });
  addEventListener('dblclick', () => {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
    else document.exitFullscreen();
  });
})();
