/**
 * AProSys plays on UADE by default: an edited instrument must reach the module UADE has in chip RAM
 * (applyEditedModuleToChipRam -> exportAProSys -> writeEditedModuleLive), and no other byte may change.
 * Only the store lookup in nativeExportRouter is replaced by the song.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TrackerSong } from '../../TrackerReplayer';

const ram = new Uint8Array(0x200000);
const current = vi.hoisted(() => ({ song: null as unknown }));
vi.mock('../UADEEngine', () => ({
  UADEEngine: {
    hasInstance: () => true,
    getInstance: () => ({
      readMemory: async (a: number, n: number) => ram.slice(a, a + n),
      writeMemory: async (a: number, d: Uint8Array) => { ram.set(d, a); },
    }),
  },
}));
vi.mock('@/lib/export/nativeExportRouter', () => ({
  exportNativeSong: async () => {
    const { exportAProSys } = await import('@/lib/export/AProSysExporter');
    return { data: (await exportAProSys(current.song as TrackerSong)).data };
  },
}));

import { applyEditedModuleToChipRam } from '../liveModuleEdits';
import { parseAProSysFile } from '@/lib/import/formats/AProSysParser';

const BASE = 0x30000;

describe('an AProSys instrument edit reaches UADE chip RAM', () => {
  it('cliffs.aps, instrument 4', async () => {
    const raw = new Uint8Array(readFileSync(join(process.cwd(), 'public/data/songs/aprosys/Petter A. Urkedal/cliffs.aps')));
    const song = await parseAProSysFile(raw.slice().buffer, 'cliffs.aps');
    ram.set([0, BASE >> 16, 0, 0], 0x100); // where UADE records the module's load address
    ram.set(raw, BASE);

    const inst = song.instruments.find((i) => i.id === 4)!;
    const record = [...inst.aProSys!.record];
    record[0x10] ^= 1;
    inst.aProSys = { ...inst.aProSys!, record };
    current.song = song;

    expect((await applyEditedModuleToChipRam(song))?.status).toBe('live');
    const now = ram.slice(BASE, BASE + raw.length);
    expect(now.reduce((n, v, k) => n + Number(v !== raw[k]), 0)).toBe(1);
    const again = await parseAProSysFile(now.slice().buffer, 'cliffs.aps');
    expect(again.instruments.find((i) => i.id === 4)!.aProSys!.record).toEqual(record);
  });
});
