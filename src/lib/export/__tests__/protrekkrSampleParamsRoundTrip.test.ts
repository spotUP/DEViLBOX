// The ProTrekkr sample page stores per-split sample fields in instrument.parameters as
// `sample.<field>.<split>` (and `sample.beat_sync` / `sample.beat_lines` per instrument).
// readProTrekkrParams reads them, writeProTrekkrParams writes them through ptk_set_field,
// and ptk_save carries them into the file. Real song: protrekkr/primitive.ptk.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { openProTrekkrSong, readProTrekkrParams, writeProTrekkrParams, protrekkrSampleKey } from '@/engine/protrekkr/protrekkrGridWasm';

const bytesOf = (file: string) => new Uint8Array(readFileSync(join(process.cwd(), 'public/data/songs', file)));

describe('ProTrekkr sample page parameters', () => {
  it('decodes sample keys to the shim field index', () => {
    expect(protrekkrSampleKey('sample.loop_end.3', 5)).toEqual({ field: 'sample.loop_end', index: 5 * 16 + 3 });
    expect(protrekkrSampleKey('sample.beat_lines', 5)).toEqual({ field: 'sample.beat_lines', index: 5 });
    expect(protrekkrSampleKey('basenote_3', 5)).toBeNull();
  });

  it('reads, writes and saves loop, finetune, amplify and beat sync of a sampled split', async () => {
    let m = await openProTrekkrSong(bytesOf('protrekkr/primitive.ptk'));
    let inst = -1;
    for (let i = 0; i < 128 && inst < 0; i++) if (readProTrekkrParams(m, i)['sample.length.0'] > 100) inst = i;
    expect(inst).toBeGreaterThanOrEqual(0);
    const before = readProTrekkrParams(m, inst);
    const length = before['sample.length.0'];
    const edit = {
      'sample.loop_type.0': 2, 'sample.loop_start.0': 10, 'sample.loop_end.0': length - 4,
      'sample.finetune.0': -40, 'sample.amplify.0': 1.5, 'sample.beat_sync': 1, 'sample.beat_lines': 32,
      'sample.length.0': 7, // read-only: ignored
    };
    writeProTrekkrParams(m, inst, { ...before, ...edit });
    const size = m._ptk_save();
    const saved = m.HEAPU8.slice(m._ptk_saved(), m._ptk_saved() + size);
    m = await openProTrekkrSong(saved);
    expect(readProTrekkrParams(m, inst)).toMatchObject({ ...edit, 'sample.length.0': length });
  });
});
