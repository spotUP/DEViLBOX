/** Plays module bytes in the shipped libopenmpt, silently, and compares every row it plays with a parsed grid. */
import { PSA_FX } from '@/lib/import/formats/commandStreamEffectGlyphs';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import type { TrackerCell } from '@/types';

interface Mpt {
  HEAPU8: Uint8Array;
  _malloc(n: number): number;
  _free(p: number): void;
  _openmpt_module_create_from_memory2(...a: number[]): number;
  _openmpt_module_destroy(h: number): void;
  _openmpt_module_read_float_stereo(h: number, sr: number, n: number, l: number, r: number): number;
  _openmpt_module_get_current_order(h: number): number;
  _openmpt_module_get_current_pattern(h: number): number;
  _openmpt_module_get_current_row(h: number): number;
  _openmpt_module_get_current_speed(h: number): number;
  _openmpt_module_get_current_tempo2(h: number): number;
  _openmpt_module_get_num_channels(h: number): number;
  _openmpt_module_get_num_patterns(h: number): number;
  _openmpt_module_get_order_pattern(h: number, order: number): number;
  _openmpt_module_get_pattern_row_channel_command(h: number, p: number, r: number, c: number, command: number): number;
}

/** openmpt_module_command_index */
const NOTE = 0, INSTRUMENT = 1, VOLCMD = 2, EFFECT = 3, VOLUME = 4, PARAMETER = 5;
export interface PlayerCell { note: number; instrument: number; volcmd: number; volume: number; effect: number; parameter: number }

/** The grid's effTyp of a libopenmpt command (soundlib/modcommand.h EffectCommand). */
const EFF_TYP: Readonly<Record<number, number>> = {
  1: 0x00, 2: 0x01, 3: 0x02, 4: 0x03, 5: 0x04, 6: 0x05, 7: 0x06, 8: 0x07, 9: 0x08, 10: 0x09, 11: 0x0A, 12: 0x0B, 13: 0x0C, 14: 0x0D,
  15: 0x1B, 16: 0x0F, 17: 0x0F, 18: 0x1D, 19: 0x0E, 20: 0x0E, 23: 0x10, 24: 0x11, 29: 0x19, 30: 0x04,
};
/** Which effect the grid should show for the player's; null when they agree or the grid has no such command. */
export function effectDiffers(p: PlayerCell, g: TrackerCell): string | null {
  const want = p.effect === SPEED && p.parameter >= 0x20 ? PSA_FX.speed : EFF_TYP[p.effect];
  if (want === undefined) return null;
  // Slides of E0 and up are the fine ones, and S3M's Q without a volume change is E9x.
  if ((p.effect === 2 || p.effect === 3) && p.parameter >= 0xE0) return g.effTyp === 0x0E || g.effTyp === 0x21 ? null : `fine slide, grid ${g.effTyp.toString(16)}`;
  if (p.effect === 15 && g.effTyp === 0x0E && g.eff >> 4 === 9) return null;
  return want === g.effTyp ? null : `command ${p.effect} ${p.parameter.toString(16)}, grid ${g.effTyp.toString(16)} ${g.eff.toString(16)}`;
}

const SPEED = 16;
const RATE = 8000, CHUNK = 8;

export interface GridCheck {
  /** Differences found, at most 16. */
  wrong: string[];
  rows: number; notes: number; volumes: number; seconds: number;
  /** Set-speed commands of 32 ticks and more: the grid's Fxx is a tempo from 0x20 on, so they have a command of their own. */
  longSpeeds: number;
}

/**
 * `cell` compares one cell; it returns what differs, or null. Positions, patterns, rows, ticks per row, tempo and the
 * order the rows come in are compared here: a row that does not follow the one before needs a jump, break or loop in the grid.
 */
