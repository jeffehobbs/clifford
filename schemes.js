// ramp: paper to densest. hues: used when coloring by jump length, spread over the longest jump,
// or repeating around a color wheel when wheel is set. The page takes on paper, ink and accent.
// The wheel follows Ricky Reusser's cosine palette:
// https://observablehq.com/@rreusser/clifford-and-de-jong-attractors-revised-coloring
const WHEEL = ['#00bfbf', '#4040ff', '#bf00bf', '#ff4040', '#bfbf00', '#40ff40', '#00bfbf'];
const turn = (n) => { const w = WHEEL.slice(0, 6), r = [...w.slice(n), ...w.slice(0, n)]; return [...r, r[0]]; };
// The first one is the default; style.css and index.html start with its colors.
export const SCHEMES = [
  { id: 'night', name: 'Night prism', ink: '#ecebfa', accent: '#8fc7ff', by: 'jump', wheel: true,
    ramp: ['#07060f', '#33306b', '#6f6cc0', '#b8b6ea', '#ffffff'], hues: WHEEL },
  { id: 'ink', name: 'Blue ink', ink: '#0b1d4d', accent: '#1767d8',
    ramp: ['#ffffff', '#a9d2ff', '#3f93f7', '#0f4fc4', '#050f3a'], hues: ['#00a3a3', '#1767d8', '#7a2fd0'] },
  { id: 'prism', name: 'Prism', ink: '#1c1b33', accent: '#5a2fc2', by: 'jump', wheel: true,
    ramp: ['#ffffff', '#c9c6e6', '#8480bd', '#3d3780', '#080617'], hues: WHEEL },
  { id: 'cyanotype', name: 'Cyanotype', ink: '#e9f3fb', accent: '#a5d3f2',
    ramp: ['#0d3b66', '#2b6a9c', '#74aed6', '#cfe6f5', '#ffffff'], hues: ['#7fe0d4', '#ffffff', '#ffd9a0'] },
  { id: 'riso', name: 'Riso', ink: '#2b1f78', accent: '#c4125b',
    ramp: ['#fde9ec', '#ff9fb8', '#ff4f8b', '#7a35b5', '#1f1a78'], hues: ['#ff3d7f', '#6a3fc4', '#0078bf'] },
  { id: 'marigold', name: 'Marigold', ink: '#4a0f2e', accent: '#9c1f3c',
    ramp: ['#ffc93c', '#ff9f2e', '#ea5a2c', '#9c1f3c', '#3a0a2a'], hues: ['#e2452a', '#8a1a4d', '#1f4f6b'] },
  { id: 'graphite', name: 'Graphite', ink: '#1f2326', accent: '#3d464c',
    ramp: ['#e4e7e8', '#aeb5b9', '#6b757b', '#30373c', '#000000'], hues: ['#8a949a', '#4c565c', '#000000'] },
  { id: 'ember', name: 'Ember', ink: '#ffe3c2', accent: '#ff8a3d',
    ramp: ['#1f0710', '#6d1023', '#d5341f', '#ff9a3c', '#fff3d1'], hues: ['#e0263c', '#ff8a3d', '#ffe9a8'] },
  { id: 'aurora', name: 'Aurora', ink: '#dff7ee', accent: '#5fe3b0',
    ramp: ['#0a1433', '#2b3c8f', '#1f9aa3', '#63e6a4', '#f4ffd9'], hues: ['#5fe3b0', '#4aa8ff', '#c77dff'] },
  { id: 'verdigris', name: 'Verdigris', ink: '#f6e3d0', accent: '#e59a6a',
    ramp: ['#0f3532', '#22695f', '#5fae98', '#e3a574', '#fff0dc'], hues: ['#6fcab0', '#f3e2c4', '#e8834a'] },
  { id: 'orchid', name: 'Orchid', ink: '#f8e4ff', accent: '#ee8bd8',
    ramp: ['#2a0f45', '#6a2796', '#c545b5', '#ff9cc2', '#fff2dd'], hues: ['#8f7bff', '#f062c0', '#ffc27a'] },
  { id: 'opal', name: 'Opal', ink: '#123c46', accent: '#0d6672', by: 'jump', wheel: true,
    ramp: ['#e3f1ee', '#a9cfd0', '#5f9dab', '#2a5a72', '#0c2236'], hues: turn(3) },
];

export const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lin = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const gam = (v) => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

function toLab(hex) {
  const [r, g, b] = rgb(hex).map(lin);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
function fromLab([L, A, B]) {
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s].map((v) => gam(Math.max(0, Math.min(1, v))));
}

// The same blend as 256 OKLab texels, for averaging hues on the GPU.
export function labGradient(stops) {
  const labs = stops.map(toLab), out = new Float32Array(1024);
  for (let i = 0; i < 256; i++) {
    const f = (i / 255) * (labs.length - 1), k = Math.min(labs.length - 2, f | 0);
    labs[k].forEach((v, j) => { out[i * 4 + j] = v + (labs[k + 1][j] - v) * (f - k); });
  }
  return out;
}

// 256 RGBA texels, blended in OKLab so midtones stay clean.
export function gradient(stops) {
  const labs = stops.map(toLab);
  const out = new Uint8ClampedArray(1024);
  for (let i = 0; i < 256; i++) {
    const f = (i / 255) * (labs.length - 1);
    const k = Math.min(labs.length - 2, f | 0);
    const c = fromLab(labs[k].map((v, j) => v + (labs[k + 1][j] - v) * (f - k)));
    out.set([c[0], c[1], c[2], 255], i * 4);
  }
  return out;
}
