import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { readFm1AmbWasmData, type Fm1AmbWasmData } from '../fm1ambWasm';
import { FM1AMB_P, FM1AMB_SECTIONS, FM1AMB_TEMPO_MAX, FM1AMB_TEMPO_MIN, fm1ambTempoFromBpm } from '../fm1ambParams';

const dir = path.resolve(__dirname, '../../../../public/fm1amb');
let cached: Promise<Fm1AmbWasmData> | null = null;
const load = () => (cached ??= readFm1AmbWasmData(
  fs.readFileSync(path.join(dir, 'Fm1Amb.js'), 'utf8'),
  fs.readFileSync(path.join(dir, 'Fm1Amb.wasm')),
));

describe('AMB-1 wasm parameter table', () => {
  it('reads 28 named parameters with defaults inside their ranges', async () => {
    const d = await load();
    expect(d.params).toHaveLength(28);
    for (const p of d.params) {
      expect(p.name.length).toBeGreaterThan(0);
      expect(p.min).toBeLessThanOrEqual(p.def);
      expect(p.def).toBeLessThanOrEqual(p.max);
    }
  });

  it('matches the host indexes and the tempo range', async () => {
    const d = await load();
    expect(d.index).toEqual(FM1AMB_P);
    expect(d.params[FM1AMB_P.tempo]).toMatchObject({ name: 'Tempo', min: FM1AMB_TEMPO_MIN, max: FM1AMB_TEMPO_MAX });
    expect(d.params[FM1AMB_P.root].choices).toHaveLength(12);
  });

  it('has sections that cover every parameter once', async () => {
    const d = await load();
    const covered = FM1AMB_SECTIONS.flatMap(([a, b]) => Array.from({ length: b - a }, (_, k) => a + k));
    expect(covered).toEqual(d.params.map((_, i) => i));
  });

  it('reads the 8 upstream pieces with values inside the ranges', async () => {
    const d = await load();
    expect(d.pieces.map((p) => p.name)).toEqual(
      ['Garden', 'Departures', 'Voices', 'Afternoon', 'Night Bus', 'Shoreline', 'Glass', 'Tides']);
    for (const piece of d.pieces) {
      piece.params.forEach((v, i) => {
        expect(v).toBeGreaterThanOrEqual(d.params[i].min);
        expect(v).toBeLessThanOrEqual(d.params[i].max);
      });
    }
  });

  it('clamps the song BPM into the engine tempo range', () => {
    expect(fm1ambTempoFromBpm(125)).toBe(120);
    expect(fm1ambTempoFromBpm(20)).toBe(30);
    expect(fm1ambTempoFromBpm(89.6)).toBe(90);
  });
});
