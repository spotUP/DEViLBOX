import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { isStartrekkerNT, parseStartrekkerAMFile } from '../formats/StartrekkerAMParser';
import { getInstrumentSynthInfo } from '@constants/synthCategories';

const dir = resolve(__dirname, '../../../../public/data/songs/audio-sculpture/_unknown');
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

  it('shows as Audio Sculpture, on the one StarTrekker AM engine and editor', () => {
    const song = parseStartrekkerAMFile(mod, 'turtle-ready.adsc', as);
    expect(song.name).toMatch(/\[Audio Sculpture\]$/);
    const am = song.instruments.filter((i) => i.synthType === 'StartrekkerAMSynth');
    expect(am.length).toBeGreaterThan(0);
    for (const inst of am) {
      expect(inst.startrekkerAM?.variant).toBe('audioSculpture');
      expect(getInstrumentSynthInfo(inst).name).toBe('Audio Sculpture');
    }
  });

  it('keeps a StarTrekker AM bank as StarTrekker AM', () => {
    const nt = new Uint8Array(as.slice(0));
    nt.set(Array.from('ST1.3 ModuleINFO', (c) => c.charCodeAt(0)), 0);
    const song = parseStartrekkerAMFile(mod, 'turtle-ready.mod', nt.buffer);
    expect(song.name).toMatch(/\[StarTrekker AM\]$/);
    const am = song.instruments.find((i) => i.synthType === 'StartrekkerAMSynth')!;
    expect(am.startrekkerAM?.variant).toBeUndefined();
    expect(getInstrumentSynthInfo(am).name).toBe('StarTrekker AM');
  });

  // A lone .adsc (no bank) still shows as Audio Sculpture: the route says so, and every AM instrument (the
  // no-bank ones and the Song Preview fallback included) carries the variant (owner: "it also says startrekker").
  it('labels every AM instrument of turtle-ready Audio Sculpture, with and without its bank', () => {
    for (const bank of [as, null]) {
      const song = parseStartrekkerAMFile(mod, 'turtle-ready.adsc', bank, true);
      expect(song.name).toMatch(/\[Audio Sculpture\]$/);
      const am = song.instruments.filter((i) => i.synthType === 'StartrekkerAMSynth');
      expect(am.length).toBeGreaterThan(0);
      for (const inst of am) expect(getInstrumentSynthInfo(inst).name).toBe('Audio Sculpture');
    }
  });
});