export async function compareGridWithLibopenmpt(
  bytes: Uint8Array,
  song: TrackerSong,
  cell: (player: PlayerCell, grid: TrackerCell) => string | null,
): Promise<GridCheck> {
  // @ts-expect-error -- untyped Emscripten worklet build
  const m = await ((await import('../../../../public/chiptune3/libopenmpt.worklet.js')).default as () => Promise<Mpt>)();
  const ptr = m._malloc(bytes.length);
  m.HEAPU8.set(bytes, ptr);
  const h = m._openmpt_module_create_from_memory2(ptr, bytes.length, 0, 0, 0, 0, 0, 0, 0);
  if (!h) throw new Error('libopenmpt does not load the module');
  const left = m._malloc(4 * CHUNK), right = m._malloc(4 * CHUNK);
  const wrong: string[] = [];
  const say = (s: string): void => { if (wrong.length < 16) wrong.push(s); };
  const channels = m._openmpt_module_get_num_channels(h), patterns = m._openmpt_module_get_num_patterns(h);
  if (channels !== song.numChannels) say(`player ${channels} channels, grid ${song.numChannels}`);

  const out: GridCheck = { wrong, rows: 0, notes: 0, volumes: 0, seconds: 0, longSpeeds: 0 };
  let speed = song.initialSpeed, bpm = song.initialBPM, delay = 0;
  let frames = 0, rowStart = 0, last: { position: number; row: number; cells: TrackerCell[] } | null = null, key = '';
  for (;;) {
    const got = m._openmpt_module_read_float_stereo(h, RATE, CHUNK, left, right);
    const order = m._openmpt_module_get_current_order(h), row = m._openmpt_module_get_current_row(h);
    const now = got ? `${order}/${row}` : '';
    if (now !== key) {
      if (last) {
        const ticks = ((frames - rowStart) / RATE) * bpm / 2.5;
        // The last row of a song is cut short by the end of the render.
        if (got && Math.abs(ticks - speed * (1 + delay)) > 0.6) say(`position ${last.position} row ${last.row}: player ${ticks.toFixed(1)} ticks, grid ${speed * (1 + delay)}`);
      }
      if (!got) break;
      // The song is over: what the player names next is where it would repeat from.
      if (last?.position === song.songPositions.length - 1 && last.row === song.patterns[song.songPositions[last.position]].length - 1) break;
      key = now;
      rowStart = frames;
      const pattern = m._openmpt_module_get_current_pattern(h);
      let position = 0;
      for (let slot = 0; slot < order; slot++) if (m._openmpt_module_get_order_pattern(h, slot) < patterns) position++;
      const grid = song.patterns[pattern];
      if (song.songPositions[position] !== pattern || !grid || row >= grid.length) {
        say(`position ${position}: player pattern ${pattern} row ${row}, grid pattern ${song.songPositions[position]} (${grid?.length} rows)`);
        break;
      }
      const follows = !last || (last.position === position ? row === last.row + 1 : position === last.position + 1 && row === 0 && last.row === song.patterns[song.songPositions[last.position]].length - 1);
      const jumps = last?.cells.some((c) => c.effTyp === 0x0B || c.effTyp === 0x0D || (c.effTyp === 0x0E && c.eff >> 4 === 6));
      if (!follows && !jumps) say(`position ${position} row ${row}: the grid has no jump on position ${last!.position} row ${last!.row}`);
      const cells = grid.channels.map((c) => c.rows[row]);
      delay = 0;
      cells.forEach((g, ch) => {
        const get = (i: number): number => m._openmpt_module_get_pattern_row_channel_command(h, pattern, row, ch, i);
        const p: PlayerCell = { note: get(NOTE), instrument: get(INSTRUMENT), volcmd: get(VOLCMD), volume: get(VOLUME), effect: get(EFFECT), parameter: get(PARAMETER) };
        if (p.note) out.notes++;
        if (p.volcmd) out.volumes++;
        const differs = cell(p, g);
        if (differs) say(`position ${position} pattern ${pattern} row ${row} channel ${ch}: ${differs}`);
        if (g.effTyp === PSA_FX.speed && g.eff) { out.longSpeeds++; speed = g.eff; }
        else if (g.effTyp === 0x0F && g.eff) { if (g.eff < 0x20) speed = g.eff; else bpm = g.eff; }
        if (g.effTyp === 0x0E && g.eff >> 4 === 0x0E) delay = g.eff & 0x0F;
      });
      const playerSpeed = m._openmpt_module_get_current_speed(h), playerTempo = m._openmpt_module_get_current_tempo2(h);
      if (playerSpeed !== speed || playerTempo !== bpm) say(`position ${position} row ${row}: player speed ${playerSpeed} tempo ${playerTempo}, grid ${speed} / ${bpm}`);
      last = { position, row, cells };
      out.rows++;
    }
    frames += got;
  }
  out.seconds = frames / RATE;
  m._openmpt_module_destroy(h);
  for (const p of [ptr, left, right]) m._free(p);
  return out;
}
