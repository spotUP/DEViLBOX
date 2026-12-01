/**
 * A SoundFont import gives one user preset per SoundFont preset (D2), each carrying only { hash, name } of the font
 * (D1); the preset survives a JSON save/load, and a song export embeds the font bytes so savedSongToApply restores them.
 * The FluidSynth host is a stub: its preset list stands in for what the worklet reports after loading the font.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const makeGain = () => ({ gain: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() });
vi.mock('@/utils/audio-context', () => ({
  getDevilboxAudioContext: () => ({ createGain: makeGain, sampleRate: 48000 }),
  noteToMidi: (n: number) => n,
}));

const listed = [
  { bank: 0, program: 0, name: 'Piano' },
  { bank: 128, program: 0, name: 'Standard Kit' },
];
const release = vi.fn();
vi.mock('@engine/fluidsynth/FluidSynthHost', () => ({
  USER_FONT_BANK_STEP: 256,
  FluidSynthHost: { acquire: () => ({ userSoundFont: () => ({ offset: 256, loaded: Promise.resolve(listed) }), release }) },
}));

import { soundFontPresetFormat } from '../soundFont';
import { embeddedUserSoundFonts, getUserSoundFont } from '@engine/fluidsynth/userSoundFonts';
import { sha256Hex } from '@/utils/sha256Hex';

const sf2 = new Uint8Array(readFileSync(resolve(__dirname, '../../../../public/fluidsynth/default.sf2')));

describe('SoundFont 2 preset import', () => {
  it('sniffs a SoundFont and not a SID Factory II song', () => {
    expect(soundFontPresetFormat.sniff(sf2)).toBe(true);
    expect(soundFontPresetFormat.sniff(new Uint8Array([0x00, 0x10, 0x37, 0x13, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe(false);
  });

  it('makes one preset per SoundFont preset that keeps only the font hash, and the export embeds the bytes', async () => {
    const { presets, errors } = await soundFontPresetFormat.parse(sf2, 'default.sf2');
    expect(errors).toEqual([]);
    expect(release).toHaveBeenCalledTimes(1);
    expect(presets.map((p) => p.name)).toEqual(['default: Piano', 'default: Standard Kit']);

    const hash = await sha256Hex(sf2);
    const restored = JSON.parse(JSON.stringify(presets[1].config)) as { fluidsynth: { bank: number; program: number; userSoundFont: { hash: string; name: string } } };
    expect(restored.fluidsynth.bank).toBe(128);
    expect(restored.fluidsynth.program).toBe(0);
    expect(restored.fluidsynth.userSoundFont).toEqual({ hash, name: 'default.sf2' });

    const embedded = embeddedUserSoundFonts([hash]);
    expect(Object.keys(embedded ?? {})).toEqual([hash]);
    expect((await getUserSoundFont(hash))?.length).toBe(sf2.length);
  });
});
