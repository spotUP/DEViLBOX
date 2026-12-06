import { describe, it, expect } from 'vitest';
import { songBlacklist } from '../AutoDub';
import { movesNeedingChannelIsolation } from '../DubRouter';

describe('songBlacklist', () => {
  it('keeps channelMute eligible: it mutes at the engine, not on the dub bus', () => {
    expect(movesNeedingChannelIsolation()).not.toContain('channelMute');
  });
  it('adds channel-only moves on the whole-mix fallback, keeps the user list', () => {
    const set = songBlacklist(['tapeStop'], true);
    expect(set.has('tapeStop')).toBe(true);
    for (const id of movesNeedingChannelIsolation()) expect(set.has(id)).toBe(true);
    expect(set.has('channelMute')).toBe(false);
    expect(set.has('echoThrow')).toBe(false);
  });
  it('leaves an isolating song untouched', () => {
    expect([...songBlacklist(['tapeStop'], false)]).toEqual(['tapeStop']);
  });
});
