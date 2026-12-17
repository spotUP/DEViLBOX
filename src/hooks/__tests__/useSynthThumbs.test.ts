import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadSynthThumbs, resetSynthThumbs } from '../useSynthThumbs';

afterEach(() => { resetSynthThumbs(); vi.unstubAllGlobals(); });

describe('loadSynthThumbs', () => {
  it('maps each synth type to its file under synth-thumbs/ and fetches the manifest once', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve({ DX7: 'DX7.webp' }) });
    vi.stubGlobal('fetch', fetchMock);
    const m = await loadSynthThumbs();
    expect(m.DX7).toMatch(/synth-thumbs\/DX7\.webp$/);
    expect(m.TB303).toBeUndefined();
    await loadSynthThumbs();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('gives no thumbnails when the manifest is missing, so cards keep their icons', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false }));
    expect(await loadSynthThumbs()).toEqual({});
  });
});
