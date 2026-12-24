import { extent, collapses, PATIENT, histogram, randomShape, sweepValue, sweepPhase } from './math.js';
import { SCHEMES, gradient, labGradient } from './schemes.js';
import { Renderer } from './renderer.js';
import { Sound } from './sound.js';
import { TUNINGS } from './music.js';

const $ = (s, el = document) => el.querySelector(s);
const KEYS = ['a', 'b', 'c', 'd'];
const LIMIT = 10;
const SHAPES = [
  [1.5, -1.8, 1.6, 2], [-1.4, 1.6, 1, 0.7], [-1.85, -2.5, -1.05, 0.585], [1.7, 1.7, 0.6, 1.2],
  [1.5, -1.8, 1.6, 0.9], [-1.7, 1.3, -0.1, -1.2], [-1.7, 1.8, -1.9, -0.4], [-1.8, -2, -0.5, -0.9],
  [-1.3, -1.3, -1.8, -1.9], [2, 1.9, -0.9, 1.7],
].map(([a, b, c, d]) => ({ a, b, c, d }));

const calm = matchMedia('(prefers-reduced-motion: reduce)');
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const round = (v) => Math.round(v * 1000) / 1000;
const fmt = (v) => { const s = v.toFixed(3); return (s.endsWith('0') ? s.slice(0, -1) : s).replace(/^-(0\.0+)$/, '$1'); };

const state = { ...SHAPES[0], scheme: SCHEMES[0], byJump: false, exposure: 0 };
const sweeps = Object.fromEntries(KEYS.map((k, i) => [k, { on: false, from: null, to: null, seconds: [24, 31, 19, 27][i], phase: 0 }]));
const view = { x: 0, y: 0, zoom: 1, scale: 1 };
let morph = null;     // { from, to, start }
let lastSwept = [];   // what "Animate" resumes
let dirty = true;     // values changed since last frame
let repaint = true;   // only colors changed
let moved = true;     // view changed
let skipped = 0;      // seconds of sweep passed over because the shape collapsed there
let searched = 0;     // how much of that was since the last good shape
const now = () => performance.now() / 1000 + skipped; // the sweeps' clock

/* ---------- values and sweeps ---------- */
const rows = {};
function buildRows() {
  for (const k of KEYS) {
    const el = document.createElement('div');
    el.className = 'param';
    el.innerHTML = `
      <label class="letter" for="n-${k}">${k}</label>
      <input class="num" id="n-${k}" type="number" step="0.01" min="-${LIMIT}" max="${LIMIT}">
      <input class="value" type="range" step="0.001" aria-label="${k} slider">
      <button class="play" aria-pressed="false" aria-label="Animate ${k}" data-tip="Animate ${k}">
        <svg viewBox="0 0 16 16" aria-hidden="true"><path class="i-play" d="M4 2.5v11l9.5-5.5z"/><path class="i-stop" d="M3.5 3.5h9v9h-9z"/></svg>
      </button>
      <div class="sweep" hidden>
        <div class="dual">
          <input class="lo" type="range" step="0.01" aria-label="${k} range start">
          <input class="hi" type="range" step="0.01" aria-label="${k} range end">
        </div>
        <label>from <input class="from" type="number" step="0.05" min="-${LIMIT}" max="${LIMIT}"></label>
        <label>to <input class="to" type="number" step="0.05" min="-${LIMIT}" max="${LIMIT}"></label>
        <label>every <input class="secs" type="number" step="1" min="2" max="600"> s</label>
      </div>`;
    const q = (s) => $(s, el);
    const r = (rows[k] = { el, num: q('.num'), value: q('.value'), play: q('.play'), sweep: q('.sweep'),
      lo: q('.lo'), hi: q('.hi'), from: q('.from'), to: q('.to'), secs: q('.secs'), dual: q('.dual') });
    const manual = (v) => { stopSweep(k); morph = null; state[k] = round(clamp(v, -LIMIT, LIMIT)); dirty = true; };
    r.value.oninput = () => { manual(+r.value.value); saveSoon(); };
    r.num.oninput = () => { if (Number.isFinite(r.num.valueAsNumber)) { manual(r.num.valueAsNumber); saveSoon(); } };
    r.num.onblur = () => showRow(k);
    r.play.onclick = () => { sweeps[k].on ? stopSweep(k) : startSweep(k); lastSwept = active(); saveSoon(); };
    const range = (from, to) => {
      const s = sweeps[k];
      [s.from, s.to] = [clamp(from, -LIMIT, LIMIT), clamp(to, -LIMIT, LIMIT)].sort((m, n) => m - n).map(round);
      s.phase = sweepPhase(s, state[k], now());
      showRow(k); saveSoon();
    };
    r.lo.oninput = () => range(Math.min(+r.lo.value, sweeps[k].to), sweeps[k].to);
    r.hi.oninput = () => range(sweeps[k].from, Math.max(+r.hi.value, sweeps[k].from));
    // On change, not input, so half-typed numbers don't reorder the range.
    r.from.onchange = () => (Number.isFinite(r.from.valueAsNumber) ? range(r.from.valueAsNumber, sweeps[k].to) : showRow(k));
    r.to.onchange = () => (Number.isFinite(r.to.valueAsNumber) ? range(sweeps[k].from, r.to.valueAsNumber) : showRow(k));
    r.secs.onchange = () => {
      const s = sweeps[k];
      if (Number.isFinite(r.secs.valueAsNumber)) s.seconds = clamp(r.secs.valueAsNumber, 2, 600);
      s.phase = sweepPhase(s, state[k], now());
      showRow(k); saveSoon();
    };
    $('#params').append(el);
  }
}
const active = () => KEYS.filter((k) => sweeps[k].on);

