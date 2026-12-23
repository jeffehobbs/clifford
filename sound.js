// Web Audio side: a drone and two plucked voices, everything built from sine partials so each
// one can sit exactly where the tuning puts it.
import { PHRASE, REPEATS, tuning, pace, settle, noteAt, rootFor } from './music.js';

const ROOT = 98; // G2
const hz = (c) => ROOT * 2 ** (c / 1200);
// Seconds. Primes, so the drone's voices never breathe together twice the same way.
const BREATHS = [11, 13, 17, 19];

export class Sound {
  constructor(ctx, id = 'a') {
    this.ctx = ctx;
    this.id = id;
    this.count = 0;
    this.start = null;
    this.next = ctx.currentTime + 0.15;
    const gain = (v, ...to) => { const g = ctx.createGain(); g.gain.value = v; to.forEach((n) => g.connect(n)); return g; };

    this.master = gain(0);
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -10;
    limit.ratio.value = 6; limit.attack.value = 0.005; limit.release.value = 0.3;
    // A dip where the ear tires first.
    const soften = ctx.createBiquadFilter();
    soften.type = 'peaking'; soften.frequency.value = 3200; soften.Q.value = 0.7; soften.gain.value = -6;
    soften.connect(limit).connect(this.master).connect(ctx.destination);

    const room = ctx.createConvolver();
    room.buffer = this.impulse(5);
    room.connect(gain(0.55, soften));
    this.echo = ctx.createDelay(2);
    const repeat = gain(0.34, this.echo), dull = ctx.createBiquadFilter();
    dull.type = 'lowpass'; dull.frequency.value = 1800;
    this.echo.connect(dull).connect(repeat);
    dull.connect(gain(0.3, soften, room));
    this.plucks = gain(0.36, soften, room, this.echo);
    this.pad = gain(0.075, soften, room);
    this.buildPad();
  }

  impulse(seconds) {
    const { ctx } = this, n = seconds * ctx.sampleRate, buf = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let low = 0;
      for (let i = 0; i < n; i++) {
        const t = i / n;
        // The tail darkens as it fades, as a real room's does.
        low += (Math.random() * 2 - 1 - low) * (0.5 * (1 - t) ** 2 + 0.04);
        d[i] = low * (1 - t) ** 3.2 * Math.min(1, i / (0.012 * ctx.sampleRate));
      }
    }
    return buf;
  }

  buildPad() {
    const { ctx } = this;
    this.tones = [];
    BREATHS.forEach((secs, v) => {
      const swell = ctx.createGain(), breath = ctx.createOscillator(), depth = ctx.createGain(), pan = ctx.createStereoPanner();
      swell.gain.value = [1, 0.8, 0.55, 0.3][v];
      depth.gain.value = swell.gain.value * 0.45;
      breath.frequency.value = 1 / secs;
      breath.connect(depth).connect(swell.gain);
      breath.start();
      pan.pan.value = [0, -0.5, 0.5, -0.2][v];
      swell.connect(pan).connect(this.pad);
      for (let k = 0; k < 4; k++) for (const side of [-1, 1]) {
        const o = ctx.createOscillator(), g = ctx.createGain();
        g.gain.value = 0;
        o.connect(g).connect(swell);
        o.start();
        // Detuned in Hz rather than cents: all partials beat at one slow rate.
        this.tones.push({ o, g, v, k, off: side * (0.11 + 0.05 * v) });
      }
    });
  }

  tunePad(tune, root, at) {
    for (const { o, g, v, k, off } of this.tones) {
      const [c, level] = tune.partials[k];
      const f = hz(root + tune.chord[v] + c) + off;
      if (this.tuned) o.frequency.setTargetAtTime(f, at, 0.35); else o.frequency.setValueAtTime(f, at);
      g.gain.setTargetAtTime(level * level * 0.5, at, 0.35);
    }
    this.tuned = true;
  }

  pluck(at, cents, note, tune, level, ring) {
    const { ctx } = this, out = ctx.createGain(), pan = ctx.createStereoPanner();
    pan.pan.value = note.pan;
    out.gain.value = level;
    out.connect(pan).connect(this.plucks);
    tune.partials.forEach(([c, amp], k) => {
      const f = hz(cents + c);
      if (f > 6500) return;
      const o = ctx.createOscillator(), g = ctx.createGain(), life = ring / (1 + k * 0.75);
      o.frequency.value = f;
      // Higher on the picture is brighter; low notes keep more of their overtones.
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(amp * (0.25 + 0.75 * note.bright) ** k, at + 0.008 + 0.006 * (1 - note.bright));
      g.gain.setTargetAtTime(0, at + 0.016, life);
      o.connect(g).connect(out);
      o.start(at);
      o.stop(at + life * 7);
    });
  }

  // Schedule every note due before `until`. p is null when there is no shape to walk: only the drone sounds.
  pump(until, p, onNote) {
    while (this.next < until) {
      const at = this.next;
      if (!p) { this.next += 0.25; this.start = null; continue; }
      const i = this.count % PHRASE;
      if (!this.start) { this.start = settle(p); this.count = 0; this.slot = null; }
      else if (this.count && this.count % (PHRASE * REPEATS) === 0) {
        const n = noteAt(p, this.start, PHRASE - 1, tuning(this.id, p));
        this.start = [n.x, n.y];
        this.slot = null;
      }
      const tune = tuning(this.id, p), beat = pace(p);
      this.slot ??= rootFor(p, this.start, tune);
      const root = tune.roots[this.slot];
      const key = root + ' ' + tune.chord;
      if (this.key !== key) { this.key = key; this.tunePad(tune, root, at); }
      this.echo.delayTime.setTargetAtTime(Math.min(1.9, beat * 1.5), at, 0.2);

      const lead = noteAt(p, this.start, i, tune);
      // A very short hop holds the last note instead of striking a new one.
      if (lead.jump > 0.07) {
        const level = 0.3 + 0.7 * Math.min(1, lead.jump * 1.7);
        this.pluck(at, root + 2400 + lead.pitch, lead, tune, level * (i ? 0.85 : 1), 0.75);
        onNote?.({ ...lead, at, level, voice: 0 });
      }
      // The same phrase at a third of the speed, an octave down.
      if (this.count % 3 === 0) {
        const low = noteAt(p, this.start, (this.count / 3) % PHRASE, tune);
        const pitch = root + 2400 - tune.period + low.pitch;
        this.pluck(at, pitch < -300 ? pitch + tune.period : pitch, low, tune, 0.6, 1.5);
        onNote?.({ ...low, at, level: 0.7, voice: 1 });
      }
      this.count++;
      this.next += beat;
    }
  }

  fade(to, seconds) {
    const g = this.master.gain, t = this.ctx.currentTime;
    g.cancelScheduledValues(t);
    g.setTargetAtTime(to, t, seconds / 4);
  }
}
