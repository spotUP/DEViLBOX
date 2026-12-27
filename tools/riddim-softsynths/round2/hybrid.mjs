/**
 * The riddim modules as Amiga Hybrid songs with synth instruments: file surgery, offline render through the player's own
 * wasm (public/amiga-hybrid/AmigaHybrid.wasm, the 68k core on Musashi) and the figures that compare two renders.
 * The module converter (hy_wasm_from_mod) and the validator are the player's; nothing of them is copied here.
 * Pattern data is never touched: only instrument table entries, patches, sample bytes and the wavetable block change.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
export const RATE = 28604; // Paula period 124, the mix rate of a converted song
export const PATCH = 48;

export async function engine() {
  const js = fs.readFileSync(path.join(ROOT, 'public/amiga-hybrid/AmigaHybrid.js'), 'utf8');
  const wasmBinary = fs.readFileSync(path.join(ROOT, 'public/amiga-hybrid/AmigaHybrid.wasm'));
  // the glue asks for require() and __filename when it runs under node
  return new Function('require', '__filename', '__dirname', `${js}; return createAmigaHybrid;`)(createRequire(import.meta.url), path.join(ROOT, 'public/amiga-hybrid/AmigaHybrid.js'), path.join(ROOT, 'public/amiga-hybrid'))({ wasmBinary, print: () => {}, printErr: () => {} });
}

const text = (m, at) => new TextDecoder().decode(m.HEAPU8.slice(at, m.HEAPU8.indexOf(0, at)));

/** Why the player refuses the file, '' when it takes it. */
export function refusal(m, file) {
  const at = m._malloc(file.length);
  m.HEAPU8.set(file, at);
  const why = m._hy_wasm_check(at, file.length);
  const out = why ? text(m, why) : '';
  m._free(at);
  return out;
}

/** A ProTracker module as a song file, by the player's converter; the number of reported cells with it. */
export function fromMod(m, mod) {
  const at = m._malloc(mod.length + 8), n = at + ((mod.length + 3) & ~3);
  m.HEAPU8.set(mod, at);
  const size = m._hy_wasm_from_mod(at, mod.length, 0, n, 0);
  const reports = new DataView(m.HEAPU8.buffer).getInt32(n, true);
  m._free(at);
  if (!size) throw new Error('not a module of 4 channels and 31 samples');
  const all = m._malloc(mod.length + 8 + size + reports * 6 + 8), n2 = all + ((mod.length + 3) & ~3), out = n2 + 4, list = out + ((size + 3) & ~3);
  m.HEAPU8.set(mod, all);
  m._hy_wasm_from_mod(all, mod.length, out, n2, list);
  const bytes = m.HEAPU8.slice(out, out + size);
  m._free(all);
  return { bytes, reports };
}

const view = (file) => new DataView(file.buffer, file.byteOffset, file.byteLength);
export const instruments = (file) => file[0x11];
const entry = (file, n) => view(file).getUint32(0x2c) + (n - 1) * 24;
export const patchAt = (file, n) => view(file).getUint32(entry(file, n) + 4);
export const patchOf = (file, n) => [...file.subarray(patchAt(file, n), patchAt(file, n) + PATCH)];

/** The sample of instrument n as the converter stored it: signed bytes, loop start and length (0: no loop). */
export function sampleOf(file, n) {
  const v = view(file), e = entry(file, n), at = v.getUint32(e + 8), size = v.getUint32(e + 12);
  return { data: new Int8Array(file.slice(at, at + size).buffer), loopStart: v.getUint32(e + 16), loop: v.getUint32(e + 20), kind: file[e] };
}

/** Every place in the file that holds a file offset. */
function pointers(file) {
  const v = view(file), out = [0x20, 0x24, 0x28, 0x2c, 0x30, 0x34, 0x38, 0x3c];
  for (let n = 1; n <= instruments(file); n++) out.push(entry(file, n) + 4, entry(file, n) + 8);
  const patterns = v.getUint16(0x12), table = v.getUint32(0x28);
  for (let i = 0; i < patterns; i++) out.push(table + i * 8);
  return out;
}

/** The file without the bytes from `from` to `to`; every offset behind them follows. */
function cut(file, from, to) {
  const out = new Uint8Array(file.length - (to - from)), places = pointers(file);
  out.set(file.subarray(0, from));
  out.set(file.subarray(to), from);
  const v = view(out);
  for (const p of places) {
    const q = p >= to ? p - (to - from) : p, value = view(file).getUint32(p);
    if (value >= to) v.setUint32(q, value - (to - from));
  }
  return out;
}

/**
 * The song with synth instruments: `synths` maps an instrument number to { kind: 1 subtractive | 2 acid, params: 48 bytes }.
 * The sample bytes of such an instrument leave the file. `tables`: wavetables { frames, power, levels } of the song.
 */
