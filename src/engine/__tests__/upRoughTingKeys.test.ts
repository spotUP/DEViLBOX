/**
 * Up Rough Ting Keys (thoughts/spot/ting-keys-design-2026-12-26.md): the chosen pad played in pitch. A note of the
 * pattern holds the pad as its note and the key as effect K, and the replayer hands that key to the engine's note route.
 */
import { describe, it, expect, vi } from 'vitest';
import { TrackerReplayer } from '../TrackerReplayer';
import { useTrackerStore } from '@/stores/useTrackerStore';
import { useHistoryStore } from '@/stores/useHistoryStore';
import { resetStore } from '@/stores/__tests__/_harness';
import { TING_FX, commandStreamEffectToString, CS_FX_MAX } from '@/lib/import/formats/commandStreamEffectGlyphs';
import { midiToNoteValue } from '@/lib/tracker/noteValue';
import type { TrackerCell } from '@/types';
import {
  TING_KEY_PLACES, TING_SCALES, tingKeys, tingKeysRootName, tingNotePatch, tingPlayed, tingRowPitch, tingScaleNote, withTingKeys, withTingKeysPosition,
} from '../upRoughTing/upRoughTingKit';
import { UP_ROUGH_TING_FIRST_NOTE } from '../upRoughTing/upRoughTingParams';

const engine = vi.hoisted(() => ({ triggerNoteCut: vi.fn(), triggerNoteRelease: vi.fn(), triggerNote: vi.fn(), triggerNoteAttack: vi.fn() }));

vi.mock('tone', async (orig) => {
  const transport = { bpm: { value: 125 }, state: 'stopped', stop() {}, start() {}, cancel() {}, pause() {} };
  const node = () => ({ connect() {}, disconnect() {}, dispose() {}, gain: { value: 1, rampTo() {} } });
  return { ...(await orig<object>()), Gain: function () { return node(); }, Player: function () { return { ...node(), stop() {}, volume: { value: 0 } }; }, Panner: function () { return { ...node(), pan: { value: 0 } }; }, getContext: () => ({ rawContext: { state: 'running' }, resume: async () => undefined }), start: async () => undefined, context: { rawContext: { state: 'running' }, resume: async () => undefined }, now: () => 0, getTransport: () => transport, getDraw: () => ({ schedule() {} }) };
});
vi.mock('../StereoSeparationNode', () => ({
  StereoSeparationNode: function () { return { inputTone: {}, outputTone: { connect() {}, disconnect() {} }, setSeparation() {}, dispose() {} }; },
}));
vi.mock('@/utils/audio-context', async (orig) => ({ ...(await orig<object>()), getNativeAudioNode: () => null }));
vi.mock('../ToneEngine', () => {
  const proxy = new Proxy(engine as Record<string, unknown>, { get: (t, k) => (k in t ? t[k as string] : () => undefined) });
  return { getToneEngine: () => proxy };
});
vi.mock('../furnace-dispatch', () => ({ FurnaceDispatchSynth: class {} }));
vi.mock('@/stores/useNotificationStore', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));

/** The front key with this label: the front counts 7 8 9 4 5 6 1 2 3 Dot 0 Enter. */
const LABELS = ['7', '8', '9', '4', '5', '6', '1', '2', '3', 'Dot', '0', 'Enter'];
const place = (label: string): number => TING_KEY_PLACES[LABELS.indexOf(label)];
const PAD = 17;
const on = (change = {}) => withTingKeys({}, { on: true, pad: PAD, ...change });
const scale = (name: string): number => TING_SCALES.findIndex((s) => s.name === name);

describe('Up Rough Ting Keys: the scale over the twelve pads', () => {
  it('major, key C, pad 5: the chosen pad with the fifth step of the scale, root + 7', () => {
    const config = on(), note = tingScaleNote(tingKeys(config), place('5'));
    expect(note).toBe(67);
    expect(tingPlayed(config, note)).toEqual({ pad: PAD, pitch: 67 });
  });

  it('pad 1 is the root, 1 to 8 climb the scale, 9 is the second above, the bottom row the three steps below', () => {
    const keys = tingKeys(on());
    expect(['Dot', '0', 'Enter', '1', '2', '3', '4', '5', '6', '7', '8', '9'].map((l) => tingScaleNote(keys, place(l))))
      .toEqual([55, 57, 59, 60, 62, 64, 65, 67, 69, 71, 72, 74]);
  });

  it('follows scale, key and octave', () => {
    const note = (change: object, label: string) => tingScaleNote(tingKeys(on(change)), place(label));
    expect(note({ scale: scale('Minor') }, '3')).toBe(63);
    expect(note({ scale: scale('Lydian') }, '4')).toBe(66);
    expect(note({ scale: scale('Minor Pentatonic') }, '6')).toBe(72);
    expect(note({ scale: scale('Minor Pentatonic') }, 'Enter')).toBe(58);
    expect(note({ scale: scale('Twelve Tone') }, '9')).toBe(68);
    expect(note({ key: 2 }, '1')).toBe(62);
    expect(note({ octave: -1 }, '5')).toBe(55);
    expect(tingKeysRootName(tingKeys(on({ key: 2, octave: 1 })))).toBe('D5');
  });

  it('a keyboard plays the Keys pad in all twelve tones whatever the scale, and nothing of that with Keys off', () => {
    const config = on({ scale: scale('Minor Pentatonic') });
    expect([60, 61, 66].map((midi) => tingPlayed(config, midi))).toEqual([60, 61, 66].map((pitch) => ({ pad: PAD, pitch })));
    expect(tingPlayed(withTingKeys(config, { on: false }), 61)).toBeNull();
    expect(tingPlayed({}, 61)).toBeNull();
  });

  it('holds its values in range, and a MIDI position reaches each', () => {
    expect(tingKeys(on({ scale: 99, key: -3, octave: 40, pad: 200 }))).toEqual({ on: true, pad: 47, scale: TING_SCALES.length - 1, key: 0, octave: 4 });
    expect(tingKeys(withTingKeysPosition({}, 'on', 1)).on).toBe(true);
    expect(tingKeys(withTingKeysPosition({}, 'key', 1)).key).toBe(11);
    expect(tingKeys(withTingKeysPosition({}, 'octave', 0)).octave).toBe(-4);
    const same = on();
    expect(withTingKeys(same, { key: 0 })).toBe(same);
  });
});

