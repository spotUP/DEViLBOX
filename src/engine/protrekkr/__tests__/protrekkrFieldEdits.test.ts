/**
 * ProTrekkr MIDI map edits (format store protrekkrFieldEdits) reach the exported .ptk through Save_Ptk:
 * an instrument's MIDI program and a track's MIDI channel read back as written, untouched entries keep the file's value.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseProTrekkrFile } from '@/lib/import/formats/ProTrekkrParser';
import { buildProTrekkrFile } from '@/lib/export/ProTrekkrExporter';
import { readProTrekkrFileFields, setProTrekkrField } from '@/engine/protrekkr/protrekkrFieldEdits';
import { useFormatStore } from '@stores/useFormatStore';

const file = 'protrekkr/primitive.ptk';
const b = readFileSync(join(process.cwd(), 'public/data/songs', file));
const buffer = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;

describe('ProTrekkr MIDI map edits', () => {
  it('export writes the edited MIDI program and track channel', async () => {
    const song = await parseProTrekkrFile(buffer, file);
    const before = await readProTrekkrFileFields(buffer, 'midi.track_program', 16);
    const programs = await readProTrekkrFileFields(buffer, 'midi.program', 128);
    useFormatStore.setState((s) => { s.protrekkrFieldEdits = {}; });
    setProTrekkrField('midi.program', 2, 42);
    setProTrekkrField('midi.track_program', 1, 9);
    const out = await buildProTrekkrFile(song);
    useFormatStore.setState((s) => { s.protrekkrFieldEdits = {}; });
    const saved = out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer;
    const p = await readProTrekkrFileFields(saved, 'midi.program', 128);
    const c = await readProTrekkrFileFields(saved, 'midi.track_program', 16);
    expect(p[2]).toBe(42);
    expect(c[1]).toBe(9);
    expect(c[0]).toBe(before[0]);
    expect(p[3]).toBe(programs[3]);
  });
});
