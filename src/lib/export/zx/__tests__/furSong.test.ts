/** Our own ZX Spectrum 128 player for Furnace AY songs: the tape carries Furnace's macros whole, and the pitch table is Furnace's. */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseFurnaceSong, type FurnaceModule } from '../../../import/formats/FurnaceSongParser';
import { furnaceToZx, pitchTable, ZX_FUR_CLOCK, type FurPlayer } from '../furSong';
import type { Pt3Player } from '../pt3Song';
import { packFurnaceAyTap } from '../zxPt3Export';

const root = join(__dirname, '../../../../..');
const load = <T>(name: string): T => ({ ...JSON.parse(readFileSync(join(root, `public/zx/${name}.json`), 'utf8')), bytes: new Uint8Array(readFileSync(join(root, `public/zx/${name}.bin`))) }) as T;
const players = { fur: load<FurPlayer>('furplayer'), pt3: load<Pt3Player>('pt3player') };
const song = (name: string): Promise<FurnaceModule> => {
  const f = readFileSync(join(root, 'public/data/songs/furnace/ay8910', `${name}.fur`));
  return parseFurnaceSong(new Uint8Array(f).slice().buffer);
};
const has = (tap: Uint8Array, part: ArrayLike<number>): boolean => Buffer.from(tap).includes(Buffer.from(Array.from(part)));

describe('Furnace AY song on our own ZX Spectrum 128 player', () => {
  it('a volume macro over 64 frames is on the tape whole (a PT3 sample holds 64)', async () => {
    const m = await song('vibe_zone');
    const long = m.instruments.flatMap((i) => i.macros).find((x) => x.code === 0 && x.length > 64);
    expect(long?.length).toBe(101);
    const { tap } = packFurnaceAyTap(m, players, 'vibe_zone');
    expect(has(tap, long!.data.slice(0, 101))).toBe(true);
    expect(has(tap, players.fur.bytes.subarray(0, 64))).toBe(true);
    // The PT3 route, still used for non-linear pitch, loses it.
    const pt3 = packFurnaceAyTap({ ...m, compatFlags: { ...m.compatFlags, linearPitch: 0 } } as FurnaceModule, players, 'vibe_zone');
    expect(has(pt3.tap, long!.data.slice(0, 101))).toBe(false);
    expect(pt3.warnings[0]).toContain('non-linear pitch');
  });

  it('plays the A of the middle octave at 440 Hz and never rises in period with the note', () => {
    const t = pitchTable(ZX_FUR_CLOCK, 440);
    expect(t).toHaveLength(256);
    expect(t.some((x) => Math.abs(ZX_FUR_CLOCK / 16 / x.period - 440) < 1)).toBe(true);
    for (let n = 13; n < 256; n++) if (t[n - 1].step) expect(t[n].period, `note ${n}`).toBeLessThanOrEqual(t[n - 1].period);
  });

  it('stores the envelope and LFO rates of files before version 245 in today\'s units', async () => {
    const m = await song('Drifting in Colour');
    const now = furnaceToZx(m, players.fur), raw = furnaceToZx({ ...m, version: 245 } as FurnaceModule, players.fur);
    expect(m.version).toBeLessThan(245);
    expect(Buffer.from(now.common).equals(Buffer.from(raw.common)) && now.banks.every((b, i) => Buffer.from(b).equals(Buffer.from(raw.banks[i])))).toBe(false);
  });

  it('holds the chip for one tick where the song stops, then ends the notes', async () => {
    // Furnace runs no macro on the tick of FF. Channel A holds the tick for all three channels, before anything moves.
    const s = furnaceToZx(await song('AyMate'), players.fur);
    const all = Buffer.concat([s.common, ...s.banks].map((b) => Buffer.from(b)));
    expect(all.includes(Buffer.from([0xf2, 0xb4]))).toBe(true);
    const looped = furnaceToZx(await song('demoscenetypebeat'), players.fur);
    expect(Buffer.concat([looped.common, ...looped.banks].map((b) => Buffer.from(b))).includes(Buffer.from([0xf2, 0xb4]))).toBe(false);
  });

  it('keeps the envelope period on the chip when the song loops with a reset', () => {
    // tools/zx-fur-check.ts proves it on the emulated machine (demoscenetypebeat, tick 6144); this guards the source.
    const asm = readFileSync(join(root, 'public/zx/furplayer.asm'), 'latin1');
    const loop = asm.slice(asm.indexOf('the song asks for a reset on loop'));
    expect(loop.match(/CALL\s+(\w+)/)?.[1]).toBe('RESET');
    const reset = asm.slice(asm.indexOf('\nRESET'), asm.indexOf('SLOTS', asm.indexOf('\nRESET')));
    expect(reset).toMatch(/LD BC,AYREGS-VARS-1/);
    expect(reset).not.toMatch(/AYW/);
  });
});
