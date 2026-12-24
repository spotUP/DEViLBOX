/**
 * Sound Images (.tw): the grid of every local song the C player (third-party/nuade/players/soundimages, the driver
 * itself in C) knows, compared with that player on every tick: the note each voice holds, the instrument each note
 * starts with, and the row it starts on. The cells hold the typed note, so the transpose the layout reports is added
 * here, and the result is looked up in the module's own period table as the driver does (index & 63 or & 127; entries behind the
 * 36 periods are the code that follows, which sound-effect songs really play).
 *
 * The player names a note by the period it starts with. The bend command (89, off with 8A; 8B/8C in future basketball-3,
 * 8A/8B in shinobi: the one command with five operands and the one behind it) adds its first operand word
 * to that period; it stays a command in the grid, so its offset is added here from the stream.
 *
 * Not seen by this comparison: a note that starts again on the pitch already held.
 */
import { describe, expect, it } from 'vitest';
import { readdirSync } from 'node:fs';
import { NuadeHeadless } from '@/engine/nuade/nuadeHeadless';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { expectPlayerSample, gridInstrumentsMissing, samplers, songFile } from '../../__tests__/helpers/playerInstruments';
import { exportTonyWilliams } from '@lib/export/TonyWilliamsExporter';
import { songTickGrid } from '@engine/replayer/tickGridFollow';
import { gridRowSpan } from '@/lib/tracker/tickGridPosition';
import { walkTonyWilliams } from '../tonyWilliamsWalk';
import { parseTonyWilliamsFile } from '../TonyWilliamsParser';
import { loadUADEModule, refreshHeap, type UADEModule } from '../../../../../tools/uade-audit/uadeRenderCore';
import playerSamples from './fixtures/soundImagesPlayerSamples.json';

const RATE = 48000;
const TICK_FRAMES = RATE * 14187 / 709379; // the driver's 50 Hz vertical blank
const DIR = 'public/data/songs/sound-images';
/** The one song of the Generation 2 driver: three voices, 16 fine-tuned periods a semitone, a step on 137 of 250 ticks. */
const GEN2 = '- unknown/warinthegulf.tw';
const FILES = readdirSync(DIR, { recursive: true }).map(String).filter((f) => f.endsWith('.tw')).sort();

/** nuade_period_to_note: the player's name for a period (856 = 12); it reads bent and out-of-table periods too. */
const playerNote = (period: number): number => (period === 0 ? -1 : Math.max(0, 12 + Math.round(12 * Math.log2(856 / period))));

function periodTable(b: Uint8Array): number[] {
  const u16 = (o: number): number => (b[o]! << 8) | b[o + 1]!;
  for (let i = 0; i < 0x1000; i += 2) if (u16(i) === 856 && u16(i + 2) === 808) return Array.from({ length: 128 }, (_, k) => u16(i + 2 * k));
  throw new Error('no period table');
}

/** Generation 2: the words at 0x4de, 16 a semitone; the instrument entry (16 bytes from 0xe7c) holds which of them at +14. */
function gen2Period(b: Uint8Array, index: number, instrument: number): number {
  const view = new DataView(b.buffer, b.byteOffset);
  return view.getUint16(0x4de + 2 * (index * 16 + view.getUint16(0xe7c + 16 * instrument + 14)));
}

/** Period offset of the bend command in force at each note start, by voice and tick. */
function bends(bytes: Uint8Array, sub: number): Map<string, number> {
  const at = new Map<string, number>();
  const now = new Map<number, number>();
  const { events, info } = walkTonyWilliams(bytes, sub)!;
  const bendOp = [...info.cmds!].find(([, c]) => c.len === 5)?.[0] ?? 0x89;
  for (const e of events) {
    const { op, args } = e.cmd;
    if (op === bendOp) {
      if (args.length !== 5) throw new Error('bend command without its 5 operands');
      now.set(e.channel, (args[1]! << 8) | args[0]!);
    } else if (op === bendOp + 1) now.delete(e.channel);
    else if (op < 0x80) at.set(`${e.channel}/${e.tick}`, now.get(e.channel) ?? 0);
  }
  return at;
}

interface Result { ticks: number; notes: number; bad: string[] }

