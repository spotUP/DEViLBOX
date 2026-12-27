/**
 * Owner 2026-12-27 on lickaget.dbx: "i think channel 3 has issues?". libopenmpt reports each row 0.15 s ahead. The
 * notes of a replaced instrument waited for the row's audio time, but its pitch effects and the own arpeggio of a
 * ChipSynth acted at once: arpeggios bent the note before, and the plucks started early.
 *
 * Plays the cells of channel 3 through the real TrackerReplayer, SynthEffectProcessor and ToneEngine into an offline
 * render, and compares the pitch heard on each tick with ProTracker's 0xy (tick % 3: note, +x, +y). The offline clock
 * runs with the render, so a late live ticker is not covered.
 */
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import type { InstrumentConfig } from '@typedefs/instrument';
import { renderOnEngine, warmEngineModules, WARM_ENGINE_TIMEOUT_MS } from './offlineEngineRender';

const RATE = 44100;
const SPEED = 10;
const TICK = 0.02;
const LOOKAHEAD = 0.15;
const START = 0.6;
const CHANNEL = 2;
const G2 = 32;

type Cell = { note?: number; instrument?: number; effTyp?: number; eff?: number };

const base = { type: 'synth', effects: [], pan: 0 };
const plucks = {
  ...base, id: 5, name: 'Octave plucks', synthType: 'ChipSynth', volume: -23.5,
  metadata: { modPlayback: { usePeriodPlayback: true, periodMultiplier: 3546895, finetune: 0, defaultVolume: 32 } },
  chipSynth: {
    channel: 'pulse1', pulse: { duty: 25 }, bitDepth: 8, sampleRate: 22050,
    envelope: { attack: 1, decay: 70, sustain: 5, release: 10 }, vibrato: { speed: 0, depth: 0, delay: 0 },
    arpeggio: { enabled: true, speed: 14.7, speedUnit: 'hz', mode: 'loop', steps: [{ noteOffset: 24 }, { noteOffset: 12 }] },
  },
} as unknown as InstrumentConfig;
const lead = {
  ...base, id: 6, name: 'Saw lead', synthType: 'MonoSynth', volume: -5.7,
  metadata: { modPlayback: { usePeriodPlayback: true, periodMultiplier: 3546895, finetune: 0, defaultVolume: 64 } },
  oscillator: { type: 'sawtooth', detune: -13, octave: 2 },
  envelope: { attack: 1, decay: 60, sustain: 12, release: 20 },
  filter: { type: 'lowpass', Q: 1, rolloff: -12 },
  filterEnvelope: { attack: 1, decay: 10, sustain: 100, release: 20, baseFrequency: 800, octaves: 0 },
} as unknown as InstrumentConfig;

/** Play the rows from START on, each reported LOOKAHEAD early as the libopenmpt worklet does. */
async function playRows(config: InstrumentConfig, cells: Cell[]): Promise<{ audio: Float32Array; noteHz: number }> {
  let noteHz = 0;
  const [audio] = await renderOnEngine(config, async (engine, cfg, Tone) => {
    const { TrackerReplayer } = await import('../TrackerReplayer');
    const { SynthEffectProcessor } = await import('../replayer/SynthEffectProcessor');
    const { useTrackerStore } = await import('@/stores/useTrackerStore');
    const { flowRules } = await import('@/lib/tracker/flowRules');
    const rows = cells.map((c) => ({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0, ...c }));
    const empty = rows.map(() => ({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 }));
    useTrackerStore.setState({
      patterns: [{ id: 'p', name: 'p', length: rows.length, channels: [empty, empty, rows].map((r) => ({ rows: r })) }],
    } as never);
    const channels = [0, 1, 2].map(() => ({
      instrument: null as unknown, lastPlayedNoteName: null, previousSlideFlag: false, volume: 64, playerPool: [],
      gainNode: { gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, value: 1 } },
    }));
    const replayer = Object.assign(new TrackerReplayer() as object, {
      flow: flowRules({ format: 'MOD' } as never), song: { songPositions: [0], instruments: [cfg] }, songPos: 0, pattPos: 0,
      bpm: 125, speed: SPEED, channels, instrumentMap: new Map([[cfg.id, cfg]]), _replacedInstruments: new Set([cfg.id]),
      scheduleChannelMeter() {},
    }) as unknown as { pattPos: number; fireHybridNotesForRow(time: number): void };
    // The same wiring as TrackerReplayer.play, which needs the libopenmpt worklet to get this far.
    const effects = new SynthEffectProcessor({
      getReplacedInstruments: () => new Set([cfg.id]),
      getPatternCell: (channel, row) => (channel === CHANNEL ? rows : empty)[row] ?? null,
      getChannelCount: () => channels.length,
      getEditorMode: () => 'classic',
      applySynthFrequency: (...args) => engine.applySynthFrequency(...args),
      getInstrumentDefaultVolume: () => cfg.metadata?.modPlayback?.defaultVolume ?? 64,
      noteVolumeIsVelocity: () => false,
      setChannelGain: (channel, gain, time) => engine.setChannelVolume(channel, gain <= 0 ? -Infinity : Tone.gainToDb(gain), time),
      setChannelPan() {},
      getChannelBaseFrequency: (channel) => engine.getChannelLastNoteFrequency(channel),
      getChannelInstrumentId: (channel) => (channels[channel].instrument as { id: number } | null)?.id ?? 0,
      retriggerNote() {},
      triggerDelayedNote() {},
    });
    for (let tick = 0; tick < rows.length * SPEED; tick++) {
      const row = Math.floor(tick / SPEED);
      const time = START + tick * TICK;
      Tone.getContext().setTimeout(() => {
        if (tick % SPEED === 0) {
          replayer.pattPos = row;
          replayer.fireHybridNotesForRow(time);
          noteHz ||= engine.getChannelLastNoteFrequency(CHANNEL);
        }
        effects.process(time + (tick % SPEED ? 1e-4 : 0), row, 0, SPEED, 125);
      }, time - LOOKAHEAD);
    }
  }, START + cells.length * SPEED * TICK + 0.1, RATE);
  return { audio, noteHz };
}

