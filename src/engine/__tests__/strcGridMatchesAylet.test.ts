/**
 * ZXAY STRC (compiled Sound Tracker) plays on bbmp's replayer in the aylet
 * wasm, and its grid is what that replayer plays: on the first tick of every
 * row that has a note, the AY period of the channel is the grid note's period,
 * shifted by the ornament and the sample as the song's own tables say, and an
 * envelope command puts its shape and period in the AY.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { startWorklet, stereoOutputs, ROOT } from './workletHarness';
import { installAyletNodeFetch } from '../../lib/import/__tests__/helpers/ayletNodeFetch';
import { playingEngineFor } from '../replayer/NativeEngineRouting';
import { extractAYRegisterFrames } from '../../lib/import/formats/AyletWasmExtractor';
import { editorModeOfSong } from '../../lib/formats/editorModeOfSong';
import { STRC_FX_BASE } from '../../lib/import/formats/commandStreamEffectGlyphs';

const FILE = resolve(ROOT, 'public/data/songs/ay-strc/mega mix 1.strc');
const bytes = readFileSync(FILE);
const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;

describe('mega mix 1.strc', { timeout: 120_000 }, () => {
  let restore: () => void;
  beforeAll(() => { restore = installAyletNodeFetch(); });
  afterAll(() => restore());

  it('renders audible audio on the aylet worklet', async () => {
    const { proc, send, posted } = await startWorklet('aylet', 'Aylet');
    await send({ type: 'loadModule', moduleData: buffer.slice(0), track: -1 });
    expect(posted.find((m) => m.type === 'error'), 'the engine accepts the file').toBeUndefined();
    await send({ type: 'play' });
    const outs = stereoOutputs(1);
    let energy = 0; let n = 0;
    for (let b = 0; b < (48000 * 6) / 128; b++) {
      proc.process([], outs);
      for (const ch of outs[0]) for (const v of ch) { energy += v * v; n++; }
    }
    expect(Math.sqrt(energy / n)).toBeGreaterThan(0.005);
  });

  it('shows the notes, ornaments and envelopes the replayer plays, over the whole song', async () => {
    const { parseModuleToSong } = await import('../../lib/import/parseModuleToSong');
    const song = await parseModuleToSong(new File([bytes], 'mega mix 1.strc'));
    expect(playingEngineFor(song)).toBe('Aylet');
    expect(editorModeOfSong(song), 'the page shows the patterns, not the scope').toBe('classic');
    expect(song.name).toMatch(/mega mix 1/i);
    expect(song.songPositions.length).toBe(14);
    expect(song.patterns.length).toBe(10);
    expect(song.initialSpeed).toBe(6);

    // The song's Spectrum memory, for the ornament and sample tables (stc_cr.cpp kTones, kOrnaments).
    const at = (p: number) => p + bytes.readInt16BE(p);
    const data = at(at(18) + 2);
    const base = bytes.readUInt16BE(data + 4);
    const mem = Buffer.alloc(0x10000);
    bytes.copy(mem, base, data + 10);
    const tones = readFileSync(resolve(ROOT, 'third-party/bbmp/ay/stc_cr.cpp'), 'latin1')
      .match(/kNotes\[96\] = \{([^}]*)\}/)![1].split(',').map(Number);

    const rowsTotal = song.songPositions.reduce((n, p) => n + song.patterns[p].length, 0);
    const { frames } = await extractAYRegisterFrames(buffer, -1, rowsTotal * song.initialSpeed);
    expect(frames.length).toBe(rowsTotal * song.initialSpeed);

    const wrong: string[] = [];
    let notes = 0; let unnamed = 0; let envelopes = 0; let row0 = 0;
    const sample = [0, 0, 0]; const ornament = [0, 0, 0];
    for (const p of song.songPositions) {
      const { channels, length } = song.patterns[p];
      for (let r = 0; r < length; r++) {
        const regs = frames[(row0 + r) * song.initialSpeed];
        let envelope: number[] | null = null;
        channels.forEach((channel, c) => {
          const cell = channel.rows[r];
          const where = `pattern ${p} row ${r} channel ${c}`;
          if (cell.note === 97) {
            if (regs[8 + c] & 15) wrong.push(`${where}: a rest sounds`);
            return;
          }
          if (cell.instrument) sample[c] = cell.instrument;
          if (!cell.note) {
            // a hit above B-7, the grid's top note, keeps its sample and has no note name
            if (cell.instrument) { unnamed++; if (!(regs[8 + c] & 31)) wrong.push(`${where}: a hit is silent`); }
            return;
          }
          notes++;
          if (cell.ornament !== undefined && cell.ornament >= 0) ornament[c] = cell.ornament;
          if (cell.effTyp) { ornament[c] = 0; envelope = [cell.effTyp - STRC_FX_BASE, cell.eff]; envelopes++; }
          const shift = mem[mem.readUInt16LE(base + 34 + 2 * ornament[c])];
          const offset = mem.readUInt16LE(mem.readUInt16LE(base + 2 + 2 * sample[c]));
          const want = (tones[Math.min(95, (cell.note - 11 + shift) & 0xff)] + offset) & 0xfff;
          const period = regs[2 * c] | (regs[2 * c + 1] << 8);
          if (period !== want) wrong.push(`${where}: period ${period}, grid ${want}`);
        });
        if (envelope && (regs[13] !== envelope[0] || regs[11] !== envelope[1])) wrong.push(`pattern ${p} row ${r}: envelope ${regs[13]}/${regs[11]}, grid ${envelope}`);
      }
      row0 += length;
    }
    expect(wrong).toEqual([]);
    expect(notes).toBeGreaterThan(1000);
    expect(unnamed).toBeGreaterThan(300);
    expect(envelopes).toBeGreaterThan(100);
  });
});