function compare(h: NuadeHeadless, bytes: Uint8Array, song: TrackerSong, sub: number): Result {
  if (!h.start(sub)) throw new Error(`subsong ${sub} does not start`);
  const { info } = walkTonyWilliams(bytes, sub)!;
  const gen2 = info.dialect === 2;
  const table = gen2 ? [] : periodTable(bytes);
  const bend = gen2 ? new Map<string, number>() : bends(bytes, sub);
  const layout = song.uadeVariableLayout!;
  const noteMask = gen2 ? 63 : info.noteMask!;
  let step = 0;
  const held = Array.from({ length: song.numChannels }, () => ({ note: -1, instrument: -1 }));
  const out: Result = { ticks: 0, notes: 0, bad: [] };
  let frame = 0;
  for (const [pi, p] of song.patterns.entries()) for (let r = 0; r < p.length; r++) {
    const starts = p.channels.map((c, ch) => {
      const x = c.rows[r]!;
      if (x.instrument) held[ch]!.instrument = x.instrument - 1;
      if (!x.note) return false;
      const index = (x.note - 13 + layout.playTranspose!(pi, r, ch)) & noteMask;
      const period = gen2 ? gen2Period(bytes, index, held[ch]!.instrument) : table[index]!;
      held[ch]!.note = playerNote((period + (bend.get(`${ch}/${step}`) ?? 0)) & 0xffff);
      out.notes++;
      return true;
    });
    step++;
    for (let t = layout.rowTicks?.[pi]![r] ?? song.initialSpeed; t > 0; t--, out.ticks++) {
      const mid = Math.round((out.ticks + 0.5) * TICK_FRAMES);
      const ended = (h.render(mid - frame).flags & 2) !== 0;
      frame = mid;
      const v = h.snapshot(frame)!.voices;
      held.forEach((w, ch) => {
        const at = `${sub}: tick ${out.ticks} voice ${ch}`;
        if (v[ch]!.note !== w.note) out.bad.push(`${at} grid note ${w.note}, player ${v[ch]!.note}${ended ? ' (ended)' : ''}`);
        if (starts[ch] && w.instrument >= 0 && v[ch]!.instrument !== w.instrument) out.bad.push(`${at} grid instrument ${w.instrument}, player ${v[ch]!.instrument}`);
      });
    }
  }
  return out;
}

async function open(file: string): Promise<{ h: NuadeHeadless; bytes: Uint8Array }> {
  const bytes = songFile(`sound-images/${file}`);
  const h = await NuadeHeadless.create(RATE);
  h.clearFiles();
  h.open(bytes, file.split('/').pop()!, 'soundimages');
  return { h, bytes };
}