describe('Up Rough Ting Keys: a note of the pattern holds pad and key', () => {
  const padNote = midiToNoteValue(UP_ROUGH_TING_FIRST_NOTE + PAD);

  it('record mode writes the pad as the note and the played key as effect K', () => {
    expect(tingNotePatch(on(), midiToNoteValue(67))).toEqual({ note: padNote, effTyp: TING_FX.key, eff: 67 });
    expect(commandStreamEffectToString(TING_FX.key, 67)).toBe('K43');
    expect(CS_FX_MAX).toBeGreaterThanOrEqual(TING_FX.key);
  });

  it('with Keys off the note is the pad that was played, and a K the cell held goes', () => {
    expect(tingNotePatch({}, padNote)).toEqual({ note: padNote });
    expect(tingNotePatch({}, padNote, TING_FX.key)).toEqual({ note: padNote, effTyp: 0, eff: 0 });
    expect(tingNotePatch({}, padNote, 0xA)).toEqual({ note: padNote });
  });

  it('reads K from any effect column, and none from a row without it', () => {
    const row = { note: padNote, instrument: 1, volume: 0, effTyp: 0xA, eff: 4, effTyp2: 0, eff2: 0 } as TrackerCell;
    expect(tingRowPitch(row)).toBeUndefined();
    expect(tingRowPitch({ ...row, effTyp3: TING_FX.key, eff3: 61 })).toBe(61);
  });

  it('the replayer hands the key of the row to the note route, and none for a note without K', () => {
    const play = (row: Partial<TrackerCell>): unknown[] => {
      engine.triggerNote.mockClear(); engine.triggerNoteAttack.mockClear();
      const replayer = new TrackerReplayer() as unknown as { processHybridRow(i: number, ch: unknown, row: TrackerCell, time: number): void; song: unknown };
      replayer.song = {};
      const ch = { instrument: { id: 1, synthType: 'UpRoughTing' }, lastPlayedNoteName: null, previousSlideFlag: false, volume: 64, gainNode: { gain: { setValueAtTime() {} } } };
      replayer.processHybridRow(0, ch, { note: padNote, instrument: 0, volume: 0, effTyp: 0, eff: 0, ...row } as TrackerCell, 1);
      const calls = [...engine.triggerNote.mock.calls, ...engine.triggerNoteAttack.mock.calls];
      expect(calls, 'the note reached the engine once').toHaveLength(1);
      // keyPitch is the last parameter of both note routes: 14th of triggerNote, 12th of triggerNoteAttack
      return [calls[0][1], calls[0][engine.triggerNote.mock.calls.length ? 13 : 11]];
    };
    const [name, pitch] = play({ effTyp: TING_FX.key, eff: 67 });
    expect(pitch).toBe(67);
    const [plainName, none] = play({});
    expect(none).toBeUndefined();
    expect(plainName, 'the note stays the pad').toBe(name);
  });

  it('undo takes the recorded cell back, redo brings pad and key again, and a save keeps both', () => {
    resetStore(useTrackerStore); resetStore(useHistoryStore);
    const store = () => useTrackerStore.getState(), cell = () => store().patterns[store().currentPatternIndex].channels[0].rows[3];
    store().setCell(0, 3, { ...tingNotePatch(on(), midiToNoteValue(67)), instrument: 1 });
    expect([cell().note, cell().effTyp, cell().eff]).toEqual([padNote, TING_FX.key, 67]);
    const saved = JSON.parse(JSON.stringify({ cell: cell(), config: on({ scale: 2, key: 5, octave: -1 }) }));
    expect(tingRowPitch(saved.cell)).toBe(67);
    expect(saved.cell.note).toBe(padNote);
    expect(tingKeys(saved.config)).toEqual({ on: true, pad: PAD, scale: 2, key: 5, octave: -1 });
    store().undoEdit();
    expect([cell().note, cell().effTyp]).toEqual([0, 0]);
    store().redoEdit();
    expect([cell().note, cell().effTyp, cell().eff]).toEqual([padNote, TING_FX.key, 67]);
  });
});
