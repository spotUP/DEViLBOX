/**
 * Oktalyzer: the grid is what the player plays. Both local modules run headless in the real player (nuade, id 'oktalyzer')
 * for a whole pass and past the loop. The grid alone (notes, instruments, effects) is played by the model below, and on
 * every tick its position, speed, notes, instruments, periods and volumes are the player's.
 *
 * The importer used to show the sample number from 0 as the instrument (every note named the sample before its own), to
 * read the commands with a table that was not Oktalyzer's (volume shown as nothing, a slide as a speed), and to give the
 * samples after an empty one the audio of a later one.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { NuadeHeadless } from '@/engine/nuade/nuadeHeadless';
import { parseOktalyzerFile } from '../OktalyzerParser';
import { OKT_FX } from '../commandStreamEffectGlyphs';

const DIR = 'public/data/songs/oktalyzer/';
/** OktModule (third-party/nuade/include/nuade/players/oktalyzer.h) in wasm32. */
const AT = {
  size: 352, sampleCount: 12, split: 24, samples: 156, voiceOf: 164, speed: 172, tick: 174, position: 176, row: 180, filter: 182,
  channels: 216, channelSize: 16, shownNote: 1, shownSample: 2, period: 4, volume: 344,
  sampleSize: 40, sampleLength: 24, sampleMode: 34, sampleData: 36,
};
/** OKT_TICK_LENGTH / OKT_TIMEBASE_HZ in frames at 48 kHz. */
const FRAMES_PER_TICK = (48000 * 14319) / 709379;
/** okt_periods. */
const PERIODS = [
  856, 808, 762, 720, 678, 640, 604, 570, 538, 508, 480, 453, 428, 404, 381, 360, 339, 320, 302, 285, 269, 254, 240, 226,
  214, 202, 190, 180, 170, 160, 151, 143, 135, 127, 120, 113,
];
const ARPEGGIO_1 = [-1, 0, 1], ARPEGGIO_2 = [0, 1, 0, -1], ARPEGGIO_3 = [-1, 1, 0];
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

