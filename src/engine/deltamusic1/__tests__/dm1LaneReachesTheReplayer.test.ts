/**
 * A lane on a Delta Music 1 knob did nothing: the lane player calls set() on the synth, and the set() of this synth
 * was empty (dead-controls probe, 1 January 2027: all 14 lanes without any change of the sound). The editor's own
 * knobs write to the replayer's instrument record; a lane writes there now, in the units of the format.
 */
import { beforeEach, expect, it, vi } from 'vitest';

const now = vi.hoisted(() => ({ synth: {} as object }));
vi.mock('@/engine/ToneEngine', () => ({
  getToneEngine: () => ({ instruments: new Map([[1 << 16, now.synth]]), instancesOf: () => [now.synth], getInstrumentSynthType: () => 'DeltaMusic1Synth' }),
}));

import { AutomationPlayer } from '@/engine/AutomationPlayer';
import { DeltaMusic1Synth } from '../DeltaMusic1Synth';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { DEFAULT_DELTAMUSIC1 } from '@/types/instrument/defaults';
import type { InstrumentConfig } from '@typedefs/instrument';
import type { Pattern } from '@typedefs';

const song = vi.fn<(instrument: number, param: string, value: number) => void>();
const keyboard = vi.fn<(instrument: number, param: string, value: number, key?: number) => void>();
beforeEach(() => { song.mockClear(); keyboard.mockClear(); });

/** The real synth class on a stand-in engine; it plays instrument 3 of a loaded song (index 2). */
function synthOfSongInstrument(number: number): DeltaMusic1Synth {
  const synth = Object.create(DeltaMusic1Synth.prototype) as DeltaMusic1Synth;
  Object.assign(synth, { engine: { setInstrumentParam: song, previewSetInstrumentParam: keyboard }, instrumentIndex: -1, instrumentId: 1, output: { connect() {}, disconnect() {}, numberOfOutputs: 1 } });
  if (number > 0) synth.setInstrumentNumber(number);
  return synth;
}

function playLane(synth: DeltaMusic1Synth, parameter: string, value: number): AutomationPlayer {
  now.synth = synth;
  useInstrumentStore.setState({ instruments: [{ id: 1, name: 'x', type: 'synth', synthType: 'DeltaMusic1Synth', effects: [], volume: -12, pan: 0, deltaMusic1: { ...DEFAULT_DELTAMUSIC1, vibratoStep: 2 } } as unknown as InstrumentConfig] });
  const player = new AutomationPlayer();
  player.setAutomationData({ p: { 0: { [parameter]: { id: 'l', patternId: 'p', channelIndex: 0, parameter, mode: 'curve', interpolation: 'linear', enabled: true, points: [{ row: 0, value }] } } } });
  player.setPattern({ id: 'p', length: 1, channels: [{ instrumentId: 1, rows: [{ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 }] }] } as unknown as Pattern);
  player.processPatternRow(0);
  return player;
}

it('a vibrato lane writes the step into the instrument the song plays, and the stored step comes back on stop', () => {
  const player = playLane(synthOfSongInstrument(3), 'deltamusic1.vibratoStep', 1);
  expect(song).toHaveBeenCalledTimes(1);
  const [instrument, param, value] = song.mock.lastCall!;
  expect([instrument, param]).toEqual([2, 'vibratoStep']);
  expect(value, 'the units of the format, not 0-1').toBeGreaterThan(1);
  player.releaseLanes();
  expect(song).toHaveBeenLastCalledWith(2, 'vibratoStep', 2);
});

it('reaches the keyboard voice of the instrument too', () => {
  playLane(synthOfSongInstrument(3), 'deltamusic1.attackStep', 0.5);
  expect(keyboard.mock.lastCall?.slice(0, 2)).toEqual([2, 'attackStep']);
  expect(keyboard.mock.lastCall?.[3], 'the key copies of a song are one song: no key is named').toBeUndefined();
});

it('writes nothing into a song the instrument is not part of', () => {
  playLane(synthOfSongInstrument(0), 'deltamusic1.attackStep', 0.5);
  expect(song).not.toHaveBeenCalled();
});
