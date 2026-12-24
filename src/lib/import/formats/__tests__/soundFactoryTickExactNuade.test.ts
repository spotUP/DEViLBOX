/**
 * Sound Factory grid vs the real replayer, tick by tick: every song in public/data/songs/soundfactory is played by the
 * nuade C port (Nuade.wasm, soundfactory.c) for one whole song and half of the next, so the loop point is covered too.
 *
 * The grid's own clock (tickGridPosition with the song's loop rows) puts the playhead on a row; a note of that row starts after
 * the row's delay. On that tick the replayer holds that note and instrument slot, and on every other tick it keeps the
 * note it had: no note is missing from the grid and none is extra. The cell is the typed note: the stored opcode, which is
 * the player's note less the voice transpose the layout reports (playTranspose).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { NuadeHeadless } from '@/engine/nuade/nuadeHeadless';
import { tickGridPosition } from '@/lib/tracker/tickGridPosition';
import { getColumnField, maxNoteColumns } from '@/lib/tracker/noteColumns';
import { parseSoundFactoryWithEffects } from '../SoundFactoryParser';
import { SF_FX_ROW_OFFSET } from '../soundFactoryGrid';
import { soundFactoryGridNote } from '../soundFactoryPitch';
import { withSwappedVoicesAsSecondSubsong } from './soundFactoryTwoSubsongs';

const DIR = resolve(__dirname, '../../../../../public/data/songs/soundfactory');
const FILES = readdirSync(DIR).filter((f) => /\.psf$/i.test(f));
const RATE = 48000;
const FRAMES = RATE / 50;

describe('Sound Factory grid = replayer, per tick and voice', () => {
  it('finds the corpus', () => expect(FILES.length).toBe(3));

  // Every corpus song has one subsong: the second one here is the same song with its voices swapped in pairs.
  it.each([...FILES.map((name) => [name, 0] as const), ...FILES.map((name) => [name, 1] as const)])('%s, subsong %i', async (name, subsong) => {
    const file = new Uint8Array(readFileSync(resolve(DIR, name)));
    const bytes = subsong ? withSwappedVoicesAsSecondSubsong(file) : file;
    const parse = parseSoundFactoryWithEffects(bytes, name, subsong)!;
    const { song } = parse;
    expect(song.gridUnmatchedReason).toBeUndefined();
    const step = song.initialSpeed;
    const grid = { speed: step, songPositions: song.songPositions, patternLengths: song.patterns.map((p) => p.length), loopRows: song.uadeLoopRows };
    const songTicks = song.patterns.reduce((n, p) => n + p.length, 0) * step;

    const h = await NuadeHeadless.create(RATE);
    h.clearFiles();
    h.open(bytes, name, 'soundfactory');
    expect(h.start(subsong)).toBe(true);
    const mismatches: string[] = [];
    const held: Array<{ note: number; slot: number } | null> = [null, null, null, null];
    let notes = 0, transposed = 0;
    const ticks = song.uadeLoopRows ? Math.floor(songTicks * 1.5) : songTicks;
    for (let t = 0; t < ticks; t++) {
      h.render(FRAMES, true);
      const state = h.snapshot((t + 1) * FRAMES)!;
      const pos = tickGridPosition(t, grid);
      const pattern = song.songPositions[pos.songPos];
      const globalRow = pattern * 64 + pos.row;
      for (let ch = 0; ch < 4; ch++) {
        const cell = song.patterns[pattern].channels[ch].rows[pos.row];
        const mainDelay = cell.effTyp === SF_FX_ROW_OFFSET ? cell.eff : 0;
        for (let k = 0; k < maxNoteColumns([cell]); k++) {
          const note = k === 0 ? cell.note : getColumnField(cell, k, 'note') ?? 0;
          const delay = k === 0 ? mainDelay : getColumnField(cell, k, 'delay') ?? 0;
          if (!note || delay !== t % step) continue;
          const e = parse.voiceEvents[ch][k === 0 ? parse.anchors[ch][globalRow] : parse.colAnchors[ch].get(globalRow)![k - 1]];
          const now = state.voices[ch];
          const instrument = k === 0 ? cell.instrument : getColumnField(cell, k, 'instrument') ?? 0;
          const transpose = k === 0 ? song.uadePatternLayout!.playTranspose!(pattern, pos.row, ch) : e.transpose!;
          const typed = (now.note - transpose) & 127;
          if (transpose) transposed++;
          if (bytes[e.fileOffset] !== typed || soundFactoryGridNote(e.pitch!, typed) !== note || instrument !== e.instrId) mismatches.push(`tick ${t} ch${ch} grid ${note}/${instrument} player ${JSON.stringify(now)}`);
          held[ch] = { note: e.playedNote!, slot: e.slot! };
          notes++;
        }
        const now = state.voices[ch], want = held[ch];
        if (want ? now.note !== want.note || now.instrument !== want.slot : now.volume > 0) mismatches.push(`tick ${t} ch${ch} held ${JSON.stringify(want)} player ${JSON.stringify(now)}`);
      }
    }
    h.close();
    console.log(`${name}: step ${step}, ${songTicks} ticks of grid, loop ${song.uadeLoopRows ?? 0} rows, ${ticks} compared, ${notes} notes (${transposed} transposed), ${mismatches.length} mismatches`);
    expect(mismatches.slice(0, 8)).toEqual([]);
    expect(notes).toBeGreaterThan(100);
  }, 300_000);
});