function startSweep(k) {
  const s = sweeps[k];
  morph = null;
  if (s.from === null || state[k] < s.from || state[k] > s.to) {
    const half = s.from === null ? (k < 'c' ? 0.25 : 0.5) : (s.to - s.from) / 2;
    s.from = round(Math.max(-LIMIT, state[k] - half));
    s.to = round(Math.min(LIMIT, state[k] + half));
  }
  s.phase = sweepPhase(s, state[k], now());
  s.on = true;
  showRow(k);
  showAnimate();
}
function stopSweep(k) {
  if (!sweeps[k].on) return;
  sweeps[k].on = false;
  state[k] = round(state[k]);
  dirty = true;
  showRow(k);
  showAnimate();
}
function toggleAnimate() {
  const on = active();
  if (on.length) { lastSwept = on; on.forEach(stopSweep); }
  else (lastSwept.length ? lastSwept : KEYS).forEach(startSweep);
  saveSoon();
}
function showAnimate() {
  $('#animate').textContent = active().length ? 'Stop' : lastSwept.length && lastSwept.length < 4 ? `Animate ${lastSwept.join(', ')}` : 'Animate all';
}

function setText(input, v) { if (document.activeElement !== input && input.value !== v) input.value = v; }
function showRow(k) {
  const r = rows[k], s = sweeps[k], v = state[k];
  const reach = Math.max(3, Math.ceil(Math.max(Math.abs(v), Math.abs(s.from ?? 0), Math.abs(s.to ?? 0))));
  if (r.reach !== reach) {
    r.reach = reach;
    for (const i of [r.value, r.lo, r.hi]) { i.min = -reach; i.max = reach; }
  }
  setText(r.num, fmt(v));
  r.value.value = v;
  r.play.setAttribute('aria-pressed', s.on);
  r.play.setAttribute('aria-label', `${s.on ? 'Stop' : 'Animate'} ${k}`);
  r.play.dataset.tip = `${s.on ? 'Stop' : 'Animate'} ${k}`;
  r.sweep.hidden = !s.on;
  if (s.on) {
    r.lo.value = s.from; r.hi.value = s.to;
    setText(r.from, fmt(s.from)); setText(r.to, fmt(s.to)); setText(r.secs, String(s.seconds));
    r.dual.style.setProperty('--lo', (s.from + reach) / (2 * reach));
    r.dual.style.setProperty('--hi', (s.to + reach) / (2 * reach));
  }
}
function showValues() {
  KEYS.forEach(showRow);
  document.querySelectorAll('[data-v]').forEach((e) => {
    const k = e.dataset.v;
    e.textContent = fmt(k > 'b' ? Math.abs(state[k]) : state[k]).replace('-', '−');
  });
  document.querySelectorAll('[data-s]').forEach((e) => { e.textContent = state[e.dataset.s] < 0 ? '−' : '+'; });
  document.querySelectorAll('.shape').forEach((b, i) =>
    b.setAttribute('aria-pressed', KEYS.every((k) => SHAPES[i][k] === state[k])));
}

