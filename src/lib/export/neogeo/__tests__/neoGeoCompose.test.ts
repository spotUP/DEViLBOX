/**
 * The Neo Geo compose helpers: note names, the editor volume column, cell writes, the furtool lint
 * and the ADPCM-B V ROM count. The lint guards what furtool crashes on or drops; a song that passes
 * it must not lose a feature on the way into nullsound.
 */
import { describe, it, expect } from 'vitest';
import { DEFAULT_FURNACE } from '@/types/instrument/defaults';
import type { FurnaceConfig, FurnaceMacro } from '@/types/instrument';
import { xmVolToFurnace } from '@/lib/import/furnaceEditorCells';
import {
  NEO, INS_SSG, INS_ADPCM_A, INS_ADPCM_B, noteNumber, xmVolumeFor, NeoGeoSongBuilder, lintNeoGeoSong, neoGeoExportLint, adpcmBSampleBytes,
} from '../neoGeoCompose';

const seq = (code: number, data: number[], loop = -1): FurnaceMacro => ({ code, type: 0, data, loop, release: -1, mode: 0 });
const ssg = (macros: FurnaceMacro[]) =>
  ({ ...DEFAULT_FURNACE, divInsType: INS_SSG, operators: [], macros, opMacros: [] }) as FurnaceConfig;

/** One-pattern song with a loop jump, SSG lead on SSG 1. */
function song(macros: FurnaceMacro[] = [seq(0, [15, 12, 9], 2)]) {
  const s = new NeoGeoSongBuilder('t', 7, 16);
  const lead = s.addInstrument('lead', ssg(macros));
  const p = s.pattern();
  p.put(NEO.SSG1, 0, { note: 'F-4', ins: lead, vol: 12 }).put(NEO.FM1, 15, { fx: [[0x0b, 0]] });
  s.order.push(0);
  return { s, p, lead };
}

