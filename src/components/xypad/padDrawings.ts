/**
 * The pictures of the X/Y effect pad: what a program does at one place of the pad, drawn from the
 * values the program table gives for that place (padValues). One drawing per effect kind (the
 * looper mode or the registry effect), so a new program on a known effect is drawn from its own
 * axes; a new effect kind has no drawing until one is added here (padDrawings.test.ts fails).
 * Canvas 2D only. Colour is set by the caller; a drawing only fades it.
 */
import { PAD_LFO_STEPS, padLfoAt, padValues, type PadAxes, type PadProgram, type PadSlot } from '@/lib/xypad/padPrograms';

/** The part of CanvasRenderingContext2D the drawings use. */
export type Pen = Pick<CanvasRenderingContext2D,
  'beginPath' | 'moveTo' | 'lineTo' | 'closePath' | 'stroke' | 'fill' | 'fillRect' | 'globalAlpha' | 'lineWidth'>;

type Values = Record<string, number>;
/** Draws into the box 0,0 to w,h. */
export type PadDrawing = (g: Pen, w: number, h: number, v: Values, p: PadProgram) => void;

/** One colour per slot place, from the theme's own hues. The bar marks each slot with the same one. */
export const PAD_SLOT_COLOURS = ['var(--hue-sky)', 'var(--hue-pink)', 'var(--hue-lime)', 'var(--hue-violet)'] as const;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const TAU = Math.PI * 2;
/** Same number for the same n every time: scattered parts must not jump between redraws. */
const scatter = (n: number): number => { const s = Math.sin(n * 12.9898) * 43758.5453; return s - Math.floor(s); };

/** The largest size a parameter reaches on this program's axes, to scale a drawing by. */
function top(p: PadProgram, param: string, fallback: number): number {
  const axis = p.x.param === param ? p.x : p.y.param === param ? p.y : undefined;
  if (!axis) return fallback;
  return axis.beats ? Math.max(...axis.beats) : Math.max(Math.abs(axis.min), Math.abs(axis.max)) || fallback;
}

function faded(g: Pen, factor: number, draw: () => void): void {
  const before = g.globalAlpha;
  g.globalAlpha = before * factor;
  draw();
  g.globalAlpha = before;
}

/** A line across the box: f gives -1..1 for 0..1 along it. */
function wave(g: Pen, w: number, h: number, f: (u: number) => number): void {
  g.beginPath();
  for (let x = 0; x <= w; x++) {
    const y = h / 2 - clamp(f(x / w), -1, 1) * (h / 2 - 1);
    if (x === 0) g.moveTo(x, y); else g.lineTo(x, y);
  }
  g.stroke();
}

/** A spectrum line standing on the floor of the box. */
function spike(g: Pen, w: number, h: number, x: number, level: number): void {
  const wide = Math.max(2, w / 70);
  g.fillRect(clamp(x, 0, w - wide), h - level * h, wide, level * h);
}

const floorLine = (g: Pen, w: number, h: number): void => faded(g, 0.4, () => g.fillRect(0, h - 1, w, 1));

/**
 * Beat looper, mode 'loop': one block per pass through the recorded piece. A pass lasts
 * length / speed (the worklet steps its read head by `speed`), the block's height is the speed,
 * and the slope leans the way the head runs: up for forward, mirrored for reverse.
 */
const loop: PadDrawing = (g, w, h, v, p) => {
  const speed = Math.max(0.05, v.speed ?? 1);
  const across = 2 * top(p, 'beats', 1);
  const block = Math.max(2, ((v.beats ?? 1) / speed / across) * w);
  const rise = (h - 1) * Math.min(1, speed / Math.max(1, top(p, 'speed', 1)));
  const back = Number(p.parameters.dir ?? 1) < 0;
  const gap = block > 5 ? 1.5 : 0.5;
  const yAt = (f: number): number => h - rise * (back ? 1 - f : f);
  for (let x = 0; x < w - 1; x += block) {
    const end = Math.min(w, x + block - gap);
    g.beginPath();
    g.moveTo(x, h);
    g.lineTo(x, yAt(0));
    g.lineTo(end, yAt((end - x) / block));
    g.lineTo(end, h);
    g.closePath();
    g.fill();
  }
};

/**
 * Beat looper, mode 'tape': a tone read by a head that slows from full speed to `speed`, losing
 * 1/glide of full speed per second as the worklet does. The wave stretches out; a stopped tape is flat.
 */