function goTo(p) {
  KEYS.forEach(stopSweep);
  lastSwept = [];
  // Old ranges belong to the old shape.
  KEYS.forEach((k) => { sweeps[k].from = sweeps[k].to = null; });
  showAnimate();
  resetView();
  if (calm.matches) { Object.assign(state, p); dirty = true; }
  else morph = { from: { ...state }, to: p, start: performance.now() / 1000 };
  saveSoon(p);
}

/* ---------- color ---------- */
let chosenBy = 'density'; // the visitor's own choice, kept while a prismatic scheme overrides it
function setBy(by) {
  state.byJump = by === 'jump';
  $(`[name=by][value=${by}]`).checked = true;
  repaint = true;
}
function setScheme(s) {
  state.scheme = s;
  const root = document.documentElement.style;
  root.setProperty('--paper', s.ramp[0]);
  root.setProperty('--ink', s.ink);
  root.setProperty('--accent', s.accent);
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(s.ramp[0].slice(i, i + 2), 16));
  root.setProperty('color-scheme', r * 0.3 + g * 0.6 + b * 0.1 < 128 ? 'dark' : 'light');
  $('meta[name=theme-color]').content = s.ramp[0];
  const ramp = gradient(s.ramp);
  renderer?.setColors(ramp, labGradient(s.hues), s.wheel);
  document.querySelectorAll('.shape canvas').forEach((c, i) => paintThumb(c, thumbs[i], ramp));
  const radio = $(`[name=scheme][value=${s.id}]`);
  if (radio) radio.checked = true;
  repaint = true;
}
const THUMB = 112;
const thumbs = [];
function paintThumb(canvas, grid, ramp) {
  if (!grid) return;
  const ctx = canvas.getContext('2d'), img = ctx.createImageData(THUMB, THUMB);
  for (let i = 0; i < grid.length; i++) {
    const t = Math.round(255 * (1 - Math.exp(-((grid[i] * 0.045) ** 0.8))));
    img.data.set(ramp.subarray(t * 4, t * 4 + 4), i * 4);
  }
  ctx.putImageData(img, 0, 0);
}
function buildChoices() {
  SHAPES.forEach((p, i) => {
    thumbs.push(histogram(p, THUMB, 160000));
    const b = document.createElement('button');
    const text = KEYS.map((k) => `${k} ${p[k]}`).join(', ');
    b.className = 'shape';
    b.setAttribute('aria-label', (i ? '' : 'Original picture, ') + text);
    b.dataset.tip = (i ? '' : 'Original picture: ') + text;
    b.innerHTML = `<canvas width="${THUMB}" height="${THUMB}"></canvas>`;
    b.onclick = () => goTo(p);
    $('#shapes').append(b);
  });
  for (const s of SCHEMES) {
    const l = document.createElement('label');
    l.innerHTML = `<input type="radio" name="scheme" value="${s.id}"><span class="chip" style="background:linear-gradient(90deg in oklab, ${(s.wheel ? s.hues : s.ramp).join(',')})${s.wheel ? ` content-box, ${s.ramp[0]};padding:6px` : ''}"></span><span class="name">${s.name}</span>`;
    l.firstChild.onchange = () => { setScheme(s); setBy(s.by || chosenBy); saveSoon(); };
    $('#schemes').append(l);
  }
}

