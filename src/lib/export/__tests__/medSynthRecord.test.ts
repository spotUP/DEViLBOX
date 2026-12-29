/** The settings of an OctaMED synth instrument come back from the exported module as they were set; without an edit it is the file. */
import { describe, expect, it } from 'vitest';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import type { OctaMEDConfig } from '@/types/instrument';
import { buildMedSynthModule } from '@/engine/__tests__/medSynthFixture';
import { parseMEDFile } from '@/lib/import/formats/MEDParser';
import { exportMED } from '../MEDExporter';

const wave = (length: number, seed: number) => Int8Array.from({ length }, (_, i) => ((i * seed) % 256) - 128);
const file = buildMedSynthModule({ waveforms: [wave(64, 4), wave(32, 9)], voltbl: [64, 0xf0, 2, 32, 0xff], wftbl: [0, 1, 0xff], volSpeed: 3, wfSpeed: 5, note: 25, volume: 48 });
const open = (bytes: Uint8Array) => parseMEDFile(bytes.slice().buffer as ArrayBuffer, 'x.mmd0') as unknown as TrackerSong;
const synthOf = (song: TrackerSong) => song.instruments[0].octamed!;
const saved = (edit: Partial<OctaMEDConfig>) => {
  const song = open(file);
  song.instruments = song.instruments.map((inst) => (inst.octamed ? { ...inst, octamed: { ...inst.octamed, ...edit } } : inst));
  return new Uint8Array(exportMED(song));
};

describe('an OctaMED module with an edited synth instrument', () => {
  it('is the file when nothing is edited', () => {
    expect(saved({})).toEqual(file);
  });

  it.each<[string, Partial<OctaMEDConfig>]>([
    ['volume', { volume: 20 }],
    ['volume table speed', { voltblSpeed: 7 }],
    ['waveform table speed', { wfSpeed: 9 }],
    ['volume table', { voltbl: Uint8Array.from({ length: 128 }, (_, i) => [10, 0xf1, 4, 60, 0xff][i] ?? 0xff) }],
    ['a longer waveform table', { wftbl: Uint8Array.from({ length: 128 }, (_, i) => [1, 0, 1, 0, 1, 0xfe, 0][i] ?? 0xff) }],
    ['waveforms', { waveforms: [wave(64, 7), wave(32, 11)] }],
  ])('keeps the %s', (_name, edit) => {
    const back = synthOf(open(saved(edit)));
    expect(back).toEqual({ ...synthOf(open(file)), ...edit });
  });
});
