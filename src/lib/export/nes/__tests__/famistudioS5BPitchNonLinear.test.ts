import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseFurnaceSong } from '../../../import/formats/FurnaceSongParser';
import { encodeEnvelope, furnaceToFamistudio } from '../famistudioSong';
import { withAy } from './s5bFixture';

describe('FamiStudio export: 5B pitch macro under non-linear pitch', () => {
  // AY / 5B is a period chip in Furnace (ay.cpp:1113 pitchTable.init(..., true)), so non-linear pitch plays
  // period = base - pitch2 (pitchTable.cpp:75), same as 2A03. The FamiStudio driver adds the pitch envelope raw to the
  // note period for every chip (famistudio_ca65.s get_note_pitch_macro), so the 5B envelope must be negated like 2A03.
  // SYNTHETIC FIXTURE: Famitune1 + AY chipType 2, linearPitch forced to 0, relative pitch macro [0, -37] loop 1 on the AY instrument.
  it('sends the 5B macro negated', async () => {
    const fur = readFileSync(path.resolve(import.meta.dirname, '../../../../../public/data/songs/furnace/nes/Famitune1.fur'));
    const base = withAy(await parseFurnaceSong(fur.buffer.slice(fur.byteOffset, fur.byteOffset + fur.length) as ArrayBuffer), 2);
    const ay = base.instruments[base.instruments.length - 1];
    const pitch = { code: 4, length: 2, loop: 1, release: 255, mode: 1, type: 0, delay: 0, speed: 1, data: [0, -37] };
    const m = { ...base, compatFlags: { ...base.compatFlags, linearPitch: 0 },
      instruments: [...base.instruments.slice(0, -1), { ...ay, macros: [...ay.macros, pitch] }] } as typeof base;
    const hex = (b: number[]): string => b.map((v) => v.toString(16).padStart(2, '0')).join(' ');
    const music = hex([...furnaceToFamistudio(m, 0, 0x2000).music]);
    expect(music).toContain(hex(encodeEnvelope([0, 37], 1, -1, 'pitch', true)));
    expect(music).not.toContain(hex(encodeEnvelope([0, -37], 1, -1, 'pitch', true)));
  });
});
