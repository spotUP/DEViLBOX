/**
 * QUARTET-KEYBOARD-VOICE (owner FAIL 2026-12-12): instrument 1 of horror zombies from crypt.sqt played nothing on the
 * keyboard and said "UADE plays the whole song with its own player". The parser made FurnaceAY instruments, but the
 * injectUADE path (withNativeThenUADE -> retagInstrumentsForUadeAudio) retagged every non-NATIVE_AUDITION voice to
 * UADEEditableSynth. A standalone voice the parser chose now survives; placeholders are still retagged.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { installWasmNodeFetch } from './helpers/dwNodeFetch';
import { parseQuartetFile } from '../formats/QuartetParser';
import { withNativeThenUADE, retagInstrumentsForUadeAudio } from '../parsers/withFallback';
import { isWholeSongSynth } from '@/engine/wholeSongSynths';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import type { FormatEnginePreferences } from '@/stores/useSettingsStore';

const NAME = 'horror zombies from crypt.sqt';
const bytes = readFileSync(resolve(__dirname, '../../../../public/data/songs/quartet-psg', NAME));
const buffer = () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;

let restore: () => void;
beforeAll(() => { restore = installWasmNodeFetch('quartet', 'Quartet'); });
afterAll(() => restore());

describe('Quartet PSG instruments keep a keyboard voice under UADE playback', () => {
  it('instrument 1 is a FurnaceAY keyboard voice after import, while UADE still plays the song', async () => {
    const ctx = { buffer: buffer(), originalFileName: NAME, prefs: {} as FormatEnginePreferences, subsong: 0 };
    const song = await withNativeThenUADE('quartet', ctx,
      (buf: Uint8Array | ArrayBuffer, name: string) => parseQuartetFile(buf as ArrayBuffer, name, 0),
      'QuartetParser', { injectUADE: true });
    expect((song as { uadeEditableFileData?: ArrayBuffer }).uadeEditableFileData).toBeTruthy();
    const inst = song.instruments.find(i => i.id === 1)!;
    expect(inst.synthType).toBe('FurnaceAY');
    expect(inst.furnace?.chipType).toBe(6);
    expect(isWholeSongSynth(inst.synthType)).toBe(false);
    expect(song.instruments.every(i => i.synthType === 'FurnaceAY')).toBe(true);
  });

  it('a plain Synth placeholder or an empty Sampler is still retagged to the UADE voice', () => {
    const song = { patterns: [], instruments: [
      { id: 1, name: '', type: 'synth', synthType: 'Synth', effects: [], volume: 0, pan: 0 },
      { id: 2, name: '', type: 'sample', synthType: 'Sampler', effects: [], volume: 0, pan: 0 },
    ] } as unknown as TrackerSong;
    retagInstrumentsForUadeAudio(song, buffer(), NAME);
    expect(song.instruments.map(i => i.synthType)).toEqual(['UADEEditableSynth', 'UADEEditableSynth']);
  });
});
