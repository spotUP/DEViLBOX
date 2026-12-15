/**
 * The instrument-page fields outside the sample page (ProTrekkrControls.tsx): the synth source (Synthprg), the
 * sample default volume (Sample_Vol), a split's base note and a synth parameter. Each control writes an
 * instrument.parameters key; the exporter hands it to ptk_set_instrument_param, Save_Ptk writes it, and a
 * re-import reads it back. sample_type_<s> is read-only and must come back unchanged.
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

describe('ProTrekkr instrument parameters round trip', () => {
  it('export writes the edited synth source, default volume, split base note and synth parameter', async () => {
    useFormatStore.setState((s) => { s.protrekkrFieldEdits = {}; });
    const song = await parseProTrekkrFile(buffer, file);
    // A slot with a sample in split 0: Save_Ptk writes a split's base note only when the split holds a sample
    // (files.cpp), and the editor shows base notes only for those splits.
    const inst = song.instruments.find((i) => i.parameters && (i.parameters.sample_type_0 as number) !== 0)!;
    expect(inst).toBeDefined();
    const p = inst.parameters as Record<string, number>;
    const sampleType = p.sample_type_0;
    const edits: Record<string, number> = {
      synthprg: p.synthprg === 5 ? 6 : 5,
      sample_vol: p.sample_vol === 32 ? 96 : 32,
      basenote_0: p.basenote_0 === 60 ? 61 : 60,
      vcf_cutoff: p.vcf_cutoff === 17 ? 99 : 17,
      sample_type_0: sampleType === 1 ? 2 : 1, // read-only: the shim must ignore it
    };
    Object.assign(p, edits);

    const out = await buildProTrekkrFile(song);
    const saved = out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer;
    const back = (await parseProTrekkrFile(saved, file)).instruments.find((i) => i.id === inst.id)!
      .parameters as Record<string, number>;
    for (const k of ['synthprg', 'sample_vol', 'basenote_0', 'vcf_cutoff']) expect(back[k], k).toBe(edits[k]);
    expect(back.sample_type_0).toBe(sampleType);
  });
});
