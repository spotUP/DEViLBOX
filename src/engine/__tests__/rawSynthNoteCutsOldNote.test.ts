/**
 * Owner 2026-10-20: in a fresh song every synth note after the first sounded legato. A raw note on a synth channel is
 * a hard retrigger (FT2 semantics): the replayer asks the engine to CUT the old note. A 303 hammer and tone
 * portamento (3xx, 5xx) keep the old note: the replayer only releases it, as before. A 303 slide neither cuts nor
 * releases.
 *
 * Owner 2026-11-01: an ANSI music song on the PC speaker played only its first note. A Furnace chip restarts its voice
 * on a lone NOTE_ON, and the chips latch keyOn/keyOff until the next tick, so the cut sent just before the new note
 * won and silenced it. Furnace synths carry attackRestartsVoice and get neither a cut nor a release.
 *
 * Drives TrackerReplayer.processHybridRow (the row entry point for synth channels) with a stub ToneEngine that records
 * which of triggerNoteCut / triggerNoteRelease ran.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { TrackerReplayer } from '../TrackerReplayer';
import { flowRules } from '@/lib/tracker/flowRules';
import { useTrackerStore } from '@/stores/useTrackerStore';
import type { TrackerCell } from '@/types';
import '../registry/builtin/furnace';

const engine = vi.hoisted(() => ({
  triggerNoteCut: vi.fn(), triggerNoteRelease: vi.fn(), triggerNote: vi.fn(), triggerNoteAttack: vi.fn(),
}));

vi.mock('tone', async (orig) => {
  const transport = { bpm: { value: 125 }, state: 'stopped', stop() {}, start() {}, cancel() {}, pause() {} };
  const node = () => ({ connect() {}, disconnect() {}, dispose() {}, gain: { value: 1, rampTo() {} } });
  return { ...(await orig<object>()), Gain: function () { return node(); }, Player: function () { return { ...node(), stop() {}, volume: { value: 0 } }; }, Panner: function () { return { ...node(), pan: { value: 0 } }; }, getContext: () => ({ rawContext: { state: 'running' }, resume: async () => undefined }), start: async () => undefined, context: { rawContext: { state: 'running' }, resume: async () => undefined }, now: () => 0, getTransport: () => transport };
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

interface HybridRow { processHybridRow(chIndex: number, ch: unknown, row: TrackerCell, time: number): void; triggerNote(): void; stopChannel(): void; song: unknown }

function playSecondNote(row: Partial<TrackerCell>, previousSlideFlag = false, synthType = 'WobbleBass') {
  const replayer = new TrackerReplayer() as unknown as HybridRow;
  replayer.song = {};
  replayer.triggerNote = vi.fn();
  const ch = {
    instrument: { id: 1, synthType }, lastPlayedNoteName: 'D4', previousSlideFlag,
    volume: 64, gainNode: { gain: { setValueAtTime() {} } },
  };
  replayer.processHybridRow(0, ch, { note: 56, instrument: 0, volume: 0, effTyp: 0, eff: 0, ...row } as TrackerCell, 1);
  return replayer.triggerNote as ReturnType<typeof vi.fn>;
}

describe('a new synth note on a channel that is already playing', () => {
  beforeEach(() => { engine.triggerNoteCut.mockClear(); engine.triggerNoteRelease.mockClear(); });

  it('cuts the old note when the new note is a raw note', () => {
    const trigger = playSecondNote({});
    expect(trigger, 'the new note was triggered').toHaveBeenCalledTimes(1);
    expect(engine.triggerNoteCut).toHaveBeenCalledTimes(1);
    expect(engine.triggerNoteCut.mock.calls[0].slice(0, 3)).toEqual([1, 'D4', 1]);
    expect(engine.triggerNoteRelease).not.toHaveBeenCalled();
  });

  it.each([['3xx', 0x3], ['5xx', 0x5]])('only releases the old note under tone portamento (%s)', (_name, effTyp) => {
    playSecondNote({ effTyp, eff: 0x10 });
    expect(engine.triggerNoteRelease).toHaveBeenCalledTimes(1);
    expect(engine.triggerNoteCut).not.toHaveBeenCalled();
  });

  it('only releases the old note on a 303 hammer', () => {
    playSecondNote({ flag1: 4 });
    expect(engine.triggerNoteRelease).toHaveBeenCalledTimes(1);
    expect(engine.triggerNoteCut).not.toHaveBeenCalled();
  });

  it('neither cuts nor releases on a 303 slide', () => {
    playSecondNote({}, true);
    expect(engine.triggerNoteRelease).not.toHaveBeenCalled();
    expect(engine.triggerNoteCut).not.toHaveBeenCalled();
  });

  it('neither cuts nor releases on a Furnace chip, where the new note alone restarts the voice', () => {
    const trigger = playSecondNote({}, false, 'FurnacePCSPKR');
    expect(trigger, 'the new note was triggered').toHaveBeenCalledTimes(1);
    expect(engine.triggerNoteCut).not.toHaveBeenCalled();
    expect(engine.triggerNoteRelease).not.toHaveBeenCalled();
  });
});

/** Owner 2026-12-16: TD-3 tie (row command 5) holds the note of its row through the next row (TT-303 "note held"). */
describe('a 303 tie', () => {
  beforeEach(() => { engine.triggerNoteCut.mockClear(); engine.triggerNoteRelease.mockClear(); });

  function playRows(rows: Partial<TrackerCell>[]) {
    const replayer = new TrackerReplayer() as unknown as HybridRow;
    replayer.song = {};
    replayer.triggerNote = vi.fn();
    replayer.stopChannel = vi.fn();
    const ch = { instrument: { id: 1, synthType: 'TB303' }, lastPlayedNoteName: null, previousSlideFlag: false, volume: 64, gainNode: { gain: { setValueAtTime: vi.fn() } } };
    rows.forEach((row, i) => replayer.processHybridRow(0, ch, { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, ...row } as TrackerCell, i));
    return { trigger: replayer.triggerNote as ReturnType<typeof vi.fn>, stop: replayer.stopChannel as ReturnType<typeof vi.fn>, ch };
  }

  it.each([['flag1', 'flag1'], ['flag4', 'flag2']])('in %s holds the note through a noted row (column %s)', (tieCol, slideCol) => {
    const { trigger } = playRows([{ note: 49, [tieCol]: 5 }, { note: 56, [slideCol]: 0 }]);
    expect(trigger, 'only the tied note was triggered').toHaveBeenCalledTimes(1);
    expect(engine.triggerNoteCut).not.toHaveBeenCalled();
  });

  /** Owner 2026-12-22: Higher State sounded wrong. Every tied note was gated off at 80% of its FIRST row. */
  it.each([['a plain hold', {}, 0.8], ['a hold that slides on', { flag2: 2 }, 1.05]])('keeps the gate open until the last held row: %s', (_name, extra, gate) => {
    engine.triggerNote.mockClear(); engine.triggerNoteAttack.mockClear();
    const replayer = new TrackerReplayer() as unknown as HybridRow & { bpm: number; speed: number };
    replayer.song = {}; replayer.bpm = 125; replayer.speed = 6; // one row = 0.12 s
    (replayer as unknown as { scheduleChannelMeter(): void }).scheduleChannelMeter = () => {};
    const ch = { instrument: { id: 1, synthType: 'TB303' }, lastPlayedNoteName: null, previousSlideFlag: false, volume: 64, gainNode: { gain: { setValueAtTime: vi.fn() } } };
    [{ note: 49, flag3: 5, ...extra }, { flag3: 5 }, {}].forEach((row, i) =>
      replayer.processHybridRow(0, ch, { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, ...row } as TrackerCell, i * 0.12));
    expect(engine.triggerNote, 'no attack with a built-in gate end').not.toHaveBeenCalled();
    expect(engine.triggerNoteAttack).toHaveBeenCalledTimes(1);
    expect(engine.triggerNoteRelease).toHaveBeenCalledTimes(1);
    expect(engine.triggerNoteRelease.mock.calls[0][2]).toBeCloseTo(0.24 + 0.12 * gate, 6);
  });

  it.each([['a mute', { flag1: 3 }], ['an instrument change', { instrument: 2 }]])('releases the held note on a row with %s', (_name, lastRow) => {
    playRows([{ note: 49, flag3: 5 }, lastRow]);
    expect(engine.triggerNoteRelease).toHaveBeenCalledTimes(1);
    expect(engine.triggerNoteRelease.mock.calls[0][0], 'the instrument that sounds').toBe(1);
  });

  it.each(['stop', 'pause'] as const)('ends a held note on %s, and the next play starts without a hold', (how) => {
    const replayer = new TrackerReplayer() as unknown as { channels: unknown[]; stop(preserve: boolean): void; pause(preserve: boolean): void };
    const ch = { instrument: { id: 1, synthType: 'TB303' }, lastPlayedNoteName: 'C4', previousTieFlag: true, playerPool: [], gainNode: { gain: { setValueAtTime() {}, cancelScheduledValues() {}, value: 1 } } };
    replayer.channels = [ch];
    replayer[how](false);
    expect(engine.triggerNoteRelease.mock.calls.map((c) => c.slice(0, 2))).toEqual([[1, 'C4']]);
    expect(ch.previousTieFlag).toBe(false);
  });

  it('holds the note through a note-off row', () => {
    const { trigger, stop } = playRows([{ note: 49, flag3: 5 }, { note: 97 }]);
    expect(trigger).toHaveBeenCalledTimes(1);
    expect(stop).not.toHaveBeenCalled();
  });

  it('holds through empty rows carrying 5 (importer form), then the next note retriggers', () => {
    const { trigger, stop } = playRows([{ note: 49, flag3: 5 }, { flag3: 5 }, {}, { note: 97 }, { note: 51 }]);
    expect(trigger).toHaveBeenCalledTimes(2);
    expect(stop, 'only the note-off after the hold stops the channel').toHaveBeenCalledTimes(1);
  });

  it('applies the held note\'s slide at the end of the hold: the next note glides in', () => {
    const { trigger } = playRows([{ note: 49, flag2: 2, flag3: 5 }, { flag3: 5 }, {}, { note: 51 }]);
    expect(trigger).toHaveBeenCalledTimes(2);
    expect(trigger.mock.calls[1][5], 'slideActive on the note after the hold').toBe(true);
    expect(engine.triggerNoteCut).not.toHaveBeenCalled();
  });

  it.each([[{ note: 56, effTyp: 0xC, eff: 0x20 }], [{ note: 97, effTyp: 0xC, eff: 0x20 }], [{ note: 56, effTyp2: 0xC, eff2: 0x20 }]])(
    'still runs the volume command on a held row (%o)', (heldRow) => {
      const { trigger, stop, ch } = playRows([{ note: 49, flag1: 5 }, heldRow]);
      expect(trigger, 'the held row did not retrigger').toHaveBeenCalledTimes(1);
      expect(stop).not.toHaveBeenCalled();
      expect(ch.volume, 'C20 set the channel volume').toBe(0x20);
      expect(ch.gainNode.gain.setValueAtTime).toHaveBeenLastCalledWith(0x20 / 64, 1);
    });

  it('lasts one row: the row after the held row triggers again', () => {
    const { trigger } = playRows([{ note: 49, flag1: 5 }, { note: 49 }, { note: 51 }]);
    expect(trigger).toHaveBeenCalledTimes(2);
  });

  /**
   * Owner 2026-12-22: "when i step it i hear all notes but when i play it some gets lost". Both song loops skipped rows
   * without a note, so a hold over empty rows never ended and swallowed the next note.
   */
  describe.each(['processRowForSynths', 'fireHybridNotesForRow'] as const)('in a playing song (%s)', (loop) => {
    function playSong(rows: Partial<TrackerCell>[]) {
      engine.triggerNote.mockClear(); engine.triggerNoteAttack.mockClear();
      const cells = rows.map((row) => ({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, ...row }));
      useTrackerStore.setState({ patterns: [{ id: 'p', name: 'p', length: cells.length, channels: [{ id: 'c', name: 'c', rows: cells }] }] } as never);
      const r = new TrackerReplayer() as unknown as Record<string, unknown>;
      const tb303 = { id: 1, synthType: 'TB303' };
      const ch = { instrument: tb303, lastPlayedNoteName: null, previousSlideFlag: false, volume: 64, playerPool: [], gainNode: { gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, value: 1 } } };
      Object.assign(r, {
        flow: flowRules({ format: 'XM' }), song: { songPositions: [0] }, bpm: 125, speed: 6, channels: [ch],
        instrumentMap: new Map([[1, tb303], [2, { id: 2, synthType: 'TB303' }]]), _replacedInstruments: new Set([1, 2]), scheduleChannelMeter() {},
      });
      cells.forEach((_, i) => { r.pattPos = i; (r[loop] as (time: number) => void).call(r, i * 0.12); });
      const played = [...engine.triggerNote.mock.calls.map((c) => [c[3], c[1]]), ...engine.triggerNoteAttack.mock.calls.map((c) => [c[2], c[1]])];
      return played.sort((a, b) => a[0] - b[0]).map(([time, note]) => `${Math.round(time / 0.12)}:${note}`);
    }

    it('plays the note after a hold over empty rows', () => {
      expect(playSong([{ note: 32, instrument: 1, flag3: 5 }, { flag3: 5 }, {}, { note: 36, instrument: 1 }, { note: 32, instrument: 1 }]))
        .toHaveLength(3);
      expect(engine.triggerNoteRelease.mock.calls[0][2], 'the hold ends in its last row').toBeCloseTo(0.24 + 0.12 * 0.8, 6);
    });

    it('holds through a note-off row, then plays the next note', () => {
      expect(playSong([{ note: 32, instrument: 1, flag3: 5 }, { note: 97 }, { note: 36, instrument: 1 }])).toHaveLength(2);
      expect(engine.triggerNoteRelease.mock.calls[0][2]).toBeCloseTo(0.12 + 0.12 * 0.8, 6);
    });

    it('ends the hold on the instrument that sounds when the held row names another', () => {
      playSong([{ note: 32, instrument: 1, flag3: 5 }, { instrument: 2 }, { note: 36, instrument: 2 }]);
      expect(engine.triggerNoteRelease.mock.calls[0][0]).toBe(1);
    });
  });
});
