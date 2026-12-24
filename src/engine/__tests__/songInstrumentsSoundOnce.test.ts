/**
 * Owner, 2026-12-20: "all aprosys songs sound broken". Hybrid playback plays an instrument the user swapped in over the
 * song's own engine. It also counted the song's own key voices (AProSysSynth) as swapped in. Once UADE reported the rows
 * of an AProSys song (uadePlayerTickGrid), each of their notes sounded twice: in UADE, and late on the key voice.
 *
 * Runs the real UADE worklet and the real Nuade.wasm key voice the way TrackerReplayer.fireHybridNotesForRow does, and
 * measures what is heard on top of UADE.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { startWorklet, songBuffer, stereoOutputs } from './workletHarness';
import { playerTickGridPosition, type TickGrid } from '@/lib/tracker/tickGridPosition';
import { songTickGrid } from '@/engine/replayer/tickGridFollow';
import { uadePlayerHint } from '@/lib/import/uadePlayerHint';
import { parseModuleToSong } from '@/lib/import/parseModuleToSong';
import { isReplacedInstrument, ownModuleKeyVoices } from '@/engine/replayer/hybridInstruments';
import type { InstrumentConfig } from '@typedefs/instrument';
import { NuadeHeadless } from '../nuade/nuadeHeadless';
import { cstr, heapBytes } from '../nuade/nuadeModule';

const RATE = 48000;
const BLOCK = 128;
const SECONDS = 15;

async function load(rel: string) {
  const path = `public/data/songs/${rel}`;
  const file = rel.split('/').pop()!;
  const bytes = new Uint8Array(readFileSync(join(process.cwd(), path)));
  const song = await parseModuleToSong(new File([bytes], file));
  return { path, file, bytes, song };
}

describe('AProSys on UADE: each note is heard once', { timeout: 300_000 }, () => {
  it.each(['cliffs', 'cmolviolin', 'mercenary'])('%s.aps: nothing plays on top of the song', async (name) => {
    const { path, file, bytes, song } = await load(`aprosys/Petter A. Urkedal/${name}.aps`);
    expect(song.uadePlayerTickGrid).toBe(true); // the rows reach the hybrid path
    const layered = new Set(song.instruments.filter((i) => isReplacedInstrument(i, false, ownModuleKeyVoices(song))).map((i) => i.id));
    const grid: TickGrid = {
      speed: song.initialSpeed, songPositions: song.songPositions, patternLengths: song.patterns.map((p) => p.length),
      loopFrom: song.restartPosition ?? 0, firstTick: song.uadePlayerFirstTick, passTicks: song.uadePassTicks,
      played: songTickGrid(song).played,
    };
    const { proc, send, posted } = await startWorklet('uade', 'UADE', async (c) => (await import('@/engine/uade/UADEEngine')).uadeTransform(c));
    await send({ type: 'load', buffer: songBuffer(path), filenameHint: uadePlayerHint(file), skipScan: true, subsong: 0, pinSubsong: false });
    await send({ type: 'play' });
    const { m } = await NuadeHeadless.create(RATE);
    expect(m._nw_key_open(heapBytes(m, bytes), bytes.length, cstr(m, file), cstr(m, 'aprosys'), 0)).toBe(0);
    const keyOut = m._malloc(BLOCK * 2 * 4);

    let shown = '';
    let notes = 0;
    let twice = 0;
    let engineEnergy = 0;
    let extraEnergy = 0;
    for (let b = 0; b < (RATE * SECONDS) / BLOCK; b++) {
      proc._lastChannelPost = -1;
      const before = posted.length;
      const out = stereoOutputs(37);
      proc.process([], out);
      const ticks = (posted.slice(before).find((p) => p.type === 'position') as { playerTickCount?: number } | undefined)?.playerTickCount ?? 0;
      if (ticks > 0) {
        const { songPos, row } = playerTickGridPosition(ticks, grid);
        if (`${songPos}:${row}` !== shown) {
          shown = `${songPos}:${row}`;
          for (const channel of song.patterns[song.songPositions[songPos]!]!.channels) {
            const cell = channel.rows[row]!;
            if (cell.note < 1 || cell.note > 96) continue;
            notes++;
            if (!layered.has(cell.instrument)) continue;
            twice++;
            m._nw_key_on(cell.instrument - 1, cell.note - 1);
          }
        }
      }
      const n = m._nw_key_render(keyOut, BLOCK);
      for (let i = 0; i < BLOCK; i++) {
        engineEnergy += out[0]![0]![i]! ** 2;
        if (i < n) extraEnergy += m.HEAPF32[(keyOut >> 2) + i * 2]! ** 2;
      }
    }
    m._free(keyOut);
    const extra = Math.sqrt(extraEnergy / engineEnergy);
    console.log(`[sound-once] ${name}: ${twice} of ${notes} notes twice, extra sound ${(extra * 100).toFixed(1)}% of UADE's level`);
    expect(engineEnergy).toBeGreaterThan(0);
    expect(notes).toBeGreaterThan(20);
    expect(twice).toBe(0);
    expect(extra).toBe(0);
  });
});

const MODULE_SONGS: Record<string, string | null> = {
  'medley/combat.mso': 'MedleySynth', 'gluemon/gnu-song.glue': 'GlueMonSynth',
  'leggless-music-editor/the punisher gameover.lme': 'LMESynth', 'syntracker/the second world.synmod': 'SynTrackerSynth',
  'suntronic/ko.src': 'SunTronicSynth', 'aprosys/Petter A. Urkedal/cliffs.aps': 'AProSysSynth', 'major-tom/pseudofever.arp': 'MajorTomSynth', 'ron-klaren/rk.journey': null,
};
const KEY_VOICES = ['MedleySynth', 'SynTrackerSynth', 'LMESynth', 'GlueMonSynth', 'SunTronicSynth', 'AProSysSynth', 'MajorTomSynth'];

describe('a loaded song leaves its own instruments to its player', { timeout: 120_000 }, () => {
  it.each(Object.keys(MODULE_SONGS))('%s', async (rel) => {
    const { song } = await load(rel);
    const types = song.instruments.map((i) => i.synthType);
    console.log(`[sound-once] ${rel}: ${[...new Set(types)].join(' ')} tickGrid ${song.uadePlayerTickGrid === true}`);
    expect(song.instruments.filter((i) => isReplacedInstrument(i, false, ownModuleKeyVoices(song))).map((i) => `${i.id} ${i.synthType}`)).toEqual([]);
  });
});

// Owner: synths work outside their format. A key voice of another format added by hand is no instrument of the song's
// player, so hybrid playback must sound it; only the voice of the song's own format is left to the player.
describe('a voice of another format added by hand sounds in the song', { timeout: 120_000 }, () => {
  it.each(Object.keys(MODULE_SONGS))('%s', async (rel) => {
    const { song } = await load(rel);
    const own = ownModuleKeyVoices(song);
    const played = KEY_VOICES.filter((type) => isReplacedInstrument({ id: 99, name: 'added', synthType: type } as InstrumentConfig, false, own));
    expect(played).toEqual(KEY_VOICES.filter((type) => type !== MODULE_SONGS[rel]));
  });
});
