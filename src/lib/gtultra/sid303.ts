/**
 * SID 303: a TB-303 voice on one SID voice, as GoatTracker instruments + table programs.
 *
 * This is a patch compiler, not a player. The vendored GoatTracker playroutine (WASM)
 * plays the result, so it also lives in saved .sng files and exported .sid files.
 * Parameter laws follow DB303 (docs/SYNTH_TB303.md); the cutoff register curves were
 * measured per chip model through reSID (thoughts/shared/plans/2026-12-14-sid-303-and-dub-siren.md).
 *
 * Four instruments in consecutive slots (the SID has no velocity and one filter per chip):
 *   +0 normal, +1 accent, +2 normal held, +3 accent held.
 * "Held" has no gate-off: use it for the note before a slide. The slid-to note carries
 * tone portamento (command 3) with the speed pointer; GoatTracker then keeps the gate and
 * does not restart the filter program, like the 303.
 */
import { createGoatTrackerAdapter, writeGTInstrumentName } from './gtDesignerAdapter';
import { useGTUltraStore, isGTInstrumentEmpty } from '@/stores/useGTUltraStore';

/** All values 0..1, same normalisation as the DB303 knobs. */
export interface Sid303Config {
  waveform: 'saw' | 'square';
  cutoff: number;
  resonance: number;
  envMod: number;
  decay: number;
  accent: number;
  slideTime: number;
  gateLength: number;
}

export const DEFAULT_SID303: Sid303Config = {
  waveform: 'saw', cutoff: 0.5, resonance: 0.7, envMod: 0.5, decay: 0.3, accent: 0.7, slideTime: 0.16, gateLength: 0.2,
};

export type SidChipModel = 0 | 1; // 0 = 6581, 1 = 8580

/** Measured: [cutoff register high byte, resonance peak Hz] through reSID, resonance 15. */
const CUTOFF_CURVE: Record<SidChipModel, Array<[reg: number, hz: number]>> = {
  0: [[56, 328], [64, 412], [72, 517], [80, 648], [88, 1020], [96, 1433], [104, 2013], [112, 2829], [120, 3974], [136, 5583], [152, 7844], [176, 11020]],
  1: [[8, 368], [16, 648], [24, 1020], [32, 1433], [40, 2013], [64, 2829], [80, 3548], [96, 4451], [120, 5583], [144, 7003], [176, 8785], [240, 11020]],
};

/** Filter cutoff in Hz to the 8-bit cutoff register value GoatTracker writes ($D416). */
export function hzToCutoffRegister(hz: number, model: SidChipModel): number {
  const c = CUTOFF_CURVE[model];
  if (hz <= c[0][1]) return c[0][0];
  for (let i = 1; i < c.length; i++) {
    if (hz <= c[i][1]) {
      const t = Math.log(hz / c[i - 1][1]) / Math.log(c[i][1] / c[i - 1][1]);
      return Math.round(c[i - 1][0] + t * (c[i][0] - c[i - 1][0]));
    }
  }
  return c[c.length - 1][0];
}

export interface Sid303Rows { left: number[]; right: number[] }
export interface Sid303Voice { ad: number; sr: number; firstwave: number; wave: Sid303Rows; filter: Sid303Rows }
export interface Sid303Patch {
  /** normal, accent, normal held, accent held */
  voices: [Sid303Voice, Sid303Voice, Sid303Voice, Sid303Voice];
  pulse: Sid303Rows | null;
  /** 16-bit speed table value for tone portamento (frequency register units per frame) */
  slideSpeed: number;
}

const PAL_CLOCK = 985248;
const noteHz = (gtNote: number) => 16.3516 * Math.pow(2, gtNote / 12); // GoatTracker note 0 = C-0
const ACCENT_DECAY_MS = 100; // the 303 snaps the filter envelope to its shortest decay on accent
const MAX_FILTER_ROWS = 40;
/**
 * Per chip model: shift of the base cutoff (octaves) and filter envelope depth (octaves at Envelope
 * Modulation 1). Fitted to DB303 renders; numbers in thoughts/shared/plans/2026-12-14-sid-303-and-dub-siren.md.
 */
export const SID303_CALIBRATION: Record<SidChipModel, { baseOctaves: number; envOctaves: number }> = {
  0: { baseOctaves: -1.5, envOctaves: 6 },
  1: { baseOctaves: -1.5, envOctaves: 6 },
};

