/**
 * A file the user added from the device is named `local:<file name>` in a playlist row and on a
 * deck. The loader of the Playlist Manager wrote the prefix in front of a name that already had it:
 * a row and a deck were named "local:local:break the box.mod" (2026-12-30).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { bareLocalName, localTrackName } from '../localTrackName';

describe('local: prefix of a file added from the device', () => {
  it('a bare name gets the prefix', () => {
    expect(localTrackName('break the box.mod')).toBe('local:break the box.mod');
  });

  it('a name that already has the prefix keeps one', () => {
    expect(localTrackName('local:break the box.mod')).toBe('local:break the box.mod');
  });

  it('a name that was doubled before is healed', () => {
    expect(localTrackName('local:local:break the box.mod')).toBe('local:break the box.mod');
    expect(bareLocalName('local:local:break the box.mod')).toBe('break the box.mod');
  });

  it('only a leading prefix counts', () => {
    expect(bareLocalName('my local: mix.mod')).toBe('my local: mix.mod');
    expect(localTrackName('my local: mix.mod')).toBe('local:my local: mix.mod');
  });

  it('the Playlist Manager writes the prefix through the function only', () => {
    const modal = readFileSync(join(process.cwd(), 'src/components/dj/DJPlaylistModal.tsx'), 'utf-8');
    expect(modal).not.toMatch(/'local:'\s*\+/);
    expect(modal).not.toMatch(/`local:\$\{/);
    expect(modal).not.toContain(".slice('local:'.length)");
    // The branch for rows without a known source: the name it prefixes is the bare one.
    const probe = modal.slice(modal.indexOf('// Before prompting for a file, try the cache'), modal.indexOf('// Fallback: track has no known source scheme'));
    expect(probe).toContain('const plainFilename = bareLocalName(track.fileName);');
    expect(probe).toContain('fileName: localTrackName(plainFilename)');
  });
});
