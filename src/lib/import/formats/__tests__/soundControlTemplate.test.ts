/**
 * Sound Control keyboard template (SILENT-VOICES G4f, 2026-12-08): sc_key plays instrument 0 of a 4.0/5.0 module, so the
 * shipped template must be a 4.0/5.0 module (version 3, offset 28 nonzero) whose instrument-0 entry points at real data.
 * The template is biing-bongcom.sc (Holger Gehrmann, modland) with the silent placeholder instrument 0 pointed at instrument 1.
 * SOUNDCONTROL-SILENT-SAMPLE0 (2026-12-16): the 1024-zero sample 0 is removed, so the first sample is PIANO32.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { isSoundControlFormat, parseSoundControlFile } from '../SoundControlParser';

const bytes = new Uint8Array(readFileSync('public/templates/soundControl.sc'));
const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

describe('Sound Control template', () => {
  it('is a 4.0/5.0 module with instrument 0 present', () => {
    expect(isSoundControlFormat(bytes)).toBe(true);
    expect(dv.getUint16(32)).toBe(3);
    expect(dv.getUint32(28)).not.toBe(0);
    const instTable = 64 + dv.getUint32(16) + dv.getUint32(20) + dv.getUint32(24);
    const inst0 = dv.getUint16(instTable);
    expect(inst0).not.toBe(0);
    expect(inst0).toBe(dv.getUint16(instTable + 2));
    const song = parseSoundControlFile(bytes, 'soundControl.sc');
    expect(song).not.toBeNull();
    expect(song!.instruments.length).toBe(2);
    expect(song!.instruments[0].name.trim()).toBe('PIANO32');
  });

  it('a note typed on one channel lands on that channel only (SOUNDCONTROL-ONE-CHANNEL)', () => {
    const song = parseSoundControlFile(bytes, 'soundControl.sc')!;
    const grown = song.uadePatternLayout!.growCell!(bytes, 0, 2, 1, { ...song.patterns[0].channels[1].rows[2], note: 37, instrument: 1 });
    if (typeof grown === 'string') throw new Error(grown);
    const after = parseSoundControlFile(grown, 'soundControl.sc')!;
    expect(after.numChannels).toBe(6);
    expect(after.patterns[0].channels.map((c) => c.rows[2].note)).toEqual([0, 37, 0, 0, 0, 0]);
    expect(after.patterns.map((p) => p.length)).toEqual(song.patterns.map((p) => p.length));
  });
});