export function withSynths(m, file, synths, tables = []) {
  let out = Uint8Array.from(file);
  for (const [key, { kind, params }] of Object.entries(synths)) {
    const n = +key, v = view(out), e = entry(out, n), data = v.getUint32(e + 8), size = v.getUint32(e + 12);
    out.set(params, patchAt(out, n));
    if (kind === 1 && params[13] >= 5) out[patchAt(out, n) + 13] = 0; // the player refuses a wavetable it does not have yet: named below
    out[e] = kind;
    out.fill(0, e + 2, e + 4);
    out.fill(0, e + 8, e + 24);
    if (size) out = cut(out, data, data + size + 1); // one byte follows every sample
  }
  if (tables.length > 8) throw new Error(`${tables.length} wavetables: the player takes 8 in a song (hy_validate.c bad_wavetables, hy_waves.s)`);
  if (tables.length) {
    const packed = Uint8Array.from([tables.length, ...tables.flatMap((t) => [t.frames, t.power]), ...tables.flatMap((t) => t.levels)]);
    const room = packed.length + tables.length * 6 + 6, answer = (out.length + 3) & ~3;
    const at = m._malloc(answer + room + packed.length);
    m.HEAPU8.set(out, at);
    m.HEAPU8.set(packed, at + answer + room);
    const length = m._hy_wasm_set_wavetables(at, out.length, at + answer + room, packed.length);
    if (!length) throw new Error('the player refuses the wavetables');
    out = m.HEAPU8.slice(at, at + length);
    m._free(at);
    for (const [key, { kind, params }] of Object.entries(synths)) if (kind === 1) out[patchAt(out, +key) + 13] = params[13];
  }
  const why = refusal(m, out);
  if (why) throw new Error(`the player refuses the song: ${why}`);
  return out;
}

/** The song with every instrument but `n` at volume 0: what `n` alone plays, with all its cells and effects. */
export function solo(file, n) {
  const out = Uint8Array.from(file);
  for (let i = 1; i <= instruments(out); i++) if (i !== n) out[patchAt(out, i)] = 0;
  return out;
}

/** `seconds` of the song from an order and row, as [left, right] at RATE. */
export function render(m, file, seconds, order = 0, row = 0) {
  const at = m._malloc(file.length), frames = Math.round(seconds * RATE), CH = 4096, buf = m._malloc(CH * 8);
  m.HEAPU8.set(file, at);
  const rc = m._hy_wasm_load(at, file.length, RATE);
  m._free(at);
  if (rc) throw new Error(`load ${rc}: ${refusal(m, file)}`);
  if (order || row) {
    m._hy_wasm_seek(order, row);
    // the player runs the song up to the place inside render(), 200 slices a call, silent; calls of 0 frames do that and take nothing off the song
    // shortcut: a fixed number of calls, ask the player when it can say that it is there
    for (let i = 0; i < 20000; i++) m._hy_wasm_render(buf, 0);
  }
  const l = new Float32Array(frames), r = new Float32Array(frames);
  for (let done = 0; done < frames;) {
    const n = Math.min(CH, frames - done), got = m._hy_wasm_render(buf, n);
    const f = new Float32Array(m.HEAPU8.buffer, buf, n * 2);
    for (let i = 0; i < got; i++) { l[done + i] = f[i * 2]; r[done + i] = f[i * 2 + 1]; }
    if (got < n) break;
    done += n;
  }
  m._free(buf);
  return [l, r];
}

export const mono = ([l, r]) => l.map((v, i) => (v + r[i]) / 2);

export function writeWav(file, [l, r], gain = 1) {
  if (fs.existsSync(file)) throw new Error(`${file} exists: nothing is overwritten`);
  const b = Buffer.alloc(44 + l.length * 4);
  b.write('RIFF', 0); b.writeUInt32LE(36 + l.length * 4, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22);
  b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(l.length * 4, 40);
  const s = (x) => Math.max(-32768, Math.min(32767, Math.round(x * gain * 32767)));
  for (let i = 0; i < l.length; i++) { b.writeInt16LE(s(l[i]), 44 + i * 4); b.writeInt16LE(s(r[i]), 46 + i * 4); }
  fs.writeFileSync(file, b);
}

/* ---- figures ---- */