const tape: PadDrawing = (g, w, h, v, p) => {
  const glide = Math.max(0, v.glide ?? 0);
  const target = clamp(v.speed ?? 0, 0, 1);
  const seconds = 1.25 * top(p, 'glide', 1);
  const slowing = glide * (1 - target);
  const travelled = (t: number): number =>
    t < slowing ? t - (t * t) / (2 * glide) : slowing - (glide > 0 ? (slowing * slowing) / (2 * glide) : 0) + target * (t - slowing);
  wave(g, w, h, (u) => {
    const t = u * seconds;
    const rate = t < slowing ? 1 - t / glide : target;
    return Math.min(1, rate * 20) * Math.sin((TAU * 14 * travelled(t)) / seconds);
  });
};

/**
 * The filter's own response from 20 Hz to 20 kHz: cascaded Web Audio biquads (12 dB per octave
 * each), whose Q for low and high pass is the height of the peak in dB.
 */
const filter: PadDrawing = (g, w, h, v, p) => {
  const cutoff = Math.max(1, v.frequency ?? 1000);
  const q = Math.pow(10, (v.Q ?? 0) / 20);
  const stages = Math.max(1, Math.abs(Number(p.parameters.rolloff ?? -12)) / 12);
  const high = p.parameters.type === 'highpass';
  const ceiling = stages * top(p, 'Q', 6);
  const floor = -36;
  const yAt = (x: number): number => {
    const f = 20 * Math.pow(1000, x / w);
    const r = high ? cutoff / f : f / cutoff;
    const dB = -10 * stages * Math.log10((1 - r * r) ** 2 + (r / q) ** 2);
    return 1 + ((h - 1) * (ceiling - clamp(dB, floor, ceiling))) / (ceiling - floor);
  };
  const trace = (): void => { g.beginPath(); for (let x = 0; x <= w; x++) { if (x === 0) g.moveTo(x, yAt(x)); else g.lineTo(x, yAt(x)); } };
  faded(g, 0.3, () => { trace(); g.lineTo(w, h); g.lineTo(0, h); g.closePath(); g.fill(); });
  trace();
  g.stroke();
};

/** One and a half sine waves through the crusher: 2^bits levels, mixed with the clean wave by `wet`. */
const bitCrusher: PadDrawing = (g, w, h, v) => {
  const half = Math.pow(2, v.bits ?? 16) / 2;
  const wet = clamp((v.wet ?? 100) / 100, 0, 1);
  const clean = (u: number): number => Math.sin(TAU * 1.5 * u);
  faded(g, 0.35, () => wave(g, w, h, clean));
  wave(g, w, h, (u) => clean(u) * (1 - wet) + (Math.round(clean(u) * half) / half) * wet);
};

/** A 440 Hz tone into the ring modulator, 20 Hz to 20 kHz: it leaves as two lines, 440 minus and plus the frequency. */
const ringModulator: PadDrawing = (g, w, h, v) => {
  const tone = 440;
  const mod = v.frequency ?? tone;
  const mix = clamp((v.mix ?? 100) / 100, 0, 1);
  const xAt = (f: number): number => (w * Math.log(clamp(f, 20, 20000) / 20)) / Math.log(1000);
  floorLine(g, w, h);
  faded(g, 0.4, () => spike(g, w, h, xAt(tone), 1 - mix));
  spike(g, w, h, xAt(Math.abs(tone - mod)), mix);
  spike(g, w, h, xAt(tone + mod), mix);
};

/** Three partials of one note on a linear scale: all move by the same number of Hz, so they stop being harmonic. */
const frequencyShifter: PadDrawing = (g, w, h, v, p) => {
  const shift = v.frequency ?? 0;
  const wet = clamp((v.wet ?? 100) / 100, 0, 1);
  const range = 4 * top(p, 'frequency', 500);
  floorLine(g, w, h);
  for (let partial = 1; partial <= 3; partial++) {
    const f = partial * 0.3 * range;
    faded(g, 0.4, () => spike(g, w, h, (f / range) * w, 1 - wet));
    spike(g, w, h, (clamp(f + shift, 0, range) / range) * w, wet);
  }
};

/** A tone off worn tape: wow bends its pitch slowly, saturation flattens its tops. */
const tapeDirt: PadDrawing = (g, w, h, v, p) => {
  const wow = (v.wow ?? 0) / top(p, 'wow', 100);
  const drive = 1 + 9 * ((v.saturation ?? 0) / top(p, 'saturation', 100));
  wave(g, w, h, (u) => Math.tanh(drive * Math.sin(TAU * 5 * u + wow * 3 * Math.sin(TAU * u))) / Math.tanh(drive));
};

/** One hit and its repeats: spaced by the delay time, each `feedback` times the one before. */
function repeats(g: Pen, w: number, h: number, delay: number, feedback: number, seconds: number): void {
  const step = Math.max(1.5, (delay / seconds) * w);
  const wide = clamp(step * 0.45, 1, w / 14);
  g.fillRect(0, 0, wide, h);
  let level = 0.8;
  for (let x = step; x < w - wide && level * h >= 1; x += step, level *= feedback) g.fillRect(x, h - level * h, wide, level * h);
}

