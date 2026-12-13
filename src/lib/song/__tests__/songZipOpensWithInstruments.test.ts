/**
 * A SOAMC Sonix rip ships as a .zip: SOAMC/.../<tune>/smus.be plus
 * instruments/*.instr|*.ss under the same deep prefix (ledger row 1408). The
 * one load path opens it as the module inside, with its instruments as
 * companions keyed the way UADE asks for them (`instruments/<file>`).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { acquire } from '@/lib/song/acquireSource';
import { classifySong } from '@/lib/song/openSong';

const ZIP = resolve(__dirname, '../../../../public/data/songs/sonix-music-driver/Bernie_Whang_&_Brian_Howarth/TV_Sports_Boxing/smus.be.zip');

describe('song zip', () => {
  it('opens the module inside with its instruments, folder prefix stripped', async () => {
    const buf = readFileSync(ZIP);
    const bytes = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
    const { file, companions } = await acquire({ kind: 'bytes', bytes, name: 'smus.be.zip' }, false);
    expect(file.name).toBe('smus.be');
    expect(new TextDecoder().decode(new Uint8Array(await file.arrayBuffer(), 0, 4))).toBe('FORM');
    expect([...(companions?.keys() ?? [])].sort()).toEqual([
      'instruments/AThorns.instr', 'instruments/AThorns.ss',
      'instruments/SNARE2.R8.instr', 'instruments/SNARE2.R8.ss',
      'instruments/ebass.instr', 'instruments/ebass.ss', 'instruments/synthx.instr',
    ]);
    expect(companions?.get('instruments/AThorns.ss')?.byteLength).toBe(39602);
    expect(await classifySong(new File([bytes], 'smus.be.zip'))).not.toBeNull();
  });
});