function onsetOf(audio: Float32Array): number {
  const peak = audio.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  expect(peak, 'the note is heard').toBeGreaterThan(1e-4);
  return audio.findIndex((v) => Math.abs(v) > peak * 0.02) / RATE;
}

/** Which of the candidate intervals (semitones above the note) sounds in the tick that starts at `at`. */
function intervalAt(audio: Float32Array, at: number, noteHz: number, candidates: number[]): number {
  const x = audio.subarray(Math.round((at + 0.002) * RATE), Math.round((at + TICK - 0.001) * RATE));
  const scores = candidates.map((semitones) => {
    const lag = Math.round(RATE / (noteHz * 2 ** (semitones / 12)));
    let xy = 0, xx = 0, yy = 0;
    for (let i = 0; i + lag < x.length; i++) { xy += x[i] * x[i + lag]; xx += x[i] ** 2; yy += x[i + lag] ** 2; }
    return xy / (Math.sqrt(xx * yy) || 1);
  });
  // A wave repeats after two of its periods as well: of the good matches the highest pitch is the one that sounds.
  const best = Math.max(...scores);
  return Math.max(...candidates.filter((_, i) => scores[i] > best - 0.05));
}

describe('channel 3 of lickaget with synths in place of its samples', () => {
  beforeAll(warmEngineModules, WARM_ENGINE_TIMEOUT_MS);

  it.each([['row 22: G-2 037', 0x37, [0, 3, 7]], ['row 26: G-2 059', 0x59, [0, 5, 9]]] as const)(
    'arpeggiates the lead from its own first tick (%s)', async (_name, eff, steps) => {
      const { audio, noteHz } = await playRows(lead, [{ note: G2, instrument: 6, eff }, { effTyp: 0xC }]);
      const onset = onsetOf(audio);
      // The lead sounds two octaves up (oscillator octave 2). Measured at the plain note, four periods of G and three of C fit the same lag.
      const heard = Array.from({ length: SPEED }, (_, t) => intervalAt(audio, onset + t * TICK, noteHz * 4, [...steps]));
      expect(heard).toEqual(Array.from({ length: SPEED }, (_, t) => steps[t % 3]));
    }, 120_000);

  it('starts the plucks on the row and bends their own octave steps (row 2: G-2 037)', async () => {
    const { audio, noteHz } = await playRows(plucks, [{ note: G2, instrument: 5, eff: 0x37 }, { effTyp: 0xC }]);
    const onset = onsetOf(audio);
    const all = [12, 24].flatMap((own) => [0, 3, 7].map((bend) => own + bend)).concat(0, 3, 7);
    // The own arpeggio steps every 68 ms: +24, +12, +24. Ticks 3, 6 and 7 hold a step edge and its release.
    const ticks = [0, 1, 2, 4, 5, 8, 9];
    const heard = ticks.map((t) => intervalAt(audio, onset + t * TICK, noteHz, all));
    expect({ early: onset < START - 0.003, late: onset > START + 0.02, heard })
      .toEqual({ early: false, late: false, heard: [24, 27, 31, 15, 19, 31, 24] });
  }, 120_000);

  it('hands the tick time of a pitch effect to the engine', () => {
    const source = readFileSync('src/engine/TrackerReplayer.ts', 'utf8');
    expect(source).toContain('applySynthFrequency(instrumentId, frequency, channelIndex, rampTime, time)');
  });
});
