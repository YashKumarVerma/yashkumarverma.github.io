/* Figures for posts/supabase-connection-reuse: call, rush, leftover, bench. */
import { h, s, stepper, register, range, chips, btn, colorKey, REDUCED } from './lib.js';

/* Measured on the GET /schemas query, medians in ms. */
const DIAL = 15.9;
const FIRST = 25.8;
const WARM = 1.1;
const WIPE = 0.25;
const TODAY_MS = 43.09; // whole HTTP request
const REUSE_MS = 1.54;

/* ------------------------------------------------------ 1. one request */

const CALL = {
  today: [
    { label: 'Click', at: 0, note: 'The app asks postgres-meta: <b>which schemas do I have?</b> There is no open line to the database yet.' },
    { label: 'Dial', at: 1, seg: ['cr-dial', DIAL], line: 'dialling', note: 'postgres-meta dials Postgres. Postgres checks the password and starts a <b>brand new worker</b> for this call. About 16 ms, and nobody has asked anything yet.' },
    { label: 'Ask', at: 2, seg: ['cr-warm', FIRST], line: 'open', worker: 'new, looking things up', note: 'We ask the question. The new worker has an empty memory, so it looks everything up first. About 26 ms.' },
    { label: 'Answer', at: 1, line: 'open', worker: 'warmed up', note: 'The answer goes back to the app. The worker now remembers where everything is, and could answer again in about 1 ms.' },
    { label: 'Hang up', at: 0, line: 'closed', note: 'We hang up. The warmed-up worker is thrown away, and the next click starts again from zero.' },
  ],
  reuse: [
    { label: 'Click', at: 0, line: 'open', worker: 'warmed up', note: 'Same question. This time a line is <b>already open</b> from earlier, with a worker who knows their way around.' },
    { label: 'Pick up', at: 1, line: 'open', worker: 'warmed up', note: 'postgres-meta picks up the open line. No dialling, no password check, no new worker.' },
    { label: 'Ask', at: 2, seg: ['cr-ask', WARM], line: 'open', worker: 'warmed up', note: 'The worker answers straight away. About 1 ms.' },
    { label: 'Wipe', at: 2, seg: ['cr-dial', WIPE], line: 'open', worker: 'wiped clean', note: 'We wipe anything the last person left behind on this line. About a quarter of a millisecond.' },
    { label: 'Answer', at: 0, line: 'open', worker: 'ready', note: 'The app gets its answer and <b>the line stays open</b> for the next click. (The very first click still has to dial once.)' },
  ],
};

function call(fig, app) {
  const token = s('circle', { r: 8, cy: 52, style: 'fill:var(--purple);transition:cx .45s ease' });
  const wire = s('line', { x1: 266, y1: 52, x2: 309, y2: 52 });
  const wireText = s('text', { x: 1, y: 102, class: 't-s' });
  const worker = s('text', { x: 419, y: 102, 'text-anchor': 'end', class: 't-s' });
  const box = (left, label) => [
    s('rect', { x: left, y: 8, width: 110, height: 68, class: 'box' }),
    s('text', { x: left + 55, y: 28, 'text-anchor': 'middle', class: 't-s t-b' }, label),
  ];
  /* Narrow on purpose, so the labels stay readable on a phone. */
  const svg = s('svg', { viewBox: '0 0 420 110', 'aria-hidden': 'true' },
    s('line', { x1: 111, y1: 52, x2: 155, y2: 52, class: 'edge' }), wire, wireText,
    ...box(1, 'App'), ...box(155, 'postgres-meta'), ...box(309, 'Postgres'), worker, token);
  const X = [56, 210, 364];

  const total = h('b');
  const track = h('div', { class: 'cr-track' });
  const time = h('div', { class: 'cr-time' }, h('div', { class: 'lab' }, h('span', null, 'Time spent on the database so far'), total), track);
  const note = h('div', { class: 'wv-note', 'aria-live': 'polite' });
  const bar = h('div');

  function use(mode, root) {
    const steps = CALL[mode];
    const st = stepper(root, steps, (i) => {
      const step = steps[i];
      token.setAttribute('cx', X[step.at]);
      wire.setAttribute('class', step.line === 'open' ? 'edge-ack' : 'edge-ctl');
      wireText.textContent = `line: ${step.line === 'open' || step.line === 'dialling' ? step.line : 'none'}`;
      worker.textContent = `worker: ${step.worker ?? 'none'}`;
      track.replaceChildren();
      let at = 0;
      steps.slice(0, i + 1).forEach(({ seg }) => {
        if (!seg) return;
        track.append(h('i', { class: seg[0], style: `left:${at / 0.43}%;width:${seg[1] / 0.43}%` }));
        at += seg[1];
      });
      total.textContent = `${at.toFixed(1)} ms`;
      note.innerHTML = step.note;
    }, { interval: 3600 });
    bar.replaceChildren(st.el);
    st.go(0);
    return st;
  }

  let current;
  const stage = h('div');
  /* stepper() binds arrow keys to its root, so each mode gets a fresh one. */
  function start(mode) {
    current?.stop();
    const root = h('div', null, bar, svg, time, note);
    current = use(mode, root);
    stage.replaceChildren(root);
  }
  const pick = chips([['today', 'Today: new call every time'], ['reuse', 'Keep the line open']], start, { value: 'today', label: 'Mode' });
  start('today');
  app.append(pick.el, stage, colorKey([['cr-dial', 'getting ready'], ['cr-warm', 'worker looking things up'], ['cr-ask', 'the actual answer']]));
}

