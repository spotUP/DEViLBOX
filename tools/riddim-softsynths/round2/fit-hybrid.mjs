#!/usr/bin/env node
/**
 * One Amiga Hybrid synth instrument per sample of a ProTracker module, fitted on what the song really plays.
 *
 *   node fit-hybrid.mjs fit <module.mod> <state.json> [seconds per model, default 45] [instrument numbers, comma list] [pass name]
 *   node fit-hybrid.mjs deliver <module.mod> <state.json> <folder> <name>
 *   node fit-hybrid.mjs compare <module.mod> <state.json> <figures.json>
 *
 * fit: the module goes through the player's converter. For every instrument with notes, the song is rendered with that
 * instrument alone (the others at volume 0, every cell and effect in place): once with its sample, that is the reference,
 * and again for each candidate patch. The figure that is made small is `spectrum` of hybrid.mjs distance(). Two models:
 *   wave: oscillator 1 plays a wavetable whose frames are the harmonics measured in the sample, front to back;
 *   plain: the ordinary waves, noise, oscillator 2, pitch envelope and filter, found by search.
 *   spectral (only for instruments named in the list): a wavetable from windows of the sample read as a cycle of 128
 *     samples, so its 64 lines follow the spectrum of a sound without a cycle (drums, noise); oscillator 2 and the pitch
 *     envelope are searched with it. The table repeats 65 times a second at note 49: a buzz may be heard, the ear decides.
 * Each try renders half a pattern from the instrument's first note (the player seeks there), not the song from its start.
 * The state file keeps the best patch of each model with its figures and is read again on the next run (resumable: an
 * instrument with a result is skipped, or improved from its best when it is named in the list; with a pass name, a named
 * instrument that finished this pass is skipped too, so a run that was cut off goes on at the instrument it was in).
 * deliver: the song file with the best patches, its renders, the figures over the whole song. Nothing is overwritten.
 *   In the state file, by hand: `pick` (the model of an instrument), `verdict` (a line for the figures file).
 *   The player takes 8 wavetables in a song: with more, the instruments that gain least from theirs play their plain model,
 *   and the figures file names them.
 * compare: the whole-song figures of every fitted model of every instrument, to choose `pick` by more than the spectrum.
 */
import fs from 'node:fs';
import path from 'node:path';
import { engine, fromMod, instruments, sampleOf, patchOf, withSynths, solo, render, mono, bands, distance, writeWav, RATE, PATCH } from './hybrid.mjs';
import { pitch } from './rows.mjs';

const [mode, modFile, stateFile, ...rest] = process.argv.slice(2);
if (!['fit', 'deliver', 'compare'].includes(mode) || !stateFile) { console.error('see the head of this file'); process.exit(2); }
const m = await engine();
const mod = new Uint8Array(fs.readFileSync(modFile));
const { bytes: base, reports } = fromMod(m, mod);
const state = fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, 'utf8')) : { instruments: {} };
const save = () => fs.writeFileSync(stateFile, JSON.stringify(state, null, 1));

/* ---- what the song plays ---- */
const v = new DataView(base.buffer), orders = v.getUint16(0x14), orderAt = v.getUint32(0x24), patternAt = v.getUint32(0x28);
const used = {};
for (let o = 0; o < orders; o++) {
  const at = v.getUint32(patternAt + v.getUint16(orderAt + o * 2) * 8), last = [0, 0, 0, 0];
  for (let r = 0; r < 64; r++) for (let c = 0; c < 4; c++) {
    const cell = base.subarray(at + (r * 4 + c) * 6, at + (r * 4 + c) * 6 + 6);
    if (cell[1]) last[c] = cell[1];
    if (!last[c] || cell[0] < 1 || cell[0] > 96) continue;
    const u = used[last[c]] ??= { notes: {}, order: o, row: r, note: cell[0] };
    u.notes[cell[0]] = (u.notes[cell[0]] ?? 0) + 1;
  }
}