/* ---------- view: pan and zoom ---------- */
const stage = $('#stage'), canvas = $('#view');
let dpr = 1;
function fit() {
  const [ex, ey] = extent(state);
  const w = canvas.width, h = canvas.height;
  view.scale = Math.min((w * 0.47) / ex, (h * 0.47) / ey) * view.zoom;
}
function resetView() { view.x = view.y = 0; view.zoom = 1; viewChanged(); }
function viewChanged() {
  $('#resetView').hidden = view.zoom === 1 && !view.x && !view.y;
  moved = true;
}
function zoomAt(px, py, factor) {
  const box = canvas.getBoundingClientRect();
  const dx = (px - box.left - box.width / 2) * dpr, dy = (py - box.top - box.height / 2) * dpr;
  const zoom = clamp(view.zoom * factor, 0.5, 200), before = view.scale, after = (before * zoom) / view.zoom;
  view.x += dx / before - dx / after;
  view.y += dy / before - dy / after;
  view.zoom = zoom;
  fit();
  viewChanged();
}
const pointers = new Map();
canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); pointers.set(e.pointerId, e); });
canvas.addEventListener('pointermove', (e) => {
  const last = pointers.get(e.pointerId);
  if (!last) return;
  const other = [...pointers.values()].find((p) => p.pointerId !== e.pointerId);
  const share = other ? 0.5 : 1;
  view.x -= ((e.clientX - last.clientX) * dpr * share) / view.scale;
  view.y -= ((e.clientY - last.clientY) * dpr * share) / view.scale;
  if (other) {
    const d = (p) => Math.hypot(p.clientX - other.clientX, p.clientY - other.clientY);
    zoomAt((e.clientX + other.clientX) / 2, (e.clientY + other.clientY) / 2, d(e) / Math.max(1, d(last)));
  }
  pointers.set(e.pointerId, e);
  viewChanged();
});
for (const t of ['pointerup', 'pointercancel']) canvas.addEventListener(t, (e) => pointers.delete(e.pointerId));
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const unit = e.deltaMode === 1 ? 16 : 1;
  zoomAt(e.clientX, e.clientY, Math.exp(-clamp(e.deltaY * unit, -120, 120) * (e.ctrlKey ? 0.01 : 0.0025)));
}, { passive: false });
canvas.addEventListener('dblclick', (e) => zoomAt(e.clientX, e.clientY, 2));
canvas.addEventListener('keydown', (e) => {
  const pan = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  const box = canvas.getBoundingClientRect(), cx = box.left + box.width / 2, cy = box.top + box.height / 2;
  if (pan) { view.x += (pan[0] * 60 * dpr) / view.scale; view.y += (pan[1] * 60 * dpr) / view.scale; viewChanged(); }
  else if (e.key === '+' || e.key === '=') zoomAt(cx, cy, 1.4);
  else if (e.key === '-') zoomAt(cx, cy, 1 / 1.4);
  else return;
  e.preventDefault();
});

/* ---------- sound ---------- */
const notesCanvas = $('#notes'), pen = notesCanvas.getContext('2d');
let audio = null, playing = false, struck = [], quiet;
const volume = () => (+$('#volume').value) ** 1.6;
async function toggleSound() {
  playing = !playing;
  const b = $('#sound');
  b.textContent = playing ? 'Stop sound' : 'Play sound';
  b.setAttribute('aria-pressed', playing);
  clearTimeout(quiet);
  if (!playing) {
    audio?.fade(0, 1.2);
    quiet = setTimeout(() => { audio?.ctx.suspend(); struck = []; }, 1600);
    return;
  }
  if (!audio) {
    // Lets an iPhone play with its ring switch off.
    if (navigator.audioSession) navigator.audioSession.type = 'playback';
    audio = new Sound(new AudioContext({ latencyHint: 'playback' }), tuningId(), playId());
    // Some iPhones only start the audio hardware once something actually plays
    // inside the tap, so give it a sample of silence to start with.
    const tap = audio.ctx.createBufferSource();
    tap.buffer = audio.ctx.createBuffer(1, 1, audio.ctx.sampleRate);
    tap.connect(audio.ctx.destination);
    tap.start(0);
  }
  await audio.ctx.resume();
  if (!playing) return;
  audio.next = Math.max(audio.next, audio.ctx.currentTime + 0.1);
  audio.fade(volume(), 0.8);
}
const playId = () => $('[name=play]:checked').value;
const tuningId = () => $('[name=tuning]:checked').value;
// Seconds of notes kept queued, so a stalled page (a slow frame, the search for a new curve) isn't heard.
const AHEAD = 0.6;
setInterval(() => {
  if (!playing || !audio) return;
  // iOS parks the context in "interrupted" or "suspended" when the screen locks,
  // another app takes audio, or Safari goes to the background, and it stays there
  // until resume() is asked again. Wake it instead of waiting for a tap.
  if (audio.ctx.state !== 'running') { audio.ctx.resume().catch(() => {}); return; }
  // Hidden tabs wake about once a second, so look further ahead there.
  const now = audio.ctx.currentTime;
  audio.next = Math.max(audio.next, now);
  audio.pump(now + (document.hidden ? 2.5 : AHEAD), document.body.classList.contains('blank') ? null : { ...state }, (n) => struck.push(n));
}, 60);

