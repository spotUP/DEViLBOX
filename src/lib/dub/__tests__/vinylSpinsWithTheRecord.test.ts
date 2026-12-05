import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isRecordSpinning, resolveVinylLevel } from '../vinylLevel';

/**
 * "the vinyl noise keep playing when i stop the song" (2026-09-23).
 *
 * "the vinyl noise should stop when the song is not playing" (2026-12-05).
 *
 * The vinyl chain is post-master and makes its own surface noise, so nothing
 * upstream stops it. A stopped record makes no noise: the record turns while
 * the transport runs or a DJ deck plays — play state, not a level meter (the
 * meter heard tails and idle floors and kept the noise running).
 */
describe('isRecordSpinning', () => {
  it('turns while the transport plays', () => {
    expect(isRecordSpinning(true, false)).toBe(true);
  });

  it('turns while a DJ deck plays with the tracker stopped', () => {
    expect(isRecordSpinning(false, true)).toBe(true);
  });

  it('stops the moment the transport stops and no deck plays — the reported case', () => {
    expect(isRecordSpinning(false, false)).toBe(false);
  });
});

describe('resolveVinylLevel with the record stopped', () => {
  it('resolves to silence while the record is not turning, keeping the user level for later', () => {
    expect(resolveVinylLevel(true, 7, false)).toBe(0);
    expect(resolveVinylLevel(true, 7, true)).toBe(7);
  });

  it('a stopped bus is still silence regardless', () => {
    expect(resolveVinylLevel(false, 7, true)).toBe(0);
  });
});

describe('the bus follows the play state', () => {
  const SRC = readFileSync(join(process.cwd(), 'src/engine/dub/DubBus.ts'), 'utf-8');

  it('re-resolves the vinyl level from the spinning flag', () => {
    expect(SRC).toContain('resolveVinylLevel(this.enabled, this._desiredVinylLevel, this._vinylSpinning)');
  });

  it('subscribes to the transport and the DJ decks, not a programme meter', () => {
    const rule = SRC.slice(SRC.indexOf('private _followRecordSpinning(): void {'), SRC.indexOf('private _setVinylSpinning('));
    expect(rule).toContain('useTransportStore.subscribe(sync)');
    expect(rule).toContain('useDJStore.subscribe(sync)');
    expect(rule).toContain('d.isPlaying');
    expect(SRC).not.toContain('VINYL_PROGRAMME_FLOOR_RMS');
    expect(SRC).toContain('this._followRecordSpinning();');
  });

  it('fades the wet out before zeroing the noise on stop', () => {
    const stop = SRC.slice(SRC.indexOf('private _setVinylSpinning('), SRC.indexOf('private _clipInputPeak(): number {'));
    expect(stop).toContain('this.vinylEffect.wet = 0');
    expect(stop).toContain('VINYL_STOP_FADE_MS');
  });
});