/** Seconds until the song is through once: the order goes back, or the row does in a song of one order. */
function songSeconds() {
  if (state.seconds) return state.seconds;
  const at = m._malloc(base.length), buf = m._malloc(2860 * 8);
  m.HEAPU8.set(base, at);
  m._hy_wasm_load(at, base.length, RATE);
  m._free(at);
  let before = [0, 0], t = 0;
  for (; t < 2400; t++) {
    m._hy_wasm_render(buf, 2860);
    const now = [m._hy_wasm_order(), m._hy_wasm_row()];
    if (now[0] < before[0] || (orders === 1 && now[1] < before[1])) break;
    before = now;
  }
  m._free(buf);
  return (state.seconds = t / 10);
}
const whole = songSeconds();
const PATTERN = 64 * base[0x18] * v.getUint16(0x1a) / RATE; // seconds, when no cell changes speed or tempo

/* ---- the sample: period and harmonics ---- */
const SAMPLE_HZ = 8287; // at note 49, period 428
const SYNTH_HZ = 261.63; // a synth voice at note 49, measured through the player (262.4 by autocorrelation on lickaget 4); used when the first note bends
/**
 * Samples per cycle in [a, b), with how sure (0 to 1): the shortest lag about as good as the best one. `loop`: the stretch
 * repeats, so the lags wrap around; a short loop without a shorter cycle inside is one cycle itself.
 */
function cycle(x, a, b, loop) {
  const n = b - a, hi = Math.min(700, loop ? n - 1 : n >> 1), cs = new Float64Array(hi + 2);
  if (hi < 8) return loop ? { p: n, sure: 1 } : { p: 0, sure: 0 };
  let best = 0;
  for (let lag = 4; lag <= hi + 1 && lag < n; lag++) {
    let c = 0, e1 = 0, e2 = 0;
    for (let i = a; i < (loop ? b : b - lag); i++) { const y = x[loop ? a + ((i - a + lag) % n) : i + lag]; c += x[i] * y; e1 += x[i] * x[i]; e2 += y * y; }
    cs[lag] = c / Math.sqrt(e1 * e2 + 1e-9);
  }
  for (let lag = 5; lag <= hi; lag++) if (cs[lag] > cs[lag - 1] && cs[lag] >= cs[lag + 1]) best = Math.max(best, cs[lag]);
  if (loop && best < 0.9 && n <= 512) return { p: n, sure: 1 };
  for (let lag = 5; lag <= hi; lag++) if (cs[lag] >= 0.92 * best && cs[lag] > cs[lag - 1] && cs[lag] >= cs[lag + 1]) {
    const [y0, y1, y2] = [cs[lag - 1], cs[lag], cs[lag + 1]];
    const p = lag + (y0 - y2) / (2 * (y0 - 2 * y1 + y2) || 1), cycles = Math.round(n / p);
    return { p: loop && Math.abs(n / cycles - p) < 2.5 ? n / cycles : p, sure: best }; // a loop holds a whole number of cycles
  }
  return { p: 0, sure: 0 };
}
const timeByte = (seconds) => Math.max(0, Math.min(255, Math.round(255 * Math.sqrt(Math.max(0, seconds * 900 - 1) / 9000)))); // hybridSeconds, backwards

/** The wavetable of a sample: harmonic levels of windows from its front to its back, and the patch that plays through it once. */
function waveModel(n, forced = 0) {
  const s = sampleOf(base, n), x = Float64Array.from(s.data), size = x.length;
  const from = s.loop >= 64 ? s.loopStart : 0;
  const { p, sure } = forced ? { p: forced, sure: 0 } : cycle(x, from, size, s.loop >= 64);
  if (!p || (!forced && sure < 0.5)) return null;
  let power = Math.max(0, Math.min(7, Math.ceil(Math.log2(p / 2))));
  const budget = Math.max(32, Math.min(2048, size >> 1));
  while (power > 0 && budget >> power < 2) power--;
  const frames = Math.max(2, Math.min(16, budget >> power)), w = Math.max(16, Math.min(size, Math.round((forced ? 2 : 4) * p))), levels = [];
  for (let f = 0; f < frames; f++) {
    const at = Math.round((f * (size - w)) / (frames - 1)), amps = [];
    for (let k = 1; k <= 1 << power; k++) {
      let re = 0, im = 0;
      if (k < p / 2) for (let t = 0; t < w; t++) { const a = x[at + t] * (0.5 - 0.5 * Math.cos((2 * Math.PI * t) / w)), ph = (2 * Math.PI * k * t) / p; re += a * Math.cos(ph); im -= a * Math.sin(ph); }
      amps.push(Math.hypot(re, im));
    }
    const top = Math.max(...amps);
    levels.push(...amps.map((a) => (a > 0 && top > 0 ? Math.max(0, Math.round(255 + 16 * Math.log2(a / top))) : 0)));
  }
  const rms = (a, b) => Math.sqrt(x.subarray(a, b).reduce((e, y) => e + y * y, 0) / Math.max(1, b - a));
  let peak = 0;
  for (let at = 0; at + w <= size; at += w >> 1) peak = Math.max(peak, rms(at, at + w));
  const note = +Object.entries(used[n].notes).sort((a, b) => b[1] - a[1])[0][0], rate = SAMPLE_HZ * 2 ** ((note - 49) / 12);
  const params = start(n);
  params[13] = 5;
  params[41] = 255; params[42] = 0x80; params[25] = timeByte(size / rate); // the filter envelope runs the position from the first frame to the last
  params[9] = timeByte((s.loop ? Math.max(s.loopStart, w) : size) / rate);
  params[10] = s.loop ? Math.round(255 * Math.min(1, rms(s.loopStart, size) / (peak || 1))) : 0;
  return { params, table: { frames, power, levels }, cycle: p, sure };
}