// shortcut: RETapeEchoEffect.rateToDelaySec copied (a higher repeat rate is a shorter delay); if the effect's formula changes, change this.
const tapeEchoDelay = (rate: number): number => clamp((2 - rate * 2.3) * 47, 10, 500) / 1000;

const tapeEcho: PadDrawing = (g, w, h, v, p) => {
  const axis = p.x.param === 'repeatRate' ? p.x : p.y.param === 'repeatRate' ? p.y : undefined;
  const longest = tapeEchoDelay(axis ? Math.min(axis.min, axis.max) : 0);
  repeats(g, w, h, tapeEchoDelay(v.repeatRate ?? 0.5), clamp(v.intensity ?? 0.5, 0, 1), 5 * longest);
};

const dubEcho: PadDrawing = (g, w, h, v, p) =>
  repeats(g, w, h, (v.rate ?? 300) / 1000, clamp(v.intensity ?? 0.5, 0, 1), (3 * top(p, 'rate', 800)) / 1000);

/** One hit and the spring's tail: as loud as the mix, fading in a straight line (as a level in dB does) to nothing where `decay` of the box is reached. */
const springReverb: PadDrawing = (g, w, h, v, p) => {
  const decay = Math.max(0.01, (v.decay ?? 0.5) / top(p, 'decay', 1));
  // `level` (0..1) is the slot's own loudness for the effect; an older table steered the effect's `mix`.
  const mix = clamp(v.level ?? (v.mix ?? 0.5) / top(p, 'mix', 1), 0, 1);
  g.fillRect(0, 0, 2, h);
  for (let x = 5; x < w; x += 2.5) {
    const tall = h * mix * Math.max(0, 1 - x / w / decay) * (0.55 + 0.45 * scatter(x));
    if (tall < 0.75) break;
    g.fillRect(x, (h - tall) / 2, 1.25, tall);
  }
};

/** Grains over one second or so: as long as the grain size, as far above or below the middle line as the pitch. */
const grainCloud: PadDrawing = (g, w, h, v, p) => {
  const long = Math.max(2, ((v.grainSize ?? 100) / (2.5 * top(p, 'grainSize', 400))) * w);
  const tall = Math.max(2, h * 0.12);
  const middle = h / 2 - ((v.pitch ?? 0) / top(p, 'pitch', 12)) * (h / 2 - tall * 1.5);
  faded(g, 0.4, () => g.fillRect(0, h / 2 - 0.5, w, 1));
  faded(g, 0.8, () => {
    for (let n = 0; n < 9; n++) g.fillRect(scatter(n + 1) * (w - long), clamp(middle + (scatter(n + 31) - 0.5) * tall * 2 - tall / 2, 0, h - tall), long, tall);
  });
};

/** Vocoder, 50 Hz to 8 kHz: the bands follow a two-peak voice shape moved by the formant, the lines are the carrier's harmonics. */
const vocoder: PadDrawing = (g, w, h, v) => {
  const carrier = Math.max(20, v.carrierFreq ?? 110);
  const formant = Math.max(0.1, v.formantShift ?? 1);
  const low = 50;
  const octaves = Math.log2(8000 / low);
  const peak = (f: number, at: number, wide: number): number => Math.exp(-(Math.log2(f / (at * formant)) ** 2) / wide);
  const voice = (f: number): number => Math.max(peak(f, 600, 0.6), 0.7 * peak(f, 1800, 0.35));
  const bands = 12;
  faded(g, 0.35, () => {
    for (let b = 0; b < bands; b++) {
      const level = voice(low * Math.pow(2, ((b + 0.5) / bands) * octaves));
      g.fillRect((b / bands) * w + 0.5, h - level * h, w / bands - 1, level * h);
    }
  });
  for (let n = 1; n <= 48 && n * carrier < 8000; n++) {
    const f = n * carrier;
    if (f < low) continue;
    const level = voice(f);
    g.fillRect(Math.min(w - 1.25, (Math.log2(f / low) / octaves) * w), h - level * h, 1.25, level * h);
  }
};

/**
 * Clouds, by playback mode. Granular: grains taken at Position along the recording (the faint line), as long
 * as Size. Stretch: long overlapping pieces from Position, as far above or below the line as the pitch.
 * Looping delay: one hit and its repeats. Spectral: frequency bands, a smooth hill that Texture breaks up.
 */
