/**
 * SoundMon and SidMon 1: the grid note is the pitch Paula plays when the note starts.
 *
 * The order-based walk (reverifiedGridsArePlayersWalk, reader tools/uade-audit/gridVsPaulaCore.ts) scores these two
 * lowest on SoundMon testmod.bp3 (folded 0.75) and SidMon 1 anarchy.sid1 (0.81). This test reads them time-aligned,
 * the method of futureComposerGridIsPaulaPitch.test.ts: each grid note's start tick comes from the grid itself (rows x
 * ticks per row, speed from the grid's Fxx cells), plus one start offset per song fitted once (0..600 ms). The pitch
 * Paula plays is the voice's last AUDxPER write inside that 20 ms tick (SoundMon2.0.s bpmusic rewrites the old or LFO
 * period first, bpnext writes the new note last), named by periodToPitch (428 = C-2), which is
 * the scale soundedGridNote returns (typed note + layout playTranspose; SidMon 1 plus its constant display shift). Grid channel k is Paula voice k.
 * Per (voice, instrument) either the pitch equals the grid's sounded note, or the instrument plays fixed pitches (the
 * same grid note always sounds the same pitch: the grid still drives it).
 * Negative control: on notes that change the voice's grid note, the same reading one row early loses most matches.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { openUade, PaulaSession, PAULA_CHUNK, PAULA_REG, type PaulaLogModule } from './gridOracle';
import { soundedGridNote } from '@/engine/uade/soundedGridNote';
import { periodToPitch } from '@/lib/amiga/periodNotes';
import { SM1_DISPLAY_SHIFT } from '@/engine/uade/encoders/SidMon1Encoder';
import type { TrackerSong } from '@/engine/TrackerReplayer';

const SONGS = 'public/data/songs';
const SECONDS = 30;
const TICK_MS = 20;
const CHUNK_MS = (PAULA_CHUNK / 44100) * 1000;
const ab = (b: Uint8Array): ArrayBuffer => b.slice().buffer as ArrayBuffer;

interface Case {
  rel: string;
  parse: (b: Uint8Array, n: string) => Promise<TrackerSong>;
  /** 50 Hz ticks a grid row lasts at grid speed s (initialSpeed or an Fxx param). */
  ticks: (s: number) => number;
  /** Constant grid display shift over the Paula pitch name (SidMon 1 shows notes two octaves up, SM1_DISPLAY_SHIFT). */
  shift: number;
}
const soundMon = async (b: Uint8Array, n: string) => (await import('@/lib/import/formats/SoundMonParser')).parseSoundMonFile(ab(b), n);
const sidMon1 = async (b: Uint8Array, n: string) => (await import('@/lib/import/formats/SidMon1Parser')).parseSidMon1File(ab(b), n);
const CASES: Case[] = [
  { rel: 'bp-soundmon-3/testmod.bp3', parse: soundMon, ticks: (s) => s, shift: 0 },
  { rel: 'bp-soundmon-2/nicktune1.bp', parse: soundMon, ticks: (s) => s, shift: 0 },
  // initialSpeed is already header + 1; an effect-2 param p is the player's speed, a row lasts p + 1 ticks (sidmon1.c:1187).
  { rel: 'sidmon-1/anarchy.sid1', parse: sidMon1, ticks: (s) => s, shift: SM1_DISPLAY_SHIFT },
];

interface GridNote { tick: number; note: number; instrument: number; fx: string; arp?: number[] }

let mod: PaulaLogModule;
beforeAll(async () => { mod = await openUade(); });
afterAll(() => { try { mod._uade_wasm_cleanup(); } catch { /* ignore */ } });