/** A subtractive patch with the voice bytes of the converted instrument (volume, pan, fine tune) and nothing else on. */
function start(n) {
  const params = new Array(PATCH).fill(0), own = patchOf(base, n);
  for (let i = 0; i < 4; i++) params[i] = own[i];
  params[10] = 255; params[14] = 128; params[18] = 255; params[21] = 255; params[37] = 1;
  return params;
}

/* ---- search ---- */
const K = (o, min, max, extra = {}) => ({ o, min, max, ...extra });
const VOLUME = K(0, 0, 255), ENVELOPE = [K(8, 0, 80), K(9, 0, 200), K(10, 0, 255)];
const FILTER = [K(12, 0, 1, { bit: 1 }), K(20, 0, 2, { choice: 1 }), K(21, 60, 255), K(22, 0, 200), K(28, 0, 255), K(23, -128, 127), K(25, 0, 200), K(26, 0, 255)];
const DRIVE = [K(12, 0, 1, { bit: 2 }), K(29, 0, 255)];
const WAVE_KEYS = [VOLUME, ...ENVELOPE, K(41, 0, 255), K(42, -128, 127), ...FILTER, ...DRIVE];
const SPECTRAL_KEYS = [...WAVE_KEYS, K(12, 0, 1, { bit: 0 }), K(15, 0, 4, { choice: 1 }), K(16, -24, 24), K(18, 0, 255), K(35, -48, 48), K(36, 0, 120)];
const PLAIN_KEYS = [VOLUME, ...ENVELOPE, K(2, -36, 36), K(13, 0, 4, { choice: 1 }), K(14, 16, 240), K(12, 0, 1, { bit: 0 }), K(15, 0, 4, { choice: 1 }), K(16, -24, 24), K(18, 0, 255),
  K(35, -48, 48), K(36, 0, 120), ...FILTER, ...DRIVE];
const get = (p, k) => (k.bit !== undefined ? (p[k.o] >> k.bit) & 1 : k.min < 0 && p[k.o] > 127 ? p[k.o] - 256 : p[k.o]);
const set = (p, k, value) => { const x = Math.max(k.min, Math.min(k.max, Math.round(value))); p[k.o] = k.bit !== undefined ? (p[k.o] & ~(1 << k.bit)) | (x << k.bit) : x & 255; };
const gauss = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());

/** Why patches were refused, with how often: printed at the end, since a refusal of every patch is a fault of this tool. */
const refused = {};

/** Greedy search from the best of `starts`: one to three values change at a time, in steps that shrink as the time runs out. */
function search(starts, keys, cost, ms) {
  const t0 = Date.now();
  let best = null, score = Infinity, tries = 0;
  for (const p of starts) { const c = cost(p); tries++; if (c < score) { score = c; best = [...p]; } }
  if (!best) throw new Error(`every starting patch was refused: ${JSON.stringify(refused)}`);
  while (Date.now() - t0 < ms) {
    const sigma = 0.3 * (1 - (Date.now() - t0) / ms) + 0.02, p = [...best];
    for (let i = 1 + (Math.random() < 0.3) + (Math.random() < 0.1); i > 0; i--) {
      const k = keys[Math.floor(Math.random() * keys.length)];
      set(p, k, k.bit !== undefined ? 1 - get(p, k) : k.choice ? k.min + Math.floor(Math.random() * (k.max - k.min + 1)) : get(p, k) + (gauss() * (k.max - k.min) * sigma || 1));
    }
    if (p.every((b, i) => b === best[i])) continue;
    const c = cost(p);
    tries++;
    if (c < score) { score = c; best = p; }
  }
  return { params: best, score, tries };
}

