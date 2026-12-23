// Turns the map into notes. No audio here, so all of it can be tested in Node.
import { step, extent } from './math.js';

const cents = (ratio) => 1200 * Math.log2(ratio);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const PHRASE = 8;  // notes before the walker returns to its starting point
export const REPEATS = 4; // times a phrase is heard before the walk moves on

// a sets the size of the fifth: 720 cents at 1 (five equal steps to the octave), 703 at 1.5
// (all but pure), 686 at 2 (seven equal steps). Every fifth in this span gives a usable scale.
export const fifth = (a) => 703 + 17 * Math.cos(Math.PI * (Math.abs(a) - 1));

// Each tuning: period and scale in cents, a chord for the drone, places the root can move to,
// and partials as [cents above the fundamental, level]. Partials are bent to fall on the scale's
// own intervals, so chords stay smooth however far the tuning strays from the usual one.
export const TUNINGS = {
  a: (p) => {
    const g = fifth(p.a), scale = [0, g, 2 * g - 1200, 3 * g - 1200, 4 * g - 2400].sort((m, n) => m - n);
    return { period: 1200, scale, chord: [0, g, 2 * g, 4 * g], roots: [0, g - 1200, 1200 - g, 2 * g - 1200],
      partials: [[0, 1], [1200, 0.5], [1200 + g, 0.33], [2400, 0.22], [4 * g, 0.14], [2400 + g, 0.1]] };
  },
  overtones: () => ({ period: 1200, scale: [8, 9, 10, 11, 12, 14].map((n) => cents(n / 8)),
    chord: [1, 3 / 2, 9 / 4, 7 / 2].map(cents), roots: [0, cents(3 / 4), cents(9 / 8), cents(7 / 8)], partials: harmonics([1, 2, 3, 4, 5, 7]) }),
  septimal: () => ({ period: 1200, scale: [1, 7 / 6, 4 / 3, 3 / 2, 7 / 4].map(cents),
    chord: [1, 3 / 2, 7 / 3, 7 / 2].map(cents), roots: [0, cents(7 / 8), cents(3 / 4), cents(7 / 6)], partials: harmonics([1, 2, 3, 4, 6, 7]) }),
  // Repeats at 3:1, not the octave, with odd overtones only, like a clarinet.
  bohlen: () => ({ period: cents(3), scale: [1, 9 / 7, 7 / 5, 5 / 3, 9 / 5, 7 / 3, 25 / 9].map(cents),
    chord: [1, 5 / 3, 7 / 3, 5].map(cents), roots: [0, cents(7 / 9), cents(9 / 7), cents(5 / 7)], partials: harmonics([1, 3, 5, 7, 9]) }),
};
function harmonics(list) { return list.map((n) => [cents(n), 1 / n ** 0.95]); }

// The size of d sets the tone: near 0 almost a bare sine, brightest from 2.5. Overtones are weighted up or
// down by rank, then the lot is scaled back to the same energy so the tone changes, not the loudness.
export const richness = (d) => Math.min(1.6, 0.1 + 0.6 * Math.abs(d));
export function voiced(partials, d) {
  const g = richness(d), bent = partials.map(([c, v], k) => [c, v * g ** k]);
  const energy = (list) => list.reduce((sum, [, v]) => sum + v * v, 0), even = Math.sqrt(energy(partials) / energy(bent));
  return bent.map(([c, v]) => [c, v * even]);
}

export const tuning = (id, p) => {
  const t = (TUNINGS[id] || TUNINGS.a)(p);
  return { ...t, partials: voiced(t.partials, p.d) };
};

// b sets the pace.
export const pace = (p) => clamp(0.5 * (1.8 / Math.max(0.2, Math.abs(p.b))) ** 0.7, 0.32, 0.85);

// A starting point that already lies on the shape.
export function settle(p, x = 0.1, y = 0.1) {
  for (let i = 0; i < 300; i++) [x, y] = step(x, y, p);
  return [x, y];
}

// The i-th note of the phrase that starts at `start`. Walking from the start every time means a
// changed value bends the whole phrase, the last notes most: the butterfly effect, heard.
export function noteAt(p, start, i, t) {
  let [x, y] = start, px = x, py = y;
  for (let n = 0; n <= i; n++) { px = x; py = y; [x, y] = step(x, y, p); }
  const [ex, ey] = extent(p);
  const u = clamp(x / ex, -1, 1), v = clamp(y / ey, -1, 1);
  const n = t.scale.length;
  // c widens the shape, and with it the melody's range.
  const reach = clamp(500 + 500 * Math.abs(p.c), 700, 1700);
  const index = Math.round(((u * reach) / t.period) * n);
  const pitchOf = (k) => t.period * Math.floor(k / n) + t.scale[((k % n) + n) % n];
  return { x, y, px, py, pitch: pitchOf(index), mirrored: pitchOf(-index), pan: u * 0.75, bright: 0.5 - 0.5 * v, jump: Math.hypot(x - px, y - py) / (2 * Math.hypot(ex, ey)) };
}

// Which of the tuning's roots is in force while the phrase starting here plays.
export const rootFor = (p, start, t) =>
  clamp(Math.floor((start[0] / extent(p)[0] + 1) * 0.5 * t.roots.length), 0, t.roots.length - 1);