const clouds: PadDrawing = (g, w, h, v, p) => {
  const mode = Number(p.parameters.playbackMode ?? 0);
  const at = clamp(v.position ?? 0.5, 0, 1);
  if (mode === 2) { repeats(g, w, h, 0.1 + at * 0.9, clamp(v.feedback ?? 0, 0, 0.95), 4); return; }
  if (mode === 3) {
    const rough = clamp(v.texture ?? 0.5, 0, 1);
    const bands = 16;
    const centre = 0.5 + 0.35 * ((v.pitch ?? 0) / top(p, 'pitch', 12));
    for (let b = 0; b < bands; b++) {
      const hill = Math.exp(-(((b + 0.5) / bands - centre) ** 2) / 0.05);
      const level = clamp(hill * (1 - rough) + rough * scatter(b + 7) * (0.35 + 0.65 * hill), 0.04, 1);
      g.fillRect((b / bands) * w + 0.5, h - level * h, w / bands - 1, level * h);
    }
    return;
  }
  const tall = Math.max(2, h * 0.12);
  const long = Math.max(2, (mode === 1 ? 0.45 : 0.04 + 0.3 * clamp(v.size ?? 0.5, 0, 1)) * w);
  const middle = h / 2 - ((v.pitch ?? 0) / top(p, 'pitch', 12)) * (h / 2 - tall * 1.5);
  faded(g, 0.4, () => g.fillRect(0, h / 2 - 0.5, w, 1));
  faded(g, 0.8, () => {
    for (let n = 0; n < (mode === 1 ? 3 : 7); n++) {
      const x = clamp(at * (w - long) + (scatter(n + 1) - 0.5) * w * 0.3, 0, w - long);
      g.fillRect(x, clamp(middle + (scatter(n + 31) - 0.5) * tall * (mode === 1 ? 3 : 2) - tall / 2, 0, h - tall), long, tall);
    }
  });
};

/**
 * Warps, by algorithm. Wave folder: a sine pushed past the top and folded back, more with Fold and Drive.
 * Cross modulator: the sine times the internal oscillator, faster with its pitch, squarer with Timbre.
 * Vocoder: the oscillator's harmonics under a voice hill that Formant moves. Frequency shifter: three
 * partials moved by the same distance, with fainter copies further on for feedback.
 */
const warps: PadDrawing = (g, w, h, v, p) => {
  const level1 = clamp(v.level1 ?? 0.5, 0, 1);
  const timbre = clamp(v.timbre ?? 0.5, 0, 1);
  const algorithm = Number(v.algorithm ?? p.parameters.algorithm ?? 0);
  if (Number(p.parameters.frequencyShifter ?? 0) >= 1) {
    const shift = (algorithm - 0.5) * 0.9;
    floorLine(g, w, h);
    for (let partial = 1; partial <= 3; partial++) {
      const x = partial * 0.25;
      faded(g, 0.3, () => spike(g, w, h, x * w, 0.5));
      for (let pass = 0, level = 0.9; pass < 4 && level > 0.05; pass++, level *= level1) spike(g, w, h, clamp(x + shift * (pass + 1), 0, 1) * w, level);
    }
  } else if (algorithm < 0.2) {
    wave(g, w, h, (u) => Math.sin((Math.PI / 2) * (0.6 + 4 * timbre) * (0.4 + 0.6 * level1) * Math.sin(TAU * 2 * u)));
  } else if (algorithm < 0.7) {
    const square = 1 + 6 * timbre;
    wave(g, w, h, (u) => Math.sin(TAU * 2 * u) * (Math.tanh(square * Math.sin(TAU * (4 + 28 * level1) * u)) / Math.tanh(square)));
  } else {
    const spacing = 0.03 + 0.12 * level1;
    floorLine(g, w, h);
    for (let n = 1; n * spacing < 1; n++) {
      const f = n * spacing;
      spike(g, w, h, f * w, clamp(Math.exp(-((f - (0.2 + 0.6 * timbre)) ** 2) / 0.03) + 0.08, 0, 1));
    }
  }
};

/** 0..1 along an axis that runs from min to max (in octaves when it is `exp`), for a value of it. */
function along(p: PadProgram, param: string, value: number | undefined): number {
  const axis = p.x.param === param ? p.x : p.y.param === param ? p.y : undefined;
  if (!axis || value === undefined || axis.max === axis.min) return 0.5;
  return clamp(axis.curve === 'exp' ? Math.log(value / axis.min) / Math.log(axis.max / axis.min) : (value - axis.min) / (axis.max - axis.min), 0, 1);
}

/** A tail after one hit: `decay` of the box long, `mix` of it tall. */
function tailOf(g: Pen, w: number, h: number, decay: number, mix: number, from = 0): void {
  for (let x = from + 5; x < w; x += 2.5) {
    const tall = h * mix * Math.max(0, 1 - (x - from) / w / Math.max(0.01, decay)) * (0.55 + 0.45 * scatter(x));
    if (tall < 0.75) break;
    g.fillRect(x, (h - tall) / 2, 1.25, tall);
  }
}