describe('Sound Images grid against the player, tick by tick', () => {
  it.each(FILES)('%s: every subsong', async (file) => {
    const { h, bytes } = await open(file);
    try {
      const lines: string[] = [];
      let notes = 0;
      let ticks = 0;
      for (let s = 0; s < h.subsongCount; s++) {
        const song = await parseTonyWilliamsFile(bytes.slice().buffer, file, s);
        const r = compare(h, bytes, song, s);
        notes += r.notes;
        ticks += r.ticks;
        if (r.bad.length) lines.push(`${r.bad.length} of ${r.ticks} ticks x voices: ${r.bad.slice(0, 4).join(' | ')}`);
      }
      if (process.env.SI_LOG) console.log(`PROOF ${file}: ${h.subsongCount} songs, ${ticks} ticks, ${notes} notes`);
      expect(lines).toEqual([]);
      expect(notes).toBeGreaterThan(0);
    } finally { h.close(); }
  }, 120000);

  it('one changed grid note is reported', async () => {
    const { h, bytes } = await open('Tony Williams/smash tv.tw');
    try {
      const song = await parseTonyWilliamsFile(bytes.slice().buffer, 'smash tv.tw', 0);
      const cell = song.patterns[0]!.channels.flatMap((c) => c.rows).find((x) => x.note > 0)!;
      cell.note += 1;
      expect(compare(h, bytes, song, 0).bad.length).toBeGreaterThan(0);
    } finally { h.close(); }
  }, 120000);

  // One song per driver: the instrument command (C0-DF or D0-DF), the end-note byte and the row lengths differ.
  // Subsongs with a block played once: a note in a repeated block would sound in every repeat, so the exporter refuses it.
  // The last three were known drivers whose player refused the grown file: the samples had moved.
  it.each([['judge dredd', 4], ['nevermind', 0], ['nevermind ingame', 3], ['shinobi', 1], ['future basketball-3', 3], ['int ice hockey-2', 1],
    ['int ice hockey-1', 0], ['super monaco gp-2', 0], ['future basketball-2', 3]] as const)('%s subsong %i: a note typed into a held note plays on that row', async (name, sub) => {
    const file = `Tony Williams/${name}.tw`;
    const { h, bytes } = await open(file);
    try {
      const song = await parseTonyWilliamsFile(bytes.slice().buffer, file, sub);
      song.fileSubsongs = { count: sub + 1, current: sub, fileName: file };
      let written: Uint8Array | null = null;
      search: for (const p of song.patterns) for (const c of p.channels) for (let r = 1; r < p.length; r++) {
        const cell = c.rows[r]!;
        if (cell.note || cell.effTyp || !c.rows[r - 1]!.note) continue;
        cell.note = c.rows[r - 1]!.note + 1;
        const out = await exportTonyWilliams(song);
        if (out.warnings.length === 0) { written = new Uint8Array(await out.data.arrayBuffer()); break search; }
        cell.note = 0;
      }
      if (!written) expect.fail('no row takes a note');
      expect(written.length).toBeGreaterThan(bytes.length);
      h.clearFiles();
      h.open(written, `${name}.tw`, 'soundimages');
      const r = compare(h, written, song, sub);
      expect(r.ticks).toBeGreaterThan(20);
      expect(r.bad).toEqual([]);
    } finally { h.close(); }
  }, 120000);

  it('int ice hockey-2: the playhead skips the calls the driver sleeps through', async () => {
    const song = await parseTonyWilliamsFile(songFile('sound-images/Tony Williams/int ice hockey-2.tw').slice().buffer, 'int ice hockey-2.tw', 0);
    // two driver ticks a row, no tick on every fourth call
    expect([0, 1, 2, 3, 4, 8].map((row) => gridRowSpan(songTickGrid(song), 0, row).from)).toEqual([0, 2, 5, 8, 10, 21]);
  });

  it('warinthegulf: the playhead steps when the driver\'s accumulator does', async () => {
    const song = await parseTonyWilliamsFile(songFile(`sound-images/${GEN2}`).slice().buffer, 'warinthegulf.tw', 0);
    // from 249, 137 more every tick, a step at 250; the song ends on tick 7708
    const steps: number[] = [];
    for (let t = 0, sum = 249; t < 7708; t++) if ((sum += 137) >= 250) { sum -= 250; steps.push(t); }
    const rows = song.patterns.flatMap((p, pi) => Array.from({ length: p.length }, (_, row) => gridRowSpan(songTickGrid(song), pi, row).from));
    expect(rows).toEqual(steps);
  });

  it('warinthegulf: a voice that jumps back keeps its notes to the end of the song', async () => {
    const song = await parseTonyWilliamsFile(songFile(`sound-images/${GEN2}`).slice().buffer, 'warinthegulf.tw', 0);
    // voice 0 repeats its last block of 96 steps from step 3456 on (command 8B), the second voice ends at 4224
    const notes = song.patterns.flatMap((p) => p.channels[0]!.rows.map((x) => x.note));
    expect(notes.length).toBe(4224);
    expect(notes.slice(3456, 3552).some((n) => n > 0)).toBe(true);
    for (let at = 3552; at < 4224; at += 96) expect(notes.slice(at, at + 96)).toEqual(notes.slice(3456, 3552));
  });
});

type LogModule = UADEModule & {
  _uade_wasm_enable_paula_log(on: number): void;
  _uade_wasm_get_paula_log4(out: number, max: number): number;
};
interface UadeStart { tick: number; address: number; words: number }
interface UadeWrite { frame: number; ch: number; reg: number; value: number }
interface UadeSong { periods: number[][]; volumes: number[][]; writes: UadeStart[][]; log: UadeWrite[] }

