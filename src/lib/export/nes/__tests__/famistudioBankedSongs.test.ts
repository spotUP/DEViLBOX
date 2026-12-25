import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseFurnaceSong } from '../../../import/formats/FurnaceSongParser';
import { buildFamistudioRom, encodeEnvelope, expandProcMacro, famistudioPlayerName, furnaceToFamistudio, type FamistudioMeta } from '../famistudioSong';
import { buildNsfe } from '../nsfe';

const root = path.resolve(import.meta.dirname, '../../../../..');

const load = async (file: string) => {
  const fur = readFileSync(path.join(root, file));
  return parseFurnaceSong(fur.buffer.slice(fur.byteOffset, fur.byteOffset + fur.length) as ArrayBuffer);
};
const EMPTYNESS = 'public/data/songs/furnace/blank/The Emptyness.fur';
const DELAROSA = 'third-party/furnace-master/demos/nes/delarosamazapan.fur';

/** REAL SONGS over the 16 KB music area. Both have the PAL clock, so they take the PAL players.
 *  Both were refused before the MMC5 and VRC7 players had stream banks. `reg` = the board's PRG register of $A000. */
describe('FamiStudio export: songs over 16 KB on MMC5 and VRC7', () => {
  it.each([
    [EMPTYNESS, 'player-mmc5w-pal', 5, [0x8d, 0x15, 0x51]],
    [DELAROSA, 'player-vrc7w-pal', 85, [0x8d, 0x10, 0x80]],
  ])('exports %s as a cartridge and as NSFe', async (file, name, mapper, reg) => {
    const m = await load(file);
    const song = furnaceToFamistudio(m, 0, 0x2000);
    expect(famistudioPlayerName(song)).toBe(name);
    expect(song.lossy.some((l) => l.startsWith('DPCM samples past'))).toBe(false); // no sample dropped to fit
    const meta = JSON.parse(readFileSync(path.join(root, `public/nes/famistudio/${name}.json`), 'utf8')) as FamistudioMeta;
    const rom = buildFamistudioRom(readFileSync(path.join(root, `public/nes/famistudio/${name}.nes`)), meta, song);
    expect((rom[6] >> 4) | (rom[7] & 0xf0)).toBe(mapper);
    expect(rom[12] & 3).toBe(1); // NES 2.0: PAL console
    expect(rom.length).toBe(16 + 8 * 0x4000 + 0x2000);
    // Every stream is song data in one 8 KB bank (or in the fixed window), and the player's table names that bank.
    expect(song.banks!.length).toBeGreaterThan(0);
    song.banks!.forEach((b, k) => {
      expect(b.length).toBeLessThanOrEqual(0x2000);
      expect(Buffer.compare(rom.subarray(16 + k * 0x2000, 16 + k * 0x2000 + b.length), b)).toBe(0);
    });
    const table = meta.prgOffset + meta.bankAddr! - 0x8000;
    expect([...rom.subarray(table, table + song.chnBank!.length)]).toEqual(song.chnBank);
    expect(Buffer.from(rom.subarray(table, table + 64)).includes(Buffer.from(reg))).toBe(true); // the callback behind the table writes the board's register
    expect(Buffer.from(buildNsfe(rom, meta, song, { title: 'T' }).subarray(0, 4)).toString()).toBe('NSFE');
  });

  it.each([
    [EMPTYNESS, 1, 'player-mmc5w-pal'], [EMPTYNESS, 0, 'player-mmc5w'],
    [DELAROSA, 1, 'player-vrc7w-pal'], [DELAROSA, 0, 'player-vrc7w'],
  ])('%s with clock %i plays on %s, and on the player without banks when it fits', async (file, clockSel, name) => {
    const m = await load(file);
    m.chipFlags = [`clockSel=${clockSel}`, ...(m.chipFlags ?? []).slice(1)];
    const song = furnaceToFamistudio(m, 0, 0x2000);
    expect(famistudioPlayerName(song)).toBe(name);
    expect(famistudioPlayerName({ ...song, fme7: false })).toBe(name.replace('w', ''));
  });
});

describe('FamiStudio export: what made both songs differ from Furnace', () => {
  const contains = (parts: Uint8Array[], bytes: number[]) => parts.some((p) => Buffer.from(p).includes(Buffer.from(bytes)));

  it('keeps the release phase of an ADSR volume macro that holds its level (delarosamazapan pulses)', async () => {
    const m = await load(DELAROSA);
    const song = furnaceToFamistudio(m, 0, 0x2000);
    const held = m.instruments.flatMap((i) => i.macros).filter((k) => ((k.type >> 1) & 3) === 1).map((k) => expandProcMacro(k, m.version, true)).filter((k) => k.release >= 0);
    expect(held.length).toBeGreaterThan(0);
    for (const k of held) expect(k.release).toBe(k.loop + 1);
    expect(held.some((k) => contains([song.music], encodeEnvelope(k.data, k.loop, k.release, 'vol')))).toBe(true);
  });

  it('plays 00xy at the speed set by E0xx (The Emptyness, E002)', async () => {
    const m = await load(EMPTYNESS);
    m.subsongs[0].hz = 50; // one tick per frame, so the envelope is the plain cycle
    const song = furnaceToFamistudio(m, 0, 0x2000);
    expect(song.lossy.some((l) => l.startsWith('effect E0'))).toBe(false);
    expect(contains([song.music], encodeEnvelope([0, 0, 0, 0, 3, 3], 0, -1, 'arp'))).toBe(true);
    expect(contains([song.music], encodeEnvelope([0, 0, 3], 0, -1, 'arp'))).toBe(false);
  });

  it('keeps 64 Hz rows on their frame on the 50-frame player (The Emptyness)', async () => {
    const song = furnaceToFamistudio(await load(EMPTYNESS), 0, 0x2000);
    // Step = 256 x tempo / 125 = 327.68 x q is never whole. q = 19 is nearest, and a longer row now and then carries the rest.
    expect(contains([song.music], [6226 & 0xff, 6226 >> 8])).toBe(true);
    const parts = [song.music, ...song.banks!];
    expect(contains(parts, [0x46, 114])).toBe(true);
    expect(contains(parts, [0x46, 115])).toBe(true);
  });
});