/** The second effect of a program, faded over the first one's drawing: its echoes, or its reverb tail. */
function thenOver(g: Pen, w: number, h: number, v: Values, p: PadProgram): void {
  if (v['then.rate'] !== undefined) faded(g, 0.45, () => repeats(g, w, h, v['then.rate'], Number(p.then?.parameters.intensity ?? 0.5), 4 * top(p, 'then.rate', 1)));
  if (v['then.decay'] !== undefined) faded(g, 0.45, () => tailOf(g, w, h, v['then.decay'] / top(p, 'then.decay', 100), 0.6));
}

const filterThen: PadDrawing = (g, w, h, v, p) => { filter(g, w, h, v, p); thenOver(g, w, h, v, p); };

/** Three bands, low, middle and high: as tall as each is let through. */
const isolator: PadDrawing = (g, w, h, v) => {
  floorLine(g, w, h);
  [v.low ?? 0, v.mid ?? 0, v.high ?? 0].forEach((dB, i) => {
    const tall = Math.max(1, (h * (clamp(dB, -40, 6) + 40)) / 46);
    g.fillRect((w * (i + 0.15)) / 3, h - tall, (w * 0.7) / 3, tall);
  });
};

/** How far a sweep is through its turn over four beats, as high in the box as the filter's lowest point lies. */
const sweep: PadDrawing = (g, w, h, v, p) => {
  const turns = 4 / (v.frequency ?? 1);
  const low = along(p, 'baseFrequency', v.baseFrequency);
  wave(g, w, h, (u) => -0.9 + 0.8 * low + (1.8 - 0.8 * low) * (1 - Math.cos(TAU * turns * u)) / 2);
};

/** A comb across the spectrum: `count` notches, `depth` deep. */
function comb(g: Pen, w: number, h: number, count: number, depth: number): void {
  wave(g, w, h, (u) => 0.9 - 1.8 * depth * Math.abs(Math.sin(Math.PI * count * u)) ** 0.5);
}

const flanger: PadDrawing = (g, w, h, v) =>
  comb(g, w, h, v.delay !== undefined ? 1 + v.delay * 2 : 2 + 16 / (v.rate ?? 4), 0.15 + 0.85 * clamp((v.feedback ?? 30) / 100, 0, 1));

const phaser: PadDrawing = (g, w, h, v, p) =>
  comb(g, w, h, v.baseFrequency !== undefined ? 1 + 5 * along(p, 'baseFrequency', v.baseFrequency) : 1 + 6 / (v.frequency ?? 4), 0.15 + 0.85 * along(p, 'Q', v.Q));

/** Left and right over four beats: one goes up as the other goes down. */
const autoPan: PadDrawing = (g, w, h, v) => {
  const turns = 4 / (v.frequency ?? 1);
  const depth = clamp(v.depth ?? 0.5, 0, 1);
  wave(g, w, h, (u) => 0.45 + 0.45 * depth * Math.sin(TAU * turns * u));
  faded(g, 0.5, () => wave(g, w, h, (u) => -0.45 - 0.45 * depth * Math.sin(TAU * turns * u)));
};

/** Four beats cut in slices: every other one is turned down by the depth. */
const slicer: PadDrawing = (g, w, h, v) => {
  const wide = (w * (v.rate ?? 1)) / 4 / 2;
  const low = Math.max(1, h * (1 - clamp(v.depth ?? 0.5, 0, 1)));
  for (let x = 0, i = 0; x < w - 0.5; x += wide, i++) {
    const tall = i % 2 ? low : h;
    g.fillRect(x, h - tall, Math.min(wide, w - x) - Math.min(1, wide / 4), tall);
  }
};

/** One voice and two more beside it: further apart with depth, drifting faster with speed. */
const chorus: PadDrawing = (g, w, h, v) => {
  const depth = clamp(v.depth ?? 0.5, 0, 1);
  wave(g, w, h, (u) => 0.8 * Math.sin(TAU * 3 * u));
  for (const side of [-1, 1]) faded(g, 0.5, () => wave(g, w, h, (u) => 0.8 * Math.sin(TAU * 3 * u + side * depth * (1 + Math.sin(TAU * Math.sqrt(v.frequency ?? 1) * u)))));
};

const rotary: PadDrawing = (g, w, h, v, p) =>
  autoPan(g, w, h, { frequency: 4 / (1 + 7 * clamp(v.speed ?? 0, 0, 1)), depth: v.hornDepth ?? 0.5 }, p);