/** The Paula registers the 68k driver writes in UADE. It writes every period and volume at the end of each tick. */
async function uadeRegisters(bytes: Uint8Array, name: string, sub: number, seconds: number): Promise<UadeSong> {
  const mod = await loadUADEModule() as LogModule;
  expect(mod._uade_wasm_init(44100)).toBe(0);
  const data = mod._malloc(bytes.length);
  const hint = mod._malloc(64);
  const ring = mod._malloc(512 * 16);
  const [left, right] = [mod._malloc(256), mod._malloc(256)];
  refreshHeap(mod);
  mod.HEAPU8.set(bytes, data);
  mod.HEAPU8.set(new TextEncoder().encode(`${name}\0`), hint);
  mod._uade_wasm_set_one_subsong(1);
  expect(mod._uade_wasm_load(data, bytes.length, hint)).toBe(0);
  mod._uade_wasm_set_subsong(mod._uade_wasm_get_subsong_min() + sub);
  mod._uade_wasm_enable_paula_log(1);
  const lists = <T>(): T[][] => [[], [], [], []];
  const out: UadeSong = { periods: lists(), volumes: lists(), writes: lists(), log: [] };
  const high = [0, 0, 0, 0];
  for (let f = 0; f < 44100 * seconds; f += 64) {
    if (mod._uade_wasm_render(left, right, 64) <= 0) break;
    const n = mod._uade_wasm_get_paula_log4(ring, 512);
    refreshHeap(mod);
    const words = new Uint32Array(mod.HEAPU8.buffer, ring, n * 4);
    for (let i = 0; i < n; i++) {
      const [ch, reg, value] = [words[i * 4]! >>> 24, (words[i * 4]! >>> 16) & 0xff, words[i * 4]! & 0xffff];
      out.log.push({ frame: words[i * 4 + 3]!, ch, reg, value });
      if (reg === 0) high[ch] = value;
      else if (reg === 1) out.writes[ch]!.push({ tick: out.periods[ch]!.length, address: high[ch]! * 65536 + value, words: 0 });
      else if (reg === 2) out.writes[ch]!.at(-1)!.words = value;
      else if (reg === 3) out.periods[ch]!.push(value);
      else if (reg === 4) out.volumes[ch]!.push(value);
    }
  }
  return out;
}

describe('chuckie egg 2 on the C player against its own 68k driver in UADE', () => {
  // The fourth channel's repeat pointer and length are left out: the driver's interrupt tests that channel in d0, which
  // it never sets (btst #10,d0 at $6a), so the moment of that write depends on the code the interrupt met.
  // On the other three the driver sets DMACON before it clears INTREQ, so it can lose the first interrupt of a note; the
  // repeat then comes when the sample has played once more, or never. Only the values of the repeat are compared.
  it.each([0, 1, 2, 3, 4, 5])('subsong %i: volume every tick, note, sample and repeat of every start', async (sub) => {
    const name = 'chuckie egg 2.tw';
    const { h, bytes } = await open(`Tony Williams/${name}`);
    try {
      const u = await uadeRegisters(bytes, name, sub, 20);
      const view = new DataView(bytes.buffer, bytes.byteOffset);
      // the sample table at $63e: address and length in words, then the same for the repeat; addresses count from $4
      const entry = (i: number, at: number): string => `${view.getUint32(0x63e + 12 * i + at) + 4}/${view.getUint16(0x63e + 12 * i + at + 4)}`;
      const load = 0x26000; // where UADE's memory holds this module
      expect(h.start(sub)).toBe(true);
      const ticks = u.periods[0]!.length - 1; // the last one may be cut
      const bad: string[] = [];
      let frame = 0;
      let starts = 0;
      const last = [-1, -1, -1, -1];
      const startedAt = [-9, -9, -9, -9];
      for (let t = 0; t < ticks; t++) {
        const mid = Math.round((t + 0.5) * TICK_FRAMES);
        h.render(mid - frame);
        frame = mid;
        h.snapshot(frame)!.voices.forEach((v, ch) => {
          const volume = Math.min(63, Math.round(v.volume * 64)); // UADE logs 64 as 63
          if (volume !== u.volumes[ch]![t]) bad.push(`tick ${t} voice ${ch} volume ${volume}, UADE ${u.volumes[ch]![t]}`);
          for (const w of u.writes[ch]!.filter((x) => x.tick === t)) {
            const got = `${w.address - load}/${w.words}`;
            // the wave's repeat is the wave itself: a write one tick after its start is that repeat
            if (startedAt[ch] === t - 1 && got === entry(last[ch]!, 6)) continue;
            if (got === entry(v.instrument, 0)) {
              starts++;
              startedAt[ch] = t;
              last[ch] = v.instrument;
              if (v.note !== playerNote(u.periods[ch]![t]!)) bad.push(`tick ${t} voice ${ch} note ${v.note}, UADE period ${u.periods[ch]![t]}`);
            } else if (ch < 3 && got !== entry(last[ch]!, 6)) bad.push(`tick ${t} voice ${ch} instrument ${v.instrument}, UADE plays ${got}`);
          }
        });
      }
      if (process.env.SI_LOG) console.log(`PROOF UADE ${name} ${sub}: ${ticks} ticks, ${starts} starts`);
      expect(bad).toEqual([]);
      expect(starts).toBeGreaterThan(5);
    } finally { h.close(); }
  }, 120000);
});

