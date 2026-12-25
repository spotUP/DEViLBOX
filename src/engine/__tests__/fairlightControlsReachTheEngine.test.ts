/**
 * A new Fairlight CMI was silent: its presets stored volume 0.8 on a 0-255 control and the engine cut it to 0.
 * Attack, Release, Key Track and Env Rate were sent as 0-255 to an engine that takes 0-1, so every setting above 1
 * was the maximum: a 1 s attack and a 1 s release whatever the knob said.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/utils/audio-context', () => ({
  getDevilboxAudioContext: () => ({ currentTime: 0, createGain: () => ({ connect: () => {}, disconnect: () => {}, gain: { value: 1 } }) }),
  timeToSeconds: (d: string | number) => (typeof d === 'number' ? d : parseFloat(d)),
  noteToMidi: () => 60,
}));

import { CHIP_SYNTH_DEFS } from '@/constants/chipParameters';
import { MAME_CHIP_PRESETS } from '@/constants/mameChipPresets';
import { MAMEBaseSynth } from '@/engine/mame/MAMEBaseSynth';
import { CMISynth, CMIParam } from '@/engine/cmi/CMISynth';

function sentValue(param: string, value: number): { paramId: number; value: number } {
  vi.spyOn(MAMEBaseSynth.prototype as unknown as { initialize: () => Promise<void> }, 'initialize').mockResolvedValue(undefined);
  const postMessage = vi.fn();
  const synth = new CMISynth();
  Object.assign(synth, { _isReady: true, workletNode: { port: { postMessage } } });
  synth.setParam(param, value);
  return postMessage.mock.calls[0][0] as { paramId: number; value: number };
}

afterEach(() => { vi.restoreAllMocks(); });

describe('Fairlight CMI controls', () => {
  it.each([
    ['attack_time', CMIParam.ATTACK_TIME], ['release_time', CMIParam.RELEASE_TIME],
    ['filter_track', CMIParam.FILTER_TRACK], ['envelope_rate', CMIParam.ENVELOPE_RATE],
  ])('%s keeps its position over the whole knob', (key, paramId) => {
    for (const position of [0, 51, 255]) {
      const sent = sentValue(key, position);
      expect(sent.paramId).toBe(paramId);
      expect(sent.value).toBeCloseTo(position / 255, 6);
    }
  });

  it('volume and cutoff stay 0-255', () => {
    expect(sentValue('volume', 200).value).toBe(200);
    expect(sentValue('filter_cutoff', 128).value).toBe(128);
  });

  // ZSG-2 and SWP00 held the same 0-1 volumes on a 0-255 control.
  it.each(['MAMECMI', 'MAMEZSG2', 'MAMESWP00'] as const)('every %s preset has a volume the engine can hear', (synthType) => {
    const max = CHIP_SYNTH_DEFS[synthType].parameters.find((p) => p.key === 'volume')!.max!;
    const presets = MAME_CHIP_PRESETS.filter((p) => p.synthType === synthType);
    expect(presets.length).toBeGreaterThan(0);
    for (const preset of presets) {
      const value = Number((preset.parameters as Record<string, unknown>).volume);
      expect(value, preset.name).toBeGreaterThan(max / 4);
      expect(value, preset.name).toBeLessThanOrEqual(max);
    }
  });
});
