/**
 * Owner 2026-12-14 (sid303-acid-test.sng): jamming SID instruments on the keyboard "plays many instruments at the
 * same time ... two VUs moving in different channels". Measured: a jam note never gated off on key-up, so a 303
 * (sustain F) rang forever and every key on another channel stacked one more voice. Releasing the key must gate
 * off the note it jammed (GoatTracker's own keyOff), and a key that lost its channel to a newer key must not
 * cut that newer note.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, cleanup } from '@testing-library/react';
import { useGTKeyboardHandler } from '../GTKeyboardHandler';
import { useGTDAWKeyboardHandler } from '@/hooks/useGTDAWKeyboardHandler';
import { useGTUltraStore } from '@/stores/useGTUltraStore';
import { useEditorStore } from '@/stores/useEditorStore';
import { originalKeyOwnerClaims } from '@/lib/tracker/formatModeKeyOwnership';

const calls: string[] = [];
const engine = {
  jamNoteOn: (ch: number, _n: number, inst: number) => calls.push(`on ch${ch} i${inst}`),
  jamNoteOff: (ch: number) => calls.push(`off ch${ch}`),
};

const key = (type: 'keydown' | 'keyup', k: string, code: string, repeat = false) =>
  window.dispatchEvent(new KeyboardEvent(type, { key: k, code, repeat, bubbles: true, cancelable: true }));

describe('GoatTracker keyboard jam', () => {
  beforeEach(() => {
    calls.length = 0;
    useGTUltraStore.setState({
      engine: engine as unknown as ReturnType<typeof useGTUltraStore.getState>['engine'],
      recordMode: false, currentInstrument: 1,
      cursor: { channel: 0, row: 0, column: 0, digit: 0 },
    });
    renderHook(() => useGTKeyboardHandler(true));
  });
  afterEach(cleanup);

  it('releasing the key gates off the note it played', () => {
    key('keydown', 'q', 'KeyQ');
    key('keyup', 'q', 'KeyQ');
    expect(calls).toEqual(['on ch0 i1', 'off ch0']);
  });

  it('notes on two channels each stop on their own key-up, so no voice keeps ringing', () => {
    key('keydown', 'q', 'KeyQ');
    useGTUltraStore.setState({ cursor: { channel: 1, row: 0, column: 0, digit: 0 } });
    key('keydown', 'w', 'KeyW');
    key('keyup', 'q', 'KeyQ');
    key('keyup', 'w', 'KeyW');
    expect(calls).toEqual(['on ch0 i1', 'on ch1 i1', 'off ch0', 'off ch1']);
  });

  it('an older key released after a newer key took its channel does not cut the newer note', () => {
    key('keydown', 'q', 'KeyQ');
    key('keydown', 'w', 'KeyW');
    key('keyup', 'q', 'KeyQ');
    expect(calls).toEqual(['on ch0 i1', 'on ch0 i1']);
    key('keyup', 'w', 'KeyW');
    expect(calls.at(-1)).toBe('off ch0');
  });

  it('the app-wide note input steps aside for a jam key, so one key plays one voice', () => {
    // Measured live: useNoteInput also jammed the key through ToneEngine -> GTUltraSynth on a second SID voice.
    expect(originalKeyOwnerClaims(new KeyboardEvent('keydown', { key: 'q', code: 'KeyQ' }))).toBe(true);
    useGTUltraStore.setState({ cursor: { channel: 0, row: 0, column: 1, digit: 0 } });
    expect(originalKeyOwnerClaims(new KeyboardEvent('keydown', { key: 'q', code: 'KeyQ' }))).toBe(false);
  });

  it('OS key repeat on a held key does not retrigger the jam: one key, one note-on', () => {
    key('keydown', 'q', 'KeyQ');
    key('keydown', 'q', 'KeyQ', true);
    key('keydown', 'q', 'KeyQ', true);
    key('keyup', 'q', 'KeyQ');
    expect(calls).toEqual(['on ch0 i1', 'off ch0']);
  });

  it('the window losing focus gates off every held jam note (the key-ups never arrive)', () => {
    key('keydown', 'q', 'KeyQ');
    useGTUltraStore.setState({ cursor: { channel: 1, row: 0, column: 0, digit: 0 } });
    key('keydown', 'w', 'KeyW');
    window.dispatchEvent(new Event('blur'));
    expect(calls).toEqual(['on ch0 i1', 'on ch1 i1', 'off ch0', 'off ch1']);
    key('keyup', 'q', 'KeyQ');
    expect(calls).toHaveLength(4);
  });
});

describe('GoatTracker DAW view keyboard jam', () => {
  beforeEach(() => {
    calls.length = 0;
    useGTUltraStore.setState({
      engine: { ...engine, setPatternCell: () => {} } as unknown as ReturnType<typeof useGTUltraStore.getState>['engine'],
      currentInstrument: 1, dawSelectedPattern: 0, dawSelectedChannel: 2,
      refreshPatternData: () => {},
    });
    useEditorStore.getState().setCurrentOctave(4);
    renderHook(() => useGTDAWKeyboardHandler(true));
  });
  afterEach(cleanup);

  it('a note key jams once, held or not, and the app-wide note input steps aside for it', () => {
    // useTrackerInput is mounted beside the DAW view: without the claim its useNoteInput jammed 'c' a second time.
    expect(originalKeyOwnerClaims(new KeyboardEvent('keydown', { key: 'c', code: 'KeyC' }))).toBe(true);
    key('keydown', 'c', 'KeyC');
    key('keydown', 'c', 'KeyC', true);
    expect(calls).toEqual(['on ch2 i1']);
  });

  it('a second note within the preview time is not cut off by the first note\'s release', () => {
    vi.useFakeTimers();
    try {
      key('keydown', 'c', 'KeyC');
      vi.advanceTimersByTime(150);
      key('keydown', 'd', 'KeyD');
      vi.advanceTimersByTime(100); // the first note's 200 ms release would land 50 ms into the second note
      expect(calls).toEqual(['on ch2 i1', 'on ch2 i1']);
      vi.advanceTimersByTime(100);
      expect(calls).toEqual(['on ch2 i1', 'on ch2 i1', 'off ch2']);
    } finally {
      vi.useRealTimers();
    }
  });
});
