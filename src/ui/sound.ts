/**
 * Table sounds, synthesised with the Web Audio API (no audio files): card
 * flicks, chip clacks, check knocks, a fold swish, the pot being pushed, and
 * a few chimes. Everything is short and quiet; `setSoundOn(false)` mutes it.
 * Browsers only allow sound after the first click or key press, so the
 * context is created lazily and resumed on the first user gesture.
 */

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let on = true;
let noise: AudioBuffer | null = null;

export function setSoundOn(value: boolean): void {
  on = value;
}

function audio(): AudioContext | null {
  if (!on || typeof window === "undefined") return null;
  if (!ctx) {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    ctx = new Ctor();
    master = ctx.createGain();
    master.gain.value = 0.55;
    master.connect(ctx.destination);
    // A second of white noise, reused for every noisy sound.
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

/** Call once at start-up: unlocks audio on the first click or key press. */
export function unlockOnGesture(): void {
  const unlock = () => {
    audio();
    window.removeEventListener("pointerdown", unlock);
    window.removeEventListener("keydown", unlock);
  };
  window.addEventListener("pointerdown", unlock);
  window.addEventListener("keydown", unlock);
}

/** A burst of filtered noise. */
function hiss(at: number, length: number, freq: number, q: number, volume: number, sweepTo?: number): void {
  const c = audio();
  if (!c || !noise || !master) return;
  const src = c.createBufferSource();
  src.buffer = noise;
  const filter = c.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.setValueAtTime(freq, at);
  if (sweepTo) filter.frequency.exponentialRampToValueAtTime(sweepTo, at + length);
  filter.Q.value = q;
  const gain = c.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(volume, at + Math.min(0.01, length / 4));
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  src.connect(filter).connect(gain).connect(master);
  src.start(at, Math.random() * 0.5, length + 0.05);
}

/** A short pitched blip. */
function tone(at: number, freq: number, length: number, volume: number, type: OscillatorType = "sine", endFreq?: number): void {
  const c = audio();
  if (!c || !master) return;
  const osc = c.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, at);
  if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, at + length);
  const gain = c.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(volume, at + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  osc.connect(gain).connect(master);
  osc.start(at);
  osc.stop(at + length + 0.02);
}

const now = (delayMs = 0) => (audio()?.currentTime ?? 0) + delayMs / 1000;

/**
 * One chip striking another. Real clay chips make a short, hard "tick": an
 * instant attack and a ring of a few tens of milliseconds at two or three
 * resonances. Heavier chips ring lower and a touch longer. Built from a noise
 * impulse through parallel resonant filters (no oscillators, so no "boing").
 */
function clack(at: number, volume = 0.25): void {
  const c = audio();
  if (!c || !noise || !master) return;
  const src = c.createBufferSource();
  src.buffer = noise;
  const out = c.createGain();
  out.gain.setValueAtTime(volume, at);
  out.gain.exponentialRampToValueAtTime(0.0001, at + 0.006);
  const mix = c.createGain();
  mix.connect(master);
  // The chip's ring: resonances, slightly different for every chip.
  const shift = 0.88 + Math.random() * 0.24;
  for (const [freq, q, level, ring] of [
    [2350, 14, 1.0, 0.05],
    [3900, 18, 0.7, 0.035],
    [6200, 20, 0.35, 0.022],
  ] as const) {
    const band = c.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.value = freq * shift;
    band.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(level * 6, at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + ring);
    out.connect(band).connect(g).connect(mix);
  }
  src.connect(out);
  src.start(at, Math.random() * 0.8, 0.07);
}

/**
 * A handful of chips: a quick, uneven rattle. Some chips bounce (a second,
 * quieter tick right after). `spread` stretches it out for a slide or a push.
 */
function rattle(at: number, count: number, volume: number, spread = 1): void {
  let t = at;
  for (let i = 0; i < count; i++) {
    const v = volume * (0.6 + Math.random() * 0.5) * (1 - (i / count) * 0.35);
    clack(t, v);
    if (Math.random() < 0.3) clack(t + 0.004 + Math.random() * 0.006, v * 0.45);
    t += (0.012 + Math.random() * 0.03) * spread;
  }
}

/** Chips sliding on felt: soft, low, short. */
function slide(at: number, length: number, volume: number): void {
  hiss(at, length, 700, 0.7, volume, 350);
}

export const sound = {
  /** A card dealt or turned: a papery flick. */
  card(delayMs = 0): void {
    if (!audio()) return;
    hiss(now(delayMs), 0.06, 2400, 0.9, 0.35, 900);
  },
  /** The burn card: a softer flick. */
  burn(delayMs = 0): void {
    if (!audio()) return;
    hiss(now(delayMs), 0.05, 1600, 0.8, 0.18, 700);
  },
  /** Chips into the pot: more chips, more clacks. */
  chips(count = 3, delayMs = 0): void {
    if (!audio()) return;
    const start = now(delayMs);
    slide(start, 0.09, 0.06);
    rattle(start + 0.05, count + 2, 0.22);
  },
  /** A check: two knocks on the felt. */
  check(): void {
    if (!audio()) return;
    const t = now();
    for (const d of [0, 0.11]) {
      tone(t + d, 150, 0.09, 0.5, "sine", 90);
      hiss(t + d, 0.04, 600, 1, 0.15);
    }
  },
  /** A fold: cards slid into the muck. */
  fold(): void {
    if (!audio()) return;
    hiss(now(), 0.22, 1200, 0.6, 0.22, 400);
  },
  /** All-in: a low thump and a stack of chips shoved forward. */
  allIn(): void {
    if (!audio()) return;
    const t = now();
    // The whole stack pushed forward: a slide, then a big rattle.
    slide(t, 0.28, 0.12);
    rattle(t + 0.12, 22, 0.24, 0.8);
  },
  /** The pot pushed to the winner: a long cascade of chips. */
  pot(): void {
    if (!audio()) return;
    const t = now();
    // The pot dragged across the felt, then chips tumbling onto the winner's pile.
    slide(t, 0.45, 0.12);
    rattle(t + 0.3, 26, 0.22, 1.1);
  },
  /** Your turn: a soft two-note chime. */
  yourTurn(): void {
    if (!audio()) return;
    const t = now();
    tone(t, 880, 0.25, 0.12);
    tone(t + 0.12, 1320, 0.35, 0.1);
  },
  /** Your free 30 seconds are up and your bank is running. */
  bankStarts(): void {
    if (!audio()) return;
    const t = now();
    tone(t, 660, 0.12, 0.12, "square");
    tone(t + 0.16, 660, 0.12, 0.12, "square");
  },
  /** A tick in your last seconds. */
  tick(): void {
    if (!audio()) return;
    tone(now(), 1800, 0.03, 0.1, "square");
  },
  /** Blinds up: a rising three-note fanfare. */
  levelUp(): void {
    if (!audio()) return;
    const t = now();
    [523, 659, 784, 1047].forEach((f, i) => tone(t + i * 0.11, f, 0.3, 0.12, "triangle"));
  },
  /** Someone knocked out. */
  bust(): void {
    if (!audio()) return;
    const t = now();
    [392, 311, 247].forEach((f, i) => tone(t + i * 0.14, f, 0.3, 0.12, "triangle"));
  },
  /** You won the tournament. */
  champion(): void {
    if (!audio()) return;
    const t = now();
    [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => tone(t + i * 0.12, f, 0.35, 0.14, "triangle"));
  },
};
