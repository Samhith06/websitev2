'use client';

/**
 * The game sounds, synthesised.
 *
 * A casino floor: clay chips, cards off the shoe, slot bells and coins in a
 * tray, all in one room. Every sound is generated from oscillators and filtered
 * noise rather than loaded from files — there is nothing to download, nothing
 * to cache, and a losing spin cannot be silent because an asset failed to fetch.
 *
 * The AudioContext is created lazily on the first sound, because browsers
 * refuse to start one before a user gesture and creating it at import time
 * would leave a permanently suspended context on every page.
 */

type ToneOptions = {
  f?: number;
  to?: number | null;
  t?: number;
  type?: OscillatorType;
  v?: number;
  d?: number;
  slideT?: number | null;
};

type NoiseOptions = { t?: number; v?: number; d?: number; f?: number; q?: number; type?: BiquadFilterType };

let ctx: AudioContext | null = null;
/** Where every sound goes in. */
let master: GainNode | null = null;
/** The last thing before the speakers, so muting also stops a sound mid-ring. */
let out: GainNode | null = null;
let hiss: AudioBuffer | null = null;

/** Muting is a per-device preference, so it lives in the browser. */
const STORAGE_KEY = 'ms.sound.v1';

let enabled = true;

export function soundEnabled(): boolean {
  return enabled;
}

/** Called once on mount with the value stored on the account. */
export function initSound(fromAccount: boolean): void {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    enabled = stored === null ? fromAccount : stored === 'on';
  } catch {
    enabled = fromAccount;
  }
}

export function setSound(on: boolean): void {
  enabled = on;
  try {
    window.localStorage.setItem(STORAGE_KEY, on ? 'on' : 'off');
  } catch {
    /* a blocked store just means the preference does not survive the tab */
  }
  if (ctx && out) out.gain.setTargetAtTime(on ? 1 : 0, ctx.currentTime, 0.02);
  if (on) SFX.coin();
}

function boot(): AudioContext | null {
  if (ctx) return ctx;
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = 1.15;
  out = ctx.createGain();
  out.gain.value = enabled ? 1 : 0;

  // A jackpot is a hundred sounds at once. This keeps it from distorting.
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -14;
  limiter.ratio.value = 8;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.16;

  hiss = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const samples = hiss.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;

  // The room: a second of fading noise, different in each ear.
  const length = Math.floor(ctx.sampleRate * 1.1);
  const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let side = 0; side < 2; side++) {
    const ear = impulse.getChannelData(side);
    for (let i = 0; i < length; i++) ear[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, 3.2);
  }
  const room = ctx.createConvolver();
  room.buffer = impulse;
  const wet = ctx.createGain();
  wet.gain.value = 0.22;

  master.connect(limiter);
  master.connect(room);
  room.connect(wet);
  wet.connect(limiter);
  limiter.connect(out);
  out.connect(ctx.destination);
  return ctx;
}

function tone({ f = 440, to = null, t = 0.12, type = 'sine', v = 0.25, d = 0, slideT = null }: ToneOptions) {
  if (!enabled) return;
  const c = boot();
  if (!c || !master) return;
  if (c.state === 'suspended') void c.resume();

  const t0 = c.currentTime + d;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f, t0);
  if (to) o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t0 + (slideT ?? t));
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(v, t0 + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + t);
  o.connect(g);
  g.connect(master);
  o.start(t0);
  o.stop(t0 + t + 0.03);
}

function noise({ t = 0.16, v = 0.16, d = 0, f = 800, q = 0.7, type = 'highpass' }: NoiseOptions) {
  if (!enabled) return;
  const c = boot();
  if (!c || !master || !hiss) return;
  if (c.state === 'suspended') void c.resume();

  const t0 = c.currentTime + d;
  const src = c.createBufferSource();
  src.buffer = hiss;
  src.loop = true;
  const filter = c.createBiquadFilter();
  filter.type = type;
  filter.frequency.value = f;
  filter.Q.value = q;
  // The fade is what makes it a hit rather than a hiss.
  const g = c.createGain();
  g.gain.setValueAtTime(v, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + t);
  src.connect(filter);
  filter.connect(g);
  g.connect(master);
  // Start somewhere new each time, so two hits in a row are not the same hit.
  src.start(t0, Math.random());
  src.stop(t0 + t + 0.02);
}

/* -------------------------------------------------------------------------- */
/* The things on the floor                                                    */
/* -------------------------------------------------------------------------- */

const near = (f: number, spread = 0.06) => f * (1 + (Math.random() - 0.5) * spread);

/** A struck slot-machine bell: the note, and overtones that die away sooner. */
function bell(f: number, { v = 0.16, t = 0.5, d = 0 } = {}) {
  tone({ f, t, v, d });
  tone({ f: f * 2.01, t: t * 0.6, v: v * 0.42, d });
  tone({ f: f * 3.02, t: t * 0.35, v: v * 0.22, d });
  tone({ f: f * 5.4, t: t * 0.12, v: v * 0.14, d });
}

