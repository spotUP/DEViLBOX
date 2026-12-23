/**
 * Voices and scratches against the drums and the 303 in the voices songs (tools/303-voice-songs), offline, no sound made.
 * Usage: npx tsx --tsconfig <tsconfig as for tools/303-dirt-measure.ts> tools/303-voice-level-measure.ts <out.json> [song name part]
 *
 * Voices: every Sampler cell of the lanes "Voices" and "Scratches" as the play-time module plays it (sample start, 9xx offset,
 * ECx cut, E9x retrigger, volume column, pitch by note), at sample level x samplerSampleGain + the Sampler pre-amp, then through
 * the instrument's own effect chain (equal chains rendered together, as they share one output in the song).
 * Drums: one recorded hit per cell at the instrument and cell volume, through the channel's insert chain and fader.
 * 303: tools/303-song-balance-measure.ts `line` (real DB303, knob lanes with the room the 303 makes, headroom gain, Distortion).
 * Figures are RMS in dBFS over the beats (4 rows) in which the lane's dry sound plays; drums and 303 over the same beats.
 * shortcut: mono; 2xx pitch slide not rendered; linear resampling; no SpaceEcho on the 303; sub bass and other synths left out;
 * no master limiter (the mix peak is printed). The same error in every song, so the difference between songs holds.
 */
import { readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { renderChain, SR, type Fx } from '../src/test/audio/masterChainRig';
import { samplerSampleGain } from '../src/engine/libopenmpt/OpenMPTEditBridge';
import { instrumentOffsetDb } from '../src/engine/factories/volumeNormalization';
import { through } from './303-dirt-measure';
import { hit, line, readSong } from './303-song-balance-measure';

interface Cell { note?: number; instrument?: number; volume?: number; effTyp?: number; eff?: number }
const SONGS = path.join(import.meta.dirname, '..', 'public/data/songs/devilbox');
const db = (power: number): number => Math.round(100 * Math.log10(power + 1e-12)) / 10;
const pcmOf = (url: string): Float32Array => {
  const b = Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
  return Float32Array.from({ length: (b.length - 44) >> 1 }, (_, i) => b.readInt16LE(44 + 2 * i) / 32768);
};

await renderChain(null, new Float32Array(64)); // installs Web Audio for Node
await import('../src/engine/registry/builtin/sampler'); // registers the Sampler pre-amp instrumentOffsetDb reads; after Web Audio, it loads Tone
const [, , outFile, part = ''] = process.argv;
const result: Record<string, unknown> = {};
for (const file of ['303-alt', '303-own'].flatMap((d) => readdirSync(path.join(SONGS, d)).filter((f) => f.endsWith('(Voices).dbx') && f.includes(part)).map((f) => path.join(SONGS, d, f)))) {
  const song = readSong(file) as ReturnType<typeof readSong> & { instruments: { id: number; synthType: string; volume: number; effects?: Fx[]; sample?: { url: string } }[] };
  const step = 60 / song.bpm / 4, rowFrames = step * SR, patternFrames = Math.round(64 * step * SR), frames = patternFrames * song.sequence.length;
  const patterns = song.sequence.map((id) => song.patterns.find((p) => p.id === id)!);
  const names = patterns[0].channels.map((c) => c.name);

  // Drums: every channel with an insert chain.
  const drums = new Float32Array(frames);
  for (const [ci] of names.entries()) {
    const strip = song.mixer.channels[ci];
    if (!strip?.insertEffects) continue;
    const lane = new Float32Array(frames);
    let any = false;
    for (const [p, pattern] of patterns.entries()) for (const [row, cell] of pattern.channels[ci].rows.entries()) {
      const instrument = song.instruments.find((i) => i.id === cell.instrument);
      if (!cell.note || cell.note > 96 || !instrument || !instrument.synthType.startsWith('TR')) continue;
      const one = await hit(instrument.synthType as 'TR808' | 'TR909', cell.note), at = p * patternFrames + Math.round(row * rowFrames);
      const gain = 10 ** ((instrument.volume + 10) / 20) * (cell.volume && cell.volume >= 0x10 && cell.volume <= 0x50 ? (cell.volume - 0x10) / 64 : 1);
      for (let i = 0; i < one.length && at + i < frames; i++) lane[at + i] += gain * one[i];
      any = true;
    }
    if (!any) continue;
    const wet = await through(strip.insertEffects, lane, false), fader = patterns[0].channels[ci].volume / 100;
    for (let i = 0; i < frames; i++) drums[i] += fader * wet[i];
  }
  const acid = new Float32Array(frames);
  (await line(song, 0)).forEach((x, p) => acid.set(x.subarray(0, patternFrames), p * patternFrames));

  // Voice lanes: dry per chain, then the chain.
  const lanes: Record<string, { dry: Float32Array; wet: Float32Array; onsets: number }> = {};
  for (const name of ['Voices', 'Scratches']) {
    const ci = names.indexOf(name), dryBy = new Map<string, { fx: Fx[]; x: Float32Array }>();
    let source: Float32Array | undefined, out: Float32Array | undefined, pos = 0, rate = 1, vol = 1, level = 0, onsets = 0;
    for (const [p, pattern] of patterns.entries()) for (const [row, c] of (pattern.channels[ci].rows as Cell[]).entries()) {
      const start = (): void => { pos = c.effTyp === 9 ? (c.eff ?? 0) * 256 : 0; };
      if (c.note && c.note <= 96 && c.instrument) {
        const inst = song.instruments.find((i) => i.id === c.instrument)!;
        const fx = inst.effects ?? [], key = JSON.stringify(fx.map((e) => [e.type, e.wet, e.parameters]));
        if (!dryBy.has(key)) dryBy.set(key, { fx, x: new Float32Array(frames) });
        source = pcmOf(inst.sample!.url); out = dryBy.get(key)!.x; rate = 2 ** ((c.note - 49) / 12) * 22050 / SR; vol = 1;
        level = samplerSampleGain(inst as never) * 10 ** (instrumentOffsetDb('Sampler') / 20);
        start(); onsets++;
      }
      if (c.volume !== undefined && c.volume >= 0x10 && c.volume <= 0x50) vol = (c.volume - 0x10) / 64;
      const e = c.effTyp === 0xE ? c.eff ?? 0 : 0, cut = (e & 0xF0) === 0xC0 ? e & 15 : 99, again = (e & 0xF0) === 0x90 ? e & 15 : 0;
      const from = p * patternFrames + Math.round(row * rowFrames), to = p * patternFrames + Math.round((row + 1) * rowFrames);
      for (let i = from, tick = 0; i < to; i++) {
        const now = Math.floor((i - from) * 6 / (to - from));
        if (now !== tick) { tick = now; if (tick === cut) vol = 0; if (again && tick % again === 0) start(); }
        if (!source || !out || pos >= source.length - 1) continue;
        const k = Math.floor(pos);
        out[i] += level * vol * (source[k] + (pos - k) * (source[k + 1] - source[k]));
        pos += rate;
      }
    }
    const dry = new Float32Array(frames), wet = new Float32Array(frames);
    for (const { fx, x } of dryBy.values()) {
      const y = await through(fx, x, false);
      for (let i = 0; i < frames; i++) { dry[i] += x[i]; wet[i] += y[i] ?? 0; }
    }
    lanes[name] = { dry, wet, onsets };
  }

  const beat = Math.round(4 * rowFrames), sum = (x: Float32Array, at: number): number => { let s = 0; for (let i = at; i < at + beat && i < x.length; i++) s += x[i] * x[i]; return s / beat; };
  const peakOf = (x: Float32Array): number => db(x.reduce((m, v) => Math.max(m, Math.abs(v)), 0) ** 2);
  const row: Record<string, unknown> = { bpm: song.bpm, drumsRmsSong: db(drums.reduce((s, v) => s + v * v, 0) / frames), acidRmsSong: db(acid.reduce((s, v) => s + v * v, 0) / frames), drumsPeak: peakOf(drums) };
  for (const [name, { dry, wet, onsets }] of Object.entries(lanes)) {
    let n = 0, v = 0, d = 0, a = 0, dryP = 0;
    for (let at = 0; at < frames; at += beat) if (sum(dry, at) > 1e-7) { n++; v += sum(wet, at); dryP += sum(dry, at); d += sum(drums, at); a += sum(acid, at); }
    row[name] = { onsets, beats: n, dryRms: db(dryP / n), dryPeak: peakOf(dry), wetRms: db(v / n), wetPeak: peakOf(wet), drumsRms: db(d / n), acidRms: db(a / n), overDrums: Math.round(10 * (db(v / n) - db(d / n))) / 10, over303: Math.round(10 * (db(v / n) - db(a / n))) / 10, overMusic: Math.round(10 * (db(v / n) - db((d + a) / n))) / 10 };
  }
  row.mixPeak = peakOf(drums.map((x, i) => x + acid[i] + lanes.Voices.wet[i] + lanes.Scratches.wet[i]));
  result[path.basename(file)] = row;
  console.log(path.basename(file), JSON.stringify(row));
}
writeFileSync(outFile, JSON.stringify(result, null, 1));
process.exit(0);
