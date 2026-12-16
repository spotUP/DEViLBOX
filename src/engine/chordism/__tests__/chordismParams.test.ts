import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { CHORDISM_PARAMS } from '../chordismParams';
import { readChordismWasmData } from '../chordismPresets';

const dir = resolve(__dirname, '../../../../public/chordism');

describe('Chordism parameter table and presets', () => {
  it('matches the engine param table and reads 57 in-range presets', async () => {
    const data = await readChordismWasmData(
      readFileSync(resolve(dir, 'Chordism.js'), 'utf8'),
      readFileSync(resolve(dir, 'Chordism.wasm')),
    );
    expect(data.params.map(p => [p.name, p.min, p.max, p.def]))
      .toEqual(CHORDISM_PARAMS.map(d => [d.key, d.min, d.max, d.def]));
    for (const d of CHORDISM_PARAMS) {
      if (d.choices) expect(d.choices.length, d.key).toBe(d.max - d.min + 1);
    }
    expect(data.presets).toHaveLength(57);
    expect(data.presets[56].name).toBe('6/9 Shimmer');
    for (const preset of data.presets) {
      expect(preset.values).toHaveLength(CHORDISM_PARAMS.length);
      preset.values.forEach((v, i) => {
        expect(v, `${preset.name} ${CHORDISM_PARAMS[i].key}`).toBeGreaterThanOrEqual(CHORDISM_PARAMS[i].min);
        expect(v, `${preset.name} ${CHORDISM_PARAMS[i].key}`).toBeLessThanOrEqual(CHORDISM_PARAMS[i].max);
      });
    }
  });
});