/* ------------------------------------------------------ 2. toy simulator */

const AT_ONCE = 3; // requests the database works on at the same time
const DOORS = 100; // max_connections
const LINES = 5;
const COLS = 25;
const PITCH = 14;
const finish = (i, ms) => (Math.floor(i / AT_ONCE) + 1) * ms;

function grid(count) {
  const rows = Math.ceil(count / COLS);
  const cells = [];
  const svg = s('svg', { viewBox: `0 0 ${COLS * PITCH} ${rows * PITCH}`, 'aria-hidden': 'true' });
  for (let i = 0; i < count; i++) {
    const x = (i % COLS) * PITCH + 1.5;
    const y = Math.floor(i / COLS) * PITCH + 1.5;
    const r = s('rect', { x, y, width: 11, height: 11, class: 'cr-cell' });
    const cross = s('path', { d: `M${x + 2.5} ${y + 2.5}l6 6m0 -6l-6 6`, class: 'cr-x', visibility: 'hidden' });
    svg.append(r, cross);
    cells.push((state) => {
      r.setAttribute('class', `cr-cell ${state}`);
      cross.setAttribute('visibility', state === 'fail' ? 'visible' : 'hidden');
    });
  }
  return { svg, cells };
}

function panel(title, reuse) {
  const ms = reuse ? REUSE_MS : TODAY_MS;
  const people = grid(150);
  const doors = grid(DOORS);
  const stat = (k) => { const v = h('span', { class: 'v' }); return { el: h('div', { class: 'wv-stat' }, h('span', { class: 'k' }, k), v), v }; };
  const time = stat('time');
  const lines = stat('most lines used');
  const failed = stat('turned away');
  const el = h('div', null, h('h5', null, title),
    h('p', { class: 'sub' }, 'People asking'), people.svg,
    h('p', { class: 'sub' }, `Database phone lines (${DOORS} max)`), doors.svg,
    h('div', { class: 'wv-stats' }, time.el, lines.el, failed.el));

  const accepted = (n) => (reuse ? n : Math.min(n, DOORS));
  const total = (n) => finish(accepted(n) - 1, ms);
  /* Everything on screen is a function of (n, t); t = null means "not sent". */
  function draw(n, t) {
    const ok = accepted(n);
    people.cells.forEach((set, i) => {
      if (i >= n) return set('');
      if (t == null) return set('wait');
      if (i >= ok) return set('fail');
      const end = finish(i, ms);
      return set(t >= end - 1e-9 ? 'done' : t >= end - ms ? 'work' : 'wait');
    });
    doors.cells.forEach((set, i) => {
      const on = reuse ? i < LINES : t != null && i < ok && t < finish(i, ms) - 1e-9;
      set(on ? 'open' : '');
    });
    const shown = t == null ? 0 : Math.min(t, total(n));
    time.v.textContent = `${shown < 100 ? shown.toFixed(1) : Math.round(shown).toLocaleString('en-US')} ms`;
    lines.v.textContent = reuse ? LINES : t == null ? 0 : ok;
    const bad = t == null ? 0 : n - ok;
    failed.v.textContent = bad;
    failed.el.classList.toggle('is-bad', bad > 0);
  }
  return { el, draw, total, accepted };
}

