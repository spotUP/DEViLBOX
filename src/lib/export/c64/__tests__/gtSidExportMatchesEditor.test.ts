/**
 * The GoatTracker player .sid (hamburger > Export > GoatTracker Player) plays
 * what the GoatTracker Ultra editor plays. Owner report 2026-12-13: the
 * exported .sid played wrong. Cause: gt_export_ex forced pulse and realtime
 * optimization on, while the editor (gplay.c) plays the song with its own
 * flags (off for a GoatTracker 2 .sng, which has no settings block). The .sid
 * then held vibrato and skipped pulse on the first tick of every row.
 *
 * The .sid runs on the 6502 core (init, then play once a frame); the editor
 * song runs in the GTUltra WASM engine, one playroutine call per 882 samples.
 * Every SID register must match frame by frame. Left out: the upper nibble of
 * the pulse high byte (no SID bits there) and the frequency of a voice while
 * its test bit is set (hard restart: silent, and the packed player loads the
 * new note a frame later).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { Cpu6502 } from '@/lib/import/cpu/Cpu6502';

const SONG = join(process.cwd(), 'public/data/songs/goat-tracker-ultra/$3jammar-akhbar.sng');
const FRAMES = 1400;
/** The buffered player writes the registers it computed on the previous call. */
const SID_LAG = 2;

interface GTModule {
  cwrap: (name: string, ret: string | null, args: string[]) => (...a: number[]) => number;
  _malloc: (n: number) => number;
  HEAPU8: Uint8Array;
}

async function engineWithSong(sng: Uint8Array): Promise<{ m: GTModule; c: (n: string, args: string[]) => (...a: number[]) => number }> {
  const dir = join(process.cwd(), 'public/gtultra');
  const js = readFileSync(join(dir, 'GTUltra.js'), 'utf8');
  const factory = new Function('require', '__dirname', '__filename', `${js}\nreturn createGTUltra;`)(
    createRequire(import.meta.url), dir, join(dir, 'GTUltra.js'),
  ) as (m: object) => Promise<GTModule>;
  const m = await factory({
    wasmBinary: readFileSync(join(dir, 'GTUltra.wasm')),
    locateFile: () => '/nonexistent/GTUltra.wasm', print: () => {}, printErr: () => {},
  });
  const c = (n: string, args: string[]) => m.cwrap(n, 'number', args);
  c('gt_init', ['number', 'number'])(44100, 0);
  const p = m._malloc(sng.length);
  m.HEAPU8.set(sng, p);
  expect(c('gt_load_sng', ['number', 'number'])(p, sng.length)).toBeTruthy();
  return { m, c };
}

async function exportSid(sng: Uint8Array): Promise<Uint8Array> {
  const { m, c } = await engineWithSong(sng);
  const out = m._malloc(1 << 20);
  // Same call the worklet makes for the export dialog's .sid (format 0, $1000, zero page $FC).
  const n = c('gt_export_ex', ['number', 'number', 'number', 'number', 'number'])(0, 0x1000, 0xfc, out, 1 << 20);
  expect(n).toBeGreaterThan(0x7c);
  return m.HEAPU8.slice(out, out + n);
}

async function editorFrames(sng: Uint8Array): Promise<number[][]> {
  const { m, c } = await engineWithSong(sng);
  c('gt_play', ['number', 'number', 'number'])(0, 0, 0);
  const l = m._malloc(882 * 4), r = m._malloc(882 * 4);
  const frames: number[][] = [];
  for (let f = 0; f < FRAMES; f++) {
    c('gt_render_audio', ['number', 'number', 'number'])(l, r, 882);
    const regs = c('gt_get_sid_registers', ['number'])(0);
    frames.push(Array.from(m.HEAPU8.slice(regs, regs + 25)));
  }
  return frames;
}

function sidFrames(sid: Uint8Array): number[][] {
  const off = (sid[6] << 8) | sid[7];
  let load = (sid[8] << 8) | sid[9], data = off;
  if (!load) { load = sid[off] | (sid[off + 1] << 8); data += 2; }
  const init = (sid[10] << 8) | sid[11], play = (sid[12] << 8) | sid[13];
  const ram = new Uint8Array(0x10000);
  ram.set(sid.subarray(data), load);
  const regs = new Array<number>(25).fill(0);
  const cpu = new Cpu6502({
    read: (a) => ram[a],
    write: (a, v) => { if (a >= 0xd400 && a < 0xd419) regs[a - 0xd400] = v; else ram[a] = v; },
  });
  cpu.reset(init); cpu.setA(0); cpu.callSubroutine(init, 4_000_000);
  const frames: number[][] = [];
  for (let f = 0; f < FRAMES + SID_LAG; f++) { cpu.callSubroutine(play, 200_000); frames.push(regs.slice()); }
  return frames;
}

describe('GoatTracker player .sid export', () => {
  it('writes the same SID registers every frame as the editor playing the song', async () => {
    const sng = new Uint8Array(readFileSync(SONG));
    const sid = sidFrames(await exportSid(sng));
    const ed = await editorFrames(sng);
    const diffs: string[] = [];
    for (let f = 10; f < FRAMES; f++) {
      const a = sid[f + SID_LAG], b = ed[f];
      for (let r = 0; r < 25; r++) {
        const v = Math.floor(r / 7), inVoice = r % 7;
        if (v < 3 && inVoice < 2 && ((a[v * 7 + 4] | b[v * 7 + 4]) & 0x08)) continue;
        const mask = v < 3 && inVoice === 3 ? 0x0f : 0xff;
        if ((a[r] & mask) !== (b[r] & mask)) diffs.push(`frame ${f} $D4${r.toString(16).padStart(2, '0')}: sid ${a[r]} editor ${b[r]}`);
      }
    }
    expect(diffs.slice(0, 8)).toEqual([]);
  }, 60_000);
});