describe('warinthegulf on the C player against its own 68k driver in UADE', () => {
  // This driver too sets DMACON before it clears INTREQ, so a repeat can come late or never: only its values are compared.
  it('volume every tick, period, note and sample of every start, to the end of the song', async () => {
    const { h, bytes } = await open(GEN2);
    try {
      const u = await uadeRegisters(bytes, 'warinthegulf.tw', 0, 160);
      const view = new DataView(bytes.buffer, bytes.byteOffset);
      // the sample entries: address and length in words, then the same for the repeat; addresses count from a5 = $28
      const entry = (i: number, at: number): string => `${view.getUint32(0xe7c + 16 * i + at) + 0x28}/${view.getUint16(0xe7c + 16 * i + at + 4)}`;
      const load = 0x26000; // where UADE's memory holds this module
      const uadeTick = 44100 * 14188 / 709379; // UADE's CIA counts one more than the C player's
      const tickOf = (w: UadeWrite): number => Math.floor((w.frame - u.log[0]!.frame + 200) / uadeTick);
      expect(h.start(0)).toBe(true);
      const bad: string[] = [];
      const volume = [0, 0, 0];
      const high = [0, 0, 0];
      const address = [0, 0, 0];
      const playing = [-1, -1, -1];
      const due = [-1, -1, -1]; // the note whose period comes with the voice's next step
      let [frame, at, starts, repeats] = [0, 0, 0, 0];
      for (let t = 0; t < 7708; t++) {
        const mid = Math.round((t + 0.5) * TICK_FRAMES);
        h.render(mid - frame);
        frame = mid;
        const voices = h.snapshot(frame)!.voices;
        for (; at < u.log.length && tickOf(u.log[at]!) <= t; at++) {
          const { ch, reg, value } = u.log[at]!;
          if (ch > 2) { bad.push(`tick ${t}: UADE writes voice ${ch}`); continue; }
          if (reg === 0) high[ch] = value;
          else if (reg === 1) address[ch] = high[ch]! * 65536 + value - load;
          else if (reg === 2) {
            const got = `${address[ch]}/${value}`;
            const v = voices[ch]!;
            if (got === entry(v.instrument, 0)) {
              starts++;
              playing[ch] = v.instrument;
              due[ch] = v.note;
            } else if (playing[ch]! >= 0 && got === entry(playing[ch]!, 6)) repeats++;
            else bad.push(`tick ${t} voice ${ch} instrument ${v.instrument}, UADE plays ${got}`);
          } else if (reg === 3 && due[ch]! >= 0) {
            if (due[ch] !== playerNote(value)) bad.push(`tick ${t} voice ${ch} note ${due[ch]}, UADE period ${value}`);
            due[ch] = -1;
          } else if (reg === 4) volume[ch] = value;
        }
        volume.forEach((w, ch) => {
          const got = Math.min(63, Math.round(voices[ch]!.volume * 64)); // UADE logs 64 as 63
          if (got !== w) bad.push(`tick ${t} voice ${ch} volume ${got}, UADE ${w}`);
        });
      }
      if (process.env.SI_LOG) console.log(`PROOF UADE warinthegulf: 7708 ticks, ${starts} starts, ${repeats} repeats`);
      expect(bad).toEqual([]);
      expect(starts).toBe(1119);
    } finally { h.close(); }
  }, 240000);
});

/** File to [instrument, bytes, loop start, loop bytes, md5]: the C player's own sample export (si_sample_pcm). */
const SAMPLES = playerSamples as unknown as Record<string, [number, number, number, number, string][]>;

describe('Sound Images samples are the ones the player uses', () => {
  it.each(Object.keys(SAMPLES))('%s: every subsong', async (file) => {
    const bytes = songFile(`sound-images/${file}`);
    const rows = SAMPLES[file]!;
    const first = await parseTonyWilliamsFile(bytes.slice().buffer, file, 0);
    for (let s = 0; s < (first.fileSubsongs?.count ?? 1); s++) {
      const song = s === 0 ? first : await parseTonyWilliamsFile(bytes.slice().buffer, file, s);
      for (const inst of samplers(song)) {
        const row = rows.find(([id]) => id === inst.id);
        if (!row) expect.fail(`song ${s}: the player has no sample ${inst.id}`);
        // the format stores no names
        expectPlayerSample(song, [...row, inst.name]);
      }
      // an instrument without a sample must be one the player has no sample for either
      expect(gridInstrumentsMissing(song).filter((id) => rows.some((r) => r[0] === id)), `song ${s}`).toEqual([]);
    }
  }, 60000);
});