describe('SoundMon / SidMon 1: every grid note starts at the pitch Paula plays', () => {
  it.each(CASES)('$rel', async ({ rel, parse, ticks, shift }) => {
    const name = rel.split('/').pop()!;
    const bytes = new Uint8Array(readFileSync(join(process.cwd(), SONGS, rel)));
    const song = await parse(bytes, name);
    const layout = song.uadePatternLayout ?? song.uadeVariableLayout;
    const sidmon = rel.startsWith('sidmon');

    const grid: GridNote[][] = [[], [], [], []];
    const current = [0, 0, 0, 0];
    let tick = 0;
    let rowTicks = ticks(song.initialSpeed);
    for (const p of song.songPositions) {
      const pat = song.patterns[p];
      for (let row = 0; row < pat.length; row++) {
        for (const c of pat.channels) {
          const r = c.rows[row];
          if (r.effTyp === 0x0f && r.eff > 0 && r.eff < 0x20) rowTicks = sidmon ? r.eff + 1 : r.eff;
        }
        pat.channels.forEach((c, ch) => {
          const r = c.rows[row];
          // SidMon 1 bend rows (sidmon1.c case default): the player sets the row-note period, then the bend
          // (bendSpeed 0x17+) moves it fast; the sampled write reads 10-14 semitones low. Row note is played, so skip.
          const bend = sidmon && r.effTyp === 0x03;
          if (ch < 4 && r.instrument > 0) current[ch] = r.instrument;
          const arp = sidmon ? song.instruments.find((i) => i.id === current[ch])?.sidmon1?.arpeggio : undefined;
          if (ch < 4 && r.note > 0 && r.note < 97 && !bend) grid[ch].push({ tick, note: soundedGridNote(layout, r.note, p, row, ch), instrument: r.instrument, fx: `${r.effTyp}:${r.eff}/${rowTicks}`, arp });
        });
        tick += rowTicks;
      }
    }

    const periods: Array<Array<[number, number]>> = [[], [], [], []];
    const session = new PaulaSession(mod, bytes, name);
    const feed = (ws: ReturnType<PaulaSession['drain']>): void => {
      for (const w of ws) if (w.voice < 4 && w.reg === PAULA_REG.PER && w.value >= 100) periods[w.voice].push([((w.frame ?? session.chunks * PAULA_CHUNK) / 44100) * 1000, w.value]);
    };
    feed(session.drain());
    for (let f = 0; f < 44100 * SECONDS; f += PAULA_CHUNK) { const ws = session.step(); if (!ws) break; feed(ws); }
    session.close();
    const endMs = session.chunks * CHUNK_MS;

    const startPitch = (v: number, t: number): number | null => {
      const hit = periods[v].filter(([ms]) => ms >= t && ms < t + TICK_MS).at(-1);
      return hit ? periodToPitch(hit[1]) + shift : null;
    };
    // SidMon 1 (sidmon1.c run_voice: play_row, then run_arpeggio in the same tick, one period write): the write is
    // period(note + arpeggio[i]) with i stepped every tick and never reset on a note (sidmon1.c:329), so a note's first
    // write can be an arpeggio step. The played note is the one base b with heard[k] = b + arpeggio[(phase + k) & 15]
    // on every tick until the voice's next note (at most 16); no single such b keeps the first write.
    const notePitch = (v: number, n: GridNote, next: number | undefined, offset: number): number | null => {
      const first = startPitch(v, n.tick * TICK_MS + offset);
      const arp = n.arp;
      if (first === null || !arp?.some((s) => s !== 0)) return first;
      const heard = Array.from({ length: Math.min(16, (next ?? n.tick + 16) - n.tick) }, (_, k) => startPitch(v, (n.tick + k) * TICK_MS + offset));
      const bases = new Set<number>();
      for (let phase = 0; phase < 16; phase++) {
        const b = new Set(heard.flatMap((h, k) => (h === null ? [] : [h - arp[(phase + k) & 15]])));
        if (b.size === 1) bases.add([...b][0]);
      }
      return bases.size === 1 ? [...bases][0] : first;
    };
    const read = (offset: number) => grid.map((notes, v) => notes
      .map((n, i) => ({ ...n, heard: notePitch(v, n, notes[i + 1]?.tick, offset) }))
      .filter((n) => n.tick * TICK_MS + offset + TICK_MS < endMs));
    const exact = (r: ReturnType<typeof read>) => r.flat().filter((n) => n.heard === n.note).length;

    let offset = 0;
    for (let o = 0; o <= 600; o += CHUNK_MS) if (exact(read(o)) > exact(read(offset))) offset = o;
    const notes = read(offset);
    const total = notes.flat().length;
    expect(total, 'grid notes compared').toBeGreaterThan(20);

    const rows: string[] = [];
    const misses: string[] = [];
    const weak: Array<[string, number]> = [];
    for (let v = 0; v < 4; v++) {
      for (const ins of [...new Set(notes[v].map((n) => n.instrument))]) {
        const own = notes[v].filter((n) => n.instrument === ins);
        const ex = own.filter((n) => n.heard === n.note).length / own.length;
        const byNote = new Map<number, Map<number | null, number>>();
        for (const n of own) {
          const m = byNote.get(n.note) ?? new Map<number | null, number>();
          m.set(n.heard, (m.get(n.heard) ?? 0) + 1);
          byNote.set(n.note, m);
        }
        const consistent = [...byNote.values()].reduce((s, m) => s + Math.max(...m.values()), 0) / own.length;
        rows.push(`v${v} i${ins} n=${own.length} exact ${ex.toFixed(2)} consistent ${consistent.toFixed(2)}`);
        for (const n of own) if (n.heard !== n.note && misses.length < 60) misses.push(`v${v} i${ins} t${n.tick} grid ${n.note} heard ${n.heard} fx ${n.fx}`);
        if (ex < 0.9) weak.push([`${name} voice ${v} instrument ${ins}: same grid note, same pitch`, consistent]);
      }
    }
    const changes = (r: ReturnType<typeof read>) => r.flatMap((vn) => vn.filter((n, i) => n.heard === n.note && (i === 0 || vn[i - 1].note !== n.note))).length;
    const share = changes(notes);
    const early = changes(read(offset - ticks(song.initialSpeed) * TICK_MS));
    console.log(`GRIDPITCH ${name} | offset ${offset} ms | notes ${total} | exact ${(exact(notes) / total).toFixed(2)} | note changes exact ${share}, one row early ${early} | ${rows.join(' ; ')} | misses ${misses.join(', ')}`);
    for (const [what, c] of weak) expect(c, what).toBeGreaterThanOrEqual(0.9);
    expect(share, `${name}: note changes compared`).toBeGreaterThan(5);
    expect(early, `${name}: one row early reads worse`).toBeLessThan(share / 2);
  }, 600_000);
});
