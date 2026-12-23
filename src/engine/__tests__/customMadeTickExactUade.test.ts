/**
 * CustomMade grid vs the real replayer, tick by tick (project rule "Pattern data - never guessed").
 *
 * UADE runs the module under the CustomMade eagleplayer and logs every Paula write. The player writes each voice's
 * period on every interrupt, so a gap of more than 300 frames between writes is a new player tick (a tick is 751..800
 * frames; a fixed divisor drifts by one tick after ~960 ticks). For one whole song pass, every decoded step must show:
 *   - a note step: the tick's first period = period table[track byte + voice-list transpose], a sample retrigger on that
 *     tick, the sample address of the step's instrument (SamplesInfo entry; one module load address for the whole song)
 *     and its length in words;
 *   - its grid cell: the note heard, from UADE's own period and sample length (a looped wave of up to 64 bytes is one cycle;
 *     a recorded sample, a one-shot and a flat wave are named by the period);
 *   - a `81` portamento step: no retrigger on that tick;
 *   - and UADE retriggers no sample on a tick the grid has no step for.
 * Not compared: volume (envelope) and the periods between steps (arpeggio table, portamento slide, vibrato).
 *
 * Every tune (SongsTab entry) of every song is compared, UADE on that subsong.
 * Songs: public/data/songs/custommade, plus the Battle Squadron set from the local modland cache when it is there
 * (the owner's failing song "battle squadron ingame unused" lives only there). CM_SONGS=a,b picks songs; CM_TABLE=<file>
 * gets the result rows.
 */