describe('neoGeoCompose', () => {
  it('names notes the editor way (C-4 = 49, OFF = 97)', () => {
    expect(noteNumber('C-4')).toBe(49);
    expect(noteNumber('F#5')).toBe(67);
    expect(noteNumber('Bb3')).toBe(47);
    expect(noteNumber('OFF')).toBe(97);
    expect(() => noteNumber('H-4')).toThrow();
  });

  it('finds the volume column value that writes an exact Furnace volume', () => {
    const x = xmVolumeFor(12);
    expect(x).toBeGreaterThanOrEqual(0x10);
    expect(xmVolToFurnace(x)).toBe(12);
  });

  it('put replaces an effect already on the cell instead of stacking a copy', () => {
    const { p } = song();
    p.put(NEO.FM1, 2, { fx: [[0x04, 0x34]] }).put(NEO.FM1, 2, { fx: [[0x04, 0x46], [0x08, 0x11]] });
    const cell = p.pattern.channels[NEO.FM1].rows[2] as unknown as Record<string, number>;
    expect([cell.effTyp, cell.eff, cell.effTyp2, cell.eff2]).toEqual([0x04, 0x46, 0x08, 0x11]);
  });

  it('passes a clean song', () => {
    expect(lintNeoGeoSong(song().s.build())).toEqual([]);
  });

  it('rejects ADPCM-A cells and ADPCM-A instruments', () => {
    const { s, p } = song();
    const a = s.addInstrument('sfx', { ...DEFAULT_FURNACE, divInsType: INS_ADPCM_A, operators: [], macros: [] } as FurnaceConfig);
    p.put(NEO.A1, 0, { note: 'C-4', ins: a });
    const out = lintNeoGeoSong(s.build()).join('\n');
    expect(out).toMatch(/ADPCM-A is reserved/);
    expect(out).toMatch(/not for music/);
  });

  it('export lint flags an FM-only effect on SSG, skips non-Neo Geo voices, and stays off the 14-channel layout', () => {
    const { s, p } = song();
    p.put(NEO.SSG1, 1, { fx: [[0x12, 0x10]] });
    const built = s.build();
    const withSampler = { ...built, instruments: [...built.instruments, { id: 99, name: 'drum', type: 'sample', synthType: 'Sampler' } as unknown as typeof built.instruments[number]] };
    expect(neoGeoExportLint(withSampler).join('\n')).toMatch(/^ngdevkit: .*SSG 1 row 1/m);
    expect(neoGeoExportLint({ ...withSampler, extendedFm: false })).toEqual([]);
  });

  it('rejects a song whose last pattern has no 0B loop jump', () => {
    const { s, p } = song();
    p.pattern.channels[NEO.FM1].rows[15] = { ...p.pattern.channels[NEO.FM1].rows[14] };
    expect(lintNeoGeoSong(s.build()).join('\n')).toMatch(/no 0B jump/);
  });

  it('rejects SSG macros furtool drops: pitch, release, two loop points', () => {
    const pitch = lintNeoGeoSong(song([seq(4, [0, 1])]).s.build()).join('\n');
    expect(pitch).toMatch(/SSG macro 4 is not converted/);
    const release = lintNeoGeoSong(song([{ ...seq(0, [15, 8]), release: 1 }]).s.build()).join('\n');
    expect(release).toMatch(/release point/);
    const loops = lintNeoGeoSong(song([seq(0, [15, 8], 1), seq(1, [0, 4, 7], 0)]).s.build()).join('\n');
    expect(loops).toMatch(/one loop for all/);
  });

  it('rejects effects furtool cannot convert on FM 2 operator channels', () => {
    const { s, p } = song();
    p.put(NEO.OP2, 4, { fx: [[0x01, 0x10]] });
    expect(lintNeoGeoSong(s.build()).join('\n')).toMatch(/crashes furtool on an FM 2 operator channel/);
  });

  it('lints a volume-column command as the effect the exporter writes, and BPM changes by timer B range', () => {
    const { s } = song();
    const b = s.build();
    const rows = b.patterns[0].channels[NEO.SSG1].rows;
    rows[6] = { ...rows[6], volume: 0x88 }; // fine slide down -> F902, nsstool_fx.py vol_step_d
    rows[7] = { ...rows[7], volume: 0x64 }; // slide down -> 0A04, furtool converts it
    rows[8] = { ...rows[8], effTyp: 0xfd, eff: 0x91 }; // BPM 145 -> timer B 196
    rows[9] = { ...rows[9], effTyp: 0xfd, eff: 0x20 }; // BPM 32 -> 12.8 Hz, timer B below 0
    rows[10] = { ...rows[10], effTyp: 0x0f, eff: 0x78 }; // Furnace 0F78 is speed 120, not BPM
    const out = lintNeoGeoSong(b).join('\n');
    expect(out).not.toMatch(/row [678]:/);
    expect(out).toMatch(/row 9: BPM change FD20: .*outside 0\.\.255/);
    expect(out).toMatch(/row 10: 0F78 sets speed 120/);
  });

  it('rejects F8/F9 on FM 2 operator channels and an initial BPM timer B cannot reach', () => {
    const { s, p } = song();
    p.put(NEO.OP2, 4, { fx: [[0xf8, 0x02]] });
    s.bpm = 30;
    const out = lintNeoGeoSong(s.build()).join('\n');
    expect(out).toMatch(/effect F802 crashes furtool on an FM 2 operator channel/);
    expect(out).toMatch(/Initial BPM 30: .*outside 0\.\.255/);
  });

  it('rejects 00xy, which runs until a 0000 the editor cell cannot hold', () => {
    const { s, p } = song();
    p.put(NEO.SSG1, 4, { note: 'A-4', fx: [[0x00, 0x37]] });
    expect(lintNeoGeoSong(s.build()).join('\n')).toMatch(/arpeggio 0037 never stops/);
  });

  it('counts ADPCM-B V ROM in 256-byte blocks of 4-bit samples', () => {
    const { s } = song();
    s.addInstrument('kick', {
      ...DEFAULT_FURNACE, divInsType: INS_ADPCM_B, operators: [], macros: [],
      userSample: { name: 'kick', data: new Int16Array(3330), rate: 18500 },
    } as unknown as FurnaceConfig);
    expect(adpcmBSampleBytes(s.build())).toEqual([{ name: 'kick', samples: 3330, bytes: 1792 }]);
  });
});

// nullsound runs a macro step one tick after Furnace does, so a volume macro as long as the gap to the next hat row
// has its closing 0 land on the new row's tick, where the note retriggers it: the 0 -> on edge is lost. 13 steps at
// speed 7 (14 ticks between the open hat and the next row) keep the 0 one tick ahead of the row.
describe('Gumbirds open hat volume macro', () => {
  it.each(['gumbirds-title', 'gumbirds-arena'])('%s: open hat ends at 0 before the next row on nullsound', async (name) => {
    const { default: build } = await import(`../../../../../tools/neogeo-compose/songs/${name}.ts`);
    const b = build(process.cwd()) as NeoGeoSongBuilder;
    const ohat = b.instruments.find((i) => i.name === 'Hat open')!;
    const vol = ohat.furnace!.macros.find((m: FurnaceMacro) => m.code === 0)!.data;
    expect(vol[vol.length - 1]).toBe(0);
    expect(vol.length).toBeLessThanOrEqual(2 * 7 - 1);
  });
});