/** Two clay chips meeting. */
function chip(v = 0.2, d = 0) {
  tone({ f: near(2350), t: 0.035, type: 'triangle', v: v * 1.4, d });
  tone({ f: near(3900), t: 0.022, v: v * 0.9, d });
  noise({ t: 0.02, v: v * 1.8, f: 3200, q: 1.2, type: 'bandpass', d });
}

/** One coin landing in the tray. */
function clink(v = 0.07, d = 0) {
  const f = near(2700, 0.35);
  tone({ f, t: 0.16, v, d });
  tone({ f: f * 1.51, t: 0.1, v: v * 0.6, d });
}

/** C major pentatonic from C5. Any run of it sounds like a win, never a mistake. */
const SCALE = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51, 1567.98, 1760, 2093];
const note = (i: number) => SCALE[Math.min(Math.max(i, 0), SCALE.length - 1)];

export const SFX = {
  /** A chip tapped on the felt. */
  click: () => chip(0.15),
  pick: (i = 0) => {
    chip(0.13);
    tone({ f: note(i) / 2, t: 0.09, type: 'triangle', v: 0.09 });
  },
  unpick: () => {
    chip(0.1);
    tone({ f: 300, to: 200, t: 0.07, type: 'triangle', v: 0.08 });
  },
  /** A short stack pushed over the line. */
  bet: () => {
    [0, 0.045, 0.08, 0.125].forEach((d, i) => chip(0.17 - i * 0.02, d));
    tone({ f: 150, to: 85, t: 0.11, v: 0.2, d: 0.12 });
  },
  /** A slot reel passing a stop, climbing as it gets closer. */
  tick: (p = 0) => {
    tone({ f: 620 + p * 620, t: 0.03, type: 'triangle', v: 0.2 });
    noise({ t: 0.012, v: 0.14, f: 2600, q: 1.5, type: 'bandpass' });
  },
  /** The leather flapper slapping a peg on the wheel. */
  reel: (p = 0) => {
    noise({ t: 0.028, v: 0.4 + p * 0.2, f: 1500 + p * 500, q: 2.4, type: 'bandpass' });
    tone({ f: near(430), to: 250, t: 0.03, type: 'triangle', v: 0.24 });
  },
  /** A card sliding off the shoe and landing. */
  card: () => {
    noise({ t: 0.085, v: 0.26, f: 4200, q: 0.8, type: 'bandpass' });
    noise({ t: 0.04, v: 0.3, f: 900, q: 0.9, type: 'bandpass', d: 0.07 });
  },
  /** Something good turned up. Each one in a row rings a note higher. */
  pop: (i = 0) => {
    bell(note(i + 2), { v: 0.17, t: 0.42 });
    clink(0.035, 0.05);
  },
  /** Low and short. Losing should not be the loudest thing on the table. */
  lose: () => {
    tone({ f: 233, to: 208, t: 0.2, type: 'triangle', v: 0.17 });
    tone({ f: 175, to: 131, t: 0.4, type: 'triangle', v: 0.17, d: 0.15 });
  },
  /** A mine, or a car. */
  boom: () => {
    noise({ t: 0.6, v: 0.55, f: 420, q: 0.5, type: 'lowpass' });
    noise({ t: 0.09, v: 0.2, f: 1800 });
    tone({ f: 130, to: 34, t: 0.5, v: 0.5 });
  },
  win: (mult = 2) => {
    // A bigger multiplier gets more notes and more coins, so the ear learns
    // the size of a win before the number finishes animating.
    const n = mult >= 10 ? 6 : mult >= 4 ? 5 : mult >= 2 ? 4 : 3;
    for (let i = 0; i < n; i++) bell(note([2, 3, 5, 7, 8, 10][i]), { v: 0.17, t: 0.5, d: i * 0.08 });
    for (let i = 0; i < n * 2 - 3; i++) clink(0.05, n * 0.08 + i * 0.055 + Math.random() * 0.03);
  },
  /** The jackpot: a fanfare, the bell on top of the machine, and the tray filling. */
  bigwin: () => {
    [261.63, 329.63, 392, 523.25].forEach((f, i) => {
      tone({ f, t: 0.3, type: 'sawtooth', v: 0.055, d: i * 0.11 });
      bell(f * 2, { v: 0.16, t: 0.5, d: i * 0.11 });
    });
    for (let i = 0; i < 18; i++) bell(i % 2 ? 1567.98 : 1318.51, { v: 0.085, t: 0.22, d: 0.46 + i * 0.07 });
    for (let i = 0; i < 26; i++) clink(0.06, 0.5 + Math.random() * 1.7);
    [523.25, 659.25, 783.99, 1046.5].forEach((f) => bell(f, { v: 0.11, t: 1.3, d: 1.74 }));
  },
  coin: () => {
    bell(987.77, { v: 0.13, t: 0.1 });
    bell(1318.51, { v: 0.15, t: 0.45, d: 0.07 });
  },
};
