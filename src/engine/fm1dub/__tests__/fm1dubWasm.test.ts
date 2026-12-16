import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { readFm1DubWasmData, FM1DUB_EV, type Fm1DubWasmData } from '../fm1dubWasm';

const dir = path.resolve(__dirname, '../../../../public/fm1dub');
let cached: Promise<Fm1DubWasmData> | null = null;
const load = () => (cached ??= readFm1DubWasmData(
  fs.readFileSync(path.join(dir, 'Fm1Dub.js'), 'utf8'),
  fs.readFileSync(path.join(dir, 'Fm1Dub.wasm')),
));

describe('DUB-1 wasm parameter table', () => {
  it('reads 235 named parameters with defaults inside their ranges', async () => {
    const d = await load();
    expect(d.params).toHaveLength(235);
    for (const p of d.params) {
      expect(p.name.length).toBeGreaterThan(0);
      expect(p.min).toBeLessThanOrEqual(p.def);
      expect(p.def).toBeLessThanOrEqual(p.max);
    }
    expect(d.params[d.index.tempo].name).toBe('Tempo');
  });

  it('reads 8 pieces whose values sit inside the ranges', async () => {
    const d = await load();
    expect(d.pieces).toHaveLength(8);
    for (const piece of d.pieces) {
      expect(piece.params).toHaveLength(235);
      piece.params.forEach((v, i) => {
        expect(v).toBeGreaterThanOrEqual(d.params[i].min);
        expect(v).toBeLessThanOrEqual(d.params[i].max);
      });
    }
  });

  it('generates a piece with chord, ping, bass and drum events in time order', async () => {
    const d = await load();
    const song = await d.generate(0, 1, 16);
    expect(song.frames).toBeGreaterThan(0);
    const kinds = new Set(song.events.map(e => e.kind));
    for (const k of [FM1DUB_EV.chord, FM1DUB_EV.ping, FM1DUB_EV.bassOn, FM1DUB_EV.drum]) expect(kinds.has(k)).toBe(true);
    for (let i = 1; i < song.events.length; i++) expect(song.events[i].time).toBeGreaterThanOrEqual(song.events[i - 1].time);
  });
});
