#!/usr/bin/env node
/**
 * Draws the metallic flake paint tile of the silver DB303 mock: src/components/mobile-mock/db303-flake.png.
 * Fully procedural (seeded noise, no photograph pixels), wraps on all four sides, grey + alpha so it lies
 * over any base colour: white pixels lift it, black pixels lower it. Meant to be shown at half size
 * (320 px tile on 160 CSS px), so one flake is one device pixel on a 2x screen.
 * Layers, after tb303-photo-analysis-2026-12-20.md "Case, version 4": fine flake noise, a 2 px soft
 * component (paint body under the lacquer), sparse bright flakes and fewer dark pits. No low-frequency part: the owner found clouds blotchy.
 * Run: node tools/gen-db303-flake.mjs
 */
import { deflateSync, crc32 } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import assert from 'node:assert';

const N = 320;
let seed = 0x303db;
const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const gauss = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
const field = () => Float64Array.from({ length: N * N }, gauss);
/** Box blur that wraps, so the tile has no seam. */
const blur = (src, r) => {
  let a = src;
  for (const [dx, dy] of [[1, 0], [0, 1]]) {
    const b = new Float64Array(N * N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      let s = 0;
      for (let k = -r; k <= r; k++) s += a[((y + k * dy + N) % N) * N + ((x + k * dx + N) % N)];
      b[y * N + x] = s / (2 * r + 1);
    }
    a = b;
  }
  return a;
};
const unit = (f) => { let s = 0; for (const v of f) s += v * v; const k = 1 / Math.sqrt(s / f.length); return f.map((v) => v * k); };

const fine = field();
const soft = unit(blur(field(), 1));
// Even paint: the local mean (wrapping 25 px box, twice) is taken out, so no cloud or patch survives.
const grain = fine.map((v, i) => v * 2.6 + soft[i] * 2.2);
const low = blur(blur(grain, 12), 12);
const even = grain.map((v, i) => v - low[i]);
// Level change per pixel on a 0..255 scale.
const level = new Float64Array(N * N);
for (let i = 0; i < N * N; i++) {
  let d = even[i];
  const pick = rnd();
  if (pick < 0.014) d += 12 + rnd() * 26; // a flake lying flat to the light
  else if (pick < 0.02) d -= 8 + rnd() * 12; // a pit
  level[i] = d;
}

// Grey + alpha, 8 bit. Over a base near 200: white at alpha a lifts by 55a, black lowers by 200a.
const raw = Buffer.alloc(N * (1 + N * 2));
for (let y = 0; y < N; y++) {
  raw[y * (1 + N * 2)] = 0;
  for (let x = 0; x < N; x++) {
    const d = level[y * N + x];
    const o = y * (1 + N * 2) + 1 + x * 2;
    raw[o] = d > 0 ? 255 : 0;
    raw[o + 1] = Math.min(255, Math.round(d > 0 ? (d / 55) * 255 : (-d / 200) * 255));
  }
}
const chunk = (type, data) => {
  const body = Buffer.concat([Buffer.from(type), data]);
  const head = Buffer.alloc(4); head.writeUInt32BE(data.length);
  const tail = Buffer.alloc(4); tail.writeUInt32BE(crc32(body));
  return Buffer.concat([head, body, tail]);
};
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(N, 0); ihdr.writeUInt32BE(N, 4); ihdr[8] = 8; ihdr[9] = 4;
const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
assert(png.length < 200 * 1024, `tile is ${png.length} bytes, limit 200 KB`);
const out = new URL('../src/components/mobile-mock/db303-flake.png', import.meta.url);
writeFileSync(out, png);
console.log(`${out.pathname}: ${N}x${N}, ${png.length} bytes`);
