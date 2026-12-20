/**
 * 8 Voices: every command of the songs is drawn with its letter and described by its own meaning, and an edited
 * command is heard. The commands used to sit on the FastTracker ids, so Slide Down was Pattern Break (the rows below
 * it were dimmed) and LED Filter was Speed.
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseVoices8File } from '../formats/Voices8Parser';
import { voices8CellOffset, voices8EncodeCell, type Voices8EditModule } from '@/engine/voices8/voices8Wasm';
import { voices8TypedEffect } from '../formats/voices8EffectGlyphs';
import { xmEffectToString } from '@/lib/xmConversions';
import { describeEffectCell } from '@/utils/effectCellDescription';
import type { TrackerCell } from '@/types';

const ROOT = process.cwd();
const DIR = join(ROOT, 'public/data/songs/8 Voices');
const EDIT_JS = pathToFileURL(join(ROOT, 'public/voices8/Voices8Edit.js')).href;
const create = async (): Promise<Voices8EditModule> => {
  const mod = (await import(/* @vite-ignore */ EDIT_JS)) as { default: (o: object) => Promise<Voices8EditModule> };
  return mod.default({ locateFile: (f: string) => join(ROOT, 'public/voices8', f) });
};
const SONGS = readdirSync(DIR).filter((f) => !f.startsWith('.'));
const load = (name: string) => new Uint8Array(readFileSync(join(DIR, name)));

const NAMES: Record<number, [string, string]> = {
  0x0d: ['D', 'Slide Down'], 0x0f: ['F', 'LED Filter'], 0x1b: ['R', 'Reverse'], 0x1c: ['S', 'Speed'], 0x1e: ['U', 'Slide Up'],
};
const RATE = 16000;

/** The first `seconds` of the song from the replayer, 16 kHz stereo. */
function render(m: Voices8EditModule, song: Uint8Array, seconds: number): Float32Array {
  const ptr = m._malloc(song.length);
  m.HEAPU8.set(song, ptr);
  expect(m._voices8_open(ptr, song.length, RATE)).toBe(1);
  m._free(ptr);
  const frames = RATE * seconds;
  const out = m._malloc(frames * 8);
  m._voices8_render(out, frames);
  const pcm = m.HEAPF32.slice(out >> 2, (out >> 2) + frames * 2);
  m._free(out);
  m._voices8_close();
  return pcm;
}

describe('8 Voices effect column', () => {
  it.each(SONGS)('%s shows every command of the file with its own letter and name', async (name) => {
    const raw = load(name);
    const m = await create();
    const song = await parseVoices8File(raw, name, create);
    const wrong = new Set<string>();
    const seen = new Set<string>();
    song.patterns.forEach((pattern, p) => pattern.channels.forEach((channel, ch) => channel.rows.forEach((cell, row) => {
      const off = voices8CellOffset(m, p, row, ch);
      const [command, param] = [raw[off + 2], raw[off + 3]];
      if (!command) { if (cell.effTyp) wrong.add(`empty cell shows ${cell.effTyp}`); return; }
      const [letter, title] = NAMES[command] ?? ['?', ''];
      seen.add(letter);
      const want = letter + param.toString(16).toUpperCase().padStart(2, '0');
      const shown = xmEffectToString(cell.effTyp, cell.eff);
      if (shown !== want) wrong.add(`${want} drawn as ${shown}`);
      const described = describeEffectCell(cell.effTyp, cell.eff);
      if (described?.name !== title) wrong.add(`${want} described as ${described?.name}`);
      // 0x0B, 0x0D and 0x0F steer the grid as Position Jump, Pattern Break and Speed.
      if (cell.effTyp < 0x700) wrong.add(`${want} has the shared id ${cell.effTyp}`);
      if (Array.from(voices8EncodeCell(m, cell)).slice(2).join() !== [command, param].join()) wrong.add(`${want} is written back differently`);
    })));
    expect([...wrong]).toEqual([]);
    expect([...seen].sort()).toEqual(['D', 'R', 'U']);
  });

  it('a typed letter becomes the 8 Voices command, and other songs keep the tracker effect', () => {
    for (const [code, [letter, title]] of Object.entries(NAMES)) {
      const id = voices8TypedEffect('8 Voices', Number(code));
      expect(xmEffectToString(id, 3)).toBe(`${letter}03`);
      expect(describeEffectCell(id, 3)?.name).toBe(title);
      expect(voices8TypedEffect('XM', Number(code))).toBe(Number(code));
    }
    expect(voices8TypedEffect('8 Voices', 0x0c)).toBe(0x0c);
  });

  it.each(Object.entries(NAMES))('command %s changes what the replayer plays', async (code) => {
    const raw = load(SONGS[0]);
    const m = await create();
    const song = await parseVoices8File(raw, SONGS[0], create);
    const p = song.songPositions[0];
    // The first sounding note of the first position without a command.
    let at: { ch: number; row: number; cell: TrackerCell } | null = null;
    for (let row = 0; row < 16 && !at; row++) for (let ch = 0; ch < 8 && !at; ch++) {
      const cell = song.patterns[p].channels[ch].rows[row];
      if (cell.note && !cell.effTyp) at = { ch, row, cell };
    }
    expect(at).not.toBeNull();
    const edited = raw.slice();
    const eff = Number(code) === 0x0f ? 1 : Number(code) === 0x1b ? 0 : 0x20 + 3;
    edited.set(voices8EncodeCell(m, { ...at!.cell, effTyp: 0x700 + Number(code), eff }), voices8CellOffset(m, p, at!.row, at!.ch));
    expect(render(m, edited, 4)).not.toEqual(render(m, raw, 4));
  });
});
