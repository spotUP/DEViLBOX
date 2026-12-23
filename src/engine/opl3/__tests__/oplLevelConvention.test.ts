/**
 * The OPL operator level convention: config level 63 = loud, the chip's TL register 0 = loud, crossed only through
 * engine/opl3/oplLevel.ts. Importers (RAD) and exporters used the register value as the config level, so a song's
 * loud carriers (TL 0) became level 0 = silent in the synth.
 */
import { describe, it, expect } from 'vitest';
import { levelToTotalLevel, totalLevelToLevel } from '../oplLevel';
import { parseAdPlugFile } from '@/lib/import/formats/AdPlugParser';
import { exportToRAD } from '@/lib/export/AdPlugExporter';
import { DEFAULT_OPL3 } from '@/types/instrument/defaults';
import { SynthRegistry } from '@/engine/registry/SynthRegistry';
import { OPL3_LAYOUT } from '@/constants/synthLayouts/opl3';
import '@/engine/registry/builtin/opl3';

/** A RAD v1 file with the given 11-byte instruments (numbered from 1) and one empty pattern. */
function radFile(patches: number[][]): ArrayBuffer {
  const bytes: number[] = [...'RAD by REALiTY!!'].map((c) => c.charCodeAt(0));
  bytes.push(0x10, 6);       // version 1.0; flags: speed 6, no description
  patches.forEach((p, i) => bytes.push(i + 1, ...p));
  bytes.push(0);             // end of instruments
  bytes.push(1, 0);          // one order: pattern 0
  bytes.push(...new Array<number>(64).fill(0)); // 32 pattern offsets, all empty
  return new Uint8Array(bytes).buffer;
}

describe('OPL level convention', () => {
  it('level and total level are each other\'s inverse over the whole range', () => {
    for (let v = 0; v <= 63; v++) expect(totalLevelToLevel(levelToTotalLevel(v))).toBe(v);
    expect(levelToTotalLevel(63)).toBe(0);
    expect(levelToTotalLevel(0)).toBe(63);
  });

  it('a RAD instrument with a loud carrier (TL 0) imports as level 63, not 0 (silent)', () => {
    const song = parseAdPlugFile(radFile([[0x11, 0x01, 0x00, 0x4f, 0xd2, 0xf1, 0x74, 0x53, 0x06, 0, 0]]), 'x.rad');
    const o = song.instruments[0].opl3!;
    expect(o.op2Level).toBe(63);
    expect(o.op1Level).toBe(63 - 0x0f);
  });

  it('export writes the chip\'s total level again: the exported instrument bytes carry the TL of the register file', () => {
    const stored = [0x11, 0x01, 0x10, 0x4f, 0xd2, 0xf1, 0x74, 0x53, 0x06, 1, 2]; // carrier first
    const song = parseAdPlugFile(radFile([stored]), 'x.rad');
    delete song.radFileData; // else the unedited file itself comes back
    const out = new Uint8Array(exportToRAD(song));
    // 16-byte signature, version, flags, null-terminated description, then [number, 11 register bytes]
    const at = 18 + new TextEncoder().encode(song.name).length + 1;
    expect([...out.subarray(at, at + 12)]).toEqual([1, ...stored]);
  });

  it('the registry parameter defaults and the layout knob defaults are the config defaults (one patch, three tables)', () => {
    const reg = SynthRegistry.get('OPL3')!;
    for (const p of reg.parameters ?? []) {
      expect(p.default, `registry default of ${p.key}`).toBe((DEFAULT_OPL3 as Record<string, number>)[p.key]);
    }
    for (const tab of OPL3_LAYOUT.tabs ?? []) for (const sec of tab.sections) for (const c of sec.controls) {
      if (c.type === 'knob') expect(c.defaultValue ?? 0, `layout default of ${c.key}`).toBe((DEFAULT_OPL3 as Record<string, number>)[c.key] ?? 0);
    }
  });
});
