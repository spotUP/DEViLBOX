/**
 * Owner 2026-12-28: "cpu drain artifacts etc are not accepted when exporting". A live take that lost
 * sound is never written: the guard names the loss, and a song the tracker plays is not recorded at
 * all but computed offline.
 */
import { describe, expect, it } from 'vitest';
import { TakeGuard } from '../takeGuard';
import { OFFLINE_MAX_SECONDS, offlineRefusal, type OfflineFacts } from '../offlineSongRender';

const SR = 48000;
const BLOCK = 4096;

describe('a live take is checked against the audio clock', () => {
  it('blocks that follow each other on the audio clock are a clean take', () => {
    const guard = new TakeGuard();
    for (let i = 0; i < 100; i++) guard.block(5000 + i * BLOCK, BLOCK);
    expect(guard.lostFrames).toBe(0);
    expect(guard.verdict(SR, (100 * BLOCK) / SR)).toBeNull();
  });

  it('a block the busy page never answered is counted, and the take is refused with the lost time', () => {
    const guard = new TakeGuard();
    let clock = 0;
    for (let i = 0; i < 100; i++) {
      if (i === 40 || i === 41 || i === 70) clock += BLOCK; // the browser dropped these
      guard.block(clock, BLOCK);
      clock += BLOCK;
    }
    expect(guard.lostFrames).toBe(3 * BLOCK);
    expect(guard.verdict(SR, 8)).toBe('The recording lost 256 ms of sound because the computer was too busy.');
  });

  it('a take the watchdog ended before the song did is refused', () => {
    expect(new TakeGuard().verdict(SR, 60, 0, SR)).toMatch(/ended 1000 ms before the song did/);
    // Up to one block short is the last block still on its way.
    expect(new TakeGuard().verdict(SR, 60, 0, 0)).toBeNull();
  });

  it('an output that broke up beyond the measured overload limit refuses a long take, not the start burst of a short one', () => {
    expect(new TakeGuard().verdict(SR, 60, 1.2)).toMatch(/1200 ms of output without sound/);
    expect(new TakeGuard().verdict(SR, 60, 0.04)).toBeNull(); // 0.07 % is healthy play
    expect(new TakeGuard().verdict(SR, 4, 0.1)).toBeNull();
  });
});

describe('which songs are computed offline', () => {
  const song: OfflineFacts = { engine: 'tracker', wholeSongPlayer: false, synthTypes: ['Sampler', 'TB303', 'Furnace'], padLanes: false, frameTimed: false, seconds: 180 };

  it('a song the tracker voices, with synths and samples', () => {
    expect(offlineRefusal(song)).toBeNull();
  });

  it('a song on a module player, a real-time synth, pad lanes or beyond the memory limit goes to the guarded live take', () => {
    expect(offlineRefusal({ ...song, engine: 'UADEEditable' })).toMatch(/module player \(UADEEditable\)/);
    expect(offlineRefusal({ ...song, wholeSongPlayer: true })).toMatch(/module player/);
    expect(offlineRefusal({ ...song, synthTypes: ['Sampler', 'Kontakt'] })).toMatch(/Kontakt/);
    expect(offlineRefusal({ ...song, padLanes: true })).toMatch(/pad/);
    expect(offlineRefusal({ ...song, frameTimed: true })).toMatch(/screen frames/);
    expect(offlineRefusal({ ...song, seconds: OFFLINE_MAX_SECONDS + 1 })).toMatch(/long/);
    expect(offlineRefusal({ ...song, seconds: 0 })).toMatch(/long/);
  });
});
