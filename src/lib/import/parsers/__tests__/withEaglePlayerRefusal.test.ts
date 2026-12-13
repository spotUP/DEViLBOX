/**
 * MIDI.Entity L0 has no SMPL.<tune> bank: the MIDI Loriciel parser refuses it,
 * UADE's scan then fails on the same missing file, and the load used to report
 * UADE's "uade_request_amiga_file: file not found" instead of the parser's reason
 * (census 2026-12-13, ledger 1612).
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('../withFallback', async (orig) => ({
  ...(await orig<typeof import('../withFallback')>()),
  callUADE: vi.fn(async () => { throw new Error("UADE could not play: uade_request_amiga_file: file not found '/uade/SMPL.x'"); }),
}));

import { withEaglePlayer } from '../withEaglePlayer';
import type { FallbackContext } from '../withFallback';

describe('withEaglePlayer refusal', () => {
  it('reports the parser refusal, not the UADE echo, when both fail', async () => {
    const ctx = { buffer: new ArrayBuffer(16), originalFileName: 'MIDI.x', prefs: {}, companionFiles: new Map() } as unknown as FallbackContext;
    await expect(withEaglePlayer('MIDILoriciel', ctx, () => {
      throw new Error('MIDI Loriciel: no SMPL.<tune> sample bank beside the module');
    })).rejects.toThrow('no SMPL.<tune> sample bank');
  });
});
