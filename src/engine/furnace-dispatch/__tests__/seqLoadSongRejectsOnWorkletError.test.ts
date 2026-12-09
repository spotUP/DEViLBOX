/**
 * A throw in the worklet's seqLoadSong handler ("seqLoadSong failed: null
 * function") posted only a generic error, never seqLoaded, so the pending
 * seqLoadSong promise never settled and the song load hung. The worklet tags
 * the error with the request type; the engine must reject the pending load.
 */
import { describe, it, expect } from 'vitest';
import { FurnaceDispatchEngine } from '../FurnaceDispatchEngine';

type Internals = {
  workletNode: unknown;
  seqLoadSong: FurnaceDispatchEngine['seqLoadSong'];
  handleWorkletMessage(d: Record<string, unknown>): void;
};

function engineWithFakeWorklet(): Internals {
  const e = Object.create(FurnaceDispatchEngine.prototype) as Internals;
  e.workletNode = { port: { postMessage: () => {} } };
  return e;
}

describe('seqLoadSong and worklet errors', () => {
  it('rejects the pending load when the worklet reports the seqLoadSong handler failed', async () => {
    const e = engineWithFakeWorklet();
    const load = e.seqLoadSong(4, 64, 1);
    e.handleWorkletMessage({ type: 'error', requestType: 'seqLoadSong', message: 'seqLoadSong failed: null function' });
    await expect(load).rejects.toThrow('null function');
  });

  it('leaves the pending load alone for an error from another request', async () => {
    const e = engineWithFakeWorklet();
    const load = e.seqLoadSong(4, 64, 1);
    e.handleWorkletMessage({ type: 'error', requestType: 'createChip', message: 'createChip failed' });
    e.handleWorkletMessage({ type: 'seqLoaded', result: 0 });
    await expect(load).resolves.toBeUndefined();
  });
});