// Each note lights the spot it came from. In curves a pen draws the line being sung; in jumps a
// straight line shows the jump that made the note.
function drawNotes() {
  const w = canvas.width, h = canvas.height;
  if (notesCanvas.width !== w || notesCanvas.height !== h) { notesCanvas.width = w; notesCanvas.height = h; }
  else pen.clearRect(0, 0, w, h);
  if (!struck.length) return;
  const heard = audio.ctx.currentTime - (audio.ctx.outputLatency || 0);
  struck = struck.filter((n) => heard - n.at < n.life);
  const at = (x, y) => [w / 2 + (x - view.x) * view.scale, h / 2 + (y - view.y) * view.scale];
  // All of the paper edge first, then the ink, so stretches join up.
  const trails = struck.filter((n) => n.trail && heard >= n.at);
  for (const edge of [true, false]) for (const n of trails) drawTrail(n, heard - n.at, at, edge);
  for (const n of struck) {
    const age = (heard - n.at) / n.life;
    if (age < 0) continue;
    if (n.trail) continue;
    const [x, y] = at(n.x, n.y), left = (1 - age) ** 2, size = (n.voice ? 11 : 6.5) * dpr * (0.6 + 0.6 * n.level);
    pen.strokeStyle = pen.fillStyle = state.scheme.ink;
    // A paper-colored edge keeps the mark readable where the picture is dense.
    pen.globalAlpha = left * 0.7;
    pen.strokeStyle = state.scheme.ramp[0];
    pen.lineWidth = 6 * dpr;
    pen.beginPath(); pen.arc(x, y, size, 0, 7); pen.stroke();
    pen.strokeStyle = state.scheme.ink;
    if (!n.voice) {
      if (n.jumped) {
        pen.globalAlpha = left * 0.45;
        pen.lineWidth = 1.25 * dpr;
        pen.beginPath(); pen.moveTo(...at(n.px, n.py)); pen.lineTo(x, y); pen.stroke();
      }
      pen.globalAlpha = left;
      pen.beginPath(); pen.arc(x, y, size, 0, 7); pen.fill();
    }
    pen.globalAlpha = left;
    pen.lineWidth = 2 * dpr;
    pen.beginPath(); pen.arc(x, y, size * (1.3 + (calm.matches ? 0 : age * 3)), 0, 7); pen.stroke();
  }
  pen.globalAlpha = 1;
}
function drawTrail(n, since, at, edge) {
  // Reveal the stretch as the pen moves over it, then let it fade.
  const done = Math.min(1, since / n.span) * (n.trail.length - 1), whole = Math.floor(done), points = n.trail.slice(0, whole + 1).map((q) => at(...q));
  if (whole < n.trail.length - 1) {
    const [[x0, y0], [x1, y1]] = [n.trail[whole], n.trail[whole + 1]], f = done - whole;
    points.push(at(x0 + (x1 - x0) * f, y0 + (y1 - y0) * f));
  }
  const left = 1 - Math.max(0, since - n.span) / (n.life - n.span);
  pen.lineCap = 'butt';
  pen.lineJoin = 'round';
  pen.strokeStyle = pen.fillStyle = edge ? state.scheme.ramp[0] : state.scheme.ink;
  pen.lineWidth = (edge ? 10 : 4) * dpr;
  pen.globalAlpha = left;
  pen.beginPath(); points.forEach((q, i) => (i ? pen.lineTo(...q) : pen.moveTo(...q))); pen.stroke();
  if (since < n.span) { pen.beginPath(); pen.arc(...points.at(-1), (edge ? 10 : 7) * dpr, 0, 7); pen.fill(); }
}
$('#sound').onclick = toggleSound;
document.querySelectorAll('[name=play]').forEach((r) => { r.onchange = () => { audio?.setMode(r.value); saveSoon(); }; });
$('#volume').oninput = () => { if (playing) audio?.fade(volume(), 0.1); };
document.querySelectorAll('[name=tuning]').forEach((r) => { r.onchange = () => { if (audio) audio.id = r.value; saveSoon(); }; });

