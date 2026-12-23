// Follows the curves you can see in the picture and turns them into melody.
//
// The bright edges are creases: places where the map folds the plane over itself. The map folds
// where its Jacobian determinant is zero, so walking along that line and pushing each point
// through the map a few times traces a crease from end to end. No audio here.
import { step, extent, histogram } from './math.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const SLOTS = 32;      // eighth notes in a phrase
const CADENCE = 28;           // where the closing note lands
const SPEED = 0.075;          // how far the pen moves per slot, as a share of the picture's size
export const FINE = 6;               // drawn points per slot
const GRID = 72;

// Where the shape is: its bounds, and which cells of a coarse grid it visits.
export function survey(p, iterations = 14000) {
  const [ex, ey] = extent(p), cells = new Uint8Array(GRID * GRID), orbit = [];
  let x = 0.1, y = 0.1, x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i < iterations + 300; i++) {
    [x, y] = step(x, y, p);
    if (i < 300) continue;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    cells[((y / ey + 1) * 0.4999 * GRID | 0) * GRID + ((x / ex + 1) * 0.4999 * GRID | 0)] = 1;
    if (i % 7 === 0) orbit.push([x, y]);
  }
  const on = (x, y) => {
    const m = (x / ex + 1) * 0.4999 * GRID | 0, n = (y / ey + 1) * 0.4999 * GRID | 0;
    for (let j = Math.max(0, n - 1); j <= Math.min(GRID - 1, n + 1); j++)
      for (let i = Math.max(0, m - 1); i <= Math.min(GRID - 1, m + 1); i++) if (cells[j * GRID + i]) return true;
    return false;
  };
  return { x0, y0, w: Math.max(1e-6, x1 - x0), h: Math.max(1e-6, y1 - y0), on, orbit };
}

// The determinant (over ab) and its gradient.
function fold(x, y, { a, b, c, d }) {
  const sx = Math.sin(a * x), cx = Math.cos(a * x), sy = Math.sin(b * y), cy = Math.cos(b * y);
  const say = Math.sin(a * y), cay = Math.cos(a * y), sbx = Math.sin(b * x), cbx = Math.cos(b * x), cd = c * d;
  return [cd * sx * sy - cay * cbx, cd * a * cx * sy + b * cay * sbx, cd * b * sx * cy + a * say * cbx];
}
function ontoFold(x, y, p) {
  for (let i = 0; i < 4; i++) {
    const [v, gx, gy] = fold(x, y, p), k = v / Math.max(1e-3, gx * gx + gy * gy);
    const cap = Math.min(1, 0.2 / Math.max(1e-9, Math.abs(k) * Math.hypot(gx, gy)));
    x -= gx * k * cap; y -= gy * k * cap;
  }
  return [x, y];
}
const push = (x, y, p, rank) => { for (let i = 0; i < rank; i++) [x, y] = step(x, y, p); return [x, y]; };

// Trace a crease for one phrase from a seed { x, y, dx, dy, rank }. Points come back evenly spaced
// along the curve, FINE to a slot. Where the crease leaves the shape, the pen turns back.
export function trace(p, seed, land) {
  let [x, y] = ontoFold(seed.x, seed.y, p), { dx, dy } = seed;
  const inside = land.on(x, y), gap = SPEED / FINE, total = SLOTS * FINE;
  let [u, v] = push(x, y, p, seed.rank), reach = 0, h = 0.01, turns = 0;
  const points = [[u, v]];
  for (let i = 0; i < 4000 && points.length <= total; i++) {
    const [, gx, gy] = fold(x, y, p), g = Math.hypot(gx, gy) || 1;
    let tx = -gy / g, ty = gx / g;
    if (tx * dx + ty * dy < 0) { tx = -tx; ty = -ty; }
    const [nx, ny] = ontoFold(x + tx * h, y + ty * h, p);
    if (inside && !land.on(nx, ny) && turns < 6) { dx = -tx; dy = -ty; turns++; continue; }
    const [nu, nv] = push(nx, ny, p, seed.rank);
    const far = Math.hypot((nu - u) / land.w, (nv - v) / land.h);
    if (far > gap * 1.5 && h > 1e-5) { h *= 0.5; continue; }
    for (let need = gap - reach; need <= far && points.length <= total; need += gap)
      points.push([u + ((nu - u) * need) / far, v + ((nv - v) * need) / far]);
    reach = (reach + far) % gap;
    [x, y, u, v, dx, dy] = [nx, ny, nu, nv, tx, ty];
    if (far < gap * 0.7) h = Math.min(0.03, h * 1.5);
  }
  while (points.length <= total) points.push(points.at(-1));
  return { points, turns, end: { x, y, dx, dy, rank: seed.rank } };
}

