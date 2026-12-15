/**
 * Every ProTrekkr sample-page control (ProTrekkrSamplePage.tsx) writes an instrument.parameters key that the
 * exporter hands to the shim field table (writeProTrekkrParams -> ptk_set_field), Save_Ptk writes it, and a
 * re-import reads it back: Loop Start/End/Type, Finetune, Amplify, Fade Decay, Beat Lines, Beat Sync.
 * Length and Channels are read-only (the PCM is never resized) and must come back unchanged.
 * Pack Scheme + Bitrate (stored per instrument for .ptp packing) and a renamed slot are written too.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseProTrekkrFile } from '@/lib/import/formats/ProTrekkrParser';
import { buildProTrekkrFile } from '@/lib/export/ProTrekkrExporter';
import { useFormatStore } from '@stores/useFormatStore';

const file = 'protrekkr/primitive.ptk';
const b = readFileSync(join(process.cwd(), 'public/data/songs', file));
const buffer = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;

describe('ProTrekkr sample fields round trip', () => {
  it('export writes every edited sample-page field and keeps the read-only ones', async () => {
    useFormatStore.setState((s) => { s.protrekkrFieldEdits = {}; });
    const song = await parseProTrekkrFile(buffer, file);
    const inst = song.instruments.find((i) => i.parameters && (i.parameters['sample.length.0'] as number) > 64);
    expect(inst).toBeDefined();
    const p = inst!.parameters as Record<string, number>;
    const length = p['sample.length.0'];
    const edits: Record<string, number> = {
      'sample.loop_start.0': 8,
      'sample.loop_end.0': length - 4,
      'sample.loop_type.0': p['sample.loop_type.0'] === 1 ? 2 : 1,
      'sample.finetune.0': p['sample.finetune.0'] === -37 ? 41 : -37,
      'sample.amplify.0': 1.75,
      'sample.decay.0': 0.125,
      'sample.beat_lines': p['sample.beat_lines'] === 24 ? 12 : 24,
      'sample.beat_sync': p['sample.beat_sync'] ? 0 : 1,
      'sample.pack': 1,
      'sample.mp3_bitrate': p['sample.mp3_bitrate'] === 3 ? 4 : 3,
      // read-only: the shim must ignore these
      'sample.length.0': length + 100,
      'sample.channels.0': 2,
    };
    const channels = p['sample.channels.0'];
    Object.assign(p, edits);
    inst!.name = 'Renamed Bass';

    const out = await buildProTrekkrFile(song);
    const saved = out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer;
    const backInst = (await parseProTrekkrFile(saved, file)).instruments.find((i) => i.id === inst!.id)!;
    const back = backInst.parameters as Record<string, number>;
    expect(backInst.name).toBe('Renamed Bass');

    for (const k of ['sample.loop_start.0', 'sample.loop_end.0', 'sample.loop_type.0', 'sample.finetune.0',
      'sample.amplify.0', 'sample.decay.0', 'sample.beat_lines', 'sample.beat_sync', 'sample.pack', 'sample.mp3_bitrate']) {
      expect(back[k], k).toBeCloseTo(edits[k], 5);
    }
    expect(back['sample.length.0']).toBe(length);
    expect(back['sample.channels.0']).toBe(channels);
  });
});