/**
 * DB303 resonance (0..1) to the SID resonance nibble. Measured resonance-peak prominence (C-2 saw,
 * cutoff 866 Hz, max harmonic gain over resonance 0, minus the fundamental's): DB303 reaches 65/85/95
 * percent of its top at 0.25/0.5/0.7; the 8580 reaches the same fractions at 8/12/14 (4.9/6.6/7.3 of
 * 7.6 dB), the 6581 tops out near 8 dB from 11 up. Linear round(r * 15) put 0.7 at 11 (6.2 dB on 8580).
 */
const RES_CURVE: Array<[db303: number, sid: number]> = [[0, 0], [0.25, 8], [0.5, 12], [0.7, 14], [0.9, 15]];
export function resonanceRegister(r: number): number {
  for (let i = 1; i < RES_CURVE.length; i++) {
    const [x0, y0] = RES_CURVE[i - 1], [x1, y1] = RES_CURVE[i];
    if (r <= x1) return Math.round(y0 + (Math.max(r, x0) - x0) / (x1 - x0) * (y1 - y0));
  }
  return 15;
}

/** 303 filter envelope as a GoatTracker filter program: set, then run-length coded per-frame steps. */
function filterProgram(baseHz: number, peakOctaves: number, decayMs: number, resonance: number, voiceMask: number, model: SidChipModel, fps: number): Sid303Rows {
  const tau = (decayMs / 1000) * fps / Math.LN10; // decay time = fall to 10 percent
  const reg = (frame: number) => hzToCutoffRegister(baseHz * Math.pow(2, peakOctaves * Math.exp(-frame / tau)), model);
  const base = hzToCutoffRegister(baseHz, model);
  const left = [0x90, 0x00]; // low pass + resonance/routing, then the peak in the same frame
  const right = [(resonanceRegister(resonance) << 4) | (voiceMask & 7), reg(0)];
  let prev = reg(0), runSpeed = 0, runLen = 0;
  const flush = () => { if (runLen) { left.push(runLen); right.push(runSpeed & 0xff); runLen = 0; } };
  for (let f = 1; prev > base && left.length < MAX_FILTER_ROWS; f++) {
    const next = Math.max(base, Math.min(prev, reg(f)));
    const speed = next - prev;
    if (speed !== runSpeed || runLen === 0x7f) flush();
    runSpeed = speed; runLen++; prev = next;
  }
  flush();
  left.push(0x00, 0xff); right.push(base, 0x00); // land exactly on the base, stop
  return { left, right };
}

export function compileSid303(cfg: Sid303Config, model: SidChipModel, voiceMask = 1, fps = 50): Sid303Patch {
  const square = cfg.waveform === 'square';
  // GoatTracker runs the filter program (top of the frame) and the wave table from the frame after
  // note init, like its C64 player. So the note-on frame keeps the gate off and the wave table's
  // first row opens it: the attack and the filter envelope peak land on the same frame.
  const wave = square ? 0x41 : 0x21;
  const firstwave = wave & 0xfe;
  const cal = SID303_CALIBRATION[model];
  const baseHz = 314 * Math.pow(2394 / 314, cfg.cutoff) * Math.pow(2, cal.baseOctaves);
  const decayMs = 100 * Math.pow(10, cfg.decay); // fitted: DB303 brightness falls about twice as fast as its nominal 200-2000 ms
  const res = cfg.resonance;
  const normalFilter = filterProgram(baseHz, cfg.envMod * cal.envOctaves, decayMs, res, voiceMask, model, fps);
  const accentFilter = filterProgram(baseHz, cfg.envMod * cal.envOctaves + cfg.accent, ACCENT_DECAY_MS, res, voiceMask, model, fps);
  const gateFrames = Math.max(1, Math.min(15, Math.round(1 + cfg.gateLength * 14)));
  const gated: Sid303Rows = { left: [wave, gateFrames, firstwave, 0xff], right: [0x80, 0x80, 0x80, 0x00] };
  const heldRows: Sid303Rows = { left: [wave, 0xff], right: [0x80, 0x00] };
  // The SID has no velocity: the envelope always attacks to 15, the sustain level is the VCA level.
  // Normal note: drop to the sustain at once. Accent: same sustain, slow decay = louder first ~200 ms.
  const sr = ((15 - Math.round(cfg.accent * 7)) << 4) | 1;
  const voice = (accent: boolean, held: boolean): Sid303Voice => ({
    ad: accent ? 0x09 : 0x00, sr, firstwave,
    wave: held ? heldRows : gated,
    filter: accent ? accentFilter : normalFilter,
  });
  // shortcut: one constant-rate speed, sized so an octave from C-2 takes the slide time;
  // the 303 is constant-time. Upgrade to one speed entry per interval if slides sound uneven.
  const slideFrames = Math.max(1, Math.round(((2 + 160 * cfg.slideTime) / 1000) * fps));
  const octave = (noteHz(36) - noteHz(24)) * 16777216 / PAL_CLOCK;
  return {
    voices: [voice(false, false), voice(true, false), voice(false, true), voice(true, true)],
    pulse: square ? { left: [0x88, 0xff], right: [0x00, 0x00] } : null,
    slideSpeed: Math.min(0x7fff, Math.round(octave / slideFrames)),
  };
}

