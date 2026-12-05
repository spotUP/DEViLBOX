/**
 * TrackerReplayer stop: the transport goes back to the song's start speed / BPM after Fxx moved it, but a
 * speed or BPM the user typed while playing is the start from then on, not lost to the load-time one.
 */
import { describe, it, expect } from 'vitest';
import { TrackerReplayer } from '@/engine/TrackerReplayer';
import { useTransportStore } from '@/stores/useTransportStore';

type Internals = {
  song: { initialSpeed: number; initialBPM: number };
  _transportSpeedSeen: number; _transportBpmSeen: number;
  _editedStartSpeed: number | null; _editedStartBpm: number | null;
  putTransportSpeed(speed: number): void;
  settleStartTempo(): void;
};

function playingAt(speed: number, bpm: number): Internals {
  useTransportStore.getState().setSpeed(speed);
  useTransportStore.getState().setBPM(bpm);
  const r = Object.create(TrackerReplayer.prototype) as Internals;
  // as loadSong leaves it at Play
  r.song = { initialSpeed: speed, initialBPM: bpm };
  r._transportSpeedSeen = speed; r._transportBpmSeen = bpm;
  r._editedStartSpeed = r._editedStartBpm = null;
  return r;
}

describe('TrackerReplayer stop start tempo', () => {
  it('puts the start speed back after Fxx moved it', () => {
    const r = playingAt(6, 125);
    r.putTransportSpeed(3); // F03 on a row
    r.settleStartTempo();
    expect(useTransportStore.getState().speed).toBe(6);
    expect(useTransportStore.getState().bpm).toBe(125);
  });

  it('keeps a speed and BPM typed while playing, even when Fxx wrote after the edit', () => {
    const r = playingAt(6, 125);
    useTransportStore.getState().setSpeed(4); // speed field
    useTransportStore.getState().setBPM(140); // BPM field
    r.putTransportSpeed(3); // a later F03
    r.settleStartTempo();
    expect(useTransportStore.getState().speed).toBe(4);
    expect(useTransportStore.getState().bpm).toBe(140);
    expect(r.song).toEqual({ initialSpeed: 4, initialBPM: 140 });
    // and a second stop with no edit keeps that start
    r.putTransportSpeed(2);
    r.settleStartTempo();
    expect(useTransportStore.getState().speed).toBe(4);
  });
});
