import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { useMixerStore } from '../useMixerStore';

/**
 * The Dub Deck role selects showing the previous song's roles.
 *
 * Reported 2026-12-05: sleng teng (Kick, Sub Bass, Channel 3, Chords; role
 * table percussion, bass, chord, chord) showed Skank / Skank / Lead / Drums.
 * Those were per-channel overrides left by the last song: a song load reset
 * the dub sends but never the dub roles, and the deck's auto label read Auto
 * Dub's last tick instead of the song's role table.
 */
const src = (p: string) => readFileSync(resolve(__dirname, '..', '..', p), 'utf8');

describe('dub roles follow the song', () => {
  it('a song load clears the last song\'s role overrides', () => {
    const m = useMixerStore.getState();
    (['skank', 'skank', 'lead', 'percussion'] as const).forEach((r, i) => m.setChannelDubRole(i, r));
    useMixerStore.getState().resetDubRoles();
    expect(useMixerStore.getState().channels.slice(0, 4).map(c => c.dubRole)).toEqual([null, null, null, null]);
  });

  it('applySong resets the roles before a project restores its own', () => {
    const s = src('lib/song/applySong.ts');
    const reset = s.indexOf('resetDubRoles()');
    expect(reset).toBeGreaterThan(-1);
    expect(reset).toBeLessThan(s.indexOf('await applyProjectExtras('));
  });

  it('the deck reads its auto roles from the identity Auto Dub targets', () => {
    const s = src('components/dub/DubDeckStrip.tsx');
    expect(s).toContain('useSongAutoRoles()');
    expect(s).not.toContain('getAutoDubCurrentRoles');
    expect(src('hooks/dub/useSongAutoRoles.ts')).toContain('readSongChannelIdentity().autoRoles');
  });
});
