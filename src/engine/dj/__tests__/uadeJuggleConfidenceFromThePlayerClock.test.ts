/**
 * UADE songs juggle on their player clock, the way SIDs do
 * (sidJuggleConfidenceFromThePlayerClock).
 *
 * AUTODJ-JUGGLE-NEVER (owner 2026-11-29): Auto DJ never beat-juggled UADE
 * songs. A UADE format with no parsed patterns has no module grid, so its beat
 * grid came from the audio detector alone - essentia's confidence / 5.32 - and
 * landed under the 0.6 juggle gate (policy 'none'). The render never read the
 * player's tick counter, so the player-clock grid (sidPlayerBeatGrid) never ran.
 *
 * Now the UADE render samples uade_wasm_get_player_tick_count after every
 * 4096-frame chunk, stamped at the chunk's end (UADE has no tick stamp), and
 * steadyPlayerCallHz reads the rate allowing for that stamp lag (one tick
 * period). The rate reaches buildDJTrackAnalysis as analysis.playerCallHz.
 *
 * Inputs: the samples exactly as dj-render.worker's UADE loop takes them, for a
 * CIA-timed player (timer 14187 on the 709379 Hz PAL E clock) and a 50 Hz
 * VBlank player, 24 ticks a beat (speed 6, 4 rows a beat); audio beats on that
 * grid with detector jitter, and the detector's tempo a little off (as WebSID's
 * Venus: 124.18 heard, 125.31 real). The 0.6 gate is untouched.
 */
import { describe, it, expect } from 'vitest';
import { steadyPlayerCallHz, type PlayerCallSample } from '../sidPlayerClock';
import { buildDJTrackAnalysis } from '../autodj/trackAnalysis';
import { pairConfidence } from '../autodj/transitionPlanner';
import { confidencePolicy, lowConfidenceReason } from '../autodj/juggle/jugglePlanner';
import { trackBeatConfidence } from '../autodj/beatGrid';
import type { PipelineResult } from '../DJPipeline';
import { lacksPlayerClock } from '../DJAudioCache';

const SAMPLE_RATE = 44100;
const CHUNK = 4096;
const TICKS_PER_BEAT = 24;

/** The worker's samples: player ticks run so far after each chunk, stamped at the chunk end. Tick 1 ran in the load. */
function uadeClock(tickHz: number, durationSec: number): PlayerCallSample[] {
  const out: PlayerCallSample[] = [];
  for (let frames = CHUNK; frames <= durationSec * SAMPLE_RATE; frames += CHUNK) {
    out.push({ calls: 1 + Math.floor((frames / SAMPLE_RATE) * tickHz), lastCallCycle: frames });
  }
  return out;
}

function uadeTrack(id: string, tickHz: number, durationSec: number, playerCallHz: number | undefined) {
  const period = TICKS_PER_BEAT / tickHz;
  const beats: number[] = [];
  for (let k = 0; 0.12 + k * period < durationSec; k++) beats.push(0.12 + k * period + 0.012 * Math.sin(k * 1.7));
  const analysis = {
    bpm: (60 / period) * 0.991, bpmConfidence: 2.1 / 5.32, beats, downbeats: [], timeSignature: 4,
    musicalKey: 'Unknown', keyConfidence: 0, frequencyPeaks: [], rmsDb: -14, peakDb: -1,
    genre: { primary: 'Electronic', subgenre: 'Chiptune', confidence: 0.5, mood: 'Energetic', energy: 0.7, danceability: 0.8 },
    playerCallHz,
  } as NonNullable<PipelineResult['analysis']>;
  return buildDJTrackAnalysis({ id, durationSec, analysis, extended: null, song: null });
}

const CIA_HZ = 709379 / 14187;
const VBLANK_HZ = 50;

describe('UADE songs with no patterns juggle on the player clock', () => {
  it('the tick rate reads steady from chunk-end stamps', () => {
    for (const [hz, sec] of [[CIA_HZ, 20], [CIA_HZ, 60], [VBLANK_HZ, 75], [CIA_HZ, 240]]) {
      const read = steadyPlayerCallHz(uadeClock(hz, sec), SAMPLE_RATE, 1);
      expect(read, `${hz} Hz, ${sec} s`).toBeDefined();
      expect(Math.abs(read! - hz) / hz).toBeLessThan(0.001);
    }
  });

  it('a cached UADE render with no measured clock renders again once', () => {
    const sourceData = new ArrayBuffer(16);
    expect(lacksPlayerClock({ sourceData, playerCallHz: undefined, filename: 'song.dw' })).toBe(true);
    expect(lacksPlayerClock({ sourceData, playerCallHz: null, filename: 'song.dw' })).toBe(false);
    expect(lacksPlayerClock({ sourceData, playerCallHz: undefined, filename: 'song.mp3' })).toBe(false);
  });

  it('beat and sync confidence clear the 0.6 juggle gate; without the clock they do not', () => {
    const hzA = steadyPlayerCallHz(uadeClock(CIA_HZ, 60), SAMPLE_RATE, 1);
    const hzB = steadyPlayerCallHz(uadeClock(VBLANK_HZ, 75), SAMPLE_RATE, 1);
    const a = uadeTrack('cust.a', CIA_HZ, 60, hzA);
    const b = uadeTrack('cust.b', VBLANK_HZ, 75, hzB);
    expect(a.bpm).toBeCloseTo((hzA! * 60) / TICKS_PER_BEAT, 6);
    for (const t of [a, b]) expect(trackBeatConfidence(t), JSON.stringify(t.analysisConfidence)).toBeGreaterThanOrEqual(0.6);
    const pair = pairConfidence(a, b);
    expect(pair.beatConfidence).toBeGreaterThanOrEqual(0.6);
    expect(pair.deckSyncConfidence).toBeGreaterThanOrEqual(0.6);
    expect(lowConfidenceReason(pair)).not.toContain('beat');
    // Phrase evidence is the arrangement's, not the clock's (as in the SID test): with it, the pair juggles.
    expect(confidencePolicy({ ...pair, phraseConfidence: 0.6 })).not.toBe('none');

    const audioOnly = pairConfidence(uadeTrack('cust.a', CIA_HZ, 60, undefined), uadeTrack('cust.b', VBLANK_HZ, 75, undefined));
    expect(confidencePolicy({ ...audioOnly, phraseConfidence: 0.6 })).toBe('none');
  });
});