/** Two sine waves pushed into the ceiling by the drive; the tone is how sharp the corners stay. */
const overdrive: PadDrawing = (g, w, h, v) => {
  const drive = 1 + 14 * clamp((v.drive ?? 50) / 100, 0, 1);
  const tone = clamp((v.tone ?? 50) / 100, 0, 1);
  wave(g, w, h, (u) => (0.5 + 0.4 * tone) * Math.tanh(drive * Math.sin(TAU * 2 * u)) / Math.tanh(drive) + 0.1 * tone * Math.sin(TAU * 6 * u));
};

/** A note and where it lands: left of it lower, right of it higher, as tall as the mix. */
const pitchShifter: PadDrawing = (g, w, h, v, p) => {
  floorLine(g, w, h);
  const wet = clamp((v.wet ?? 100) / 100, 0, 1);
  faded(g, 0.4, () => spike(g, w, h, w / 2, 1 - 0.7 * wet));
  spike(g, w, h, w / 2 + (0.45 * w * (v.pitch ?? 0)) / top(p, 'pitch', 12), Math.max(0.05, wet));
};

/** Loudness in against loudness out: straight up to the threshold, flatter above it by the ratio. The bar is the release. */
const compressor: PadDrawing = (g, w, h, v, p) => {
  const knee = clamp(1 + Number(p.parameters.threshold ?? -24) / 60, 0, 1);
  const ratio = Math.max(1, v.ratio ?? 4);
  g.beginPath();
  g.moveTo(0, h);
  g.lineTo(knee * w, h - knee * h);
  g.lineTo(w, h - (knee + (1 - knee) / ratio) * h);
  g.stroke();
  faded(g, 0.5, () => g.fillRect(0, 0, Math.max(1, (w * (v.release ?? 0.25)) / top(p, 'release', 1)), 2));
};

/** Echoes on the beat: the box is four of the longest time. A low cut is a line as high as it cuts. */
const beatDelay: PadDrawing = (g, w, h, v, p) => {
  repeats(g, w, h, v.rate ?? 0.5, clamp(v.intensity ?? Number(p.parameters.intensity ?? 0.5), 0, 0.95), 4 * top(p, 'rate', 1));
  if (v['then.frequency'] !== undefined) faded(g, 0.5, () => g.fillRect(0, h - 1 - (h - 2) * along(p, 'then.frequency', v['then.frequency']), w, 1));
};

/** Each piece played backwards swells up to its end. */
const reverseDelay: PadDrawing = (g, w, h, v, p) => {
  const step = Math.max(3, ((v.time ?? 1) / (2 * top(p, 'time', 4))) * w);
  let level = 0.9;
  for (let x = 0; x < w - 1 && level * h >= 1; x += step, level *= clamp(v.feedback ?? 0.3, 0.05, 0.95)) {
    const end = Math.min(w, x + step);
    g.beginPath();
    g.moveTo(x, h);
    g.lineTo(end, h - (level * h * (end - x)) / step);
    g.lineTo(end, h);
    g.closePath();
    g.fill();
  }
};

/** One hit and the room's tail. Hall and plate: decay along the box, mix its height. */
const hall: PadDrawing = (g, w, h, v, p) => {
  g.fillRect(0, 0, 2, h);
  tailOf(g, w, h, (v.decay ?? 50) / top(p, 'decay', 100), clamp(v.level ?? 0.5, 0, 1));
};
/** The tail, and above it the octave that the shimmer adds, starting later. */
const shimmer: PadDrawing = (g, w, h, v, p) => {
  g.fillRect(0, 0, 2, h);
  tailOf(g, w, h, (v.decay ?? 50) / top(p, 'decay', 100), 0.5);
  faded(g, 0.6, () => tailOf(g, w, h / 4, (v.decay ?? 50) / top(p, 'decay', 100), clamp((v.shimmer ?? 0) / 100, 0.02, 1), w / 8));
};

/** The last eight slices before the touch, the newest at the right: the picked one stands tall, as wide as its length. */
const slices: PadDrawing = (g, w, h, v, p) => {
  const cell = w / 8;
  const wide = Math.max(2, (cell - 2) * ((v.beats ?? 1) / top(p, 'beats', 1)));
  for (let n = 1; n <= 8; n++) {
    const right = w - (n - 1) * cell - 1;
    if (n === Math.round(v.slice ?? 1)) g.fillRect(right - wide, 1, wide, h - 1);
    else faded(g, 0.35, () => g.fillRect(right - wide, h * 0.6, wide, h * 0.4));
  }
};

/** Break loop: a tone that slows toward a stop in every pass and starts again, as the worklet's head does. */
const breakLoop: PadDrawing = (g, w, h, v, p) => {
  const passes = (2 * top(p, 'beats', 1)) / (v.beats ?? 1);
  const brake = clamp(v.brake ?? 0, 0, 1);
  wave(g, w, h, (u) => {
    const t = (u * passes) % 1;
    return Math.min(1, (1 - brake * t) * 20, t * 12, (1 - t) * 12) * Math.sin(TAU * Math.max(3, 24 / passes) * (t - (brake * t * t) / 2));
  });
};

