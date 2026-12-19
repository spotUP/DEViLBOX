/** The TFMX drafts show real song data: walk totals equal the decoder-verified ones, and both drafts render. */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { loadTfmxDraftSong } from '../tfmxDraftSong';
import TfmxTimeDraft from '../TfmxTimeDraft';
import TfmxOriginalDraft from '../TfmxOriginalDraft';

const DIR = resolve(__dirname, '../../../../public/data/songs/tfmx');
const read = (file: string): ArrayBuffer => { const b = readFileSync(resolve(DIR, file)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };
// The song files are not in git: skip where they are absent.
const have = existsSync(resolve(DIR, 'mdat.monkey island')) && existsSync(resolve(DIR, 'mdat.hbtitle'));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe.skipIf(!have)('TFMX display drafts', () => {
  // Totals from the decoder (thoughts/shared/research/tfmx-column-speed-2026-12-19.md).
  it('walks Monkey Island as the decoder does', () => {
    const song = loadTfmxDraftSong(read('mdat.monkey island'), 'mdat.monkey island');
    expect([song.walk.ticks, song.walk.visits.length, song.unit, song.tracks.length]).toEqual([3456, 1, 12, 4]);
  });

  it('walks hbtitle as the decoder does', () => {
    const song = loadTfmxDraftSong(read('mdat.hbtitle'), 'mdat.hbtitle');
    expect([song.walk.ticks, song.walk.visits.length, song.unit]).toEqual([12496, 92, 8]);
    expect(song.walk.blocks.filter((b) => b.visits > 1).length).toBe(136);
    expect(song.lines.every((l, i) => i === 0 || l.tick >= song.lines[i - 1].tick)).toBe(true);
  });

  it.each([['tfmx-a', TfmxTimeDraft, 'Track 1'], ['tfmx-b', TfmxOriginalDraft, 'Track 1']] as const)('%s renders the real song', async (_id, Draft, text) => {
    vi.stubGlobal('fetch', async (url: string) => ({ ok: true, status: 200, arrayBuffer: async () => read(decodeURIComponent(url.split('/').pop()!)) }));
    render(<Draft />);
    expect((await screen.findAllByText(text, { exact: false })).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/pattern [0-9A-F]{2} transpose/).length).toBeGreaterThan(0);
  });
});
