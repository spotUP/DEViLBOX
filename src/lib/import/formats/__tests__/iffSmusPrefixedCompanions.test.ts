/**
 * Regression (owner 2026-12-01, Electric Dream from modland): loaders key Sonix companions
 * as "Instruments/<file>" (modlandApi.downloadUADECompanions, companionResolver). The IFF
 * SMUS parser matched companions by the full key, so no instrument ever found its .instr /
 * .ss: every voice became a silent Sampler and the synth voices never reached the editor.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, existsSync } from 'fs';
import { join } from 'path';
import { parseIffSmusFile } from '../IffSmusParser';

const SONG_DIR = join(process.cwd(), 'public/data/songs/iff-smus/- unknown/electric dream');
const INSTR_DIR = join(SONG_DIR, 'instruments');
const ab = (b: Buffer) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;

describe.skipIf(!existsSync(INSTR_DIR))('IFF SMUS companions keyed "Instruments/<file>"', () => {
  it('types synth .instr as SonixSynth and decodes .ss / 8SVX samples', async () => {
    const companions = new Map<string, ArrayBuffer>();
    for (const name of readdirSync(INSTR_DIR)) {
      companions.set(`Instruments/${name}`, ab(readFileSync(join(INSTR_DIR, name))));
    }
    const song = await parseIffSmusFile(
      ab(readFileSync(join(SONG_DIR, 'electric dream.smus'))), 'electric dream.smus', companions,
    );
    const byName = (n: string) => song.instruments.find((i) => (i.name || '').toLowerCase() === n);

    for (const n of ['koto1', 'koto2']) expect(byName(n)?.synthType).toBe('SonixSynth');

    for (const n of ['bassdrum', 'iff vibes']) {
      expect(byName(n)?.sample?.audioBuffer?.byteLength ?? 0).toBeGreaterThan(100);
    }
  });
});
