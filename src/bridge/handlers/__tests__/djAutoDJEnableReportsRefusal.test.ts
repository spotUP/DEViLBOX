/**
 * dj_auto_dj_enable says when Auto DJ refused to start (2026-11-28, P0.1 run):
 * enable() returned "Need at least 2 playable tracks (have 0)", the handler
 * answered { ok: true }, and a 10-minute probe read the last set's frozen juggle
 * telemetry ("6 of 6 hands busy", "the transition owns the decks") while no deck
 * ever played. The refusal reaches the caller; a started set stays ok.
 */
import { describe, it, expect, vi } from 'vitest';

const enableAutoDJ = vi.fn<(startIndex?: number) => Promise<string | null>>();
vi.mock('../../../engine/dj/DJActions', () => ({ enableAutoDJ: (i?: number) => enableAutoDJ(i) }));

import { djAutoDJEnable } from '../djHandlers';

describe('dj_auto_dj_enable reports a refused start', () => {
  it('returns ok false with the reason when Auto DJ does not start', async () => {
    enableAutoDJ.mockResolvedValueOnce('Need at least 2 playable tracks (have 0)');
    const res = await djAutoDJEnable({});
    expect(res).toEqual({ ok: false, error: 'Need at least 2 playable tracks (have 0)' });
  });

  it('returns ok true when Auto DJ starts, passing the start index through', async () => {
    enableAutoDJ.mockResolvedValueOnce(null);
    const res = await djAutoDJEnable({ startIndex: 1 });
    expect(res).toEqual({ ok: true });
    expect(enableAutoDJ).toHaveBeenLastCalledWith(1);
  });
});
