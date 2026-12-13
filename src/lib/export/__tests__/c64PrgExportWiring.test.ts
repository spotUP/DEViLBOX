/** Commodore 64 PRG export wiring: availability gate follows the SID chip id, the dialog mode is registered, and the exporter module runs the GoatTracker converter and relocator. */
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { c64PrgExportAvailable, c64PrgFromGoatTrackerAvailable, packGoatTrackerSng } from '../c64/c64Export';
import { buildC64Prg } from '../c64/c64Prg';
import { psidToC64Prg } from '../c64/psidPrg';
import { gtUltraTimingOf, parseGoatTrackerSng, writeGoatTrackerSng } from '../../import/formats/GoatTrackerSid';
import { setGTUltraModuleLoader } from '../../../engine/gtultra/gtUltraModule';
import { loadGTUltraNode } from '../../import/formats/sidTraceScore';
import { FurnaceDispatchPlatform } from '../../../engine/furnace-dispatch/platforms';

const root = join(__dirname, '../../../..');
describe('Commodore 64 PRG export wiring', () => {
  it('is available only for songs whose only chip is one SID', () => {
    expect(c64PrgExportAvailable([FurnaceDispatchPlatform.C64_6581])).toBe(true);
    expect(c64PrgExportAvailable([FurnaceDispatchPlatform.C64_8580])).toBe(true);
    expect(c64PrgExportAvailable([FurnaceDispatchPlatform.C64_8580, FurnaceDispatchPlatform.C64_8580])).toBe(false);
    expect(c64PrgExportAvailable([FurnaceDispatchPlatform.GB])).toBe(false);
    expect(c64PrgExportAvailable(undefined)).toBe(false);
  });
  it('is available for a GoatTracker Ultra song on one SID, not on two', () => {
    expect(c64PrgFromGoatTrackerAvailable('goattracker', 1)).toBe(true);
    expect(c64PrgFromGoatTrackerAvailable('goattracker', 2)).toBe(false);
    expect(c64PrgFromGoatTrackerAvailable('furnace', 1)).toBe(false);
  });
  it('dialog mode, handler and tile are connected to the converter', () => {
    const hook = readFileSync(join(root, 'src/hooks/dialogs/useExportDialog.ts'), 'utf8');
    const dlg = readFileSync(join(root, 'src/lib/export/ExportDialog.tsx'), 'utf8');
    expect(hook).toMatch(/ExportMode = .*'c64Prg'/);
    expect(hook).toContain("c64Prg: '.prg'");
    expect(hook).toContain('exportC64Prg()');
    expect(hook).toContain('exportC64PrgFromGoatTracker()');
    expect(hook).toContain('exportC64PrgFromSid()');
    expect(hook).toMatch(/c64PrgFromSidAvailable\(useFormatStore\(\(s\) => s\.c64SidFileData\)\)/);
    expect(dlg).toContain("case 'c64Prg':");
    expect(dlg).toContain("setExportMode('c64Prg')");
    const mod = readFileSync(join(root, 'src/lib/export/c64/c64Export.ts'), 'utf8');
    expect(mod).toContain('furnaceToGoatTracker(');
    expect(mod).toContain("'gt_export_prg'");
    expect(readdirSync(join(root, 'public/gtultra'))).toEqual(expect.arrayContaining(['GTUltra.js', 'GTUltra.wasm']));
  });
});

describe('GoatTracker Ultra songs to a Commodore 64 program', () => {
  const dir = join(root, 'public/data/songs/goat-tracker-ultra');
  const sng = (rel: string): Uint8Array => new Uint8Array(readFileSync(join(dir, rel)));
  let gt: ReturnType<typeof loadGTUltraNode> | null = null;
  setGTUltraModuleLoader(() => (gt ??= loadGTUltraNode()));

  it('reads tick rate from the settings block the engine writes, none from a plain GoatTracker 2 song', () => {
    const song = parseGoatTrackerSng(sng('Linus/$3Space_Beer.sng'));
    if (!song) throw new Error('Space_Beer did not parse');
    expect(gtUltraTimingOf(writeGoatTrackerSng(song, { multiplier: 2, ntsc: true, adparam: 0x0f00 }))).toEqual({ ntsc: true, multiplier: 2 });
    expect(gtUltraTimingOf(writeGoatTrackerSng(song, { multiplier: 0, ntsc: false, adparam: 0x0f00 }))).toEqual({ ntsc: false, multiplier: 0 });
    expect(gtUltraTimingOf(sng('Mibri/$3Mibri - I Can\'t Go On I\'ll Go On [2x speed 8580].sng'))).toBeNull();
  });

  it('packs every single-SID song at $1000 and refuses a two-SID song', async () => {
    const single = readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).flatMap((a) => readdirSync(join(dir, a)).filter((f) => f.startsWith('$3')).map((f) => `${a}/${f}`));
    expect(single.length).toBeGreaterThan(15);
    for (const rel of single) {
      const b = sng(rel);
      const player = await packGoatTrackerSng(b);
      expect(player[0] | (player[1] << 8), rel).toBe(0x1000);
      const t = gtUltraTimingOf(b) ?? { ntsc: false, multiplier: 1 };
      const prg = buildC64Prg(player, parseGoatTrackerSng(b)?.name ?? '', '', undefined, { hz: (t.ntsc ? 60 : 50) * (t.multiplier || 0.5), ntsc: t.ntsc });
      expect(prg.length, rel).toBeGreaterThan(player.length);
    }
    await expect(packGoatTrackerSng(sng('Jammer/$6Boileroom_2SID.sng'))).rejects.toThrow(/two/);
  }, 120_000);
});

