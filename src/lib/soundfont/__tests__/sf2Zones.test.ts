// @vitest-environment node
/**
 * GF-7: the zones of a SoundFont preset are read from the file, edits are written back as generators of the
 * instrument zone, and one zone's sample can be taken out. Fixture: the app's own public/fluidsynth/default.sf2.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { applySf2ZoneEdits, extractSf2Zone, parseSf2, serializeSf2, sf2SampleOptions, sf2Zones, withSf2ZoneEdits, type Sf2ZoneEdits } from '../sf2Zones';
import { zoneSampleInstrument } from '../zoneEditActions';

const bytes = new Uint8Array(readFileSync(resolve(__dirname, '../../../../public/fluidsynth/default.sf2')));
const sf = parseSf2(bytes);
const DRUMS = { bank: 128, program: 7 }; // TR-808 Drumset 2: many zones

describe('SoundFont zones', () => {
  it('reads the known zones of a parsed file', () => {
    expect(sf.presets).toHaveLength(136);
    expect(sf.presets[0]).toMatchObject({ name: 'Space Flute', bank: 0, program: 127 });
    // Space Flute: one zone over every key, sample FM4-0440 (header: 108 frames at 32 kHz, loop 30 to 102)
    expect(sf2Zones(sf, 0, 127)).toEqual([{
      id: 1, sampleId: 1, sampleName: 'FM4-0440', keyLow: 0, keyHigh: 127, velLow: 0, velHigh: 127, rootKey: 57, semitones: 0, cents: 0,
      loopMode: 'always', loopStart: 30, loopEnd: 102, length: 108, sampleRate: 32000, sampleStart: 0,
    }]);
    const drums = sf2Zones(sf, DRUMS.bank, DRUMS.program);
    expect(drums.length).toBeGreaterThan(8);
    for (const z of drums) {
      expect(z.keyLow).toBeLessThanOrEqual(z.keyHigh);
      expect(z.keyHigh).toBeLessThanOrEqual(127);
      expect(sf.samples[z.sampleId].name).toBe(z.sampleName);
    }
    expect(sf2Zones(sf, 5, 5)).toEqual([]); // no such preset
  });

  it('writes the file back byte for byte when nothing is edited', () => {
    expect(serializeSf2(sf)).toEqual(bytes);
    expect(applySf2ZoneEdits(bytes, {})).toEqual(bytes);
  });

  it('gives the same zones after edit, save and reload', () => {
    const drums = sf2Zones(sf, DRUMS.bank, DRUMS.program);
    const [a, b] = drums;
    const other = sf2SampleOptions(sf).find((s) => s.id !== a.sampleId && s.id !== b.sampleId)!;
    const edits: Sf2ZoneEdits = {
      [a.id]: { keyLow: 40, keyHigh: 52, velLow: 10, velHigh: 90, rootKey: 45, semitones: -3, cents: 17, loopMode: 'sustain', loopStart: 5, loopEnd: 60 },
      [b.id]: { sampleId: other.id },
    };
    // Saved with the song: the edits are plain data in the instrument config
    const saved = JSON.parse(JSON.stringify({ zoneEdits: edits })) as { zoneEdits: Sf2ZoneEdits };
    const reloaded = sf2Zones(parseSf2(applySf2ZoneEdits(bytes, saved.zoneEdits)), DRUMS.bank, DRUMS.program);
    expect(reloaded).toEqual(sf2Zones(withSf2ZoneEdits(sf, edits), DRUMS.bank, DRUMS.program));
    expect(reloaded.find((z) => z.id === a.id)).toMatchObject(edits[a.id]);
    const swapped = reloaded.find((z) => z.id === b.id)!;
    expect(swapped).toMatchObject({ sampleId: other.id, sampleName: other.name });
    // The swapped zone plays the new sample from that sample's own header
    const header = sf.samples[other.id];
    expect(swapped).toMatchObject({ sampleStart: header.start, length: header.end - header.start, loopStart: header.loopStart - header.start });
    // Every other zone is as it was
    for (const z of drums.slice(2)) expect(reloaded.find((r) => r.id === z.id)).toEqual(z);
    // A second edit on top of the first starts from the original file: same result as both at once
    expect(sf2Zones(parseSf2(applySf2ZoneEdits(bytes, { [a.id]: edits[a.id] })), DRUMS.bank, DRUMS.program).find((z) => z.id === b.id)).toEqual(b);
  });

  it('handles overlapping and out of range zones', () => {
    const drums = sf2Zones(sf, DRUMS.bank, DRUMS.program);
    const [a, b] = drums;
    const edited = sf2Zones(withSf2ZoneEdits(sf, {
      [a.id]: { keyLow: -20, keyHigh: 300, velLow: 100, velHigh: 20, loopStart: -5, loopEnd: 99999999, cents: 500 },
      [b.id]: { keyLow: 60, keyHigh: 50 },
      '99999': { keyLow: 1 }, // no such zone: ignored
    }), DRUMS.bank, DRUMS.program);
    const ea = edited.find((z) => z.id === a.id)!, eb = edited.find((z) => z.id === b.id)!;
    // Clamped to the format's range; a high end below the low end becomes the low end
    expect(ea).toMatchObject({ keyLow: 0, keyHigh: 127, velLow: 100, velHigh: 100, loopStart: 0, loopEnd: ea.length, cents: 99 });
    expect(eb).toMatchObject({ keyLow: 60, keyHigh: 60 });
    // Both zones now cover key 60: overlapping zones are both listed
    expect(edited.filter((z) => z.keyLow <= 60 && z.keyHigh >= 60).map((z) => z.id)).toEqual(expect.arrayContaining([a.id, b.id]));
    expect(edited).toHaveLength(drums.length);
  });

  it('extracts the exact sample data, root key and loop of a zone', () => {
    const [zone] = sf2Zones(sf, 0, 127);
    const out = extractSf2Zone(sf, zone);
    const smpl = sf.lists.find((l) => l.type === 'sdta')!.chunks.find((c) => c.id === 'smpl')!.data;
    const header = sf.samples[zone.sampleId];
    expect(out.pcm).toHaveLength(header.end - header.start);
    expect(new Uint8Array(out.pcm.buffer)).toEqual(smpl.slice(header.start * 2, header.end * 2));
    expect(out).toMatchObject({ name: 'FM4-0440', sampleRate: 32000, rootKey: 57, cents: 0, loop: { start: 30, end: 102 } });

    const inst = zoneSampleInstrument(out);
    expect(inst).toMatchObject({ synthType: 'Sampler', name: 'FM4-0440', sample: { baseNote: 'A3', detune: 0, loop: true, loopStart: 30, loopEnd: 102, sampleRate: 32000 } });
    // The WAV holds the same frames
    const wav = new Uint8Array(inst.sample!.audioBuffer!);
    const data = wav.findIndex((_, i) => wav[i] === 0x64 && wav[i + 1] === 0x61 && wav[i + 2] === 0x74 && wav[i + 3] === 0x61) + 8;
    expect(wav.slice(data, data + out.pcm.length * 2)).toEqual(new Uint8Array(out.pcm.buffer));

    // Tuning: whole semitones move the root key, the rest stays as cents; no loop when the zone does not loop
    const tuned = sf2Zones(withSf2ZoneEdits(sf, { [zone.id]: { semitones: 2, cents: -30, loopMode: 'none' } }), 0, 127)[0];
    expect(extractSf2Zone(sf, tuned)).toMatchObject({ rootKey: 55, cents: -30, loop: null });
  });
});
