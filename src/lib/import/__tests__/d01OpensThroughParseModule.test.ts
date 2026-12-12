/**
 * The page opens an EdLib .d01 from the file browser through parseModuleToSong.
 * The TS AdPlug parser knows only RAD/HSC/DRO/IMF/CMF; any other AdPlug format
 * must fall through to the WASM extractor, or the grid is one empty pattern.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { parseModuleToSong } from '../parseModuleToSong';
import { invalidateAdPlugModule } from '../formats/AdPlugWasmExtractor';

const root = path.resolve(__dirname, '../../../..');
const file = path.join(root, 'public/data/songs/ad-lib/EdLib D01/JCH/crooner.d01');

describe('EdLib D01 through parseModuleToSong', () => {
  beforeAll(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.stubGlobal('fetch', async (url: string) => {
      const f = path.join(root, 'public', url.split('?')[0]);
      const type = f.endsWith('.wasm') ? 'application/wasm' : 'text/javascript';
      return new Response(readFileSync(f), { headers: { 'Content-Type': type } });
    });
  });
  afterAll(() => { invalidateAdPlugModule(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it('crooner.d01 opens with the WASM grid, not the empty TS stub', async () => {
    const song = await parseModuleToSong(new File([readFileSync(file)], 'crooner.d01'));
    expect(song.adplugFileData).toBeTruthy();
    expect(song.patterns[0].channels.length).toBe(10);
    const noteRows = new Set<number>();
    song.patterns.forEach((p, pi) => p.channels.forEach((ch) => ch.rows.forEach((c, r) => {
      if (c.note > 0 && c.note < 97) noteRows.add(pi * 64 + r);
    })));
    expect(noteRows.size).toBeGreaterThan(64);
  }, 60_000);
});
