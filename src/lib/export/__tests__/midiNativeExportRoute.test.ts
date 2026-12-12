// A .mid opened through parseModuleToSong (format tagged 'XM') exported as a converted .xm: the song did not carry
// midiFileData, so the router's MIDI writer never matched. It must export the .mid it came from.
import { it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseModuleToSong } from '@lib/import/parseModuleToSong';
import { exportNativeSong } from '../nativeExportRouter';

it('an unedited .mid exports as its own .mid bytes, not an .xm', async () => {
  const raw = new Uint8Array(readFileSync('public/data/songs/midi/303_pattern_1.mid'));
  const song = await parseModuleToSong(new File([raw], '303_pattern_1.mid'));
  const out = await exportNativeSong(song);
  expect(out?.filename).toMatch(/\.mid$/);
  expect(Buffer.from(out!.data).equals(Buffer.from(raw))).toBe(true);
}, 30000);
