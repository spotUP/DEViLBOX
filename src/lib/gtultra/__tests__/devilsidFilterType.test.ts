// DevilSID Filter Type (phase 3): the compiler writes FILT_TYPE (diode ladder by default, owner decision O4), the set's
// names carry a non-default type so the panel reads it back, and the write round-trips through .sng block 0x9e.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { compileSid303, devilsidTimeRegister, getSid303, sid303Names, DEFAULT_SID303, type Sid303Config } from '../sid303';
import { DEFAULT_DEVILFISH, devilFishName, parseDevilFishName } from '../sid303DevilFish';
import { useGTUltraStore } from '@/stores/useGTUltraStore';

const DIR = join(__dirname, '../../../../public/gtultra');
const SONG = join(__dirname, '../../../../public/data/songs/goat-tracker-ultra/test/sid303-acid-test.sng');
interface M { cwrap: (n: string, r: string | null, a: string[]) => (...a: number[]) => number; _malloc: (n: number) => number; HEAPU8: Uint8Array }
const FILT_TYPE_VOICE0 = 0x201;

const filtType = (cfg: Sid303Config) => compileSid303(cfg, 1, 1, 50, 2).devil?.writes.find(([a]) => a === FILT_TYPE_VOICE0)?.[1];

function namesRoundTrip(cfg: Sid303Config): Sid303Config | undefined {
  const names = sid303Names(cfg, 0);
  const data = [...useGTUltraStore.getState().instrumentData];
  names.forEach((name, i) => { data[1 + i] = { ...data[1 + i], name }; });
  useGTUltraStore.setState({ instrumentData: data });
  return getSid303(1)?.cfg;
}