/* ---------- link state ---------- */
let saveTimer;
function link(p = state) {
  const q = new URLSearchParams();
  for (const k of KEYS) {
    const s = sweeps[k];
    q.set(k, round(p[k]) + (s.on ? `~${s.from}~${s.to}~${s.seconds}` : ''));
  }
  q.set('color', state.scheme.id);
  q.set('by', state.byJump ? 'jump' : 'density');
  if (playId() !== 'curves') q.set('play', playId());
  if (tuningId() !== 'a') q.set('tuning', tuningId());
  if (state.exposure) q.set('exposure', state.exposure);
  return '#' + q;
}
function saveSoon(p) {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => history.replaceState(null, '', link(p)), 300);
}
function load() {
  const q = new URLSearchParams(location.hash.slice(1));
  const run = [];
  for (const k of KEYS) {
    if (!q.get(k)) continue;
    const [v, from, to, secs] = q.get(k).split('~').map(Number);
    if (Number.isFinite(v)) state[k] = clamp(v, -LIMIT, LIMIT);
    if ([from, to, secs].every(Number.isFinite)) {
      const [lo, hi] = [clamp(from, -LIMIT, LIMIT), clamp(to, -LIMIT, LIMIT)].sort((m, n) => m - n);
      Object.assign(sweeps[k], { from: lo, to: hi, seconds: clamp(secs, 2, 600) });
      run.push(k);
    }
  }
  state.exposure = clamp(+q.get('exposure') || 0, -2.5, 2.5);
  $('#exposure').value = state.exposure;
  $(`[name=tuning][value=${Object.hasOwn(TUNINGS, q.get('tuning')) ? q.get('tuning') : 'a'}]`).checked = true;
  $(`[name=play][value=${q.get('play') === 'jumps' ? 'jumps' : 'curves'}]`).checked = true;
  if (audio) { audio.id = tuningId(); audio.setMode(playId()); }
  setScheme(SCHEMES.find((s) => s.id === q.get('color')) || SCHEMES[0]);
  setBy(['jump', 'density'].includes(q.get('by')) ? q.get('by') : state.scheme.by || 'density');
  KEYS.forEach(stopSweep);
  // A plain visit opens animated; a link to a still shape stays still.
  if (!KEYS.some((k) => q.get(k))) run.push(...KEYS);
  // Someone who asked for less motion gets the still; the ranges are ready to play.
  lastSwept = run;
  if (!calm.matches) run.forEach(startSweep);
  showAnimate();
  dirty = true;
}
addEventListener('hashchange', () => { morph = null; load(); });

