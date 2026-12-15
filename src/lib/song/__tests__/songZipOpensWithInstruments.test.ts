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

  // The editability census opened the zip itself and recorded A-10 Tank Killer as parse-error (UADE got the zip);
  // a file source with neighbour companions must still open as the snx module with the zip's instruments.
  it('a file source with neighbour companions opens the snx module inside, zip partners winning', async () => {
    const zip = resolve(__dirname, '../../../../public/data/songs/sonix-music-driver/Alan_McKean_&_Mark_Riley/A-10_Tank_Killer/snx.A-10_Tank_Killer_Losing.zip');
    const file = new File([readFileSync(zip)], 'snx.A-10_Tank_Killer_Losing.zip');
    const got = await acquire({ kind: 'file', file, companions: new Map([['other', new ArrayBuffer(1)]]) }, false);
    expect(got.file.name).toBe('snx.A-10_Tank_Killer_Losing');
    expect(got.file.size).toBe(5158);
    expect(got.companions?.has('other')).toBe(false);
    expect(got.companions?.get('instruments/SlapBass.ss')?.byteLength).toBe(15422);
  });
});