function rush(fig, app) {
  const a = panel('Today: everyone dials', false);
  const b = panel(`With reuse: ${LINES} shared lines`, true);
  let n = 50;
  let raf = 0;
  const note = h('div', { class: 'wv-note', 'aria-live': 'polite' });
  const people = (k) => `${k} ${k === 1 ? 'person' : 'people'}`;
  function reset() {
    cancelAnimationFrame(raf);
    a.draw(n, null); b.draw(n, null);
    send.textContent = '▶ Send';
    note.className = 'wv-note';
    note.innerHTML = `${people(n)} about to click at the same moment. Press <b>Send</b>.`;
  }
  function done() {
    const ta = a.total(n); const tb = b.total(n); const lost = n - a.accepted(n);
    send.textContent = '↻ Again';
    note.className = `wv-note ${lost ? 'is-bad' : 'is-good'}`;
    note.innerHTML = `Today: ${lost ? `<b>${people(lost)} turned away</b>, and the rest` : 'everyone'} done in <b>${Math.round(ta).toLocaleString('en-US')} ms</b>, using ${a.accepted(n)} ${a.accepted(n) === 1 ? 'line' : 'lines'}. With reuse: everyone done in <b>${tb.toFixed(tb < 10 ? 1 : 0)} ms</b>, sharing ${LINES} lines.`;
  }
  function run() {
    cancelAnimationFrame(raf);
    const end = Math.max(a.total(n), b.total(n));
    if (REDUCED) { a.draw(n, end); b.draw(n, end); done(); return; }
    const wall = 2500 + Math.min(n, 100) * 35;
    note.className = 'wv-note';
    note.innerHTML = `Playing about <b>${Math.round(wall / end)}x slower</b> than real life, so you can see it.`;
    const t0 = performance.now();
    const loop = (now) => {
      const t = Math.min(1, Math.max(0, now - t0) / wall) * end;
      a.draw(n, t); b.draw(n, t);
      if (t < end) raf = requestAnimationFrame(loop); else done();
    };
    raf = requestAnimationFrame(loop);
  }
  const send = btn('▶ Send', run);
  const slider = range('People clicking', { min: 1, max: 150, value: n, fmt: people, oninput: (v) => { n = v; reset(); } });
  slider.input.id = 'cr-people';
  slider.el.querySelector('label').setAttribute('for', 'cr-people');
  const jump = [1, 50, 150].map((v) => btn(String(v), () => slider.set(v), { 'aria-label': `Set to ${people(v)}` }));
  app.append(h('div', { class: 'wv-bar' }, slider.el, ...jump, send),
    h('div', { class: 'wv-split' }, a.el, b.el),
    colorKey([['cr-k-wait', 'waiting'], ['cr-k-work', 'being answered'], ['k-safe', 'answered'], ['k-gap', 'turned away'], ['cr-k-open', 'line in use or kept open']]),
    note);
  reset();
}

/* ------------------------------------------------------ 3. leftovers */

function leftover(fig, app) {
  let wipe = false;
  let i = 0;
  const who = h('div', { class: 'wv-card' });
  const line = h('div', { class: 'wv-card' });
  const note = h('div', { class: 'wv-note', 'aria-live': 'polite' });
  const card = (el, cls, title, ...body) => { el.className = `wv-card ${cls}`; el.replaceChildren(h('h5', null, title), ...body.map((t) => h('p', null, t))); };
  function draw() {
    const dirty = i === 0 || !wipe;
    if (i === 0) {
      card(who, '', 'Asha is on the line', '“Treat me as a guest from now on.”');
      note.innerHTML = 'Asha changes a setting. It sticks to the <b>line</b>, not to Asha.';
    } else if (i === 1) {
      card(who, '', 'Nobody on the line', 'Asha is done. The line goes back to the pool.');
      note.innerHTML = wipe ? 'Before anyone else can use it, the line is wiped.' : 'The line goes back exactly as Asha left it.';
    } else {
      card(who, wipe ? 'is-good' : 'is-bad', 'Ravi is on the line', '“Create a table for me.”', wipe ? '✓ Done.' : '✕ Refused. Guests can’t do that.');
      note.innerHTML = wipe ? 'Ravi gets a line that behaves like a brand new one.' : 'Ravi never asked to be a guest. This is the bug you get if you share lines carelessly.';
    }
    note.className = `wv-note${i === 2 ? (wipe ? ' is-good' : ' is-bad') : ''}`;
    card(line, dirty ? 'is-data' : 'is-good', 'The shared line', dirty ? 'Acting as: guest' : 'Acting as: normal user', dirty ? 'Left behind by Asha' : 'Wiped clean');
  }
  const st = stepper(fig, [{ label: 'Asha calls' }, { label: 'Asha leaves' }, { label: 'Ravi calls' }], (k) => { i = k; draw(); });
  const pick = chips([[false, 'No wipe'], [true, 'Wipe between people']], (v) => { wipe = v; draw(); }, { value: false, label: 'Cleanup' });
  app.append(pick.el, st.el, h('div', { class: 'wv-cards' }, who, line), note);
  st.go(0);
}