describe('DevilSID Filter Type', () => {
  it('compiles to the diode ladder by default and to the chosen type otherwise', () => {
    expect(filtType(DEFAULT_SID303)).toBe(3);
    expect(filtType({ ...DEFAULT_SID303, filterType: 2 })).toBe(2);
    expect(filtType({ ...DEFAULT_SID303, filterType: 0 })).toBe(0);
    expect(compileSid303(DEFAULT_SID303, 1, 1, 50, 1).devil).toBeUndefined();
  });

  it('rides in the set names; the default leaves the names as before', () => {
    expect(sid303Names(DEFAULT_SID303, 0)[1]).toBe(sid303Names({ ...DEFAULT_SID303, filterType: 3 }, 0)[1]);
    expect(sid303Names({ ...DEFAULT_SID303, filterType: 1 }, 0)[1]).toMatch(/^303M [0-9A-F]{7}1$/);
    for (const t of [0, 1, 2] as const) expect(namesRoundTrip({ ...DEFAULT_SID303, filterType: t })?.filterType).toBe(t);
    expect(namesRoundTrip(DEFAULT_SID303)?.filterType).toBeUndefined();
  });

  it('Filter Tracking and Filter Drive compile to KEY_TRACK / DRIVE_IN and ride in the names beside Accent Volume and type', () => {
    const cfg: Sid303Config = { ...DEFAULT_SID303, filterTracking: 1, filterInputDrive: 0.5 };
    const w = compileSid303(cfg, 1, 1, 50, 2).devil!.writes;
    expect(w.find(([a]) => a === 0x20d)?.[1]).toBe(64);
    expect(w.find(([a]) => a === 0x205)?.[1]).toBe(128);
    expect(sid303Names(DEFAULT_SID303, 0)).toEqual(sid303Names({ ...DEFAULT_SID303, filterTracking: 0, filterInputDrive: 0 }, 0));
    for (const extra of [{}, { accentVolume: 0.5 }, { filterType: 1 as const }, { accentVolume: 1, filterType: 0 as const }]) {
      const back = namesRoundTrip({ ...cfg, ...extra })!;
      for (const n of sid303Names({ ...cfg, ...extra }, 0)) expect(n.length).toBeLessThanOrEqual(15);
      expect([back.filterTracking, back.filterInputDrive, back.filterType, back.accentVolume])
        .toEqual([1, 128 / 255, extra.filterType, extra.accentVolume === undefined ? undefined : Math.round(extra.accentVolume * 14) / 14]);
    }
    const only = namesRoundTrip({ ...DEFAULT_SID303, accentVolume: 0.5 })!;
    expect([only.accentVolume, only.filterTracking]).toEqual([0.5, undefined]);
  });

  it('Accent Soft Attack compiles to ACCENT_SMOOTH, rides as a trailing digit on the 303D name, and is left off when absent', () => {
    const fish = { ...DEFAULT_DEVILFISH, accentSoftAttack: 1 };
    const smooth = (cfg: Sid303Config) => compileSid303(cfg, 1, 1, 50, 2).devil!.writes.find(([a]) => a === 0x21c)?.[1];
    expect(smooth({ ...DEFAULT_SID303, devilFish: fish })).toBe(devilsidTimeRegister(150));
    expect(smooth({ ...DEFAULT_SID303, devilFish: { ...fish, accentSoftAttack: 0 } })).toBe(devilsidTimeRegister(1.5));
    expect(smooth({ ...DEFAULT_SID303, devilFish: DEFAULT_DEVILFISH })).toBe(0);
    expect(devilFishName(fish)).toHaveLength(15);
    expect(parseDevilFishName(devilFishName(fish))?.accentSoftAttack).toBe(1);
    expect(parseDevilFishName(devilFishName(DEFAULT_DEVILFISH))?.accentSoftAttack).toBeUndefined();
    expect(namesRoundTrip({ ...DEFAULT_SID303, devilFish: { ...fish, accentSoftAttack: 0.4 } })?.devilFish?.accentSoftAttack).toBe(6 / 15);
  });

  it('round-trips through .sng block 0x9e', async () => {
    const js = readFileSync(join(DIR, 'GTUltra.js'), 'utf8');
    const f = new Function('require', '__dirname', '__filename', `${js}\nreturn createGTUltra;`)(createRequire(import.meta.url), DIR, join(DIR, 'GTUltra.js')) as (o: object) => Promise<M>;
    const m = await f({ wasmBinary: readFileSync(join(DIR, 'GTUltra.wasm')), locateFile: () => '/x', print: () => {}, printErr: () => {} });
    const c = m.cwrap.bind(m);
    c('gt_init', null, ['number', 'number'])(48000, 1);
    const buf = m._malloc(65536);
    const load = (b: Uint8Array) => { m.HEAPU8.set(b, buf); return c('gt_load_sng', 'number', ['number', 'number'])(buf, b.length); };
    const save = () => { const n = c('gt_save_sng', 'number', ['number', 'number'])(buf, 65536); return m.HEAPU8.slice(buf, buf + n); };
    expect(load(new Uint8Array(readFileSync(SONG)))).toBe(1);
    c('gt_set_engine', null, ['number'])(2);
    for (const [a, v] of compileSid303({ ...DEFAULT_SID303, filterType: 2 }, 1, 1, 50, 2).devil!.writes) c('gt_devilsid_patch_set', 'number', ['number', 'number'])(a, v);
    const count = c('gt_devilsid_patch_count', 'number', [])();
    expect(count).toBeGreaterThan(0);
    const saved = save();
    expect(Buffer.from(saved).indexOf(Buffer.from([FILT_TYPE_VOICE0 & 0xff, FILT_TYPE_VOICE0 >> 8, 2]))).toBeGreaterThan(0);
    expect(load(saved)).toBe(1);
    expect(c('gt_devilsid_patch_count', 'number', [])()).toBe(count);
    expect(Buffer.from(save()).equals(Buffer.from(saved))).toBe(true);
    c('gt_devilsid_set_extensions', null, ['number'])(0); // exported: a test can hear DevilSID as SID3
  });
});
