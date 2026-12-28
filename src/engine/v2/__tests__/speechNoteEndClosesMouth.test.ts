/** After a note with a length, the mouth of the VJ head kept moving: the speech counter never came back to 0. */
import { afterEach, beforeAll, expect, it, vi } from 'vitest';

vi.mock('@/utils/audio-context', async (orig) => ({
  ...(await orig<typeof import('@/utils/audio-context')>()),
  getDevilboxAudioContext: () => context,
}));
import { context, installRig, now } from './ronanRig';
import { V2RonanSynth } from '../V2RonanSynth';
import { NEW_V2_SPEECH } from '@/types/instrument/defaults';
import { useSpeechActivityStore } from '@/stores/useSpeechActivityStore';

let synth: V2RonanSynth;
const speaking = (): number => useSpeechActivityStore.getState().activeSpeechCount;
const after = (ms: number): Promise<void> => new Promise((r) => { setTimeout(r, ms); });

beforeAll(installRig);
afterEach(() => synth?.dispose());

it('the mouth stops at the end of a note with a length, not before', async () => {
  synth = new V2RonanSynth(NEW_V2_SPEECH);
  await synth.ready();
  synth.triggerAttackRelease('C3', 0.3, now());
  await after(50);
  expect(speaking()).toBe(1);
  await after(400);
  expect(speaking()).toBe(0);
});

it('the end of an earlier note leaves the mouth of the next, held note open', async () => {
  synth = new V2RonanSynth(NEW_V2_SPEECH);
  await synth.ready();
  synth.triggerAttackRelease('C3', 0.1, now());
  synth.triggerAttack('C3', now());
  await after(250);
  expect(speaking()).toBe(1);
  synth.triggerRelease('C3', now());
  expect(speaking()).toBe(0);
});