import { describe, it, expect } from 'vitest';
import { appendFileSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { openUade, PaulaSession, PAULA_REG } from './gridOracle';
import { decodeCustomMadeGrid, readCustomMade } from '@/lib/import/formats/CustomMadeParser';
import { noteValueToPitch, pitchToNoteValue } from '@/lib/tracker/noteValue';
import { periodToPitch } from '@/lib/amiga/periodNotes';

const ROOT = join(__dirname, '../../..');
const PUBLIC = join(ROOT, 'public/data/songs/custommade');
const CACHE = join(ROOT, 'server/data/modland-cache/files');
const all = [
  ...readdirSync(PUBLIC).map((f) => join(PUBLIC, f)),
  ...(existsSync(CACHE) ? readdirSync(CACHE).filter((f) => /__CustomMade__/.test(f)).map((f) => join(CACHE, f)) : []),
];
const pick = process.env.CM_SONGS?.split(',');
const SONGS = pick ? all.filter((p) => pick.some((s) => p.endsWith(s))) : all;

// CustomMade_v1.asm lbL0009F4.
const PERIODS = [0x1AC0, 0x1940, 0x17D0, 0x1680, 0x1530, 0x1400, 0x12E0, 0x11D0, 0x10D0, 0x0FE0, 0x0F00, 0x0E20, 0x0D60, 0x0CA0, 0x0BE8, 0x0B40, 0x0A98, 0x0A00, 0x0970, 0x08E8, 0x0868, 0x07F0, 0x0780, 0x0710, 0x06B0, 0x0650, 0x05F4, 0x05A0, 0x054C, 0x0500, 0x04B8, 0x0474, 0x0434, 0x03F8, 0x03C0, 0x0388, 0x0358, 0x0328, 0x02FA, 0x02D0, 0x02A6, 0x0280, 0x025C, 0x023A, 0x021A, 0x01FC, 0x01E0, 0x01C4, 0x01AC, 0x0194, 0x017D, 0x0168, 0x0153, 0x0140, 0x012E, 0x011D, 0x010D, 0x00FE, 0x00F0, 0x00E2, 0x00D6, 0x00CA, 0x00BE, 0x00B4, 0x00AA, 0x00A0, 0x0097, 0x008F, 0x0087, 0x007F, 0x0078, 0x0071, 0x006B, 0x0065, 0x005F, 0x005A, 0x0055, 0x0050, 0x004B, 0x0047, 0x0043, 0x003F, 0x003C, 0x0038];

interface Tick { per?: number; lch?: number; lcl?: number; len?: number; trigger: boolean }

describe('CustomMade grid is tick-exact against the UADE replayer', () => {
  for (const path of SONGS) {
    const name = path.split('/').pop()!.replace(/^pub__.*__/, '');
    const bytes = new Uint8Array(readFileSync(path));
    // Every tune of the module (SongsTab entries); UADE numbers them from 1.
    for (let sub = 0; sub < (decodeCustomMadeGrid(bytes)?.subsongs || 1); sub++) it(`${name} tune ${sub + 1}`, { timeout: 900000 }, async () => {
      const grid = decodeCustomMadeGrid(bytes, sub)!;
      expect(grid).not.toBeNull();
      const mod = await openUade();
      expect(mod._uade_wasm_get_subsong_max).toBeDefined();
      const session = new PaulaSession(mod, bytes, name, { logBeforeLoad: false, subsong: sub + 1 });
      const ticks: Tick[][] = [[], [], [], []];
      let tick = 0;
      let last = -1;
      // 441 frames per step; a tick is 44100 * 2.5 / bpm frames (bpm is rounded, hence the 2 % margin).
      const steps = Math.ceil(((grid.passTicks + 8) * ((44100 * 2.5) / grid.bpm) * 1.02) / 441);
      for (let c = 0; c < steps && tick <= grid.passTicks; c++) {
        const writes = session.step();
        if (!writes) break;
        for (const w of writes) {
          const frame = w.frame ?? last;
          if (last >= 0 && frame - last > 300) tick++;
          last = frame;
          const t = (ticks[w.voice][tick] ??= { trigger: false });
          if (w.reg === PAULA_REG.PER) t.per ??= w.value;
          else if (w.reg === PAULA_REG.LCH) t.lch = w.value;
          else if (w.reg === PAULA_REG.LCL) { t.lcl = w.value; t.trigger = true; }
          else if (w.reg === PAULA_REG.LEN) t.len = w.value;
        }
      }
      session.close();
      // `tick` is the index of the last tick seen. A short tune reports song end right after its last tick, so no
      // later write closes that tick: the ticks seen are 0..tick.
      const compared = last < 0 ? 0 : Math.min(tick + 1, grid.passTicks);
      // CM_DUMP=voice:from:to prints the player's ticks beside the grid steps (debug aid).
      if (process.env.CM_DUMP) {
        const [dv, from, to] = process.env.CM_DUMP.split(':').map(Number);
        console.log(`player ticks ${tick}`);
        for (let t = from; t < to; t++) {
          const u = ticks[dv][t];
          const ev = t % 4 === 0 ? grid.channels[dv].events.get(t / 4) : undefined;
          if (u?.trigger || ev) console.log(t, u ? `per ${u.per} trigger ${u.trigger} len ${u.len}` : 'no write', ev ? `step byte ${ev.byte} tr ${ev.transpose} ins ${ev.instrument} fx ${ev.fx.map((f) => f.typ).join(',')}` : '');
        }
      }
      const song = readCustomMade(bytes.slice().buffer, name, sub);
      const bad: string[] = [];
      let steps81 = 0;
      let notes = 0;
      let loadAddress: number | null = null;
      for (let v = 0; v < 4; v++) {
        const stepTicks = new Set<number>();
        for (const [row, ev] of grid.channels[v].events) {
          const at = row * 4;
          if (at >= compared) continue;
          stepTicks.add(at);
          const u = ticks[v][at];
          const where = `voice ${v} tick ${at}`;
          if (!u) { bad.push(`${where}: no player write`); continue; }
          if (ev.fx.some((f) => f.typ === 3)) {
            steps81++;
            // `81` itself writes no sample address; an `82` in the same step does (lbC000374).
            if (u.trigger !== ev.instAt >= 0) bad.push(`${where}: 81 step sample write ${u.trigger}, 82 in step ${ev.instAt >= 0}`);
            if (!u.trigger) continue;
          } else {
            notes++;
            const want = PERIODS[ev.byte + ev.transpose];
            if (u.per !== want) bad.push(`${where}: period ${u.per} want ${want}`);
            if (!u.trigger) { bad.push(`${where}: no retrigger`); continue; }
          }
          const ins = grid.instruments[ev.instrument - 1];
          if (!ins) { bad.push(`${where}: instrument ${ev.instrument} not in SamplesInfo`); continue; }
          const address = ((u.lch ?? 0) << 16) | (u.lcl ?? 0);
          loadAddress ??= address - ins.sample;
          if (address - ins.sample !== loadAddress) bad.push(`${where}: instrument ${ev.instrument} sample at ${address - loadAddress} want ${ins.sample}`);
          if (!ev.fx.some((f) => f.typ === 3)) {
            const wave = bytes.subarray(ins.sample, ins.sample + ins.words * 2);
            const isWave = !ins.oneShot && u.len! <= 32 && wave.some((b) => b !== wave[0]);
            // MIDI 12 is C-0, pitch 1; A-4 (69) is 440 Hz.
            const heard = isWave ? Math.round(69 + 12 * Math.log2(3546895 / (u.per! * u.len! * 2) / 440)) - 11 : periodToPitch(u.per!);
            const shown = song.patterns[row >> 6].channels[v].rows[row & 63].note;
            if (shown !== pitchToNoteValue(heard)) bad.push(`${where}: shows pitch ${noteValueToPitch(shown)}, heard ${heard}`);
          }
          if (u.len !== ins.words) bad.push(`${where}: instrument ${ev.instrument} length ${u.len} want ${ins.words}`);
        }
        ticks[v].forEach((u, t) => { if (u?.trigger && t < compared && !stepTicks.has(t)) bad.push(`voice ${v} tick ${t}: player retriggers, grid has no step`); });
      }
      const row = `${name} | tune ${sub + 1} | pass ticks ${grid.passTicks} | ticks compared ${compared} | note steps ${notes} | 81 steps ${steps81} | instruments ${grid.instruments.length} | mismatches ${bad.length}`;
      console.log(row + (bad.length ? '\n  ' + bad.slice(0, 12).join('\n  ') : ''));
      if (process.env.CM_TABLE) appendFileSync(process.env.CM_TABLE, row + '\n' + bad.slice(0, 12).map((b) => '  ' + b + '\n').join(''));
      expect(compared).toBe(grid.passTicks);
      expect(bad).toEqual([]);
    });
  }
});