/** Starting points of the plain model: a kick, a snare, a hat, a filtered saw, and some at random. */
function plainStarts(n) {
  const make = (changes) => { const p = start(n); for (const [o, b] of Object.entries(changes)) p[o] = b & 255; return p; };
  const out = [
    make({ 13: 3, 35: 24, 36: 40, 9: 70, 10: 0 }),
    make({ 13: 4, 12: 3, 15: 3, 18: 128, 20: 1, 21: 200, 9: 60, 10: 0 }),
    make({ 13: 4, 12: 2, 20: 2, 21: 230, 9: 40, 10: 0 }),
    make({ 13: 0, 12: 2, 21: 180, 23: 60, 25: 60, 9: 90, 10: 128 }),
  ];
  for (let i = 0; i < 16; i++) { const p = start(n); for (const k of PLAIN_KEYS) if (Math.random() < 0.6) set(p, k, k.min + Math.random() * (k.max - k.min)); out.push(p); }
  return out;
}

/** The fundamental of a render at note 49, from the 60 ms after its first sound; 0 when there is none. */
function heardAt49(x, note) {
  let top = 0;
  for (const y of x) top = Math.max(top, Math.abs(y));
  const on = x.findIndex((y) => Math.abs(y) > top * 0.05);
  const f = top ? pitch(x, on + 300, on + 300 + RATE * 0.08, RATE) : 0;
  return f * 2 ** ((49 - note) / 12);
}

/** `p` and the same patch at full volume with three amounts of drive: a synth voice is about 12 dB under a sample without it. */
const withDrive = (p) => [p, ...[64, 128, 255].map((d) => { const q = [...p]; q[0] = 255; q[12] |= 4; q[29] = d; return q; })];

function fitOne(n, seconds, named) {
  const u = used[n], window = Math.min(whole, 0.5 * PATTERN);
  const play = (file) => mono(render(m, solo(file, n), window, u.order, u.row));
  const sound = play(base);
  if (!sound.some((y) => Math.abs(y) > 1e-4)) throw new Error(`instrument ${n}: the reference from order ${u.order} row ${u.row} is silent`);
  const ref = bands(sound);
  const result = state.instruments[n] ??= { notes: u.notes, models: {} };
  const cost = (table) => (params) => {
    try { return distance(ref, bands(play(withSynths(m, base, { [n]: { kind: 1, params } }, table ? [table] : [])))).spectrum; } catch (e) { refused[e.message] = (refused[e.message] ?? 0) + 1; return Infinity; }
  };
  // plain model
  const before = result.models.plain?.params;
  const plain = search(before ? withDrive(before) : plainStarts(n), PLAIN_KEYS, cost(null), seconds * 1000);
  result.models.plain = { params: plain.params, spectrum: +plain.score.toFixed(2), tries: (result.models.plain?.tries ?? 0) + plain.tries };
  save();
  // wavetable models: from the sample's cycle when it has one; from its spectrum for the named instruments
  const sine = start(n);
  sine[13] = 3;
  const heard = heardAt49(play(withSynths(m, base, { [n]: { kind: 1, params: sine } })), u.note), f49 = heard || SYNTH_HZ;
  for (const [name, wave, keys] of [['wave', waveModel(n), WAVE_KEYS], ['spectral', named ? waveModel(n, 128) : null, SPECTRAL_KEYS]]) {
    if (!wave) continue;
    const semis = 12 * Math.log2(SAMPLE_HZ / wave.cycle / f49), whole12 = Math.round(semis);
    const fine = ((wave.params[3] << 24) >> 24) + Math.round((semis - whole12) * 64);
    wave.params[2] = whole12 & 255;
    wave.params[3] = Math.max(-128, Math.min(127, fine)) & 255;
    const old = result.models[name]?.params;
    const found = search(withDrive(old ?? wave.params), keys, cost(wave.table), seconds * 1000);
    result.models[name] = { params: found.params, synthHz: heard ? +heard.toFixed(1) : 'not heard (first note bends): 261.6 taken', table: wave.table, cycle: +wave.cycle.toFixed(2), sure: +wave.sure.toFixed(2), spectrum: +found.score.toFixed(2), tries: (result.models[name]?.tries ?? 0) + found.tries };
    save();
  }
  console.log(`instrument ${n}: ${Object.entries(result.models).map(([k, r]) => `${k} ${r.spectrum} dB (${r.tries} tries)`).join(', ')}`);
}

