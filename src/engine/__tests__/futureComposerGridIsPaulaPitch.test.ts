/**
 * Future Composer: the grid note is the pitch Paula plays when the note starts.
 *
 * The order-based walk (reverifiedGridsArePlayersWalk, reader tools/uade-audit/gridVsPaulaCore.ts)
 * cannot see FC's synth voices: FC rewrites AUDxLC on every tick (wave-cycling macros, E4) and
 * moves the period every tick (vibrato, EA pitch bend), so the reader logs a "note-on" per tick at
 * the drifting pitch and the real note changes drown in it (starglide1 voice 0: thirty pitch-13
 * note-ons in 20 s while Paula moves 856 -> 960 at the second grid note). That is a reader blind
 * spot, not what Paula plays.
 *
 * This reading is time-aligned instead: each grid note's start time comes from the grid itself
 * (rows x the speed the grid carries as Fxx on channel 3 row 0, 50 Hz ticks), plus one start
 * offset per song (UADE starts the song after its init ticks; fitted once, 0..600 ms). The pitch
 * Paula plays is the voice's first AUDxPER write inside that tick. Per instrument either
 *  - the pitch equals the grid's sounded note (typed note + playTranspose, soundedGridNote), or
 *  - the instrument plays fixed pitches (an absolute frequency-macro transpose, the drum class):
 *    then the same grid note always sounds the same pitch (the grid still drives it).
 * Negative control: on notes that change the voice's grid note, the same reading one row early must lose most exact matches.
 * Write times come from each log entry's emulated output frame, not the 10 ms drain chunk: chunk stamps jitter by a
 * chunk under UADE's render bursts and put the previous tick's period in the window (adept arpeggio, starglide1 E1 macro).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { openUade, PaulaSession, PAULA_CHUNK, PAULA_REG, type PaulaLogModule } from './gridOracle';
import { soundedGridNote } from '@/engine/uade/soundedGridNote';

const SONGS = 'public/data/songs';
const PATHS = ['future-composer-1.3/adept.smod', 'future-composer-1.3/commando.smod', 'future-composer-1.4/anthrox.fc', 'future-composer-1.4/starglide1.fc'];
const SECONDS = 30;
const TICK_MS = 20;
/** The log's time grain: 441-frame chunks = 10 ms. */
const CHUNK_MS = (PAULA_CHUNK / 44100) * 1000;

interface GridNote { tick: number; note: number; instrument: number }

/** FC period -> XM note, the inverse of FCNotes' table lookup (856 = C-2 = 25). */
const periodToFcNote = (p: number): number => Math.round(12 * Math.log2(3424 / p)) + 1;

let mod: PaulaLogModule;
beforeAll(async () => { mod = await openUade(); });
afterAll(() => { try { mod._uade_wasm_cleanup(); } catch { /* ignore */ } });

describe('Future Composer: every grid note starts at the pitch Paula plays', () => {
  it.each(PATHS)('%s', async (rel) => {
    const name = rel.split('/').pop()!;
    const bytes = new Uint8Array(readFileSync(join(process.cwd(), SONGS, rel)));
    const { parseFCFile } = await import('@/lib/import/formats/FCParser');
    const song = parseFCFile(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, name);
    const layout = song.uadePatternLayout ?? song.uadeVariableLayout;

    // Grid notes with their start tick, speed read from the grid (Fxx at channel 3 row 0).
    const grid: GridNote[][] = [[], [], [], []];
    let tick = 0;
    let speed = song.initialSpeed;
    for (const p of song.songPositions) {
      const pat = song.patterns[p];
      const head = pat.channels[3].rows[0];
      if (head.effTyp === 0x0f && head.eff > 0) speed = head.eff;
      else if (head.effTyp2 === 0x0f && head.eff2 > 0) speed = head.eff2;
      for (let row = 0; row < pat.length; row++) {
        pat.channels.forEach((c, ch) => {
          const r = c.rows[row];
          if (ch < 4 && r.note > 0 && r.note < 97) grid[ch].push({ tick: tick + row * speed, note: soundedGridNote(layout, r.note, p, row, ch), instrument: r.instrument });
        });
      }
      tick += pat.length * speed;
    }

    // Every period write per voice, timed by the chunk it was logged in.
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
      const hit = periods[v].find(([ms]) => ms >= t && ms < t + TICK_MS);
      return hit ? periodToFcNote(hit[1]) : null;
    };
    const read = (offset: number) => grid.map((notes, v) => notes
      .filter((n) => n.tick * TICK_MS + offset + TICK_MS < endMs)
      .map((n) => ({ ...n, heard: startPitch(v, n.tick * TICK_MS + offset) })));
    const exact = (r: ReturnType<typeof read>) => r.flat().filter((n) => n.heard === n.note).length;

    let offset = 0;
    for (let o = 0; o <= 600; o += CHUNK_MS) if (exact(read(o)) > exact(read(offset))) offset = o;
    const notes = read(offset);
    const total = notes.flat().length;
    expect(total, 'grid notes compared').toBeGreaterThan(20);

    // Per (voice, instrument): exact, or fixed pitches the grid note still selects.
    const rows: string[] = [];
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
        if (ex < 0.9) expect(consistent, `${name} voice ${v} instrument ${ins}: same grid note, same pitch`).toBeGreaterThanOrEqual(0.9);
      }
    }
    // Negative control on notes that change the voice's grid note: read one row early, Paula still plays the old note.
    // (A late read cannot discriminate: a held or repeated note still sounds a row later; starglide1 repeats one note.)
    const changes = (r: ReturnType<typeof read>) => r.flatMap((vn) => vn.filter((n, i) => n.heard === n.note && (i === 0 || vn[i - 1].note !== n.note))).length;
    const share = changes(notes);
    const early = changes(read(offset - song.initialSpeed * TICK_MS));
    console.log(`FC ${name} | offset ${offset} ms | notes ${total} | exact ${(exact(notes) / total).toFixed(2)} | note changes exact ${share}, one row early ${early} | ${rows.join(' ; ')}`);
    expect(share, `${name}: note changes compared`).toBeGreaterThan(5);
    expect(early, `${name}: one row early reads worse`).toBeLessThan(share / 2);
  }, 600_000);
});
