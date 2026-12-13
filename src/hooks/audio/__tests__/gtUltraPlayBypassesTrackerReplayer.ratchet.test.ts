/**
 * GoatTracker Ultra shows its VU meters while playing. GT play sets transport
 * isPlaying, and usePatternPlayback then started TrackerReplayer on the blank GT
 * placeholder song: an empty libopenmpt XM that streamed 4 silent channels into the
 * shared oscilloscope store, alternating with GT's 3 live voices.
 *
 * RATCHET (source check): the path needs a live engine and an AudioContext.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

describe('GT Ultra play', () => {
  it('usePatternPlayback leaves playback to the GT engine when it owns the transport', () => {
    const src = readFileSync(join(process.cwd(), 'src/hooks/audio/usePatternPlayback.ts'), 'utf8');
    const main = src.indexOf('  useEffect(() => {\n', src.indexOf('patternStructureKey instead of pattern/patterns'));
    const body = src.slice(main, src.indexOf('const replayer = replayerRef.current;', main));
    expect(body).toContain('if (gtUltraOwnsTransport(useFormatStore.getState().editorMode)) return;');
  });
});