/** Pattern cell for one 303 step: which of the four instruments, and the slide command. */
export function sid303Step(firstSlot: number, speedPtr: number, step: { accent?: boolean; slide?: boolean; nextSlides?: boolean }): { instrument: number; command: number; data: number } {
  return {
    instrument: firstSlot + (step.accent ? 1 : 0) + (step.nextSlides ? 2 : 0),
    command: step.slide ? 3 : 0,
    data: step.slide ? speedPtr : 0,
  };
}

const KNOB_KEYS = ['cutoff', 'resonance', 'envMod', 'decay', 'accent', 'slideTime', 'gateLength'] as const;
const hex2 = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).toUpperCase().padStart(2, '0');
/**
 * The knob values ride in the four instrument names, the only free-text field a .sng keeps,
 * so a saved song reopens with its knobs: "303 ccrreedd" (cutoff, resonance, envelope
 * modulation, decay), "303A aassggw" (accent, slide, gate, waveform*4 + filter channel).
 */
function sid303Names(cfg: Sid303Config, voice: number): [string, string, string, string] {
  const k = KNOB_KEYS.map(key => hex2(cfg[key]));
  const wv = ((cfg.waveform === 'square' ? 4 : 0) | (voice & 3)).toString(16).toUpperCase();
  return [`303 ${k.slice(0, 4).join('')}`, `303A ${k.slice(4).join('')}${wv}`, '303 Slide', '303A Slide'];
}

/** Knob values of the SID 303 whose first instrument is `firstSlot`, read back from the instrument names; undefined if it is not one. */
export function getSid303(firstSlot: number): { cfg: Sid303Config; voice: number } | undefined {
  const data = useGTUltraStore.getState().instrumentData;
  const a = /^303 ([0-9A-F]{8})$/.exec(data[firstSlot]?.name ?? '');
  const b = /^303A ([0-9A-F]{6})([0-7])$/.exec(data[firstSlot + 1]?.name ?? '');
  if (!a || !b) return undefined;
  const bytes = (a[1] + b[1]).match(/../g)!.map(h => parseInt(h, 16) / 255);
  const cfg = { ...DEFAULT_SID303 };
  KNOB_KEYS.forEach((key, i) => { cfg[key] = bytes[i]; });
  const wv = parseInt(b[2], 16);
  cfg.waveform = wv & 4 ? 'square' : 'saw';
  return { cfg, voice: Math.min(2, wv & 3) };
}

/** Instruments and speed-table rows that pattern cells play (commands 1-4 take a speed-table pointer). */
function patternRefs(): { instruments: Set<number>; speedRows: Set<number> } {
  const instruments = new Set<number>(), speedRows = new Set<number>();
  for (const { length, data } of useGTUltraStore.getState().patternData.values()) {
    for (let r = 0; r < length && r * 4 + 3 < data.length; r++) {
      instruments.add(data[r * 4 + 1]);
      const cmd = data[r * 4 + 2];
      if (cmd >= 1 && cmd <= 4 && data[r * 4 + 3]) speedRows.add(data[r * 4 + 3]);
    }
  }
  return { instruments, speedRows };
}

/** First slot of four consecutive empty, unplayed GoatTracker instruments (1..63), or 0 when the song has no such run. */
export function findFreeSid303Slot(): number {
  const data = useGTUltraStore.getState().instrumentData;
  const played = patternRefs().instruments;
  const free = (i: number) => !!data[i] && isGTInstrumentEmpty(data[i]) && !played.has(i);
  for (let s = 1; s + 3 <= 63; s++) if (free(s) && free(s + 1) && free(s + 2) && free(s + 3)) return s;
  return 0;
}

