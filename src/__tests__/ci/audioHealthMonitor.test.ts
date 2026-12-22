/**
 * The app itself reports "notes sent but no sound" and an overloaded audio
 * thread (SILENCE-PREVENTION, 2026-12-21: both were visible only to someone who
 * ran an MCP read at the right moment).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OverloadWindow } from '@/lib/audio/audioOverload';
import { judgeUnansweredNotes, SILENCE_GRACE_SEC } from '@/lib/audio/playbackSilenceWatchdog';
import { _setSignalWatchedForTest, _setSoundingForTest } from '@engine/audio/signalPresence';
import { clearNoteTriggerLog, recordNoteTrigger } from '@engine/debug/noteTriggerLog';
import { AudioHealthMonitor } from '@engine/audio/audioHealthMonitor';
import { useAudioStore } from '@stores/useAudioStore';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useMixerStore } from '@stores/useMixerStore';
import { useNotificationStore } from '@stores/useNotificationStore';
import { useTrackerStore } from '@stores/useTrackerStore';
import { useTransportStore } from '@stores/useTransportStore';
import type { InstrumentConfig } from '@typedefs/instrument';

const SYNTH = 7;
const EMPTY_SAMPLER = 8;

const warnings = () => useNotificationStore.getState().notifications.filter((n) => n.type === 'warning');

/** A monitor on a stand-in context, driven second by second. */
function rig() {
  const ctx = { state: 'running', currentTime: 0, playbackStats: { underrunDuration: 0 } };
  let nowMs = performance.now();
  const monitor = new AudioHealthMonitor(ctx as unknown as AudioContext, nowMs);
  return {
    ctx,
    async run(seconds: number, each?: (second: number) => void) {
      for (let s = 0; s < seconds; s++) {
        nowMs += 1000;
        if (ctx.state === 'running') ctx.currentTime += 1;
        each?.(s);
        await monitor.tick(nowMs);
      }
    },
  };
}

/** Notes are logged on the real clock, just after the rig was made: seen by its first tick. */
function pressKey(instrument = SYNTH, channel?: number) {
  recordNoteTrigger('triggerPolyNoteAttack', instrument, 'C4', channel);
}

function playSong(note: number) {
  const pattern = structuredClone(useTrackerStore.getState().patterns[0]);
  pattern.channels.forEach((ch) => ch.rows.forEach((cell) => { cell.note = 0; }));
  Object.assign(pattern.channels[0].rows[4], { note, instrument: SYNTH, volume: 0, effTyp: 0, eff: 0 });
  useTrackerStore.setState({ patterns: [pattern], currentPatternIndex: 0 });
  useTransportStore.setState({ isPlaying: true, currentRow: 0, currentGlobalRow: 0 });
}
const advanceRow = () => useTransportStore.setState((s) => ({ currentRow: (s.currentRow + 2) % 32 }));

beforeEach(() => {
  clearNoteTriggerLog();
  useNotificationStore.getState().clearAll();
  useTransportStore.setState({ isPlaying: false, currentRow: 0, currentGlobalRow: 0 });
  useAudioStore.setState({ masterMuted: false, masterVolume: 0 });
  useMixerStore.setState((s) => ({ isSoloing: false, channels: s.channels.map((c) => ({ ...c, muted: false, soloed: false, volume: 1 })) }));
  useInstrumentStore.setState({
    instruments: [
      { id: SYNTH, name: 'synth', type: 'synth', synthType: 'Synth', volume: -12, pan: 0, effects: [] },
      { id: EMPTY_SAMPLER, name: 'empty', type: 'sample', synthType: 'Sampler', volume: -12, pan: 0, effects: [] },
    ] as unknown as InstrumentConfig[],
  });
  _setSignalWatchedForTest(true);
  _setSoundingForTest(false);
});

describe('judgeUnansweredNotes', () => {
  const base = { isPlaying: false, rowsAdvancing: false, masterMuted: false, unansweredForSec: SILENCE_GRACE_SEC };
  it('calls a fault only after the grace, playing or stopped', () => {
    expect(judgeUnansweredNotes(base).kind).toBe('stalled');
    expect(judgeUnansweredNotes({ ...base, isPlaying: true, rowsAdvancing: true }).kind).toBe('stalled');
    expect(judgeUnansweredNotes({ ...base, unansweredForSec: SILENCE_GRACE_SEC - 1 }).kind).toBe('watching');
    expect(judgeUnansweredNotes({ ...base, unansweredForSec: 0 }).kind).toBe('ok');
    expect(judgeUnansweredNotes({ ...base, masterMuted: true }).kind).toBe('expected');
  });
});

