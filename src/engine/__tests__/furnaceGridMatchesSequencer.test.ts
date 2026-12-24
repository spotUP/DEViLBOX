/**
 * The grid of a Furnace song runs with its sound: every note the sequencer
 * starts is the note written on the row the playhead stands on, on the tick it
 * starts, and every note written on a passed row is started (owner report,
 * 2026-12-23: "wrong patterns or sync" on the first three songs below). A note
 * under a portamento or legato starts as the new target or pitch, without a
 * NOTE_ON (playback.cpp processRow, "commit note on").
 *
 * The reference is the sequencer that plays the song (the real worklet and
 * WASM, through FurnaceDispatchEngine.startWithCoordinator). That its commands
 * are Furnace's own is furnaceRegisterLockstep.test.ts's job.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { startWorklet, stereoOutputs, loadSharedWorkletScripts, songBuffer } from './workletHarness';
import { parseFurnaceFile } from '@/lib/import/parsers/FurnaceToSong';
import { installFurnaceFileOpsWasm } from '@/lib/import/__tests__/furnaceFileOpsWasmHarness';
import { FurnaceDispatchEngine } from '../furnace-dispatch/FurnaceDispatchEngine';
import { getNoteTable, noteGlyphs } from '../renderer/TrackerGLRenderer';
import { LOCKSTEP_COMMANDS } from './helpers/furnaceRegisterStream';

interface Command { tick: number; cmd: number; channel: number; value1: number; value2: number }
interface Eng {
  workletNode: unknown; initialized: boolean;
  chips: Map<number, unknown>; destroyChip(platformType: number): void;
  handleWorkletMessage(m: unknown): void;
  onCmdLog(cb: (e: Command[]) => void): () => void;
  startWithCoordinator(c: object, o: object): Promise<{ started: boolean }>;
  seqStop(): void;
}
interface Proc {
  port: { postMessage(m: unknown): void };
  process(i: unknown[], o: Float32Array[][]): boolean;
  drainCmdLog(): void;
}

let worklet: Awaited<ReturnType<typeof startWorklet>>;

beforeAll(async () => {
  installFurnaceFileOpsWasm();
  loadSharedWorkletScripts();
  worklet = await startWorklet('furnace-dispatch', 'FurnaceDispatch');
  const proc = worklet.proc as unknown as Proc;
  const eng = FurnaceDispatchEngine.getInstance() as unknown as Eng;
  proc.port.postMessage = (m) => eng.handleWorkletMessage(m);
  eng.workletNode = { port: { postMessage: (m: unknown) => { void worklet.send(m); }, onmessage: null }, connect() {} };
  eng.initialized = true;
}, 60000);

/** Furnace's own name of a pattern note (guiConst.cpp noteNames): C-4 is 108, octaves below 0 are lower case. */
function furnaceName(note: number): string {
  const letter = ['C-', 'C#', 'D-', 'D#', 'E-', 'F-', 'F#', 'G-', 'G#', 'A-', 'A#', 'B-'][note % 12];
  const octave = Math.floor(note / 12) - 5;
  return octave >= 0 ? `${letter}${octave}` : `${letter.toLowerCase().replace('-', '_').replace('#', '+')}${-octave}`;
}
const NOTE_TABLE = getNoteTable(0);
const isNoteName = (s: string) => /^[A-Ga-g][-#_+]\d$/.test(s);

const SECONDS = 40;
const NOTE_NULL = 0x7fffffff;
const SONGS = [
  'opl/Air_Combat_Over_the_Vast_Mountain.fur',
  'pc98/Blue_Nebula.fur',
  'wonderswan/Bullet_Hell.fur',
  'genesis/mm5_boss.fur',
  'ay8910/Drifting in Colour.fur',
];

describe('the grid of a Furnace song runs with its sound', () => {
  for (const name of SONGS) {
    it(name, async () => {
      const song = await parseFurnaceFile(songBuffer(`public/data/songs/furnace/${name}`), name.split('/').pop()!);
      const proc = worklet.proc as unknown as Proc;
      const eng = FurnaceDispatchEngine.getInstance() as unknown as Eng;
      for (const pt of [...eng.chips.keys()]) eng.destroyChip(pt);

      let order = -1, row = -1;
      let notes: Command[] = [];
      let glides: Command[] = [];
      const unsub = eng.onCmdLog((es) => {
        for (const e of es) {
          if (e.cmd === LOCKSTEP_COMMANDS.NOTE_ON && e.value1 !== NOTE_NULL) notes.push(e);
          if (e.cmd === LOCKSTEP_COMMANDS.HINT_PORTA || e.cmd === LOCKSTEP_COMMANDS.HINT_LEGATO) glides.push(e);
        }
      });
      const r = await eng.startWithCoordinator({ dispatchEnginePosition(rw: number, o: number) { row = rw; order = o; } }, {
        song, synthBus: null, isStillCurrent: () => true, initialSongPos: 0, initialPattPos: 0,
      });
      expect(r.started).toBe(true);

      const grid = (ch: number) => song.patterns[song.songPositions[order]].channels[ch].rows[row].note;
      const wrong: string[] = [];
      let started = 0, lastAt = '';
      let pending = new Map<number, string>();
      const outs = stereoOutputs(37);
      for (let b = 0; b < (48000 * SECONDS) / 128; b++) {
        notes = [];
        glides = [];
        proc.process([], outs);
        proc.drainCmdLog();
        if (order < 0) { expect(notes).toEqual([]); continue; }
        const at = `${order}:${row}`;
        if (at !== lastAt) {
          for (const [ch, n] of pending) wrong.push(`${lastAt} channel ${ch}: grid ${n}, never started`);
          pending = new Map();
          song.patterns[song.songPositions[order]].channels.forEach((_, ch) => {
            const n = noteGlyphs(NOTE_TABLE, grid(ch), 0);
            if (isNoteName(n)) pending.set(ch, n);
          });
          lastAt = at;
        }
        for (const e of notes) {
          started++;
          const n = furnaceName(e.value1), shown = noteGlyphs(NOTE_TABLE, grid(e.channel), 0);
          if (shown !== n) wrong.push(`${at} tick ${e.tick} channel ${e.channel}: started ${n}, grid ${shown}`);
          else pending.delete(e.channel);
        }
        for (const e of glides) if (pending.get(e.channel) === furnaceName(e.value1)) pending.delete(e.channel);
      }
      unsub();
      eng.seqStop();
      expect(started).toBeGreaterThan(50);
      expect(wrong.slice(0, 10)).toEqual([]);
    }, 120000);
  }
});
