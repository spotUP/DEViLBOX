import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { parseMarkCookseyFile } from '../MarkCookseyParser';

// bombjack's records all carry base period 31537 (period = table word * base >> 16): every note sits ~45 cents flat of
// its grid note, so the instrument's detune carries that residual and a key plays the song's real pitch.
describe('Mark Cooksey base-period detune', () => {
  it('mighty bombjack: every sampled instrument is detuned by the base period residual', async () => {
    const b = readFileSync(resolve(__dirname, '../../../../../public/data/songs/mark-cooksey/mighty bombjack.mc'));
    const song = await parseMarkCookseyFile(b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer, 'mighty bombjack.mc');
    const detunes = song.instruments.filter(i => i.synthType === 'Sampler').map(i => i.sample?.detune ?? 0);
    expect(detunes.length).toBeGreaterThan(0);
    // ~45 cents flat on the grid (period 348 vs E-2 339); high notes lose a few cents to the >> 16 floor
    for (const d of detunes.filter(d => d !== 0)) expect(d).toBeGreaterThan(-50), expect(d).toBeLessThan(-30);
    expect(detunes.filter(d => d !== 0).length).toBeGreaterThan(0);
  });
});
