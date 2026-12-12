// DigiBooster INST header (+36/+40) wrote the raw loopStart/loopEnd: a switched-off loop still exported as a loop, and a
// whole-sample loop (end 0) as none. It must write exportLoopPoints(), like the SMPL header.
import { it, expect } from 'vitest';
import type { TrackerSong } from '@engine/TrackerReplayer';
import { exportDigiBooster } from '../DigiBoosterExporter';

const FRAMES = 200;
const wav = (): ArrayBuffer => { const b = new ArrayBuffer(44 + FRAMES * 2); new DataView(b).setUint32(40, FRAMES * 2, true); return b; };

async function instLoop(sample: { loop: boolean; loopStart: number; loopEnd: number }): Promise<[number, number]> {
  const song = {
    name: 't', format: 'MOD', patterns: [{ id: 'p', name: 'p', length: 1, channels: [] }], songPositions: [0], songLength: 1,
    restartPosition: 0, numChannels: 4, initialSpeed: 6, initialBPM: 125,
    instruments: [{ id: 1, name: 's', sample: { ...sample, audioBuffer: wav() } }],
  } as unknown as TrackerSong;
  const out = new Uint8Array(await new Blob([exportDigiBooster(song) as BlobPart]).arrayBuffer());
  const at = out.findIndex((_, i) => String.fromCharCode(...out.subarray(i, i + 4)) === 'INST') + 8;
  const v = new DataView(out.buffer, out.byteOffset);
  return [v.getUint32(at + 36), v.getUint32(at + 40)];
}

it('a switched-off loop writes 0/0 in the INST header', async () => {
  expect(await instLoop({ loop: false, loopStart: 10, loopEnd: 100 })).toEqual([0, 0]);
});

it('a whole-sample loop (end 0) loops to the sample end', async () => {
  expect(await instLoop({ loop: true, loopStart: 0, loopEnd: 0 })).toEqual([0, FRAMES]);
});