// Read a traced line as melody. Height is pitch. A note lasts until the line reaches the next step
// of the scale, so steep stretches run and crests linger. The last note settles on a chord tone.
export function melody(p, line, land, t) {
  const n = t.scale.length, reach = clamp(500 + 300 * Math.abs(p.c), 700, 1150);
  const pitchOf = (k) => t.period * Math.floor(k / n) + t.scale[((k % n) + n) % n];
  const fifth = t.scale.reduce((best, s, k) => (Math.abs(s - t.chord[1]) < Math.abs(t.scale[best] - t.chord[1]) ? k : best), 0);
  // For the lower voice: the closest root or fifth, by step number.
  const nearestChord = (k) => {
    for (let off = 0; ; off++) for (const m of [k - off, k + off]) if ([0, fifth].includes(((m % n) + n) % n)) return pitchOf(m);
  };
  const notes = [];
  let held = null, since = 0;
  for (let i = 0; i < SLOTS; i++) {
    const [x, y] = line.points[i * FINE], up = clamp(1 - (2 * (y - land.y0)) / land.h, -1, 1);
    const want = (up * reach * n) / t.period;
    let k = Math.round(want);
    if (i >= CADENCE) {
      if (i === CADENCE) for (let off = 0; off < n; off++) {
        const hit = [k - off, k + off].find((m) => [0, fifth].includes(((m % n) + n) % n));
        if (hit !== undefined) { k = hit; break; }
      } else k = held;
    }
    // Lean on the note already sounding, so a line skirting two steps doesn't flutter.
    else if (held !== null && Math.abs(want - held) < 0.62) k = held;
    const strike = k !== held || (since >= 8 && i < CADENCE);
    since = strike ? 1 : since + 1;
    held = k;
    notes.push({ x, y, k, strike, held: since, pitch: pitchOf(k), bright: 0.5 + 0.5 * up,
      chordal: nearestChord(k), mirrored: nearestChord(-k),
      pan: 0.7 * clamp((2 * (x - land.x0)) / land.w - 1, -1, 1) });
  }
  return notes;
}

// How singable a phrase is: a clear arch or two, a good span, neither frantic nor stuck.
export function score(notes, turns) {
  const ks = notes.filter((n) => n.strike).map((n) => n.k), moves = ks.slice(1).map((k, i) => k - ks[i]).filter(Boolean);
  let bends = 0;
  for (let i = 1; i < moves.length; i++) if (moves[i] * moves[i - 1] < 0) bends++;
  const span = Math.max(...ks) - Math.min(...ks), leaps = moves.filter((m) => Math.abs(m) > 2).length;
  const off = (v, lo, hi) => Math.max(0, lo - v, v - hi);
  return -off(bends, 2, 5) - 0.6 * off(span, 5, 9) - 0.4 * off(ks.length, 12, 20) - 0.7 * leaps - 0.5 * turns;
}

// How plainly a line shows in the picture, 0 to 1: the share of it that is clearly denser than
// the picture a little way off to at least one side.
const FINEGRID = 200;
export function clarity(line, p, grid) {
  const s = (FINEGRID * 0.47) / Math.max(...extent(p));
  const mean = (x, y) => {
    const m = (FINEGRID / 2 + x * s) | 0, n = (FINEGRID / 2 + y * s) | 0;
    let sum = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) sum += grid[(n + j) * FINEGRID + m + i] || 0;
    return sum / 9;
  };
  let seen = 0, count = 0;
  for (let i = 3; i < line.points.length - 3; i += 3) {
    const [x, y] = line.points[i], [x0, y0] = line.points[i - 3], [x1, y1] = line.points[i + 3];
    const len = Math.hypot(x1 - x0, y1 - y0) || 1, ox = (-(y1 - y0) / len) * (5 / s), oy = ((x1 - x0) / len) * (5 / s);
    const here = mean(x, y);
    count++;
    if (here > 1 && here > 1.5 * Math.min(mean(x + ox, y + oy), mean(x - ox, y - oy))) seen++;
  }
  return seen / count;
}
export const detail = (p) => histogram(p, FINEGRID, 200000);

// Pick a crease to sing, staying away from the ones in `heard`.
export function findSeed(p, land, t, heard = []) {
  const grid = detail(p);
  let best = null, top = -Infinity, tried = 0;
  const at = (s) => push(s.x, s.y, p, s.rank);
  for (const near of [0.1, 0.5, 9]) {
    for (const [ox, oy] of land.orbit) {
      if (tried >= 28) break;
      if (Math.abs(fold(ox, oy, p)[0]) > near) continue;
      const [x, y] = ontoFold(ox, oy, p);
      if (!land.on(x, y) && near < 9) continue;
      tried++;
      for (const rank of [1, 2, 3, 4]) {
        const seed = { x, y, dx: tried % 2 ? 1 : -1, dy: 0.3, rank }, line = trace(p, seed, land);
        const [u, v] = at(seed);
        const stale = heard.some((q) => q.rank === rank && Math.hypot((q.u - u) / land.w, (q.v - v) / land.h) < 0.25) ? 3 : 0;
        const s = score(melody(p, line, land, t), line.turns) - stale + 5 * clarity(line, p, grid);
        if (s > top) { top = s; best = { ...seed, u, v }; }
      }
    }
    if (tried >= 10) break;
  }
  return best;
}
