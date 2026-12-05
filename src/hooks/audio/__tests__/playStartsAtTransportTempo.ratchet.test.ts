/**
 * Play starts at the transport store's speed and BPM: a speed or BPM edit made
 * while stopped is heard at the next Play. The song file's start values reach
 * the transport once, at load (applySong); playback read modData.initialSpeed /
 * initialBPM instead, and TrackerReplayer.loadSong wrote them back over the edit.
 * Stop puts the transport back to the start values Fxx moved during play.
 *
 * RATCHET (source check): the path needs a live engine and an AudioContext.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (p: string): string => readFileSync(join(process.cwd(), p), 'utf8');

describe('play start tempo', () => {
  it('usePatternPlayback reads the transport, never the file start values', () => {
    const src = read('src/hooks/audio/usePatternPlayback.ts');
    expect(src).not.toMatch(/modData\?\.initial(Speed|BPM)/);
    expect(src.match(/initialSpeed: useTransportStore\.getState\(\)\.speed/g)?.length).toBeGreaterThanOrEqual(3);
    expect(src.match(/initialBPM: useTransportStore\.getState\(\)\.bpm/g)?.length).toBeGreaterThanOrEqual(3);
  });

  it('TrackerReplayer.stop restores the start speed and BPM after Fxx moved them', () => {
    const src = read('src/engine/TrackerReplayer.ts');
    const stop = src.slice(src.indexOf('  stop(preservePosition = true'), src.indexOf('    this.playing = false;', src.indexOf('  stop(preservePosition = true')));
    expect(stop).toContain('this.settleStartTempo()');
    const settle = src.slice(src.indexOf('  private settleStartTempo(): void'), src.indexOf('  stop(preservePosition = true'));
    expect(settle).toContain('transport.setSpeed(this.song.initialSpeed)');
    expect(settle).toContain('transport.setBPM(this.song.initialBPM)');
  });
});
