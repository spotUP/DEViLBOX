/**
 * MCMD octave: the grid names a wave by the pitch heard, and a key plays the pitch of the cell with its name.
 * Owner, 2026-12-23, on endless piracy crack intro.mcmd: "when i jam on keys they are one octave low" and "notes in
 * pattern are on octave 1 as well". The names were those of the periods, two octaves low for a 32-byte wave and three
 * for a 16-byte one, and a drum followed the key although the player always plays it at one period.
 * What is heard comes from the real player (third-party/nuade/players/mcmd): the period of each voice, tick by tick.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { NuadeHeadless } from '@/engine/nuade/nuadeHeadless';
import { keyboardPeriod } from '@/engine/keyboardPeriod';
import { samplePlaybackRate } from '@/engine/samplePlaybackRate';
import { exportMcmd } from '@/lib/export/McmdExporter';
import { xmNoteToToneJS } from '@/lib/xmConversions';
import { noteValueToPitch } from '@/lib/tracker/noteValue';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';
import { parseMcmdFile } from '../formats/MCMDParser';

const CLOCK = 3546895;
const DIR = 'public/data/songs/mcmd/';
const ENDLESS = '- unknown/endless piracy crack intro.mcmd';
const SONGS = [ENDLESS, 'ep-trmonsterbusiness.mcmd', 'Zymox/ep-bbsintro91.mcmd', 'Zymox/ep-crenchantedland.mcmd'];
/** McmdVoice in wasm32: its place, and the sequence value, the loop in words and AUDxPER in it. */
const AT = { size: 520, voices: 56, voiceSize: 116, value: 47, loopWords: 80, period: 94 };
const FRAMES_PER_TICK = (48000 * 14187) / 709379;

const load = (name: string) => {
  const raw = new Uint8Array(readFileSync(DIR + name));
  return { raw, song: parseMcmdFile(raw.slice().buffer, name) };
};
type Tick = { period: number; loop: number; value: number };
type Played = { p: number; r: number; c: number; ticks: Tick[] };

/** Every note of a pass with the ticks it runs in the player. */
async function playedNotes(name: string): Promise<{ song: ReturnType<typeof parseMcmdFile>; notes: Played[] }> {
  const { raw, song } = load(name);
  const nu = await NuadeHeadless.create(48000);
  nu.clearFiles();
  nu.open(raw, name, 'mcmd');
  expect(nu.start(0)).toBe(true);
  const buf = nu.m._malloc(AT.size);
  const notes: Played[] = [];
  const now: Array<Played | undefined> = [];
  let frames = 0, tick = 0;
  // Without the last position: the bytes there are the song end row of the player's own code.
  for (let p = 0; p < song.patterns.length - 1; p++) for (let r = 0; r < song.patterns[p].length; r++) for (let t = 0; t < song.initialSpeed; t++, tick++) {
    const until = Math.round((tick + 0.5) * FRAMES_PER_TICK);
    while (frames < until) frames += nu.render(until - frames, true).frames;
    nu.m._nw_state_read(0, AT.size, buf);
    const s = new DataView(nu.m.HEAPU8.slice(buf, buf + AT.size).buffer);
    for (let c = 0; c < 4; c++) {
      if (t === 0 && song.patterns[p].channels[c].rows[r].note !== 0) notes.push(now[c] = { p, r, c, ticks: [] });
      const v = AT.voices + c * AT.voiceSize;
      now[c]?.ticks.push({ period: s.getUint16(v + AT.period, true), loop: s.getUint16(v + AT.loopWords, true) * 2, value: s.getUint8(v + AT.value) });
    }
  }
  nu.m._free(buf);
  nu.close();
  return { song, notes };
}
/** Grid pitch (C-0 = 1) of a wave of `loop` bytes at a period: A-4 = 440 Hz. */
const heardPitch = ({ period, loop }: Tick) => Math.round(69 + 12 * Math.log2(CLOCK / (period * loop) / 440)) - 11;
const isWave = (t: Tick) => t.loop === 16 || t.loop === 32;

