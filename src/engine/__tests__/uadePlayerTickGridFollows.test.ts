/**
 * The grid row shown while UADE plays a parser-decoded song is the row whose notes Paula is playing - for every
 * format whose player runs on its own interrupt.
 *
 * Regression (ledger UADE-TICK-FLAG-AUDIT): these players step on the CIA-A Timer B interrupt, so CIA-A Timer A
 * (update.tickCount) stays 0. Without song.uadePlayerTickGrid, UADEEngine's Timer A anchor never set and the
 * playhead ran on the TS scheduler's clock instead of UADE's. With the flag, UADEEngine maps the player-interrupt
 * count through playerTickGridPosition. This runs the real worklet and WASM (workletHarness) through the shared
 * import path and checks every note-on Paula gets against the cell the mapping points at in that block.
 * Same check as lmePlayheadFollowsUade / infogramesFwPlayheadFollowsUade, one case per format.
 */
import { describe, it, expect } from 'vitest';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { drainPaulaLog, PaulaNoteOns, type PaulaLogHost, type NoteOnRule } from './gridOracle';
import { startWorklet, songBuffer, stereoOutputs } from './workletHarness';
import { playerTickGridPosition, type TickGrid } from '@/lib/tracker/tickGridPosition';
import { songTickGrid } from '@/engine/replayer/tickGridFollow';
import { uadePlayerHint } from '@/lib/import/uadePlayerHint';

type Wasm = PaulaLogHost & {
  _malloc(n: number): number;
  _uade_wasm_enable_paula_log(on: number): void;
};

const SONGS: string[] = (process.env.UADE_TICK_SONGS ?? [
  'custommade/cm.viking_child',
  'custommade/battle squadron hiscore.cm',
  'images-music-system/chip5.ims',
  'multimedia-sound/bottle popper.mms',
  'tcb-tracker/cannonfodder.tcb',
  'major-tom/pseudofever.arp',
  'fred-gray/blacklamp.gray',
  'gluemon/gnu-song.glue',
  'desire/batmanreturns.dsr',
  'aprosys/Petter A. Urkedal/cliffs.aps',
  'aprosys/Petter A. Urkedal/cmolviolin.aps',
  'jeroen-tel/insects_in_space.jt',
  'jeroen-tel/stormlord title.jt',
  'ems/je taime.ems',
  'ems/ballade.song.ems',
].join(',')).split(',');

// Major Tom rewrites every voice's sample pointers each tick (its four sequences), so a pointer write is no note
// start there; its instrument envelope restarts the attack on a note.
const NOTE_RULE: Record<string, NoteOnRule> = {
  'major-tom/pseudofever.arp': 'volRise',
  'fred-gray/blacklamp.gray': 'volRise',
  'gluemon/gnu-song.glue': 'volRise',
  'desire/batmanreturns.dsr': 'volRise',
  // AProSys rewrites a generated wave's pointers each tick.
  'aprosys/Petter A. Urkedal/cliffs.aps': 'volRise',
  'aprosys/Petter A. Urkedal/cmolviolin.aps': 'volRise',
};

// Seconds to run, past the song's restart where that is pinned (CustomMade: viking_child 73 s, hiscore 43.6 s per pass).
const SECONDS: Record<string, number> = {
  'custommade/cm.viking_child': 80,
  'custommade/battle squadron hiscore.cm': 95,
  // Past the first speed and break commands, most of a pass.
  'ems/je taime.ems': 100,
  'ems/ballade.song.ems': 60,
};

describe('UADE player-tick grid follows the sound', { timeout: 300_000 }, () => {
  for (const rel of SONGS) {
    it(rel, async () => {
      const path = `public/data/songs/${rel}`;
      const file = rel.split('/').pop()!;
      const { parseModuleToSong } = await import('@/lib/import/parseModuleToSong');
      const song = await parseModuleToSong(new File([readFileSync(join(process.cwd(), path))], file));
      const grid: TickGrid = {
        speed: song.initialSpeed, songPositions: song.songPositions,
        patternLengths: song.patterns.map((p) => p.length), loopFrom: song.restartPosition ?? 0,
        firstTick: song.uadePlayerFirstTick, passTicks: song.uadePassTicks,
        // The rows the player really plays, as UADEEngine builds its grid.
        played: songTickGrid(song).played,
      };

      const { proc, send, posted } = await startWorklet('uade', 'UADE', async (c) => (await import('@/engine/uade/UADEEngine')).uadeTransform(c));
      await send({ type: 'load', buffer: songBuffer(path), filenameHint: uadePlayerHint(file), skipScan: true, subsong: 0, pinSubsong: false });
      await send({ type: 'play' });

      const wasm = proc._wasm as Wasm;
      wasm._uade_wasm_enable_paula_log(1);
      const logPtr = wasm._malloc(512 * 12);
      const noteRule = new PaulaNoteOns(NOTE_RULE[rel] ?? 'armed');
      const wrong: string[] = [];
      let checked = 0;
      let timerATicks = 0;
      const blocks = Math.ceil((48000 * (SECONDS[rel] ?? 15)) / 128);
      for (let b = 0; b < blocks; b++) {
        proc._lastChannelPost = -1; // open the 50 ms throttle: this block posts its position
        const before = posted.length;
        proc.process([], stereoOutputs(37));
        const noteOns: number[] = [];
        for (const w of drainPaulaLog(wasm, logPtr)) {
          if (noteRule.push(w) !== null) noteOns.push(w.voice);
        }
        const pos = posted.slice(before).find((m) => m.type === 'position') as { playerTickCount?: number; tickCount?: number } | undefined;
        if (!pos) continue;
        timerATicks = Math.max(timerATicks, pos.tickCount ?? 0);
        const ticks = pos.playerTickCount ?? 0;
        if (ticks <= 0) continue;
        const { songPos, row } = playerTickGridPosition(ticks, grid);
        const pattern = song.patterns[song.songPositions[songPos]!]!;
        for (const ch of noteOns) {
          checked++;
          if (!(pattern.channels[ch]?.rows[row]?.note ?? 0)) wrong.push(`t=${((b * 128) / 48000).toFixed(2)}s voice ${ch}: pos ${songPos} row ${row} has no note`);
        }
      }
      console.log(`[uade-tick] ${rel}: timerA ${timerATicks} checked ${checked} wrong ${wrong.length} flag ${song.uadePlayerTickGrid === true}`);
      // The clock the old path anchored on never moves for this player: that is why the flag is needed.
      expect(timerATicks).toBe(0);
      expect(checked).toBeGreaterThan(20);
      // Misses are slide / legato events the grid draws without a retrigger.
      expect(wrong.length / checked, wrong.slice(0, 5).join('\n')).toBeLessThan(0.15);
      expect(song.uadePlayerTickGrid).toBe(true);
    });
  }
});
