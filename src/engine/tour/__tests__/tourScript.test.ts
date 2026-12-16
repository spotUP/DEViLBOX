import { describe, it, expect, vi, beforeEach } from 'vitest';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const openSong = vi.fn(async () => ({ ok: true }));
vi.mock('@/lib/song/openSong', () => ({ openSong }));
vi.mock('@/stores/useUIStore', () => ({ useUIStore: { getState: () => ({ setActiveView: () => {} }) } }));
vi.mock('@/stores/useSpeechActivityStore', () => ({ useSpeechActivityStore: { getState: () => ({}) } }));

import { TOUR_SONGS, loadTrackerSong } from '../tourScript';

describe('tour songs', () => {
  beforeEach(() => {
    openSong.mockClear();
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new ArrayBuffer(4))));
  });

  it('every song the tour loads exists under public/ (303 demo failed to load)', () => {
    for (const path of Object.values(TOUR_SONGS)) {
      expect(existsSync(join(process.cwd(), 'public', path)), path).toBe(true);
    }
  });

  it('a tour load never starts playback itself (music kept playing behind the sample editor)', async () => {
    await loadTrackerSong(TOUR_SONGS.sampleMod);
    expect(openSong).toHaveBeenCalledTimes(1);
    expect(openSong.mock.calls[0]).toEqual([expect.anything(), { origin: 'tour', start: false }]);
  });
});

describe('tour effects steps carry themselves with the AHX song', () => {
  it('the AHX plays through every master FX and DJ FX step, and no step asks for a pad press', async () => {
    let playing = false;
    vi.doMock('@/stores/useTransportStore', () => ({
      useTransportStore: { getState: () => ({ play: async () => { playing = true; }, stop: () => { playing = false; } }) },
    }));
    vi.doMock('@/stores/useAudioStore', () => ({ useAudioStore: { getState: () => ({ setMasterEffects: () => {} }) } }));
    vi.doMock('@/stores/useDrumPadStore', () => ({
      useDrumPadStore: { getState: () => ({ programs: new Map([['C-01', {}]]), saveProgram: () => {}, loadProgram: () => {} }) },
    }));
    vi.doMock('@/engine/drumpad/DjFxActions', () => ({ fireDjFx: () => {}, releaseDjFx: () => {} }));
    // The steps' waits are timing only: run them at once.
    vi.stubGlobal('setTimeout', (fn: () => void) => { queueMicrotask(fn); return 0; });
    try {
      const { TOUR_SCRIPT } = await import('../tourScript');
      const ids = TOUR_SCRIPT.map(s => s.id);
      const span = (from: string, to: string) => TOUR_SCRIPT.slice(ids.indexOf(from), ids.indexOf(to) + 1);
      openSong.mockClear();
      for (const step of [...span('tracker-load', 'masterfx-clear'), ...span('drumpad-djfx-switch', 'drumpad-banks')]) {
        await step.action?.();
        if (step.id === 'tracker-load' || step.id === 'drumpad-djfx-switch') {
          const file = (openSong.mock.calls.at(-1) as unknown as [{ file: File }])[0].file;
          expect(file.name, step.id).toBe(TOUR_SONGS.ahx.split('/').pop());
        }
        if (step.id !== 'tracker-load') expect(playing, step.id).toBe(true);
        expect(step.narration, step.id).not.toMatch(/\b(hold|click|tap|press|hit)\b/i);
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