const TABLES = 8; // hy_validate.c bad_wavetables: 1 to 8 wavetables in a song

/** Milliseconds from the first sound to 90% of the loudest 2 ms in the half second behind it, and from there down to a quarter of it (500: never). */
function hit(x) {
  const W = Math.round(RATE * 0.002), env = [];
  for (let at = 0; at + W <= x.length; at += W) { let e = 0; for (let i = at; i < at + W; i++) e += x[i] * x[i]; env.push(Math.sqrt(e / W)); }
  const all = Math.max(...env), on = env.findIndex((e) => e > all * 0.05), part = env.slice(on, on + 250), top = Math.max(...part);
  const up = part.findIndex((e) => e >= top * 0.9), down = part.findIndex((e, i) => i > up && e < top * 0.25);
  return [up * 2, down < 0 ? 500 : (down - up) * 2];
}

/** The figures of a synth render `b` against the sample render `a` of the same instrument alone. */
function figuresOf(a, b) {
  const d = distance(bands(a), bands(b)), cents = [], tones = [0, 0], hz = [[], []];
  for (let at = 0; at + 2048 < a.length; at += 4096) {
    const fa = pitch(a, at, at + 2048, RATE), fb = pitch(b, at, at + 2048, RATE);
    tones[0] += fa > 0; tones[1] += fb > 0;
    if (fa) hz[0].push(fa);
    if (fb) hz[1].push(fb);
    if (fa && fb) cents.push(1200 * Math.log2(fb / fa));
  }
  const median = (v) => (v.length ? +v.sort((x, y) => x - y)[v.length >> 1].toFixed(1) : null), ha = hit(a), hb = hit(b);
  return { spectrum: +d.spectrum.toFixed(2), tone: +d.tone.toFixed(2), level: +d.level.toFixed(1), envelope: +d.envelope.toFixed(2), cents: cents.length ? Math.round(median(cents)) : null, pitched: cents.length, tones,
    hz: [median(hz[0]), median(hz[1])], attack: [ha[0], hb[0]], decay: [ha[1], hb[1]] };
}

/** The best model of each fitted instrument, as withSynths() takes them. */
function chosen() {
  const synths = {}, tables = [], picks = {}, chosenOf = {};
  for (const [n, r] of Object.entries(state.instruments)) {
    // `pick` in the state file: a model chosen by hand, where the best figure is at the wrong pitch or buzzes
    chosenOf[n] = r.pick ? [r.pick, r.models[r.pick]] : Object.entries(r.models).sort((a, b) => a[1].spectrum - b[1].spectrum)[0];
    if (!chosenOf[n][1]) throw new Error(`instrument ${n}: no model ${r.pick}`);
  }
  // the player takes 8 wavetables: they go to the instruments whose spectrum gains most over their plain model
  const gain = (n) => state.instruments[n].models.plain.spectrum - chosenOf[n][1].spectrum;
  const without = Object.keys(chosenOf).filter((n) => chosenOf[n][1].table).sort((a, b) => gain(b) - gain(a)).slice(TABLES);
  for (const n of without) chosenOf[n] = ['plain', state.instruments[n].models.plain];
  for (const n of Object.keys(chosenOf)) {
    const [name, model] = chosenOf[n];
    const params = [...model.params];
    if (model.table) { params[13] = 5 + tables.length; tables.push(model.table); }
    synths[n] = { kind: 1, params };
    picks[n] = name;
  }
  return { synths, tables, picks, without };
}

