#!/usr/bin/env node
/**
 * Row by row: a softsynth recording against the recording of the original (whole song or one instrument alone).
 *   node rows.mjs <original.wav> <synth.wav> <ticks per row, comma list that repeats, e.g. 10,7> [rows, default 64] [bpm 125]
 * Per row: level of both in dB (mono RMS), the level in the last tick of the row (does the note still sound?), and the
 * pitch of both (autocorrelation, Hz) with the difference in cents. Both files are aligned on their first sound.
 */
import fs from 'node:fs';
export function wav(file) {
  const b = fs.readFileSync(file);
  let at = 12, fmt, data;
  while (at < b.length - 8) { const id = b.toString('latin1', at, at + 4), n = b.readUInt32LE(at + 4); if (id === 'fmt ') fmt = at + 8; if (id === 'data') { data = [at + 8, Math.min(n, b.length - at - 8)]; break; } at += 8 + n + (n & 1); }
  const tag = b.readUInt16LE(fmt), ch = b.readUInt16LE(fmt + 2), rate = b.readUInt32LE(fmt + 4), bits = b.readUInt16LE(fmt + 14);
  const n = Math.floor(data[1] / (bits / 8) / ch), out = Array.from({ length: ch }, () => new Float32Array(n));
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) { const o = data[0] + (i * ch + c) * (bits / 8); out[c][i] = tag === 3 ? b.readFloatLE(o) : bits === 16 ? b.readInt16LE(o) / 32768 : b.readInt32LE(o) / 2147483648; }
  return { rate, ch: out, mono: out.length > 1 ? out[0].map((v, i) => (v + out[1][i]) / 2) : out[0] };
}
export const db = (x) => (x > 0 ? +(20 * Math.log10(x)).toFixed(1) : -99);
export function rms(x, a, b) { let e = 0; a = Math.max(0, a | 0); b = Math.min(x.length, b | 0); for (let i = a; i < b; i++) e += x[i] * x[i]; return b > a ? Math.sqrt(e / (b - a)) : 0; }
export function start(x) { let p = 0; for (const v of x) p = Math.max(p, Math.abs(v)); for (let i = 0; i < x.length; i++) if (Math.abs(x[i]) > p * 0.02) return i; return 0; }
/** Fundamental by normalised autocorrelation, 30 to 2000 Hz; 0 when the frame has no clear period. */
export function pitch(x, a, b, rate) {
  a |= 0; b = Math.min(x.length, b | 0); const n = b - a; if (n < rate / 30 * 2) return 0;
  let e0 = 0; for (let i = a; i < b; i++) e0 += x[i] * x[i]; if (e0 < 1e-7 * n) return 0;
  let best = 0, bestLag = 0; const lo = Math.floor(rate / 2000), hi = Math.min(Math.floor(rate / 30), n >> 1), cs = [];
  for (let lag = lo; lag <= hi; lag++) { let c = 0, e1 = 0, e2 = 0; for (let i = a; i < b - lag; i++) { c += x[i] * x[i + lag]; e1 += x[i] * x[i]; e2 += x[i + lag] * x[i + lag]; } cs[lag] = c / Math.sqrt(e1 * e2 + 1e-12); }
  for (let lag = lo + 1; lag < hi; lag++) if (cs[lag] > cs[lag - 1] && cs[lag] >= cs[lag + 1] && cs[lag] > 0.8) { if (cs[lag] > best + 0.05) { best = cs[lag]; bestLag = lag; } }
  if (!bestLag) return 0;
  const [y0, y1, y2] = [cs[bestLag - 1], cs[bestLag], cs[bestLag + 1]];
  return rate / (bestLag + (y0 - y2) / (2 * (y0 - 2 * y1 + y2) || 1) );
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const [fo, fs_, ticksArg, rowsArg = '64', bpm = '125'] = process.argv.slice(2);
  const o = wav(fo), s = wav(fs_), ticks = ticksArg.split(',').map(Number), tick = 2.5 / Number(bpm);
  const o0 = start(o.mono), s0 = start(s.mono);
  console.log(`first sound: original ${(o0 / o.rate).toFixed(3)} s, synth ${(s0 / s.rate).toFixed(3)} s`);
  console.log('row  orig dB  synth dB  diff | last tick orig synth | Hz orig  synth  cents');
  let t = 0, sum = 0, n = 0;
  for (let r = 0; r < Number(rowsArg); r++) {
    const len = ticks[r % ticks.length] * tick, f = (w, w0, a, b) => [w0 + a * w.rate, w0 + b * w.rate];
    const lo = rms(o.mono, ...f(o, o0, t, t + len)), ls = rms(s.mono, ...f(s, s0, t, t + len));
    const eo = rms(o.mono, ...f(o, o0, t + len - tick, t + len)), es = rms(s.mono, ...f(s, s0, t + len - tick, t + len));
    const po = pitch(o.mono, ...f(o, o0, t + len / 2, t + len), o.rate), ps = pitch(s.mono, ...f(s, s0, t + len / 2, t + len), s.rate);
    if (lo > 1e-4) { sum += Math.abs(db(ls) - db(lo)); n++; }
    console.log(`${String(r).padStart(3)}  ${String(db(lo)).padStart(6)}  ${String(db(ls)).padStart(6)}  ${String(+(db(ls) - db(lo)).toFixed(1)).padStart(5)} | ${String(db(eo)).padStart(6)} ${String(db(es)).padStart(6)} | ${po.toFixed(1).padStart(7)} ${ps.toFixed(1).padStart(7)} ${po && ps ? (1200 * Math.log2(ps / po)).toFixed(0).padStart(5) : '    -'}`);
    t += len;
  }
  console.log(`mean absolute row level difference ${(sum / n).toFixed(1)} dB over ${n} rows`);
}
