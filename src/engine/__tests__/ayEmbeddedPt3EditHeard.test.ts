/**
 * An .ay EMUL tune that carries a PT3 module in its memory (spring.emul: the player plus the module in one block)
 * gets the module's real patterns as its grid, and a grid edit lands in the running aylet engine as the typed note.
 *
 * The tune's own Z80 player reads the module from memory every line, so the edit is the new note byte
 * (pt3_encode_note, the song's note table) poked at the block address + the module offset + the note offset. Drives
 * sendCellEditsToEngine -> applyPt3ModuleEdits -> AyletEngine.poke -> the real worklet and WASM, then steps the
 * tune to the edited row and reads the AY tone period the player wrote.
 */
import { describe, it, expect, vi } from 'vitest';
import { resolve } from 'node:path';
import { startWorklet, songBuffer, ROOT } from './workletHarness';
import { AyletEngine } from '@engine/aylet/AyletEngine';
import { liveEditRoute, sendCellEditsToEngine } from '@engine/replayer/liveCellEdits';
import { parseAYFile } from '@/lib/import/formats/AYParser';

const createPt3 = async () => (await import('../../../public/pt3/Pt3Edit.js')).default({ locateFile: (f: string) => resolve(ROOT, 'public/pt3', f) });
const NAME = 'spring.emul';
const periodToXm = (p: number) => Math.round(12 * Math.log2(1773400 / (16 * p) / 440)) + 58;

type AyMod = { HEAPU8: Uint8Array; _aylet_wasm_step_frame(): number; _aylet_wasm_get_regs(): number };

describe('.ay with an embedded PT3 module: live edit', () => {
  it('pokes the typed note into the running tune and the player plays it', async () => {
    const song = await parseAYFile(songBuffer(`public/data/songs/ay-emul/${NAME}`), NAME, createPt3);
    expect(song.pt3ModuleAt, 'the PT3 module in the tune memory').toBeDefined();
    expect(song.patterns.length).toBeGreaterThan(1);
    expect(liveEditRoute(song).route).toBe('pt3-module');

    const { proc, send } = await startWorklet('aylet', 'Aylet');
    const mod = () => proc.module as AyMod;
    const periodsTo = (last: number) => {
      const out: number[][] = [];
      for (let i = 0; i <= last && mod()._aylet_wasm_step_frame(); i++) {
        const g = mod()._aylet_wasm_get_regs(), h = mod().HEAPU8;
        out.push([0, 1, 2].map((ch) => h[g + ch * 2] | ((h[g + ch * 2 + 1] & 15) << 8)));
      }
      return out;
    };

    // Rows of the first position on the 50 Hz frame timeline (frame 0 = INIT; a row plays from frame + 1).
    const p = song.songPositions[0];
    const pat = song.patterns[p];
    let speed = song.initialSpeed, frame = 0;
    const rows: Array<{ r: number; frame: number }> = [];
    for (let r = 0; r < pat.length; r++) {
      for (const c of pat.channels) if (c.rows[r].effTyp === 0x0F) speed = c.rows[r].eff;
      rows.push({ r, frame });
      frame += speed;
    }

    // A note cell past row 0 (so the edit lands while playing) whose note differs from the line above, so its onset
    // is visible. When a row starts sounding depends on the tune's player: the S.V. Bulba wrapper starts row r at
    // frame + 1, spring.emul's "PT 3 Player v1.0 by Nick of GDC" one row later (frame + speed). The edit itself tells
    // where: the first frame it changes must lie in (frame, frame + speed].
    await send({ type: 'loadModule', moduleData: song.ayFileData!.slice(0), track: 0 });
    const before = periodsTo(frame);
    let hit: { r: number; ch: number; frame: number; speed: number; note: number } | null = null;
    for (let r = 1; r < rows.length - 1 && !hit; r++) for (let ch = 0; ch < 3 && !hit; ch++) {
      const note = pat.channels[ch].rows[r].note;
      if (note > 0 && note < 90 && song.pt3NoteOffsets![p][r][ch] >= 0 && note !== pat.channels[ch].rows[r - 1].note) {
        hit = { r, ch, frame: rows[r].frame, speed: rows[r + 1].frame - rows[r].frame, note };
      }
    }
    expect(hit, 'a note cell with a note byte').not.toBeNull();
    const { r, ch, frame: at, speed: rowSpeed, note } = hit!;

    // Reload the untouched tune, play the first frame (INIT and row 0 start), edit while it runs, play on.
    await send({ type: 'loadModule', moduleData: song.ayFileData!.slice(0), track: 0 });
    periodsTo(0);
    const engine = Object.create(AyletEngine.prototype) as AyletEngine;
    (engine as unknown as { workletNode: { port: { postMessage(m: unknown): void } } }).workletNode = { port: { postMessage: (m) => { void send(m); } } };
    vi.spyOn(AyletEngine, 'hasInstance').mockReturnValue(true);
    vi.spyOn(AyletEngine, 'getInstance').mockReturnValue(engine);
    const off = song.pt3NoteOffsets![p][r][ch];
    const modAt = song.pt3ModuleAt!.offset;
    const oldByte = new Uint8Array(song.ayFileData!)[modAt + off];
    await sendCellEditsToEngine(song, [{ pattern: p, row: r, channel: ch, cell: { ...pat.channels[ch].rows[r], note: note + 5 } }]);
    await new Promise((res) => setTimeout(res, 0));
    const after = [before[0], ...periodsTo(frame - 1)];  // index = frame, as in `before`
    expect(new Uint8Array(song.ayFileData!)[modAt + off], 'the edit reached the .ay bytes').not.toBe(oldByte);

    const d = after.findIndex((v, i) => v[ch] !== before[i][ch]);
    console.log(`AY_PT3_LIVE row ${r} ch ${ch} (row frame ${at}): grid ${note} played ${periodToXm(before[d]?.[ch] ?? 0)} -> edited ${note + 5} played ${periodToXm(after[d]?.[ch] ?? 0)} from frame ${d}`);
    expect(d, 'the edit first sounds within the edited row').toBeGreaterThan(at);
    expect(d).toBeLessThanOrEqual(at + rowSpeed);
    expect(periodToXm(before[d][ch]), 'the unedited row plays the grid note').toBe(note);
    expect(periodToXm(after[d][ch])).toBe(note + 5);

    // The .ay file (next load, export) carries the edit too.
    await send({ type: 'loadModule', moduleData: song.ayFileData!.slice(0), track: 0 });
    expect(periodToXm(periodsTo(d)[d][ch]), 'a fresh load of the edited file plays the edit').toBe(note + 5);
  });
});