if (mode === 'fit') {
  const seconds = +(rest[0] ?? 45), only = rest[1] ? rest[1].split(',').map(Number) : null, pass = rest[2];
  for (const n of Object.keys(used).map(Number)) {
    if (only ? !only.includes(n) || (pass && state.instruments[n]?.pass === pass) : state.instruments[n]?.models.plain) continue;
    fitOne(n, seconds, !!only);
    if (pass) { state.instruments[n].pass = pass; save(); }
  }
} else if (mode === 'compare') {
  const out = {};
  for (const [n, r] of Object.entries(state.instruments)) {
    const a = mono(render(m, solo(base, +n), whole)), s = sampleOf(base, +n);
    out[n] = { notes: r.notes, sampleBytes: s.data.length, loop: s.loop, pick: r.pick, models: {} };
    for (const [name, model] of Object.entries(r.models)) {
      const params = [...model.params];
      if (model.table) params[13] = 5;
      out[n].models[name] = { ...figuresOf(a, mono(render(m, solo(withSynths(m, base, { [n]: { kind: 1, params } }, model.table ? [model.table] : []), +n), whole))), fit: model.spectrum, table: model.table?.levels.length ?? 0, semis: (model.params[2] << 24) >> 24, fine: (model.params[3] << 24) >> 24 };
      console.log(n, name, JSON.stringify(out[n].models[name]));
    }
  }
  fs.writeFileSync(rest[0], JSON.stringify(out, null, 1));
} else {
  const [folder, name] = rest;
  fs.mkdirSync(path.join(folder, 'solo'), { recursive: true });
  const { synths, tables, picks, without } = chosen();
  const song = withSynths(m, base, synths, tables);
  const hyb = path.join(folder, `${name}.hyb`);
  if (fs.existsSync(hyb)) throw new Error(`${hyb} exists: nothing is overwritten`);
  fs.writeFileSync(hyb, song);
  const original = render(m, base, whole), synth = render(m, song, whole);
  writeWav(path.join(folder, `${name} original samples.wav`), original);
  writeWav(path.join(folder, `${name} hybrid synths.wav`), synth);
  const lines = [`${name}: module ${mod.length} bytes, song with samples ${base.length} bytes, song with synths ${song.length} bytes (${(100 * song.length / mod.length).toFixed(0)}% of the module); ${reports} cells reported by the converter; ${whole} s`,
    'instrument | model | notes (note:count) | spectrum dB | tone dB | level dB | envelope | pitch cents (median, frames) | frames with a pitch, sample / synth | wavetable bytes | attack ms, sample / synth | decay ms to a quarter, sample / synth'];
  const figures = {};
  for (const n of Object.keys(synths).map(Number)) {
    const a = mono(render(m, solo(base, n), whole)), b = mono(render(m, solo(song, n), whole));
    const model = state.instruments[n].models[picks[n]], bytes = model.table ? model.table.levels.length : 0, g = figuresOf(a, b);
    figures[n] = { model: picks[n], ...g };
    lines.push(`${n} | ${picks[n]} | ${Object.entries(used[n].notes).map(([k, c]) => `${k}:${c}`).join(' ')} | ${g.spectrum} | ${g.tone} | ${g.level} | ${g.envelope} | ${g.cents ?? 'no pitch'} (${g.pitched}) | ${g.tones[0]} / ${g.tones[1]} | ${bytes} | ${g.attack.join(' / ')} | ${g.decay.join(' / ')}`);
    const cutAt = Math.min(a.length, RATE * 20);
    writeWav(path.join(folder, 'solo', `${name} instrument ${n} sample.wav`), [a.subarray(0, cutAt), a.subarray(0, cutAt)]);
    writeWav(path.join(folder, 'solo', `${name} instrument ${n} synth.wav`), [b.subarray(0, cutAt), b.subarray(0, cutAt)]);
  }
  const all = distance(bands(mono(original)), bands(mono(synth)));
  lines.push(`whole song: spectrum ${all.spectrum.toFixed(2)} dB, tone ${all.tone.toFixed(2)} dB, level ${all.level.toFixed(1)} dB, envelope ${all.envelope.toFixed(2)}`);
  if (without.length) lines.push(`the player takes ${TABLES} wavetables in a song: instrument ${without.join(', ')} plays its plain model, the wavetables went to the instruments that gain more`);
  lines.push('', 'in plain words (measured, nobody has listened):', ...Object.keys(synths).map((n) => `${n}: ${state.instruments[n].verdict ?? 'not judged'}`));
  state.delivered = { module: mod.length, withSamples: base.length, withSynths: song.length, figures, song: { spectrum: +all.spectrum.toFixed(2), level: +all.level.toFixed(1) } };
  save();
  fs.writeFileSync(path.join(folder, `${name} figures.txt`), `${lines.join('\n')}\n`, { flag: 'wx' });
  console.log(lines.join('\n'));
}