describe('OverloadWindow', () => {
  const run = (lostPerSec: (s: number) => number, seconds = 40) => {
    const w = new OverloadWindow();
    let lost = 0;
    let ever = false;
    for (let s = 0; s < seconds; s++) { lost += lostPerSec(s); ever = w.observe(s, lost) || ever; }
    return ever;
  };
  it('separates the measured broken session from the measured healthy one', () => {
    expect(run(() => 0.032)).toBe(true);
    expect(run(() => 0.0056)).toBe(false);
  });
  it('ignores a single burst, such as a song load', () => {
    expect(run((s) => (s === 15 ? 0.75 : 0))).toBe(false);
  });
});

describe('audio health monitor', () => {
  it('warns once when a played key makes no sound, and clears when sound returns', async () => {
    const r = rig();
    pressKey();
    await r.run(12);
    expect(warnings()).toHaveLength(0);
    await r.run(20);
    expect(warnings()).toHaveLength(1);
    expect(warnings()[0].message).toContain('you played a note');
    _setSoundingForTest(true);
    await r.run(1);
    expect(warnings()).toHaveLength(0);
  });

  it('does not repeat a warning the user dismissed', async () => {
    const r = rig();
    pressKey();
    await r.run(14);
    useNotificationStore.getState().clearAll();
    await r.run(20);
    expect(warnings()).toHaveLength(0);
  });

  it('stays quiet when the note was heard and its tail has ended', async () => {
    const r = rig();
    pressKey();
    _setSoundingForTest(true);
    await r.run(2);
    _setSoundingForTest(false);
    await r.run(30);
    expect(warnings()).toHaveLength(0);
  });

  it.each([
    ['nothing was played', () => {}],
    ['the master is muted', () => { useAudioStore.setState({ masterMuted: true }); pressKey(); }],
    ['the master volume is off', () => { useAudioStore.setState({ masterVolume: -60 }); pressKey(); }],
    ['the channel is muted', () => {
      useMixerStore.setState((s) => ({ channels: s.channels.map((c) => ({ ...c, muted: true })) }));
      pressKey(SYNTH, 0);
    }],
    ['the sampler holds no sample', () => pressKey(EMPTY_SAMPLER)],
    ['the output is not measured', () => { _setSignalWatchedForTest(false); pressKey(); }],
  ])('stays quiet when %s', async (_name, arrange) => {
    const r = rig();
    arrange();
    await r.run(30);
    expect(warnings()).toHaveLength(0);
  });

  it('warns when a playing song sends notes without sound, and stop clears it', async () => {
    const r = rig();
    playSong(49);
    await r.run(20, advanceRow);
    expect(warnings()).toHaveLength(1);
    expect(warnings()[0].message).toContain('the song sends notes');
    useTransportStore.setState({ isPlaying: false });
    await r.run(1);
    expect(warnings()).toHaveLength(0);
  });

  it('stays quiet while an empty pattern plays', async () => {
    const r = rig();
    playSong(0);
    await r.run(40, advanceRow);
    expect(warnings()).toHaveLength(0);
  });

  it('names a paused browser context as the cause', async () => {
    const r = rig();
    r.ctx.state = 'suspended';
    pressKey();
    await r.run(14);
    expect(warnings()[0].message).toContain('the browser has paused audio');
  });

  it.each([
    ['underruns', (ctx: ReturnType<typeof rig>['ctx']) => { ctx.playbackStats.underrunDuration += 0.44; }],
    ['a slow context clock when the browser has no playback statistics', (ctx: ReturnType<typeof rig>['ctx']) => {
      Object.assign(ctx, { playbackStats: undefined });
      ctx.currentTime -= 0.44;
    }],
    ['a frozen context clock while the playback statistics stand still', (ctx: ReturnType<typeof rig>['ctx']) => {
      ctx.currentTime = 0;
    }],
  ])('warns about overload from %s, once', async (_name, lose) => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    _setSoundingForTest(true);
    const r = rig();
    await r.run(30, () => lose(r.ctx));
    expect(warnings()).toHaveLength(1);
    expect(warnings()[0].message).toContain('cannot calculate the audio in time');
  });
});
