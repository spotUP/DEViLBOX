import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { parseModuleToSong } from '../parseModuleToSong';
import { populatePatternsFromChipRAM } from '@/engine/uade/UADEChipRAMPatternReader';
import type { UADEChipEditor } from '@/engine/uade/UADEChipEditor';
import type { UADEPatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { useTrackerStore } from '@/stores/useTrackerStore';

const dir = resolve(__dirname, '../../../../public/data/songs/fred-gray');
const ab = (p: string): ArrayBuffer => { const b = readFileSync(p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };

// The in-app open path (parseModuleToSong, as UnifiedFileLoader calls it) for every bundled Fred Gray song.
describe('Fred Gray songs load through the app open path', () => {
  for (const name of ['blacklamp.gray', 'eco.gray', 'stargoose.gray', 'victoryroad.gray']) {
    it(`loads ${name} with a note grid`, async () => {
      const song = await parseModuleToSong(new File([ab(resolve(dir, name))], name));
      expect(song.patterns.length).toBeGreaterThan(0);
      const notes = song.patterns.flatMap((p) => p.channels.flatMap((c) => c.rows)).filter((r) => (r.note ?? 0) > 0).length;
      expect(notes).toBeGreaterThan(0);
    }, 60000);
  }
});

// After play starts, the UADEEditable engine re-reads the grid from chip RAM. That read must keep the played notes
// (stored byte + the cell's shift), not swap in the raw stored notes.
describe('Fred Gray chip RAM read after play keeps the grid', () => {
  it('eco.gray grid notes are unchanged by populatePatternsFromChipRAM', async () => {
    const bytes = new Uint8Array(ab(resolve(dir, 'eco.gray')));
    const song = await parseModuleToSong(new File([bytes], 'eco.gray'));
    const layout = (song as unknown as { uadePatternLayout: UADEPatternLayout }).uadePatternLayout;
    useTrackerStore.getState().loadPatterns(song.patterns);
    const before = JSON.stringify(useTrackerStore.getState().patterns.map((p) => p.channels.map((c) => c.rows.map((r) => r.note))));
    const base = 0x1000;
    const editor = {
      getModuleBase: async () => base,
      readBytes: async (addr: number, len: number) => {
        const out = new Uint8Array(len);
        out.set(bytes.subarray(addr - base, Math.min(bytes.length, addr - base + len)));
        return out;
      },
    } as unknown as UADEChipEditor;
    const r = await populatePatternsFromChipRAM(editor, layout, song.instruments.length);
    expect(r.nonEmptyCells).toBeGreaterThan(0);
    const after = JSON.stringify(useTrackerStore.getState().patterns.map((p) => p.channels.map((c) => c.rows.map((r) => r.note))));
    expect(after).toBe(before);
  }, 60000);
});
