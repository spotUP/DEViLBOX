/** NSF -> NES cartridge: header rules, the patched driver image and the dialog wiring. The sound comparison is tools/nsf-cart-check.ts (Mesen2). */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildNsfCartridge, parseNsf, type NsfPlayer } from '../nes/nsfCartridge';
import { validExportOptions } from '../validExportOptions';

const ROOT = join(import.meta.dirname, '../../../..'), DIR = join(ROOT, 'public/nes/nsf');
const player = (): NsfPlayer => ({ ...JSON.parse(readFileSync(join(DIR, 'player.json'), 'utf8')), bytes: new Uint8Array(readFileSync(join(DIR, 'player.nes'))) });

// INIT $8000: LDA #$0F / STA $4015 / RTS. PLAY $8006: INC $10 / LDA $10 / AND #$0F / ORA #$30 / STA store / RTS.
function nsf(o: { chips?: number; store?: number; banks?: number[]; title?: number[] } = {}): Uint8Array {
  const f = new Uint8Array(0x80 + 0x1000), store = o.store ?? 0x4000;
  f.set([0x4e, 0x45, 0x53, 0x4d, 0x1a, 1, 2, 1, 0x00, 0x80, 0x00, 0x80, 0x06, 0x80]);
  f.set(o.title ?? [...'Test Tune'].map((c) => c.charCodeAt(0)), 0x0e);
  f.set([0x1a, 0x41], 0x6e);
  f.set(o.banks ?? [], 0x70);
  f[0x7b] = o.chips ?? 0;
  f.set([0xa9, 0x0f, 0x8d, 0x15, 0x40, 0x60, 0xe6, 0x10, 0xa5, 0x10, 0x29, 0x0f, 0x09, 0x30, 0x8d, store & 255, store >> 8, 0x60], 0x80);
  return f;
}