/* ------------------------------------------------------ 4. benchmark */

/* name, ms today/reuse, requests per second today/reuse, peak connections today/reuse */
const BENCH = [
  ['Run “select 1”', 21.90, 0.74, 124, 5677, 28, 5],
  ['List schemas', 43.09, 1.54, 69, 1937, 46, 5],
  ['List policies', 52.30, 2.74, 54, 996, 42, 5],
  ['Postgres version', 39.47, 2.84, 71, 1069, 45, 5],
  ['List roles', 51.04, 3.73, 56, 786, 47, 5],
  ['List types', 64.63, 8.82, 45, 359, 50, 5],
  ['List functions', 74.14, 16.06, 40, 208, 50, 5],
  ['List columns', 85.64, 23.28, 35, 145, 50, 5],
  ['List tables, no columns', 111.85, 44.93, 28, 76, 50, 5],
  ['List tables', 237.50, 160.83, 14, 22, 50, 5],
];
const x = (r) => `${r >= 10 ? Math.round(r) : r.toFixed(1)}x`;
const METRICS = {
  time: { col: 1, hint: 'Shorter bars are better.', show: (v) => `${v.toFixed(1)} ms`, say: (a, b) => `${x(a / b)} faster` },
  rps: { col: 3, hint: 'Longer bars are better.', show: (v) => `${v.toLocaleString('en-US')} per second`, say: (a, b) => `${x(b / a)} more` },
  conns: { col: 5, hint: 'Shorter bars are better: every open line takes up room in the database.', show: (v) => String(v), say: (a, b) => `${a - b} fewer` },
};

function bench(fig, app) {
  const hint = h('p');
  const rows = BENCH.map(([name]) => {
    const small = h('small');
    const mk = (cls) => { const i = h('i'); const v = h('span'); return { el: h('div', { class: `cr-bar ${cls}` }, i, v), i, v }; };
    const a = mk('before'); const b = mk('after');
    return { el: h('div', { class: 'cr-row' }, h('div', { class: 'name' }, name, small), h('div', { class: 'cr-pair' }, a.el, b.el)), small, a, b };
  });
  function show(key) {
    const m = METRICS[key];
    const max = Math.max(...BENCH.flatMap((r) => [r[m.col], r[m.col + 1]]));
    hint.textContent = m.hint;
    BENCH.forEach((r, k) => {
      const [va, vb] = [r[m.col], r[m.col + 1]];
      rows[k].small.textContent = m.say(va, vb);
      for (const [bar, v, who] of [[rows[k].a, va, 'Today'], [rows[k].b, vb, 'With reuse']]) {
        bar.i.style.width = `calc((100% - 9.5rem) * ${v / max})`;
        bar.v.textContent = m.show(v);
        bar.el.title = `${r[0]}, ${who.toLowerCase()}: ${m.show(v)}`;
      }
    });
  }
  const pick = chips([['time', 'Time per request'], ['rps', 'Requests per second'], ['conns', 'Open connections']], show, { value: 'time', label: 'Measure' });
  app.append(pick.el, hint, colorKey([['cr-today', 'today'], ['k-safe', 'with reuse']]), h('div', { class: 'cr-bars' }, ...rows.map((r) => r.el)));
  show('time');
}

register({ call, rush, leftover, bench });
