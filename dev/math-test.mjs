import assert from 'node:assert/strict';
import { step, extent, collapses, PATIENT, histogram, randomShape, sweepValue, sweepPhase } from '../math.js';
import { TUNINGS, PHRASE, tuning, fifth, settle, noteAt, rootFor } from '../music.js';
import { SCHEMES, gradient, rgb } from '../schemes.js';

const original = { a: 1.5, b: -1.8, c: 1.6, d: 2 };
assert.deepEqual(step(0, 0, original), [1.6, 2]);
assert.equal(collapses(original), false);
assert.ok(collapses({ a: 0, b: 0, c: 1, d: 1 }));
// A four-point loop, and a point reached only after a long wander.
assert.ok(collapses({ a: 1.5, b: 0.41, c: -1.44, d: 0.76 }));
assert.ok(collapses({ a: 1.835, b: -1.555, c: 2.172, d: -1.899 }, PATIENT));
let [x, y] = [0.1, 0.1];
const [ex, ey] = extent(original);
for (let i = 0; i < 1e5; i++) { [x, y] = step(x, y, original); assert.ok(Math.abs(x) <= ex && Math.abs(y) <= ey); }
assert.equal(histogram(original, 64, 10050).reduce((s, v) => s + v), 9999);
for (let i = 0; i < 20; i++) assert.equal(collapses(randomShape()), false);
const s = { from: 1, to: 2, seconds: 20, phase: 0 };
s.phase = sweepPhase(s, 1.3, 77);
assert.ok(Math.abs(sweepValue(s, 77) - 1.3) < 1e-9);
for (let t = 0; t < 40; t++) assert.ok(sweepValue(s, t) >= 1 && sweepValue(s, t) <= 2);
const lum = (h) => rgb(h).map((v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((t, v, i) => t + v * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (p, q) => { const [m, n] = [lum(p), lum(q)].sort((i, j) => j - i); return (m + 0.05) / (n + 0.05); };
for (const c of SCHEMES) {
  assert.deepEqual([...gradient(c.ramp).slice(0, 3)], rgb(c.ramp[0]), c.id);
  assert.ok(contrast(c.ramp[0], c.ink) >= 7, `${c.id} ink`);
  assert.ok(contrast(c.ramp[0], c.accent) >= 4.5, `${c.id} accent ${contrast(c.ramp[0], c.accent)}`);
}
// Music: notes stay on the scale and in range, and tunings are the ones claimed.
assert.ok(Math.abs(fifth(1) - 720) < 1e-9 && Math.abs(fifth(2) - 686) < 1e-9 && Math.abs(fifth(1.5) - 703) < 1e-9);
for (const id of Object.keys(TUNINGS)) for (let n = 0; n < 200; n++) {
  const p = n ? randomShape(Math.random) : original, t = tuning(id, p), start = settle(p);
  if (n > 20) break;
  assert.ok(rootFor(p, start, t) in t.roots);
  for (let i = 0; i < PHRASE; i++) {
    const k = noteAt(p, start, i, t), within = ((k.pitch % t.period) + t.period) % t.period;
    assert.ok(t.scale.some((s) => Math.abs(s - within) < 1e-6 || Math.abs(t.period - within) < 1e-6), id);
    assert.ok(Math.abs(k.pitch) < 2200 && k.jump >= 0 && k.jump <= 1);
  }
}
console.log('ok');
