/**
 * MusicLine: the row the pattern editor shows is the row that sounds. The player moves its
 * read position on as soon as it has read a row, and the engine reported that read position,
 * so every channel's column stood one row (at a part's end: one part) ahead of the sound.
 * The reference is the original replayer in UADE: when it starts a note on a voice, the row
 * reported for that voice must hold a note.
 */
import { describe, it, expect } from 'vitest';
import { basename } from 'node:path';
import { defaultWASMTransform } from '../wasm/WASMSingletonBase';
import { parseModuleToSong } from '@/lib/import/parseModuleToSong';
import { uadePlayerHint } from '@/lib/import/uadePlayerHint';
import { uadeNoteOnsMs } from './gridOracle';
import { startWorklet, songBuffer, stereoOutputs, loadSharedWorkletScripts } from './workletHarness';

const SECONDS = 30;
const RATE = 48000;
interface Report { ms: number; rows: number[]; positions: number[] }

describe('the MusicLine playhead', () => {
  it.each(['drax.ml', 'harmonic disorder.ml'])('%s: a note starts while its row is shown', async (name) => {
    const path = `public/data/songs/musicline-editor/${name}`;
    const song = await parseModuleToSong(new File([songBuffer(path)], basename(path)));
    loadSharedWorkletScripts();
    const { proc, send, posted } = await startWorklet('musicline', 'MusicLine', defaultWASMTransform);
    await send({ type: 'load', buffer: songBuffer(path) });
    await send({ type: 'play' });
    const reports: Report[] = [];
    let seen = posted.length;
    for (let frame = 0; frame < RATE * SECONDS; frame += 128) {
      proc.process([], stereoOutputs(1));
      for (; seen < posted.length; seen++) {
        const m = posted[seen] as unknown as { type: string; channelRows: number[]; channelPositions: number[] };
        if (m.type === 'position') reports.push({ ms: (frame / RATE) * 1000, rows: m.channelRows, positions: m.channelPositions });
      }
    }
    expect(reports[0].rows[0], 'the song starts on its first row').toBe(0);

    const onsets = await uadeNoteOnsMs(new Uint8Array(songBuffer(path)), uadePlayerHint(name), SECONDS, SECONDS + 1, 'armed');
    let hits = 0, total = 0;
    onsets.ons.forEach((times, voice) => {
      for (const t of times) {
        if (t < 1000 || t > (SECONDS - 1) * 1000) continue;
        const shown = reports.filter((r) => r.ms <= t).at(-1);
        const pattern = shown && song.channelTrackTables?.[voice]?.[shown.positions[voice]];
        const note = pattern === undefined || !shown ? 0 : song.patterns[pattern]?.channels[0]?.rows[shown.rows[voice]]?.note ?? 0;
        total++;
        if (note > 0 && note < 97) hits++;
      }
    });
    console.log(`[musicline playhead] ${name}: ${hits}/${total}`);
    expect(total).toBeGreaterThan(100);
    expect(hits).toBe(total);
  }, 120_000);
});
