// The map itself, plus the small CPU-side questions we ask about it.
export const step = (x, y, { a, b, c, d }) => [
  Math.sin(a * y) + c * Math.cos(a * x),
  Math.sin(b * x) + d * Math.cos(b * y),
];

// |sin| <= 1 and |cos| <= 1, so no orbit can leave this box.
export const extent = ({ c, d }) => [1 + Math.abs(c), 1 + Math.abs(d)];

// Number of points in the loop the orbit settles into, or 0 if it never repeats.
export function settlesInto(p, maxPeriod = 64) {
  let x = 0.1, y = 0.1;
  for (let i = 0; i < 6000; i++) [x, y] = step(x, y, p);
  const x0 = x, y0 = y;
  for (let n = 1; n <= maxPeriod; n++) {
    [x, y] = step(x, y, p);
    if (Math.abs(x - x0) + Math.abs(y - y0) < 1e-7) return n;
  }
  return 0;
}

// Visit counts on a size x size grid (row 0 at the top).
export function histogram(p, size, iterations) {
  const grid = new Uint32Array(size * size);
  const [ex, ey] = extent(p);
  const s = (size * 0.47) / Math.max(ex, ey);
  let x = 0.1, y = 0.1;
  for (let i = 0; i < iterations; i++) {
    const nx = Math.sin(p.a * y) + p.c * Math.cos(p.a * x);
    y = Math.sin(p.b * x) + p.d * Math.cos(p.b * y);
    x = nx;
    if (i > 50) grid[((size / 2 + y * s) | 0) * size + ((size / 2 + x * s) | 0)]++;
  }
  return grid;
}

export function randomShape(rand = Math.random) {
  const pick = (lo, hi) => +((rand() < 0.5 ? -1 : 1) * (lo + rand() * (hi - lo))).toFixed(2);
  let p;
  for (let i = 0; i < 300; i++) {
    p = { a: pick(1.1, 2.1), b: pick(1.1, 2.1), c: pick(0.3, 2), d: pick(0.3, 2) };
    if (settlesInto(p)) continue;
    const filled = histogram(p, 48, 12000).reduce((n, v) => n + (v > 0), 0);
    if (filled > 48 * 48 * 0.4) break; // reject thin, wiry orbits
  }
  return p;
}

// A sweep glides back and forth between from and to.
export const sweepValue = (s, t) =>
  (s.from + s.to) / 2 + ((s.to - s.from) / 2) * Math.sin((2 * Math.PI * t) / s.seconds + s.phase);

// Phase that makes a sweep pass through `value` at time t, so starting never jumps.
export function sweepPhase(s, value, t) {
  const half = (s.to - s.from) / 2;
  const u = half ? (value - (s.from + s.to) / 2) / half : 0;
  return Math.asin(Math.max(-1, Math.min(1, u))) - (2 * Math.PI * t) / s.seconds;
}