/* ---------- frame loop ---------- */
let renderer = null, passes = 4, lastFrame = 0, slow = 16, hold = false, notesDrawn = false;
function resize() {
  const box = stage.getBoundingClientRect();
  dpr = Math.min(devicePixelRatio || 1, 2);
  const w = Math.max(1, Math.round(box.width * dpr)), h = Math.max(1, Math.round(box.height * dpr));
  if (canvas.width === w && canvas.height === h && renderer?.targets) return;
  renderer.resize(w, h);
  moved = true;
}
// Blank the canvas and say why, rather than show a lone speck.
function setBlank(on, text) {
  document.body.classList.toggle('blank', on);
  $('#save').disabled = on;
  $('#notice').hidden = !on;
  if (on) $('#notice').textContent = text;
}
// Move sweeps to time t, fast-forwarding past stretches where the shape collapses.
// Returns false while still searching, so the last good picture stays up.
function sweepTo(t) {
  const on = active();
  const at = (time) => ({ ...state, ...Object.fromEntries(on.map((k) => [k, sweepValue(sweeps[k], time)])) });
  const longest = Math.max(...on.map((k) => sweeps[k].seconds));
  for (let i = 0; i < 12; i++) {
    const p = at(t + skipped);
    const bad = collapses(p);
    if (!bad) searched = 0;
    if (!bad || searched > longest) { Object.assign(state, p); return true; }
    skipped += 0.05;
    searched += 0.05;
  }
  return false;
}
function frame(ms) {
  requestAnimationFrame(frame);
  const t = ms / 1000;
  if (morph) {
    const u = Math.min(1, Math.max(0, (t - morph.start) / 1.6)), e = u * u * (3 - 2 * u);
    for (const k of KEYS) state[k] = u === 1 ? morph.to[k] : morph.from[k] + (morph.to[k] - morph.from[k]) * e;
    if (u === 1) morph = null;
    dirty = true;
  }
  if (active().length && sweepTo(t)) dirty = true;

  slow += (Math.min(100, ms - lastFrame) - slow) * 0.15;
  lastFrame = ms;
  const changed = dirty;
  const settled = !morph && !active().length;
  if (dirty) {
    showValues();
    renderer.scatter();
    const bad = collapses(state, settled ? PATIENT : undefined);
    // Mid-morph, hold the last good picture; the shape at the end is always a full one.
    hold = bad;
    if (!morph) {
      setBlank(bad, settled ? 'These values collapse to a few points, so there’s nothing to draw. Try nudging a or b.'
        : 'Every shape in this range collapses to a few points. Try a wider range.');
    }
  }
  if (dirty || moved) fit();
  if (!hold && (moved || (changed && settled))) renderer.clear();
  dirty = moved = false;

  if (!hold && !renderer.done) {
    // Spend whatever the display's frame rate leaves us. With sound on, stop well short of that:
    // zoomed in, most points miss the screen, so the count would climb until the GPU is saturated.
    passes = clamp(passes * (slow < 17.5 ? 1.04 : slow > 19 ? 0.85 : 1), 1, playing ? 6 : 48);
    renderer.accumulate(state, view, Math.round(passes), changed ? 0.6 : 1);
    repaint = true;
  }
  if (repaint) renderer.present(state, view, state.exposure, state.byJump);
  repaint = false;
  if (struck.length) { drawNotes(); notesDrawn = true; } else if (notesDrawn) { drawNotes(); notesDrawn = false; }
}