const N = 1024, HOP = 256;
const WIN = Float64Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (-2 * Math.PI) / len;
    for (let i = 0; i < n; i += len) for (let k = 0; k < len / 2; k++) {
      const c = Math.cos(a * k), s = Math.sin(a * k), x = i + k, y = x + len / 2, tr = re[y] * c - im[y] * s, ti = re[y] * s + im[y] * c;
      re[y] = re[x] - tr; im[y] = im[x] - ti; re[x] += tr; im[x] += ti;
    }
  }
}
/** Power spectrum of N samples from `at`. */
export function spectrum(x, at, n = N) {
  const re = new Float64Array(n), im = new Float64Array(n);
  for (let i = 0; i < n; i++) re[i] = (x[at + i] ?? 0) * (n === N ? WIN[i] : 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));
  fft(re, im);
  return re.subarray(0, n / 2).map((v, i) => v * v + im[i] * im[i]);
}
/** Third-octave band edges from 40 Hz to the top, as bin numbers. */
const EDGES = (() => { const out = []; for (let f = 40; f < RATE / 2; f *= 2 ** (1 / 3)) out.push(Math.max(1, Math.round((f * N) / RATE))); out.push(N / 2); return [...new Set(out)]; })();
export const BANDS = EDGES.length - 1;
/** Band powers over time: frames of BANDS values, a frame every HOP samples (9 ms). */
export function bands(x) {
  const out = [];
  for (let at = 0; at + N <= x.length; at += HOP) {
    const p = spectrum(x, at), row = new Float64Array(BANDS);
    for (let b = 0; b < BANDS; b++) for (let i = EDGES[b]; i < EDGES[b + 1]; i++) row[b] += p[i];
    out.push(row);
  }
  return out;
}
const dB = (p) => 10 * Math.log10(p + 1e-12);
/**
 * How far `b` is from the reference `a` (both from bands()):
 *   spectrum: mean absolute difference in dB over every band and frame where one of the two is within 50 dB of the loudest band of a
 *             (a difference counts as 30 dB at most; silence against sound counts as 30),
 *   level: b minus a in dB over the whole stretch, tone: the same figure with the level difference taken out per frame (timbre only),
 *   envelope: correlation of the two loudness curves in dB over the frames where a sounds.
 */
export function distance(a, b) {
  const frames = Math.min(a.length, b.length);
  let top = 0, ea = 0, eb = 0;
  for (let f = 0; f < frames; f++) for (let k = 0; k < BANDS; k++) { top = Math.max(top, a[f][k]); ea += a[f][k]; eb += b[f][k]; }
  const floor = top * 1e-5, la = [], lb = [];
  let sum = 0, count = 0, tone = 0;
  for (let f = 0; f < frames; f++) {
    let fa = 0, fb = 0;
    for (let k = 0; k < BANDS; k++) { fa += a[f][k]; fb += b[f][k]; }
    const shift = fa > floor && fb > floor ? dB(fa) - dB(fb) : 0;
    if (fa > floor) { la.push(dB(fa)); lb.push(Math.max(dB(fb), dB(floor))); }
    for (let k = 0; k < BANDS; k++) {
      if (a[f][k] < floor && b[f][k] < floor) continue;
      const da = dB(Math.max(a[f][k], floor)), db = dB(Math.max(b[f][k], floor));
      sum += Math.min(30, Math.abs(da - db));
      tone += Math.min(30, Math.abs(da - db - shift));
      count++;
    }
  }
  const mean = (v) => v.reduce((s, x) => s + x, 0) / (v.length || 1), ma = mean(la), mb = mean(lb);
  let c = 0, va = 0, vb = 0;
  la.forEach((x, i) => { c += (x - ma) * (lb[i] - mb); va += (x - ma) ** 2; vb += (lb[i] - mb) ** 2; });
  return { spectrum: count ? sum / count : 0, tone: count ? tone / count : 0, level: dB(eb) - dB(ea), envelope: va && vb ? c / Math.sqrt(va * vb) : 0 };
}

const LONG = 2048, LAGS = [60, 1300];
/**
 * How much a sound repeats itself, 0 to 1: the strongest correlation of 72 ms with itself 2 to 45 ms later, on the slope of the wave
 * (so that a low hum does not count), the median over up to `most` stretches that sound from end to end; 0 when fewer than 3 do.
 * Noise and drums stay under 0.5. A wavetable that reads such a sample as one cycle reaches 0.9: the same few ms again and
 * again, heard as a metallic flutter.
 */
export function repetition(x, most = 100) {
  let top = 0;
  for (const y of x) top = Math.max(top, Math.abs(y));
  const places = [];
  for (let at = 0; top && at + LONG < x.length; at += LONG / 2) {
    let sounds = true;
    for (let q = at; q < at + LONG; q += LONG / 4) { let e = 0; for (let i = q; i < q + LONG / 4; i++) e += x[i] * x[i]; sounds &&= Math.sqrt(e / (LONG / 4)) >= top * 0.02; }
    if (sounds) places.push(at);
  }
  if (places.length < 3) return 0;
  const step = Math.max(1, places.length / most), found = [], d = new Float64Array(LONG), energy = new Float64Array(LONG + 1);
  for (let k = 0; k < places.length; k += step) {
    const at = places[Math.floor(k)];
    for (let i = 0; i < LONG; i++) { d[i] = x[at + i + 1] - x[at + i]; energy[i + 1] = energy[i] + d[i] * d[i]; }
    let best = 0;
    for (let lag = LAGS[0]; lag <= LAGS[1]; lag++) {
      let c = 0;
      for (let i = lag; i < LONG; i++) c += d[i] * d[i - lag];
      best = Math.max(best, c / Math.sqrt(energy[LONG - lag] * (energy[LONG] - energy[lag]) + 1e-12));
    }
    found.push(best);
  }
  return found.sort((a, b) => a - b)[found.length >> 1];
}
/** A synth may repeat itself this much more than its sample. The songs the owner passed reach 0.17, the metallic ones start at 0.5. */
export const FLUTTER = 0.3;
