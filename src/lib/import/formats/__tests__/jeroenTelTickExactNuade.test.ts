/**
 * Jeroen Tel: the grid is what the player plays. Both local modules run headless in the real player (nuade, id 'jeroentel')
 * for a whole pass and two patterns past the loop. On every tick each voice's note, transpose, instrument and arpeggio list
 * are what the grid says, and on the first tick of a row the slide and the restart of the instrument are.
 *
 * The decoder used to drop a pause that ends a track (13 s of insects_in_space.jt), to take a slide's target for its note and
 * read its note as the next entry, to show the arpeggio number as a volume, and to leave out the stored note 0.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { NuadeHeadless } from '@/engine/nuade/nuadeHeadless';
import { parseJeroenTelFile } from '../JeroenTelParser';
import { cellEffects } from '../cellEffectSlots';
import { JT_FX } from '../commandStreamEffectGlyphs';

const DIR = 'public/data/songs/jeroen-tel/';
/** The song, whether its track lists transpose, whether it slides, the row it goes back to. */
const SONGS = [
  { name: 'insects_in_space.jt', transposes: true, slides: true, loops: false },
  { name: 'stormlord title.jt', transposes: false, slides: false, loops: true },
];
/** JtPlayer / JtVoice (third-party/nuade/include/nuade/players/jeroentel.h) in wasm32. */
const AT = {
  size: 364, counter: 40, voices: 44, voiceSize: 80, note: 3, slideTarget: 4, transpose: 5, arpeggioList: 7, slideSpeed: 8,
  ticks: 16, instrumentArpeggio: 64, displayInstrument: 76,
};
/** JT_TICK_LENGTH / JT_TIMEBASE_HZ in frames at 48 kHz. */
const FRAMES_PER_TICK = (48000 * 14187) / 709379;

async function compare(name: string): Promise<{ wrong: string[]; notes: number; transposed: number; slides: number; restart: number }> {
  const bytes = new Uint8Array(readFileSync(DIR + name));
  const song = await parseJeroenTelFile(bytes.slice().buffer, name);
  const layout = song.uadePatternLayout!;
  const nu = await NuadeHeadless.create(48000);
  nu.clearFiles();
  nu.open(bytes, name, 'jeroentel');
  expect(nu.start(0)).toBe(true);
  expect(nu.m._nw_state_size()).toBeGreaterThanOrEqual(AT.size);
  const buf = nu.m._malloc(AT.size);
  const speed = song.initialSpeed;
  const first = song.uadePlayerFirstTick ?? 0;
  // Every row in the order it is played: one pass, then two patterns from the restart position.
  const order = [...song.songPositions, ...[0, 1].map((i) => song.songPositions[song.restartPosition + i]!)];
  const rows = order.flatMap((p) => Array.from({ length: song.patterns[p]!.length }, (_, r) => ({ p, r })));
  const passRows = song.patterns.reduce((n, p) => n + p.length, 0);
  const wrong: string[] = [];
  const held = Array.from({ length: 4 }, () => ({ note: -1, instrument: -1, arpeggio: 0 }));
  let frames = 0, notes = 0, transposed = 0, slides = 0;
  for (let tick = 0; tick < first + rows.length * speed; tick++) {
    const until = Math.round((tick + 0.5) * FRAMES_PER_TICK);
    while (frames < until) frames += nu.render(until - frames, true).frames;
    if (tick < first) continue;
    nu.m._nw_state_read(0, AT.size, buf);
    const s = new DataView(nu.m.HEAPU8.slice(buf, buf + AT.size).buffer);
    const step = Math.floor((tick - first) / speed);
    const inStep = (tick - first) % speed;
    const { p, r } = rows[step]!;
    const check = (what: string, player: number, grid: number): void => {
      if (player !== grid) wrong.push(`tick ${tick} pattern ${p} row ${r} ${what}: player ${player}, grid ${grid}`);
    };
    check('counter', s.getUint8(AT.counter), inStep === 0 ? 0xff : speed - 1 - inStep);
    for (let ch = 0; ch < 4; ch++) {
      const v = AT.voices + ch * AT.voiceSize;
      const cell = song.patterns[p]!.channels[ch]!.rows[r]!;
      const h = held[ch]!;
      const playerTranspose = s.getInt8(v + AT.transpose);
      const fx = new Map(cellEffects(cell));
      if (inStep === 0) {
        if (cell.instrument > 0) { h.instrument = cell.instrument - 1; h.arpeggio = s.getUint8(v + AT.instrumentArpeggio); }
        h.arpeggio = fx.get(JT_FX.arpeggio) ?? h.arpeggio;
        if (cell.note > 0) {
          h.note = (cell.note - 13) | (fx.has(JT_FX.vibrato) ? 0x80 : 0);
          notes++;
          check(`voice ${ch} slide speed`, s.getUint16(v + AT.slideSpeed, true), fx.get(JT_FX.slideSpeed) ?? 0);
          if (fx.has(JT_FX.slideSpeed)) {
            slides++;
            check(`voice ${ch} slide target`, (s.getUint8(v + AT.slideTarget) - playerTranspose) & 0xff, fx.get(JT_FX.slideTarget)!);
          }
        }
        // A started instrument counts its ticks from 0; a voice that holds or ties its note has counted on.
        if (step > 0 && h.note >= 0) check(`voice ${ch} starts its instrument`, s.getUint16(v + AT.ticks, true) === 0 ? 1 : 0, cell.note > 0 && !fx.has(JT_FX.legato) ? 1 : 0);
      }
      // The transpose of the song's end is still set when the song starts over, so it is the grid's for the first pass only.
      if (step < passRows) {
        const transpose = layout.playTranspose?.(p, r, ch) ?? 0;
        check(`voice ${ch} transpose`, playerTranspose, transpose);
        if (inStep === 0 && cell.note > 0 && transpose) transposed++;
      }
      if (h.note >= 0) check(`voice ${ch} note`, (s.getUint8(v + AT.note) - playerTranspose) & 0xff, h.note);
      check(`voice ${ch} instrument`, s.getInt32(v + AT.displayInstrument, true), h.instrument);
      check(`voice ${ch} arpeggio`, s.getUint8(v + AT.arpeggioList), h.arpeggio);
    }
  }
  nu.m._free(buf);
  nu.close();
  nu.clearFiles();
  return { wrong, notes, transposed, slides, restart: song.restartPosition };
}

describe('Jeroen Tel: the pattern grid is what the player plays', () => {
  it.each(SONGS)('$name: every tick of a pass, and past the loop', async ({ name, transposes, slides, loops }) => {
    const r = await compare(name);
    console.log(`[jeroentel] ${name}: ${r.notes} notes, ${r.transposed} transposed, ${r.slides} slides, back to ${r.restart}, ${r.wrong.length} wrong`);
    expect(r.wrong.slice(0, 8)).toEqual([]);
    expect(r.notes).toBeGreaterThan(1000);
    expect(r.transposed > 0).toBe(transposes);
    expect(r.slides > 0).toBe(slides);
    expect(r.restart > 0).toBe(loops);
  }, 240000);
});