/** Rewind: passes backward through the bar, shorter and taller as the speed spins up to its top. */
const rewind: PadDrawing = (g, w, h, v, p) => {
  const topSpeed = Math.max(1, v.speed ?? 1);
  const spin = Math.max(0.03, (v.glide ?? 0) / top(p, 'glide', 1));
  for (let x = 0; x < w - 1;) {
    const speed = Math.min(topSpeed, 1 + ((topSpeed - 1) * (x / w)) / spin);
    const block = Math.max(2.5, (w * 0.3) / speed);
    const end = Math.min(w, x + block - 1);
    const rise = (h - 1) * (speed / top(p, 'speed', 1));
    g.beginPath();
    g.moveTo(x, h);
    g.lineTo(x, h - rise);
    g.lineTo(end, h - rise * (1 - (end - x) / block));
    g.lineTo(end, h);
    g.closePath();
    g.fill();
    x += block;
  }
};

/** Grain shifter: at every new grain a bar as wide as the grain, then its repeats, fainter, until the next. */
const grain: PadDrawing = (g, w, h, v, p) => {
  const across = 2 * top(p, 'beats', 1);
  const every = Math.max(4, ((v.beats ?? 1) / across) * w);
  const wide = Math.max(1, Math.min(every / 2, ((v.grain ?? 0.125) / across) * w));
  for (let from = 0; from < w - 1; from += every) {
    for (let x = from; x + wide <= Math.min(w, from + every) + 0.01; x += wide + 1) {
      if (x === from) g.fillRect(x, 1, wide, h - 1);
      else faded(g, 0.45, () => g.fillRect(x, h * 0.3, wide, h * 0.7));
    }
  }
};

/** The pad's own sweep over four beats, in its shape, as high in the box as the cutoff's middle lies. */
const lfoSweep: PadDrawing = (g, w, h, v, p) => {
  const shape = p.lfo?.shape ?? 'saw';
  const lengths = 4 / (v['lfo.rate'] ?? 1) / (shape === 'random' ? PAD_LFO_STEPS.random : 1);
  const middle = 0.8 * (along(p, 'frequency', v.frequency) - 0.5);
  wave(g, w, h, (u) => middle + 0.55 * padLfoAt(shape, lengths * u));
};

/** How far along one of its axes a program stands, 0..1. */
const reach = (p: PadProgram, param: string, v: Values): number => {
  const axis = p.x.param === param ? p.x : p.y;
  return axis.beats ? (axis.beats.indexOf(v[param]) + 0.5) / axis.beats.length : along(p, param, v[param]);
};

/**
 * A program on the sample banks: the recorded piece as sixteen bars. Bright up to where X stands
 * (the end point, the roll, the bank), their height what Y gives.
 */
const bank: PadDrawing = (g, w, h, v, p) => {
  const fx = reach(p, p.x.param, v);
  const fy = reach(p, p.y.param, v);
  const bar = w / 16;
  for (let i = 0; i < 16; i++) {
    const tall = Math.max(2, (0.3 + 0.7 * scatter(i + 3)) * (h - 1) * (0.3 + 0.7 * fy));
    faded(g, (i + 0.5) / 16 <= fx ? 1 : 0.3, () => g.fillRect(i * bar, h - tall, Math.max(1, bar - 1.5), tall));
  }
  g.fillRect(clamp(fx * w, 0, w - 1.5), 0, 1.5, h);
};

/** A pad synth: its wave, more turns to the right (the pitch, the colour), taller and sharper with Y. */
const synth: PadDrawing = (g, w, h, v, p) => {
  const fx = reach(p, p.x.param, v);
  const fy = reach(p, p.y.param, v);
  const turns = 1.5 + 6 * fx;
  const kind = String(p.parameters.kind);
  const size = 0.3 + 0.65 * fy;
  wave(g, w, h, (u) => {
    const t = u * turns - Math.floor(u * turns);
    if (kind === 'pump') return (2 * scatter(Math.floor(u * w)) - 1) * size * (t ** 2);
    if (kind === 'square' || kind === 'squareLfo' || kind === 'lofi') return (t < 0.5 - 0.3 * fy ? 1 : -1) * size;
    if (kind === 'saw' || kind === 'sineLfo') return (1 - 2 * t) * size;
    if (kind === 'resonator') return Math.sin(TAU * 4 * t) * (1 - t) ** (3 - 2.5 * fy) * 0.9;
    return Math.sin(TAU * t + (kind === 'metal' ? 3 * fy * Math.sin(TAU * 1.41 * u * turns) : 0)) * (kind === 'metal' ? 0.8 : size);
  });
};

