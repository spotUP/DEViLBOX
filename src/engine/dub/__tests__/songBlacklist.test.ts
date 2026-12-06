import { describe, it, expect } from 'vitest';
import { songBlacklist } from '../AutoDub';
import { movesNeedingChannelIsolation } from '../DubRouter';

describe('songBlacklist', () => {
  it('lists channelMute as needing per-channel audio', () => {
    expect(movesNeedingChannelIsolation()).toContain('channelMute');
  });
  it('adds channel-only moves on the whole-mix fallback, keeps the user list', () => {
    const set = songBlacklist(['tapeStop'], true);
    expect(set.has('tapeStop')).toBe(true);
    expect(set.has('channelMute')).toBe(true);
    expect(set.has('echoThrow')).toBe(false);
  });
  it('leaves an isolating song untouched', () => {
    expect([...songBlacklist(['tapeStop'], false)]).toEqual(['tapeStop']);
  });
});