/** Create a SID 303 in the first free run of four instruments; never overwrites. Null when there is no free run. */
export function createSid303(cfg: Sid303Config, voice = 0): { slot: number; speedPtr: number } | null {
  const slot = findFreeSid303Slot();
  return slot ? { slot, speedPtr: installSid303(slot, cfg, voice) } : null;
}

/** Instrument gatetimer: hard restart 2 ticks before the next note (GoatTracker's standard).
 *  The fetch value must be 1..tempo-1: value 0 (the old 0x40) makes the playroutine fetch a row only
 *  every second row, so the 303 ran at half tempo against the drums and the row before a slide was cut short.
 *  The hard restart also keeps the SID ADSR delay bug off the next attack; slides (command 3) skip it. */
export const SID303_GATETIMER = 0x02;

/**
 * Write the patch into GoatTracker instrument slots firstSlot..firstSlot+3, which must be empty
 * or already this SID 303 (createSid303 finds them). Table rows go only where no other instrument
 * or loose data sits. Returns the speed pointer for slides (0 = tables full).
 */
export function installSid303(firstSlot: number, cfg: Sid303Config, voice = 0): number {
  const voiceMask = 1 << voice;
  const names = sid303Names(cfg, voice);
  const model = useGTUltraStore.getState().sidModel as SidChipModel;
  const patch = compileSid303(cfg, model, voiceMask);
  const program = (rows: Sid303Rows) => () => rows;
  let speedPtr = useGTUltraStore.getState().instrumentData[firstSlot]?.speedPtr ?? 0;
  patch.voices.forEach((v, i) => {
    const a = createGoatTrackerAdapter(firstSlot + i);
    a.writeInstrument({ ad: v.ad, sr: v.sr, firstwave: v.firstwave, gatetimer: SID303_GATETIMER, vibdelay: 0 });
    a.writeProgram('wave', v.wave.left.length, program(v.wave));
    a.writeProgram('filter', v.filter.left.length, program(v.filter));
    if (patch.pulse) a.writeProgram('pulse', patch.pulse.left.length, program(patch.pulse));
    if (i === 0) {
      if (!speedPtr) {
        const t = a.readTable('speed');
        const taken = patternRefs().speedRows;
        useGTUltraStore.getState().instrumentData.forEach(d => taken.add(d.speedPtr));
        speedPtr = Array.from(t.left).findIndex((l, r) => l === 0 && t.right[r] === 0 && !taken.has(r + 1)) + 1;
      }
      if (speedPtr) {
        a.writeTableByte('speed', 'left', speedPtr - 1, patch.slideSpeed >> 8);
        a.writeTableByte('speed', 'right', speedPtr - 1, patch.slideSpeed & 0xff);
      }
    }
    a.setTablePointer('speed', speedPtr);
    writeGTInstrumentName(firstSlot + i, names[i]);
  });
  return speedPtr;
}

export type Sid303KnobKey = typeof KNOB_KEYS[number];
export const SID303_KNOB_KEYS: readonly Sid303KnobKey[] = KNOB_KEYS;

/**
 * Set one SID 303 knob (0..1). The one write path for the panel knobs and MIDI (`sid303.<key>`
 * through parameterRouter): reinstalls the four instruments and saves the value in their names.
 * No-op when `firstSlot` is not a SID 303.
 */
export function setSid303Knob(firstSlot: number, key: Sid303KnobKey, value: number): void {
  const known = getSid303(firstSlot);
  if (known) installSid303(firstSlot, { ...known.cfg, [key]: Math.max(0, Math.min(1, value)) }, known.voice);
}

/**
 * Bring SID 303 sets saved by an older compiler up to the current patch (gatetimer 0x40 before
 * 625d61cbb8, gate-on firstwave before the filter-onset fix), from the knob values in their names.
 * Runs when a song loads. Returns the first slots it reinstalled.
 */
export function upgradeSid303Instruments(): number[] {
  const data = useGTUltraStore.getState().instrumentData;
  const done: number[] = [];
  for (let s = 1; s + 3 <= 63; s++) {
    const known = getSid303(s);
    if (!known) continue;
    const want = compileSid303(known.cfg, useGTUltraStore.getState().sidModel as SidChipModel).voices;
    if (want.some((v, i) => data[s + i]?.gatetimer !== SID303_GATETIMER || data[s + i]?.firstwave !== v.firstwave)) {
      installSid303(s, known.cfg, known.voice);
      done.push(s);
    }
    s += 3;
  }
  return done;
}
