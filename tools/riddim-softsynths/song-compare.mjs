#!/usr/bin/env node
// Compare the app's recording of the softsynth song with its recording of the original module.
//   node song-compare.mjs <original.wav> <synth.wav> [gain-matched copy of the original to write]
// Prints, in dB, synth minus original: level per side, level per band, and the mean distance of
// the band levels over 100 ms frames (after aligning the two recordings on their first sound).
import fs from 'node:fs';
import { SR, db, rms, onset, bands } from './measure.mjs';

/** 16-bit PCM WAV as the app's audioBufferToWav writes it: { left, right, header, data }. */
function readWav(file) {
  const b = fs.readFileSync(file);
  let at = 12;
  while (b.toString('latin1', at, at + 4) !== 'data') at += 8 + b.readUInt32LE(at + 4);
  if (b.readUInt16LE(22) !== 2 || b.readUInt16LE(34) !== 16) throw new Error(`${file}: not 16-bit stereo`);
  const rate = b.readUInt32LE(24);
  const n = b.readUInt32LE(at + 4) >> 2;
  const left = new Float32Array(n), right = new Float32Array(n);
  for (let i = 0; i < n; i++) { left[i] = b.readInt16LE(at + 8 + 4 * i) / 32768; right[i] = b.readInt16LE(at + 10 + 4 * i) / 32768; }
  return { left, right, rate, bytes: b, dataAt: at + 8 };
}
const mono = (w) => w.left.map((v, i) => (v + w.right[i]) / 2);

const [origFile, synthFile, matchedFile] = process.argv.slice(2);
const orig = readWav(origFile), synth = readWav(synthFile);
if (orig.rate !== synth.rate) throw new Error('the two recordings differ in sample rate');
// shortcut: bands() assumes 44100 Hz; at the app's 48000 Hz every band sits 8.8 % higher, the same in both files.
const a = mono(orig), b = mono(synth);
const a0 = onset(a), b0 = onset(b);
const n = Math.min(a.length - a0, b.length - b0);
const side = (x, x0) => db(rms(x, x0, x0 + n));
const both = (w, x0) => 10 * Math.log10(rms(w.left, x0, x0 + n) ** 2 + rms(w.right, x0, x0 + n) ** 2 + 1e-24);
// mono: both sides by power, so a pan difference does not read as a level difference.
const level = { left: side(synth.left, b0) - side(orig.left, a0), right: side(synth.right, b0) - side(orig.right, a0), mono: both(synth, b0) - both(orig, a0) };

const FRAME = 4096;
const sum = [], dist = [];
let top = -240;
for (let t = 0; t + FRAME <= n; t += FRAME) top = Math.max(top, db(rms(a, a0 + t, a0 + t + FRAME)));
let frames = 0, distance = 0;
for (let t = 0; t + FRAME <= n; t += FRAME) {
  const ba = bands(a, a0 + t, FRAME), bb = bands(b, b0 + t, FRAME);
  // Frames where the original is silent say nothing about the sound.
  if (db(rms(a, a0 + t, a0 + t + FRAME)) < top - 40) continue;
  const FLOOR = Math.max(...ba) - 50;
  let d = 0;
  ba.forEach((v, i) => {
    const x = Math.max(FLOOR, v), y = Math.max(FLOOR, bb[i] - level.mono);
    sum[i] = (sum[i] ?? 0) + (y - x); dist[i] = (dist[i] ?? 0) + Math.abs(y - x); d += Math.abs(y - x);
  });
  distance += d / ba.length; frames++;
}
const r1 = (v) => Math.round(v * 10) / 10;
const out = {
  seconds: r1(n / orig.rate),
  levelSynthMinusOriginal: { left: r1(level.left), right: r1(level.right), mono: r1(level.mono) },
  sideBalance: { original: r1(side(orig.left, a0) - side(orig.right, a0)), synth: r1(side(synth.left, b0) - side(synth.right, b0)) },
  peak: { original: r1(db(Math.max(...[0, 1].map((k) => (k ? orig.right : orig.left).reduce((p, v) => Math.max(p, Math.abs(v)), 0))))), synth: r1(db(Math.max(...[0, 1].map((k) => (k ? synth.right : synth.left).reduce((p, v) => Math.max(p, Math.abs(v)), 0))))) },
  // After the level is taken out: mean and mean absolute band difference per band, low to high.
  bandMean: sum.map((v) => r1(v / frames)),
  bandAbs: dist.map((v) => r1(v / frames)),
  spectralDistanceOverTime: r1(distance / frames),
};
console.log(JSON.stringify(out));

if (matchedFile) {
  // The original at the synth version's loudness: same header, every sample scaled.
  if (fs.existsSync(matchedFile)) throw new Error(`${matchedFile} exists; not overwritten`);
  const g = 10 ** (level.mono / 20), copy = Buffer.from(orig.bytes);
  let clipped = 0;
  for (let at = orig.dataAt; at + 1 < copy.length; at += 2) {
    const v = Math.round(copy.readInt16LE(at) * g);
    if (v > 32767 || v < -32768) clipped++;
    copy.writeInt16LE(Math.max(-32768, Math.min(32767, v)), at);
  }
  fs.writeFileSync(matchedFile, copy);
  console.error(`wrote ${matchedFile}, gain ${r1(level.mono)} dB, clipped samples ${clipped}`);
}
