import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { isStartrekkerNT, parseStartrekkerAMFile } from '../formats/StartrekkerAMParser';

const dir = resolve(__dirname, '../../../../public/data/songs/audio-sculpture');
const ab = (f: string): ArrayBuffer => {
  const b = readFileSync(resolve(dir, f));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};

describe('Audio Sculpture .as bank through the StarTrekker AM parser', () => {
  const mod = ab('turtle-ready.adsc');
  const as = ab('turtle-ready.adsc.as');

  it('recognises the AudioSculpture10 header as an AM bank', () => {
    expect(isStartrekkerNT(as)).toBe(true);
  });

  it('gives AM synth instruments from the .as and a 4-channel grid', () => {
    const song = parseStartrekkerAMFile(mod, 'turtle-ready.adsc', as);
    const am = song.instruments.filter((i) => i.synthType === 'StartrekkerAMSynth');
    expect(am.length).toBeGreaterThan(0);
    expect(am[0].startrekkerAM).toBeDefined();
    expect(song.numChannels).toBe(4);
    expect(song.patterns.length).toBeGreaterThan(0);
    expect(song.patterns.some((p) => p.channels.some((c) => c.rows.some((r) => r.note > 0)))).toBe(true);
    expect(song.startrekkerAMNtData?.byteLength).toBe(as.byteLength);
  });
});