/* ---------- buttons, keys, tooltips ---------- */
function flash(button, text) {
  button.dataset.label ??= button.textContent;
  button.textContent = text;
  clearTimeout(button.timer);
  button.timer = setTimeout(() => { button.textContent = button.dataset.label; }, 1600);
}
function togglePanel(force) {
  const hidden = document.body.classList.toggle('bare', force);
  $('#togglePanel').textContent = hidden ? 'Show controls' : 'Hide controls';
  $('#togglePanel').setAttribute('aria-expanded', !hidden);
}
$('#animate').onclick = toggleAnimate;
$('#surprise').onclick = () => goTo(randomShape());
$('#resetView').onclick = resetView;
$('#togglePanel').onclick = () => togglePanel();
$('#about').onclick = () => $('#aboutBox').showModal();
$('#aboutBox').onclick = (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); };
$('#exposure').oninput = (e) => { state.exposure = +e.target.value; repaint = true; saveSoon(); };
document.querySelectorAll('[name=by]').forEach((r) => { r.onchange = () => { chosenBy = r.value; setBy(r.value); saveSoon(); }; });
$('#save').onclick = () => {
  if (!renderer) return;
  // The drawing buffer is only readable in the same task it was drawn.
  renderer.present(state, view, state.exposure, state.byJump);
  canvas.toBlob((blob) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `clifford_${KEYS.map((k) => round(state[k])).join('_')}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    flash($('#save'), 'Saved');
  });
};
$('#share').onclick = async () => {
  history.replaceState(null, '', link(morph?.to));
  try { await navigator.clipboard.writeText(location.href); flash($('#share'), 'Copied'); }
  catch { flash($('#share'), 'Copy from address bar'); }
};
addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || $('#aboutBox').open || e.target.matches('input[type=number]')) return;
  if (e.key === ' ' && !e.target.closest('button, input, a')) { e.preventDefault(); toggleAnimate(); }
  else if (e.key === 'm') toggleSound();
  else if (e.key === 'r') goTo(randomShape());
  else if (e.key === 'h') togglePanel();
  else if (e.key === '0') resetView();
  else if (e.key === 'f') toggleFullscreen();
});

/* ---------- full screen ---------- */
// Full screen shows only the picture; leaving it puts the controls back as they were.
let wasBare = false;
const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const immersed = () => installed || !!document.fullscreenElement;
$('#fullscreen').hidden = !document.fullscreenEnabled;
function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen();
  else if (document.fullscreenEnabled) document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
}
$('#fullscreen').onclick = toggleFullscreen;
document.addEventListener('fullscreenchange', () => {
  const on = !!document.fullscreenElement;
  if (on) {
    wasBare = document.body.classList.contains('bare');
    // Off the button, or Space would press it again instead of animating.
    canvas.focus({ focusVisible: false });
  }
  togglePanel(on || wasBare);
  $('#fullscreen').textContent = on ? 'Exit full screen' : 'Full screen';
  stir();
});
// With only the picture up, the pointer and buttons fade until something moves.
let idle, lastAt = '';
function stir(e) {
  if (e?.type === 'pointermove') {
    // Browsers also send moves when the page shifts under a still pointer.
    const at = `${e.screenX},${e.screenY}`;
    if (at === lastAt) return;
    lastAt = at;
  }
  document.body.classList.remove('idle');
  clearTimeout(idle);
  if (immersed()) idle = setTimeout(() => document.body.classList.toggle('idle', document.body.classList.contains('bare')), 3000);
}
for (const t of ['pointermove', 'pointerdown', 'keydown']) addEventListener(t, stir);
// Keep the display awake while it is showing or playing something in full screen.
let wake = null, asking = false;
setInterval(async () => {
  const want = immersed() && !document.hidden && (playing || active().length > 0);
  if (asking || want === !!wake || !navigator.wakeLock) return;
  asking = true;
  try {
    if (want) {
      wake = await navigator.wakeLock.request('screen');
      wake.addEventListener('release', () => { wake = null; });
    } else await wake.release();
  } catch { /* refused, for example on low battery */ }
  asking = false;
}, 1000);

const tip = $('#tip');
function showTip(e) {
  const el = e.target.closest?.('[data-tip]');
  if (!el || (e.type === 'focusin' && !e.target.matches(':focus-visible'))) { tip.hidden = true; return; }
  tip.textContent = el.dataset.tip;
  tip.hidden = false;
  const b = el.getBoundingClientRect(), t = tip.getBoundingClientRect();
  tip.style.left = clamp(b.left + b.width / 2 - t.width / 2, 8, innerWidth - t.width - 8) + 'px';
  tip.style.top = (b.top > t.height + 12 ? b.top - t.height - 6 : b.bottom + 6) + 'px';
}
addEventListener('pointerover', showTip);
addEventListener('focusin', showTip);
addEventListener('scroll', () => { tip.hidden = true; }, true);

/* ---------- start ---------- */
buildRows();
buildChoices();
try { renderer = new Renderer(canvas); } catch (err) { console.error(err); }
load();
showValues();
if (renderer) {
  resize();
  new ResizeObserver(resize).observe(stage);
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); });
  canvas.addEventListener('webglcontextrestored', () => location.reload());
  requestAnimationFrame(frame);
} else {
  $('#notice').hidden = false;
  $('#notice').textContent = 'This browser can’t draw the attractor. It needs WebGL 2 with float textures; try a current Chrome, Safari, Firefox or Edge.';
}
