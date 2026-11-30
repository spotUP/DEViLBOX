/**
 * EasyTrax (.etx): the grid is libopenmpt's decode; the module bytes are the carrier (easyTraxLayout).
 * Over the real songs in test-data/easytrax (git-ignored, skipped when absent):
 *  - every grid cell equals decodeEasyTraxCell of its stored bytes (note, instrument, volume: the measured octave/level mapping);
 *  - the unedited patch is byte-identical to the file;
 *  - an edited note lands in its cell's note byte only, libopenmpt reads it back as the edited note, and a revert restores the file.
 */
import { it, expect } from 'vitest';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { decodeEasyTraxCell, patchEasyTraxModule } from '@/lib/import/formats/easyTraxLayout';

const DIR = path.resolve(__dirname, '../../../../test-data/easytrax');
const songs = existsSync(DIR) ? readdirSync(DIR).filter((f) => f.toLowerCase().endsWith('.etx')).sort() : [];

function shimOpenMptScriptTag(): void {
  const dir = path.resolve(__dirname, '../../../../public/openmpt');
  const realCreate = document.createElement.bind(document);
  document.createElement = ((tag: string) => (tag === 'script' ? ({} as HTMLScriptElement) : realCreate(tag))) as typeof document.createElement;
  document.head.appendChild = ((s: HTMLScriptElement) => {
    // eslint-disable-next-line no-new-func
    new Function(`${readFileSync(path.join(dir, 'OpenMPTSoundlib.js'), 'utf8')}\n;globalThis.createOpenMPTSoundlib = createOpenMPTSoundlib;`)();
    const g = globalThis as unknown as { createOpenMPTSoundlib: (o: object) => unknown };
    const factory = g.createOpenMPTSoundlib;
    g.createOpenMPTSoundlib = (o) => factory({ ...o, wasmBinary: readFileSync(path.join(dir, 'OpenMPTSoundlib.wasm')) });
    queueMicrotask(() => s.onload?.(new Event('load')));
    return s;
  }) as typeof document.head.appendChild;
}

it.skipIf(songs.length === 0)('EasyTrax real songs: grid = stored bytes, unedited patch byte-identical, edit lands and is read back', async () => {
  shimOpenMptScriptTag();
  const { parseWithOpenMPT } = await import('@lib/import/wasm/OpenMPTConverter');
  const report: string[] = [];
  for (const name of songs) {
    const raw = readFileSync(path.join(DIR, name));
    const orig = new Uint8Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
    const song = await parseWithOpenMPT(orig.slice().buffer, name);
    const layout = song.uadePatternLayout!;
    expect(layout?.formatId, name).toBe('etx');
    let cells = 0, mismatch = 0;
    let first: { p: number; r: number; c: number; off: number } | null = null;
    song.patterns.forEach((pat, p) => pat.channels.forEach((ch, c) => ch.rows.forEach((cell, r) => {
      const off = layout.getCellFileOffset!(p, r, c);
      if (off < 0) return;
      cells++;
      const d = decodeEasyTraxCell(orig.subarray(off, off + 4));
      if (d.note !== cell.note || d.instrument !== cell.instrument || d.volume !== cell.volume) mismatch++;
      if (!first && d.note > 0 && d.note < 82) first = { p, r, c, off };
    })));
    expect(mismatch, `${name}: grid cells that differ from their stored bytes`).toBe(0);
    expect(new Uint8Array(patchEasyTraxModule(song)!), `${name}: unedited patch`).toEqual(orig);

    const at = first as { p: number; r: number; c: number; off: number } | null;
    expect(at, `${name}: a note cell`).not.toBeNull();
    const cell = song.patterns[at!.p].channels[at!.c].rows[at!.r];
    const was = cell.note;
    cell.note = (was + 1) as typeof cell.note;
    const edited = new Uint8Array(patchEasyTraxModule(song)!);
    const diff = [...edited.keys()].filter((i) => edited[i] !== orig[i]);
    expect(diff, `${name}: changed bytes`).toEqual([at!.off]);
    expect(edited[at!.off]).toBe(orig[at!.off] + 1);
    const back = await parseWithOpenMPT(edited.slice().buffer, name);
    expect(back.patterns[at!.p].channels[at!.c].rows[at!.r].note, `${name}: libopenmpt reads the edit`).toBe(was + 1);
    cell.note = was;
    expect(new Uint8Array(patchEasyTraxModule(song)!), `${name}: reverted patch`).toEqual(orig);
    report.push(`${name}: ${cells} cells, 0 mismatches, byte-identical, edit at 0x${at!.off.toString(16)} read back`);
  }
  console.log(report.join('\n'));
}, 120_000);
