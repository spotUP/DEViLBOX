/** One load that never ended made every later audioLoadsSettled in the process fail, and the error did not say which. */
import { describe, expect, it, vi } from 'vitest';
import { audioLoadsSettled, installRealWebAudio, resolveWorkletsFromPublic } from '../realWebAudio';

describe('audioLoadsSettled', () => {
  it('names a stuck load and does not blame the next caller for it', async () => {
    installRealWebAudio();
    const never = vi.spyOn(AudioWorklet.prototype, 'addModule').mockReturnValue(new Promise<void>(() => undefined));
    resolveWorkletsFromPublic();
    void new OfflineAudioContext(1, 128, 44100).audioWorklet.addModule('/worklets/channel-stream.js');
    await expect(audioLoadsSettled(50, 200)).rejects.toThrow('/worklets/channel-stream.js');
    await expect(audioLoadsSettled(50, 200)).resolves.toBeUndefined();
    never.mockRestore();
  });
});
