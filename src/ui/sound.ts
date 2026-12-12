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

/**
 * A brass note: two slightly detuned sawtooths through a lowpass that opens as
 * the note swells, so it blooms like a horn rather than buzzing.
 */
function brass(at: number, freq: number, length: number, volume: number): void {
  const c = audio();
  if (!c || !master) return;
  const filter = c.createBiquadFilter();
  filter.type = "lowpass";
  filter.Q.value = 1.2;
  filter.frequency.setValueAtTime(freq * 1.5, at);
  filter.frequency.linearRampToValueAtTime(freq * 5, at + Math.min(0.12, length / 2));
  filter.frequency.exponentialRampToValueAtTime(freq * 2, at + length);
  const gain = c.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(volume, at + 0.04);
  gain.gain.setValueAtTime(volume * 0.8, at + Math.max(0.05, length - 0.12));
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  filter.connect(gain).connect(master);
  for (const detune of [-7, 7]) {
    const osc = c.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.value = freq;
    osc.detune.value = detune;
    osc.connect(filter);
    osc.start(at);
    osc.stop(at + length + 0.05);
  }
}

/** Several brass notes at once. */
function chord(at: number, freqs: readonly number[], length: number, volume: number): void {
  for (const f of freqs) brass(at, f, length, volume / Math.sqrt(freqs.length));
}

/** A cymbal: bright noise that rings away (a crash, or with `swell` a roll that builds). */
function cymbal(at: number, length: number, volume: number, swell = false): void {
  const c = audio();
  if (!c || !noise || !master) return;
  const src = c.createBufferSource();
  src.buffer = noise;
  src.loop = true;
  const filter = c.createBiquadFilter();
  filter.type = "highpass";
  filter.frequency.value = 5000;
  const gain = c.createGain();
  if (swell) {
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(volume, at + length);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length + 0.08);
  } else {
    gain.gain.setValueAtTime(volume, at);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  }
  src.connect(filter).connect(gain).connect(master);
  src.start(at);
  src.stop(at + length + 0.1);
}

/** A bell: a sine with a quiet overtone, ringing away. */
function bell(at: number, freq: number, length: number, volume: number): void {
  tone(at, freq, length, volume, "sine");
  tone(at, freq * 2.76, length * 0.5, volume * 0.3, "sine");
}

/** A drum hit: a low thump of filtered noise and a falling sine. */
function drum(at: number, volume: number): void {
  hiss(at, 0.12, 180, 0.8, volume);
  tone(at, 110, 0.14, volume * 0.8, "sine", 60);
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
  /** In the money: a cash register's bell and coins. Feels good. */
  money(): void {
    if (!audio()) return;
    const t = now();
    hiss(t, 0.08, 3000, 1.2, 0.12, 1500);
    bell(t + 0.06, 2093, 0.5, 0.12);
    bell(t + 0.14, 2637, 0.9, 0.12);
    rattle(t + 0.2, 14, 0.14, 0.8);
  },
  /** The final table: a brass call and a held chord over a cymbal. Feels great. */
  finalTable(): void {
    if (!audio()) return;
    const t = now();
    [392, 523, 659].forEach((f, i) => brass(t + i * 0.16, f, 0.2, 0.16));
    chord(t + 0.5, [392, 523, 659, 784], 1.4, 0.24);
    cymbal(t + 0.5, 1.6, 0.06);
    [1568, 2093, 2637].forEach((f, i) => bell(t + 0.6 + i * 0.09, f, 0.7, 0.05));
  },
  /** You won the tournament: a fanfare, a crash, a big chord and the chips pouring in. Feels elite. */
  champion(): void {
    if (!audio()) return;
    const t = now();
    cymbal(t, 0.5, 0.05, true);
    drum(t + 0.5, 0.35);
    // Ta-ta-ta-taaa, then up again, then the big chord.
    [[523, 0.12], [523, 0.12], [523, 0.12], [698, 0.45], [622, 0.3], [698, 0.12], [784, 0.12]].reduce((at, [f, len]) => {
      brass(at, f!, len! + 0.06, 0.2);
      return at + len!;
    }, t + 0.55);
    const big = t + 0.55 + 1.35;
    drum(big, 0.4);
    cymbal(big, 2.6, 0.1);
    chord(big, [262, 523, 659, 784, 1047], 2.4, 0.32);
    [1047, 1319, 1568, 2093, 2637].forEach((f, i) => bell(big + 0.1 + i * 0.07, f, 1, 0.05));
    rattle(big + 0.3, 40, 0.18, 1.6);
  },
  /** A countdown row revealed: a soft wood tick. */
  reveal(strong = false): void {
    if (!audio()) return;
    const t = now();
    hiss(t, 0.05, strong ? 900 : 1400, 6, strong ? 0.3 : 0.18);
    if (strong) brass(t, 196, 0.35, 0.12);
  },
  /** A drum roll for `seconds`, building. */
  drumroll(seconds: number): void {
    if (!audio()) return;
    const t = now();
    const hits = Math.round(seconds * 22);
    for (let i = 0; i < hits; i++) {
      const p = i / hits;
      hiss(t + i * (seconds / hits) + Math.random() * 0.008, 0.07, 220 + p * 140, 0.9, 0.05 + p * 0.22);
    }
    cymbal(t, seconds, 0.06, true);
  },
  /**
   * The Player of the Year: the grandest of all. A crash, a long fanfare, and
   * a rising chord progression ringing out under bells. `you`: one more
   * flourish and a longer finish.
   */
  playerOfTheYear(you = false): void {
    if (!audio()) return;
    const t = now();
    drum(t, 0.5);
    cymbal(t, 3.2, 0.12);
    // A fanfare: G-C-E, G-C-E-G (up an octave), then the progression.
    const call: [number, number][] = [[392, 0.14], [523, 0.14], [659, 0.5], [392, 0.14], [523, 0.14], [659, 0.14], [784, 0.7]];
    let at = t + 0.05;
    for (const [f, len] of call) {
      brass(at, f, len + 0.08, 0.22);
      at += len;
    }
    const steps: (readonly number[])[] = [[262, 523, 659, 784], [349, 523, 698, 880], [392, 587, 784, 988], [262, 523, 659, 784, 1047]];
    steps.forEach((notes, i) => {
      const last = i === steps.length - 1;
      chord(at, notes, last ? (you ? 3.6 : 2.6) : 0.62, last ? 0.36 : 0.28);
      if (last) {
        drum(at, 0.5);
        cymbal(at, you ? 3.8 : 2.8, 0.12);
      }
      at += 0.6;
    });
    const end = at - 0.6;
    // Bells cascading down and up over the last chord.
    [2637, 2093, 1568, 1319, 1568, 2093, 2637, 3136].forEach((f, i) => bell(end + 0.1 + i * 0.08, f, 1.2, 0.05));
    if (you) {
      [1047, 1319, 1568, 2093].forEach((f, i) => bell(end + 1 + i * 0.12, f, 1.6, 0.06));
      rattle(end + 0.4, 60, 0.16, 2);
    }
  },
};