describe('MCMD notes carry the name of the pitch they sound', () => {
  afterEach(() => setGridBaseline(null));

  it.each(SONGS)('%s: the player sounds every wave note at the pitch of its name plus the track transpose', async (name) => {
    const { song, notes } = await playedNotes(name);
    const offBy: Record<string, number> = {};
    let waves = 0;
    for (const { p, r, c, ticks } of notes) {
      if (!ticks.length || !ticks.every((t) => isWave(t) && !(t.value & 0x80))) continue;
      waves++;
      const pitch = noteValueToPitch(song.patterns[p].channels[c].rows[r].note)! + song.uadePatternLayout!.playTranspose!(p, r, c);
      const off = ticks.map((t) => heardPitch(t) - pitch);
      if (!off.includes(0)) offBy[off[off.length - 1]] = (offBy[off[off.length - 1]] ?? 0) + 1;
    }
    console.log(`[mcmd] ${name}: ${waves} wave notes of ${notes.length}`);
    expect(offBy).toEqual({});
    expect(waves).toBeGreaterThan(50);
  }, 180000);

  it('a key plays the pitch of the cell with its name: waves, recorded samples and the fixed drums', async () => {
    const off: string[] = [];
    let drums = 0, compared = 0;
    for (const name of SONGS) {
      const { song, notes } = await playedNotes(name);
      for (const { p, r, c, ticks } of notes) {
        const cell = song.patterns[p].channels[c].rows[r];
        // A key plays the instrument of its number without a track: only cells that stand on an untransposed track compare.
        if (song.uadePatternLayout!.playTranspose!(p, r, c) || song.uadePatternLayout!.playInstrumentTranspose!(p, r, c) || cell.note < 1) continue;
        const inst = song.instruments.find((i) => i.id === cell.instrument);
        if (!inst?.sample || !ticks.length) continue;
        const mod = inst.metadata!.modPlayback!;
        const key = mod.periodMultiplier! / keyboardPeriod(mod, xmNoteToToneJS(cell.note)!, true)!;
        compared++;
        if (mod.fixedPeriod) drums++;
        if (!ticks.some((t) => Math.abs(1200 * Math.log2(CLOCK / t.period / key)) < 15)) off.push(`${name} ${inst.name} note ${cell.note}`);
        expect(samplePlaybackRate(inst, cell.note) * inst.sample.sampleRate!).toBeCloseTo(key, 3);
      }
    }
    console.log(`[mcmd] keys compared ${compared}, drums ${drums}`);
    expect([...new Set(off)]).toEqual([]);
    expect(drums).toBeGreaterThan(20);
  }, 180000);

  it('the owner song: the drum plays period 428 on every key, no wave sits in octave 0 or 1', () => {
    const { song } = load(ENDLESS);
    const mod = song.instruments.find((i) => i.id === 6)!.metadata!.modPlayback!;
    for (const key of ['C1', 'C2', 'A#4']) expect(keyboardPeriod(mod, key, true)).toBe(428);
    const low = song.patterns.flatMap((p) => p.channels.flatMap((c) => c.rows)).filter((c) => c.note !== 0 && c.note < 25);
    expect([...new Set(low.map((c) => c.instrument))]).toEqual([6]); // the drum: its note is a number the player ignores
  });

  it.each(SONGS)('%s: every note encodes back to its byte, an octave up adds 12, and the file saves unchanged', async (name) => {
    const { raw, song } = load(name);
    const layout = song.uadePatternLayout!;
    let notes = 0;
    song.patterns.slice(0, -1).forEach((pat, p) => pat.channels.forEach((ch, c) => ch.rows.forEach((cell, r) => {
      const at = layout.getCellFileOffset!(p, r, c);
      if (at < 0) return;
      const index = raw[at] & 0x7f;
      if (index > 1) expect(cell.note, `hidden note at ${at}`).not.toBe(0);
      if (cell.note === 0) return;
      notes++;
      const stored = raw.slice(at, at + 2);
      expect([...layout.encodeCell(cell, stored, c, p, r)]).toEqual([...stored]);
      // Over an empty note byte the name alone gives the byte.
      expect([...layout.encodeCell(cell, new Uint8Array([stored[0] & 0x80, stored[1]]), c, p, r)]).toEqual([...stored]);
      if (cell.note > 0 && index < 36) expect(layout.encodeCell({ ...cell, note: cell.note + 12 }, stored, c, p, r)[0]).toBe(stored[0] + 12);
    })));
    expect(notes).toBeGreaterThan(100);
    expect(Buffer.compare(Buffer.from((await exportMcmd(song)).data), Buffer.from(raw))).toBe(0);
  });

  it('a note the player cannot sound there keeps its byte and gives the reason', () => {
    const { raw, song } = load(ENDLESS);
    setGridBaseline(baselineOf(song.patterns));
    const layout = song.uadePatternLayout!;
    const p = 0;
    const c = song.patterns[p].channels.findIndex((ch) => ch.rows.some((x) => x.note !== 0 && x.instrument !== 6));
    const r = song.patterns[p].channels[c].rows.findIndex((x) => x.note !== 0 && x.instrument !== 6);
    const at = layout.getCellFileOffset!(p, r, c), stored = raw.slice(at, at + 2);
    const cell = { ...song.patterns[p].channels[c].rows[r], note: 1 }; // C-0: far below the period table for a wave
    expect([...layout.encodeCell(cell, stored, c, p, r)]).toEqual([...stored]);
    expect(layout.effectPatches!(p, r, c, cell).refusal).toMatch(/no C-0/);
  });
});