describe('.sid files to a Commodore 64 program (own embedded player)', () => {
  const dir = join(root, 'public/data/songs/sid');
  const sid = (f: string): Uint8Array => new Uint8Array(readFileSync(join(dir, f)));
  const word = (b: Uint8Array, o: number): number => b[o] | (b[o + 1] << 8);
  /** File offset of a C64 address in a .prg loading at $0801. */
  const at = (a: number): number => 2 + a - 0x0801;

  it('places every PSID payload at its load address, changed only where a SID store calls its meter stub, and calls init and play', () => {
    const files = readdirSync(dir).filter((f) => f.endsWith('.sid'));
    expect(files).toHaveLength(12);
    for (const f of files) {
      const b = sid(f), off = (b[6] << 8) | b[7];
      const hdrLoad = (b[8] << 8) | b[9], load = hdrLoad || word(b, off), data = b.subarray(hdrLoad ? off : off + 2);
      const init = ((b[10] << 8) | b[11]) || load, play = (b[12] << 8) | b[13];
      const { prg, song } = psidToC64Prg(b);
      expect(word(prg, 0), f).toBe(0x0801);
      const got = prg.subarray(at(load), at(load) + data.length);
      for (let i = 0; i < data.length; i++) {
        if (got[i] === data[i]) continue;
        const j = [i, i - 1, i - 2].find((k) => k >= 0 && got[k] === 0x20 && [0x8d, 0x8e, 0x8c, 0x9d, 0x99].includes(data[k]) && data[k + 2] >= 0xd3 && data[k + 2] <= 0xd4);
        expect(j, `${f} byte $${(load + i).toString(16)}`).toBeDefined();
      }
      const code = prg.subarray(at(0x080d), at(load));
      const jsr = (a: number): boolean => code.some((v, i) => v === 0x20 && word(code, i + 1) === a);
      expect(jsr(init) && jsr(play), f).toBe(true);
      expect(song, f).toBe(((b[0x10] << 8) | b[0x11]) - 1);
    }
  });

  it('writes the timer period before init for a CIA tune and after it for a vertical-blank tune', () => {
    const order = (f: string, initAt: number): number => {
      const { prg } = psidToC64Prg(sid(f)), code = [...prg.subarray(at(0x080d), at(0x0a00))];
      const timer = code.findIndex((v, i) => v === 0x8d && code[i + 1] === 0x04 && code[i + 2] === 0xdc);
      const init = code.findIndex((v, i) => v === 0x20 && (code[i + 1] | (code[i + 2] << 8)) === initAt);
      return Math.sign(timer - init);
    };
    expect(order('bax-hc-dmc4.sid', 0x0ff2)).toBe(-1);
    expect(order('hubbard-commando.sid', 0x5fb2)).toBe(1);
  });

  it('refuses RSID, a tune with its own interrupt, two SIDs and a load range inside the wrapper, naming the reason', () => {
    const base = sid('hubbard-commando.sid');
    const edit = (fn: (b: Uint8Array) => void): Uint8Array => { const b = base.slice(); fn(b); return b; };
    expect(() => psidToC64Prg(edit((b) => b.set([0x52], 0)))).toThrow(/RSID/);
    expect(() => psidToC64Prg(edit((b) => b.set([0, 0], 12)))).toThrow(/own interrupt/);
    expect(() => psidToC64Prg(edit((b) => { b[5] = 3; b[0x7a] = 0x42; }))).toThrow(/two/);
    expect(() => psidToC64Prg(edit((b) => b.set([0x08, 0x10], 8)))).toThrow(/loads at \$0810, inside the start-up program/);
    expect(() => psidToC64Prg(edit((b) => b.set([0xc0, 0x00], 8)))).toThrow(/does not fit below \$D000/);
  });
});