describe('NSF on an NES cartridge', () => {
  it('keeps every song, routes the volume store through a stub and leaves the rest of the driver alone', () => {
    const p = player(), cart = buildNsfCartridge(p, parseNsf(nsf()), 'file name');
    expect([cart.songs, cart.pal, cart.meteredStores]).toEqual([2, false, 1]);
    const image = cart.rom.subarray(p.imageOffset, p.imageOffset + 18), source = nsf().subarray(0x80, 0x80 + 18);
    expect([...image.subarray(0, 14)]).toEqual([...source.subarray(0, 14)]);
    expect([...image.subarray(14, 18)]).not.toEqual([...source.subarray(14, 18)]);
    expect(cart.rom.length).toBe(p.bytes.length);
  });
  it('refuses expansion chips and bank switches during PLAY with the reason', () => {
    expect(() => parseNsf(nsf({ chips: 1 }))).toThrow(/cannot be put on a cartridge.*VRC6/);
    expect(() => buildNsfCartridge(player(), parseNsf(nsf({ banks: [0, 0, 0, 0, 0, 0, 0, 1], store: 0x5ff9 })), 'x')).toThrow(/switches memory banks/);
  });
  // PLAY: start a note of 254 half frames on the second MMC5 pulse, then loop until `status` says it ended.
  const waits = (status: number): Uint8Array => {
    const f = nsf({ chips: 8 });
    f.set([0xa9, 0x02, 0x8d, 0x15, 0x50, 0xa9, 0x08, 0x8d, 0x07, 0x50, 0xad, status & 255, status >> 8, 0x29, 0x02, 0xd0, 0xf9, 0x60], 0x86);
    return f;
  };
  it('refuses a PLAY that waits for its notes to end, and only that', () => {
    expect(() => buildNsfCartridge(player(), parseNsf(waits(0x5015)), 'x')).toThrow(/PLAY does not return/);
    expect(buildNsfCartridge(player(), parseNsf(waits(0x4015)), 'x').songs).toBe(2);
  });
  // PLAY: LDA $E000 (past the end of the file) / ORA #mask / STA $4002 / RTS.
  const readsPastEnd = (mask: number): Uint8Array => { const f = nsf(); f.set([0xad, 0x00, 0xe0, 0x09, mask, 0x8d, 0x02, 0x40, 0x60], 0x86); return f; };
  it('refuses music that depends on memory the file does not fill, not a read that changes nothing', () => {
    expect(() => buildNsfCartridge(player(), parseNsf(readsPastEnd(0)), 'x')).toThrow(/memory that is not in the file/);
    expect(buildNsfCartridge(player(), parseNsf(readsPastEnd(0xff)), 'x').songs).toBe(2);
  });
  it('names the other songs that depend on memory the file does not fill', () => {
    const f = nsf();
    f[0x0a] = 0x20; // INIT $8020: STA $11 / LDA #$0F / STA $4015 / RTS. PLAY: LDX $11 / LDA $8FFF,X / STA $4002 / RTS: only song 2 reads past the file.
    f.set([0x85, 0x11, 0xa9, 0x0f, 0x8d, 0x15, 0x40, 0x60], 0xa0);
    f.set([0xa6, 0x11, 0xbd, 0xff, 0x8f, 0x8d, 0x02, 0x40, 0x60], 0x86);
    expect(buildNsfCartridge(player(), parseNsf(f), 'x').warnings).toEqual(['These songs depend on memory that is not in the file and may sound wrong: 2.']);
  });
  // INIT $8020: a sample of 97 bytes at the slowest rate, and start it. PLAY: LDA $4015 / AND #mask / STA $4002 / LDA #$1F / STA $4015 / RTS.
  // The 11th PLAY reads the status in the byte's time in which the sample can end.
  const echoesStatus = (mask: number): Uint8Array => {
    const f = nsf();
    f[0x0a] = 0x20;
    f.set([0xa9, 0x06, 0x8d, 0x13, 0x40, 0xa9, 0x1f, 0x8d, 0x15, 0x40, 0x60], 0xa0);
    f.set([0xad, 0x15, 0x40, 0x29, mask, 0x8d, 0x02, 0x40, 0xa9, 0x1f, 0x8d, 0x15, 0x40, 0x60], 0x86);
    return f;
  };
  it('warns, with the count, about a song that writes back the sample status it read, and only then', () => {
    const { warnings, rom } = buildNsfCartridge(player(), parseNsf(echoesStatus(0xff)), 'x');
    expect(rom.length).toBeGreaterThan(0);
    expect(warnings).toHaveLength(1);
    const [, differ, all] = warnings[0].match(/up to (\d+) of (\d+) sound writes can differ/)!.map(Number);
    expect(all).toBe(2 + 3000 * 2);
    expect(differ).toBeGreaterThan(0);
    expect(differ).toBeLessThan(3000);
    expect(buildNsfCartridge(player(), parseNsf(echoesStatus(0x0f)), 'x').warnings).toEqual([]);
  });
  it('drops a Shift-JIS title, so the file name is shown', () => {
    expect(parseNsf(nsf({ title: [0x83, 0x65, 0x83, 0x4e] })).title).toBe('');
  });
  it.each([['player', ''], ['player-pal', '-pal']])('%s.nes was built from the current sources', (name, suffix) => {
    const h = createHash('sha1');
    for (const f of ['player.s', 'nsf.cfg', '../famistudio/player.s', '../screen.chr']) h.update(readFileSync(join(DIR, f)));
    expect(JSON.parse(readFileSync(join(DIR, `${name}.json`), 'utf8')).sourceHash).toBe(createHash('sha1').update(h.digest('hex') + suffix).digest('hex'));
  });
  it('is offered only while an NSF file is loaded, and the dialog runs its handler', () => {
    const input = {
      maxChannels: 5, instrumentCount: 0, synthTypes: [], nativeAvailable: false, adfAvailable: false, isFurnaceEditor: false, furnaceModuleAvailable: false,
      furnaceAyAvailable: { arcade: false, vectrex: false, zx128: false, zxbeeper: false }, gbRom: false, mdRom: false, dosCom: false, msxRom: false, pceRom: false,
      c64Prg: false, smsRom: false, nesRom: false, quadTone: false, tad: false, zxPt3: false, atariStPrg: false,
    };
    expect(validExportOptions({ ...input, nsfCart: true }).has('nsfCart')).toBe(true);
    expect(validExportOptions(input).has('nsfCart')).toBe(false);
    const read = (f: string) => readFileSync(join(ROOT, 'src', f), 'utf8');
    expect(read('hooks/dialogs/useExportDialog.ts')).toContain('nsfCart: !!nsfFileData');
    const dialog = read('lib/export/ExportDialog.tsx');
    for (const part of ["case 'nsfCart':", 'ex.handleExportNsfCart(', "ex.validModes.has('nsfCart')"]) expect(dialog).toContain(part);
  });
});