async function compare(name: string): Promise<{ wrong: string[]; notes: number; effects: number; loops: number }> {
  const bytes = new Uint8Array(readFileSync(DIR + name));
  const song = parseOktalyzerFile(bytes.slice().buffer, name);
  const nu = await NuadeHeadless.create(48000);
  nu.clearFiles();
  nu.open(bytes, name, 'oktalyzer');
  expect(nu.start(0)).toBe(true);
  expect(nu.m._nw_state_size()).toBeGreaterThanOrEqual(AT.size);
  const buf = nu.m._malloc(AT.size);
  const state = (): DataView => { nu.m._nw_state_read(0, AT.size, buf); return new DataView(nu.m.HEAPU8.slice(buf, buf + AT.size).buffer); };
  const wrong: string[] = [];

  const s0 = state();
  const heap = new DataView(nu.m.HEAPU8.buffer);
  const samples = Array.from({ length: s0.getUint32(AT.sampleCount, true) }, (_, i) => {
    const at = s0.getUint32(AT.samples, true) + i * AT.sampleSize;
    return { length: heap.getUint32(at + AT.sampleLength, true), mode: heap.getUint16(at + AT.sampleMode, true), data: heap.getUint32(at + AT.sampleData, true) };
  });
  expect(song.instruments.length).toBe(samples.length);
  // The instrument holds the audio the player gave the sample.
  samples.forEach((smp, i) => {
    if (smp.length === 0) return;
    const wav = new DataView(song.instruments[i].sample!.audioBuffer!);
    for (let k = 0; k < smp.length; k++) {
      if (44 + k * 2 + 1 < wav.byteLength && wav.getInt16(44 + k * 2, true) >> 8 === heap.getInt8(smp.data + k)) continue;
      wrong.push(`instrument ${i + 1} differs from the player's sample at ${k} of ${smp.length}`);
      break;
    }
  });
  const split = [0, 1, 2, 3].map((i) => s0.getUint8(AT.split + i) !== 0);
  const voiceOf = song.patterns[0].channels.map((_, ch) => s0.getUint8(AT.voiceOf + ch));

  const model = {
    position: 0, row: -1, tick: 0, speed: song.initialSpeed, jump: -1, filter: 0,
    note: voiceOf.map(() => 0), shown: voiceOf.map(() => 0), instrument: voiceOf.map(() => 0), period: voiceOf.map(() => 0),
    volume: [64, 64, 64, 64], before: [64, 64, 64, 64],
  };
  const cellOf = (ch: number) => song.patterns[song.songPositions[model.position]].channels[ch].rows[model.row];
  const setNote = (ch: number, n: number): void => { model.period[ch] = PERIODS[clamp(n, 0, 35)]; };
  const volumeBy = (v: number, d: number): void => { model.volume[v] = clamp(model.volume[v] + d, 0, 64); };
  let notes = 0, effects = 0, loops = 0;

  const step = (): void => {
    if (++model.tick >= model.speed) {
      model.tick = 0;
      if (++model.row >= song.patterns[song.songPositions[model.position]].length || model.jump >= 0) {
        const from = model.position;
        model.position = model.jump >= 0 ? model.jump : (model.position + 1) % song.songPositions.length;
        model.row = 0;
        model.jump = -1;
        if (model.position <= from) loops++;
      }
      voiceOf.forEach((v, ch) => {
        const cell = cellOf(ch);
        const smp = samples[cell.instrument - 1];
        if (cell.note === 0 || !smp || smp.length === 0) return;
        // A sample made for the other kind of channel does not start.
        if (smp.mode === (split[v] ? 1 : 0)) return;
        if (!split[v]) model.volume[v] = song.instruments[cell.instrument - 1].metadata!.modPlayback!.defaultVolume!;
        model.note[ch] = cell.note - 13;
        model.shown[ch] = cell.note;
        model.instrument[ch] = cell.instrument;
        setNote(ch, model.note[ch]);
        notes++;
      });
    }
    const first = model.tick === 0;
    voiceOf.forEach((v, ch) => {
      if (model.row < 0) return;
      const { effTyp, eff } = cellOf(ch);
      if (first && (effTyp || eff)) effects++;
      const up = eff & 15, down = eff >> 4;
      const arpeggio = (d: number): void => setNote(ch, model.note[ch] + (d < 0 ? -down : d * up));
      const moveNote = (d: number): void => { model.note[ch] += d; setNote(ch, model.note[ch]); };
      const volumeCommand = (d: number): void => {
        const n = d & 15;
        if (d <= 64) model.volume[v] = d;
        else if (d >> 4 === 4) volumeBy(v, -n);
        else if (d >> 4 === 5) volumeBy(v, n);
        else if (first && d >> 4 === 6) volumeBy(v, -n);
        else if (first && d >> 4 === 7) volumeBy(v, n);
      };
      switch (effTyp) {
        case 0x01: model.period[ch] = Math.max(113, model.period[ch] - eff); break;
        case 0x02: model.period[ch] = Math.min(856, model.period[ch] + eff); break;
        case 0x0A: volumeBy(v, down || -up); break;
        case 0x0B: if (first && eff < song.songPositions.length) model.jump = eff; break;
        case 0x0C: model.volume[v] = eff; break;
        case 0x0E:
          if (!first) break;
          if (down === 0) model.filter = up & 1 ? 0 : 1;
          else if (down === 0xA) volumeBy(v, up);
          else if (down === 0xB) volumeBy(v, -up);
          else throw new Error(`E${eff.toString(16)} is not an Oktalyzer command`);
          break;
        case 0x0F: if (first) model.speed = eff; break;
        case OKT_FX.arpeggio1: arpeggio(ARPEGGIO_1[model.tick % 3]); break;
        case OKT_FX.arpeggio2: arpeggio(ARPEGGIO_2[model.tick & 3]); break;
        case OKT_FX.arpeggio3: if (model.tick > 0) arpeggio(ARPEGGIO_3[(model.tick - 1) % 3]); break;
        case OKT_FX.noteDownTick: moveNote(-eff); break;
        case OKT_FX.noteUpTick: moveNote(eff); break;
        case OKT_FX.noteDownLine: if (first) moveNote(-eff); break;
        case OKT_FX.noteUpLine: if (first) moveNote(eff); break;
        case OKT_FX.oldVolume: model.volume[v] = model.before[v]; volumeCommand(eff); break;
        case 0: case OKT_FX.release: case OKT_FX.nothing: break;
        default: throw new Error(`effect ${effTyp} is not an Oktalyzer command`);
      }
    });
    model.before = [...model.volume];
  };

  let frames = 0, past = 0;
  for (let tick = 0; tick < 40000 && past < 500 && wrong.length < 20; tick++) {
    const until = Math.round((tick + 0.5) * FRAMES_PER_TICK);
    while (frames < until) frames += nu.render(until - frames, true).frames;
    step();
    if (loops > 0) past++;
    const s = state();
    const check = (what: string, player: number, grid: number): void => {
      if (player !== grid) wrong.push(`tick ${tick} position ${model.position} row ${model.row} ${what}: player ${player}, grid ${grid}`);
    };
    check('position', s.getInt16(AT.position, true), model.position);
    check('row', s.getInt16(AT.row, true), model.row);
    check('tick', s.getUint16(AT.tick, true), model.tick);
    check('speed', s.getUint16(AT.speed, true), model.speed);
    check('filter', s.getUint8(AT.filter), model.filter);
    voiceOf.forEach((v, ch) => {
      const at = AT.channels + ch * AT.channelSize;
      const shown = s.getUint8(at + AT.shownNote);
      check(`channel ${ch} note`, shown ? shown + 12 : 0, model.shown[ch]);
      check(`channel ${ch} instrument`, shown ? s.getUint8(at + AT.shownSample) + 1 : 0, model.instrument[ch]);
      check(`channel ${ch} period`, s.getInt16(at + AT.period, true), model.period[ch]);
      check(`channel ${ch} volume`, s.getInt8(AT.volume + v), model.volume[v]);
    });
  }
  nu.m._free(buf);
  nu.close();
  nu.clearFiles();
  return { wrong, notes, effects, loops };
}

describe('Oktalyzer: the pattern grid is what the player plays', () => {
  it.each(['45.okta', 'les granges brulees.okta'])('%s: every tick of a pass, and past the loop', async (name) => {
    const r = await compare(name);
    console.log(`[oktalyzer] ${name}: ${r.notes} notes, ${r.effects} effects, ${r.loops} loops, ${r.wrong.length} wrong`);
    expect(r.wrong.slice(0, 8)).toEqual([]);
    expect(r.notes).toBeGreaterThan(500);
    expect(r.effects).toBeGreaterThan(10);
    expect(r.loops).toBeGreaterThan(0);
  }, 240000);
});
