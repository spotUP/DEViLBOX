/**
 * Owner 2026-12-28 on Duty Cycle: "the sam song is one octave up when i play the instrument on the keyboard". The
 * song sings A-2 to E-3 and the keyboard opened at octave 4, so Z sang above the whole hook; the same displayed note
 * is the same pitch on every route. This holds that: the note name of the song, the typing keyboard, the on-screen
 * piano and MIDI in, and the note the real TrackerReplayer and ToneEngine ask of each speech synth, with Sam and V2
 * Speech of the song measured as sound. The speech chips are not rendered here.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { NOTE_MAP } from '@/hooks/tracker/input/inputConstants';
import { decompressProject } from '@/lib/projectCompression';
import { keyNoteValue } from '@/lib/tracker/noteValue';
import { noteToMidi as gridNoteToMidi, xmNoteToString } from '@/lib/xmConversions';
import { midiToTrackerNote } from '@/midi/types';
import { noteToMidi } from '@/utils/audio-context';
import { noteNameToMidi } from '@engine/mame/MAMEPitchUtils';
import type { InstrumentConfig } from '@typedefs/instrument';
import { xmNoteToNoteName } from '../replayer/PeriodTables';
import { fundamentalHz, SR } from './keyboardPreviewHarness';
import { renderOnEngine, warmEngineModules, WARM_ENGINE_TIMEOUT_MS } from './offlineEngineRender';

const SPEECH = ['Sam', 'V2Speech', 'DECtalk', 'Narrator', 'PinkTrombone', 'FormantSynth', 'MAMETMS5220', 'MAMEVotrax', 'MAMEMEA8000', 'MAMESP0250', 'Plaits'];
const E3 = 41;
/** Sam as he sang the hook of Duty Cycle until 2026-12-28, when V2 Speech took the part over. */
const SAM = { id: 35, name: 'Sam sings: WHERE IS MY HEART', type: 'synth', synthType: 'Sam', volume: -3.1, pan: 0, effects: [],
  sam: { text: 'WHERE IS MY HEART.', pitch: 52, speed: 106, mouth: 128, throat: 128, singmode: true, phonetic: false } } as InstrumentConfig;
const bytes = readFileSync(join(process.cwd(), 'public/data/songs/devilbox/Duty Cycle.dbx'));
const { instruments } = JSON.parse(decompressProject(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer)) as { instruments: InstrumentConfig[] };
/** The name useNoteInput gives the engine for a key at a typing octave. */
const keyName = (key: string, octave: number): string => `${NOTE_MAP[key].note}${octave + NOTE_MAP[key].octaveOffset}`;
/** Play one cell through the real TrackerReplayer, as a row of a replaced instrument. */
async function playCell(cfg: InstrumentConfig, note: number, time: number): Promise<void> {
  const { TrackerReplayer } = await import('../TrackerReplayer');
  const { useTrackerStore } = await import('@/stores/useTrackerStore');
  const { flowRules } = await import('@/lib/tracker/flowRules');
  const rows = [{ note, instrument: cfg.id, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 }];
  useTrackerStore.setState({ patterns: [{ id: 'p', name: 'p', length: 1, channels: [{ rows }] }] } as never);
  const replayer = Object.assign(new TrackerReplayer() as object, {
    flow: flowRules({ format: 'XM' } as never), song: { songPositions: [0], instruments: [cfg] }, songPos: 0, pattPos: 0, bpm: 125, speed: 24,
    channels: [{ instrument: null, lastPlayedNoteName: null, previousSlideFlag: false, volume: 64, playerPool: [], gainNode: { gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, value: 1 } } }],
    instrumentMap: new Map([[cfg.id, cfg]]), _replacedInstruments: new Set([cfg.id]), scheduleChannelMeter() {},
  }) as unknown as { fireHybridNotesForRow(time: number): void };
  replayer.fireHybridNotesForRow(time);
}

beforeAll(warmEngineModules, WARM_ENGINE_TIMEOUT_MS);

describe('a speech synth sings the displayed note on every route', () => {
  it('names one note alike in the song, on the typing keyboard, on the piano and from MIDI', () => {
    for (let octave = 0; octave < 8; octave++) {
      for (const [semitone, key] of [...'zsxdcvgbhnjm'].entries()) {
        const typed = keyName(key, octave), value = keyNoteValue(NOTE_MAP[key].note, octave), midi = 12 * (octave + 1) + semitone;
        expect(value).toBe(midi - 11);
        expect([xmNoteToNoteName(value), midiToTrackerNote(midi).replace('-', '')], typed).toEqual([typed, typed]);
        expect([noteToMidi(typed), noteNameToMidi(typed), gridNoteToMidi(typed), gridNoteToMidi(xmNoteToString(value))], typed).toEqual([midi, midi, midi, midi]);
      }
    }
  });

  it('the engine hands every speech synth the same note from a key as from the song', async () => {
    const asked: Record<string, string[]> = {};
    await renderOnEngine(SAM, async (engine, cfg, Tone) => {
      for (const synthType of SPEECH) {
        const notes: string[] = asked[synthType] = [];
        const synth = { name: synthType, output: Tone.getContext().createGain(), triggerAttack: (n: string) => { notes.push(n); }, triggerRelease() {}, dispose() {} };
        const get = vi.spyOn(engine as unknown as { getInstrument(): unknown }, 'getInstrument').mockReturnValue(synth);
        const inst = { ...cfg, synthType } as InstrumentConfig;
        await playCell(inst, E3, 0.1);
        engine.triggerNoteAttack(inst.id, keyName('c', 3), 0.1, 1, inst);
        engine.triggerPolyNoteAttack(inst.id, 'E3', 1, inst);
        get.mockRestore();
      }
    }, 0.1, SR);
    expect(asked).toEqual(Object.fromEntries(SPEECH.map((t) => [t, ['E3', 'E3', 'E3']])));
  }, 120_000);

  it.each(['Sam', 'V2Speech'])('%s sings E-3 at 165 Hz from both, and the key an octave higher at 330 Hz', async (type) => {
    const inst = type === 'Sam' ? SAM : { ...instruments.find((i) => i.id === 35)!, effects: [] };
    expect(inst.synthType).toBe(type);
    const sung = async (note: string | number): Promise<number> => {
      const [left] = await renderOnEngine(inst, async (engine, cfg) => {
        if (typeof note === 'number') {
          // As Play does: the song's voice is one per channel, built and ready before the first row.
          await engine.preloadInstruments([cfg], new Map([[cfg.id, new Set([0])]]));
          await playCell(cfg, note, 0.05);
        }
        else engine.triggerNoteAttack(cfg.id, note, 0.05, 1, cfg);
      }, 1, SR, { enginesWaitForResume: type === 'V2Speech' });
      // The median of 50 ms windows: the words have consonants between the vowels.
      const read = Array.from({ length: 14 }, (_, i) => fundamentalHz(left.subarray((0.1 + i * 0.05) * SR, (0.15 + i * 0.05) * SR), 90, 600)).filter((hz) => hz > 0).sort((a, b) => a - b);
      return read[read.length >> 1];
    };
    const heard = { song: await sung(E3), key: await sung(keyName('c', 3)), keyAtOctave4: await sung(keyName('c', 4)) };
    console.log(type, heard);
    const cents = (hz: number, want: number): number => Math.abs(1200 * Math.log2(hz / want));
    expect(cents(heard.key, heard.song)).toBeLessThan(10);
    expect(cents(heard.song, 164.8)).toBeLessThan(60);
    expect(cents(heard.keyAtOctave4, 329.6)).toBeLessThan(60);
  }, 180_000);
});
