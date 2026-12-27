/**
 * The level trim at the end of a 303 drum lane was an EQ3 with its three bands alike: three peaking bands in series, which
 * cut 1 kHz by far more than the trim says and 50 Hz by almost nothing. A trim is a level step: the same dB at every frequency.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { decompressProject } from '@/lib/projectCompression';
import { renderChain, rmsDb, sine, type Fx } from '@/test/audio/masterChainRig';
import { DRUM_TRIM, channelChain } from '../../../../tools/303-drum-characters';

// Duty Cycle is the electro song: its own trims were measured with the EQ3 (drumChain), so it is not checked here.
const SONGS = join(process.cwd(), 'public/data/songs/devilbox');

describe('303 drum lane trims', () => {
  it.each([['distorted', 'snare', 'TR909'], ['london909', 'kick', 'TR909'], ['warehouse', 'snare', 'TR808']] as const)('%s %s on the %s: lows, mids and highs move by the trim', async (character, voice, kit) => {
    const trim = channelChain(character, voice, 130, kit).slice(-1) as unknown as Fx[];
    for (const hz of [60, 250, 1000, 3500, 10000]) {
      const x = sine(hz, -30, 1);
      expect(rmsDb((await renderChain(trim, x))[0]) - rmsDb(x), `${hz} Hz`).toBeCloseTo(DRUM_TRIM[character][kit][voice], 0);
    }
  }, 60000);

  it('no drum lane of a shipped 303 song ends in an EQ3 with its bands alike', () => {
    let lanes = 0;
    const faults = ['', '303-alt', '303-own', '303-dirty'].flatMap((folder) => readdirSync(join(SONGS, folder)).filter((f) => f.endsWith('.dbx') && f !== 'Duty Cycle.dbx').flatMap((file) => {
      const song = JSON.parse(decompressProject(new Uint8Array(readFileSync(join(SONGS, folder, file))).buffer)) as { mixer?: { channels?: Array<{ insertEffects?: Fx[] }> } };
      return (song.mixer?.channels ?? []).flatMap(({ insertEffects = [] }) => {
        const last = insertEffects.at(-1);
        if (last) lanes++;
        return last?.type === 'EQ3' && last.parameters.low === last.parameters.mid && last.parameters.mid === last.parameters.high ? [join(folder, file)] : [];
      });
    }));
    expect(lanes).toBeGreaterThan(300);
    expect([...new Set(faults)]).toEqual([]);
  });
});
