import { describe, it, expect } from 'vitest';
import { buildAMPreviewModule, ntBlockOffset, AM_MAGIC } from '../stamNtBlock';
import { buildNTFile } from '@/lib/export/StartrekkerAMExporter';
import { DEFAULT_STARTREKKER_AM } from '@/types/instrument/defaults';
import type { TrackerSong } from '@/engine/TrackerReplayer';

describe('StarTrekker AM .nt block', () => {
  it('preview module holds the config as instrument 1, signed words included', () => {
    const { nt } = buildAMPreviewModule({ ...DEFAULT_STARTREKKER_AM, vibFreqStep: -3, vibSpeed: 40 });
    const v = new DataView(nt.buffer);
    const base = ntBlockOffset(1);
    expect(base).toBe(144);
    expect(v.getUint16(base)).toBe(AM_MAGIC);
    expect(v.getInt16(base + 28)).toBe(-3);
    expect(v.getUint16(base + 32)).toBe(40);
  });

  it('export writes song instrument index 0 at MOD slot 1 and keeps the song .nt bytes', () => {
    const src = new Uint8Array(24 + 32 * 120);
    src[24 + 2 * 120 + 50] = 0xAB; // a byte no editor field covers
    const song = {
      startrekkerAMNtData: src.buffer,
      instruments: [{ synthType: 'StartrekkerAMSynth', startrekkerAM: { ...DEFAULT_STARTREKKER_AM, waveform: 2 } }],
    } as unknown as TrackerSong;
    const nt = buildNTFile(song);
    const v = new DataView(nt.buffer);
    expect(v.getUint16(144)).toBe(AM_MAGIC);
    expect(v.getUint16(144 + 26)).toBe(2);
    expect(v.getUint16(24)).toBe(0);
    expect(nt[24 + 2 * 120 + 50]).toBe(0xAB);
  });
});