/** Programs that share a looper mode with others but move in their own way. */
const BY_PROGRAM: Record<string, PadDrawing> = { slicePicker: slices, breakLoop, rewind };

/** Keyed by effect kind: the looper mode, or the id in the effect registry. */
export const PAD_DRAWINGS: Record<string, PadDrawing> = {
  loop, tape, grain,
  Filter: filter, BitCrusher: bitCrusher, RingMod: ringModulator, FrequencyShifter: frequencyShifter, TapeDegradation: tapeDirt,
  RETapeEcho: tapeEcho, SpaceEcho: dubEcho, SpringReverb: springReverb,
  GranularFreeze: grainCloud, Vocoder: vocoder, Clouds: clouds, Warps: warps,
  EQ3: isolator, AutoFilter: sweep, Flanger: flanger, Phaser: phaser, AutoPanner: autoPan, Pulsator: slicer,
  Chorus: chorus, Leslie: rotary, Overdrive: overdrive, PitchShift: pitchShifter, Compressor: compressor,
  ReverseDelay: reverseDelay,
  DragonflyHall: hall, DragonflyPlate: hall, ShimmerReverb: shimmer,
};

/** A program whose hand moves its second effect: the first one's drawing faded, the second one's own drawing over it from the `then.` values. */
const withThen: PadDrawing = (g, w, h, v, p) => {
  faded(g, 0.5, () => PAD_DRAWINGS[p.looper ?? p.effectType ?? '']?.(g, w, h, v, p));
  const strip = (axis: PadProgram['x']): PadProgram['x'] => ({ ...axis, param: axis.param.replace(/^then\./, '') });
  const values = Object.fromEntries(Object.entries(v).filter(([key]) => key.startsWith('then.')).map(([key, value]) => [key.slice(5), value]));
  PAD_DRAWINGS[p.then?.effectType ?? '']?.(g, w, h, values, { ...p, parameters: p.then?.parameters ?? {}, x: strip(p.x), y: strip(p.y) });
};
const movesThen = (program: PadProgram): boolean => !!program.then && [program.x, program.y].some((axis) => axis.param.startsWith('then.'));

export const padDrawing = (program: PadProgram): PadDrawing | undefined =>
  program.lfo ? lfoSweep
    : program.worklet === 'xy-bank-player' ? bank
    : program.worklet === 'xy-pad-synth' ? synth
    : BY_PROGRAM[program.id] ? BY_PROGRAM[program.id]
    : program.effectType === 'Filter' && program.then ? filterThen
    : movesThen(program) ? withThen
    : program.effectType === 'SpaceEcho' && program.x.beats ? beatDelay
    : PAD_DRAWINGS[program.looper ?? program.effectType ?? ''];

/** Draws what a program does at a pad position (x left to right, y bottom to top, 0..1) into the box 0,0 to w,h. */
export function drawPadProgram(g: Pen, program: PadProgram, axes: PadAxes, x: number, y: number, w: number, h: number): void {
  padDrawing(program)?.(g, w, h, padValues(program, axes, x, y), program);
}

export interface FieldSlot { slot: PadSlot; program: PadProgram; colour: string }

/** How the window is cut into places: fewer and taller when more slots share each place. */
export function fieldGrid(width: number, height: number, slotCount: number): { columns: number; rows: number } {
  return {
    columns: clamp(Math.round(width / 200), 3, 8),
    rows: clamp(Math.round(height / (Math.max(1, slotCount) * 44 + 40)), 2, 6),
  };
}

/**
 * The whole field: at every place one lane per switched-on slot, in slot order and in the slot's
 * colour, each showing that slot's program at the middle of the place.
 */
export function drawPadField(g: CanvasRenderingContext2D, width: number, height: number, slots: FieldSlot[]): void {
  g.clearRect(0, 0, width, height);
  if (slots.length === 0) return;
  const { columns, rows } = fieldGrid(width, height, slots.length);
  const cellW = width / columns;
  const cellH = height / rows;
  const padX = Math.min(20, cellW * 0.1);
  const padY = Math.min(20, cellH * 0.14);
  const gap = 6;
  const lane = (cellH - 2 * padY - (slots.length - 1) * gap) / slots.length;
  g.lineWidth = 1.25;
  g.globalAlpha = 0.6;
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      slots.forEach(({ slot, program, colour }, i) => {
        g.save();
        g.translate(column * cellW + padX, row * cellH + padY + i * (lane + gap));
        g.strokeStyle = colour;
        g.fillStyle = colour;
        drawPadProgram(g, program, slot.axes, (column + 0.5) / columns, 1 - (row + 0.5) / rows, cellW - 2 * padX, lane);
        g.restore();
      });
    }
  }
}
