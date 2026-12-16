/**
 * Owner 2026-12-16: "a lot of duplicated buttons and info in the pattern editor header that already exists in the
 * ft2 panel", "length is also duplicated in the gt ultra toolbar". The GT Ultra toolbar's order position readout
 * repeats the FT2 panel's Position, so it shows only where TrackerView leaves the FT2 panel out (DAW mode, editor
 * fullscreen). Length, Tempo (never written, always 6) and Jam (read by nothing) are gone in every mode.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { GTToolbar } from '../GTToolbar';
import { useGTUltraStore, gtDisplayRow } from '@/stores/useGTUltraStore';
import { useUIStore } from '@/stores/useUIStore';


describe('GT Ultra toolbar beside the FT2 panel', () => {
  afterEach(() => {
    cleanup();
    useUIStore.setState({ editorFullscreen: false });
    useGTUltraStore.setState({ viewMode: 'pro' });
  });

  it('Pro mode: no Pos/Row readout (the FT2 panel has Position and a Row input) and no song name (the tab shows it)', () => {
    useGTUltraStore.setState({ viewMode: 'pro', songName: 'Commando' });
    const { container } = render(<GTToolbar />);
    expect(screen.queryByTestId('gt-play-pos')).toBeNull();
    expect(container.textContent).not.toMatch(/Commando|Untitled/);
  });

  it('DAW mode has no FT2 panel: Pos shows', () => {
    useGTUltraStore.setState({ viewMode: 'daw' });
    render(<GTToolbar />);
    expect(screen.getByTestId('gt-play-pos').textContent).toContain('Pos:');
    expect(screen.getByTestId('gt-play-pos').textContent).toContain('Row:');
  });

  it('editor fullscreen hides the FT2 panel: Pos shows', () => {
    useGTUltraStore.setState({ viewMode: 'studio' });
    useUIStore.setState({ editorFullscreen: true });
    render(<GTToolbar />);
    expect(screen.getByTestId('gt-play-pos').textContent).toContain('Pos:');
  });

  it('no Length, Tempo or Jam in any mode', () => {
    for (const viewMode of ['pro', 'studio', 'daw'] as const) {
      useGTUltraStore.setState({ viewMode });
      const { container, unmount } = render(<GTToolbar />);
      expect(container.textContent).not.toMatch(/Length:|Tempo:/);
      expect(screen.queryByRole('button', { name: 'Jam' })).toBeNull();
      unmount();
    }
  });

  it('no Subtune, Octave or Edit Step: the FT2 panel, status bar and subsong control own them', () => {
    for (const viewMode of ['pro', 'studio', 'daw'] as const) {
      useGTUltraStore.setState({ viewMode });
      const { container, unmount } = render(<GTToolbar />);
      expect(container.textContent).not.toMatch(/Subtune|Octave|Edit Step/);
      unmount();
    }
  });
});

describe('GT pattern length follows the loaded song', () => {
  it('a loaded 32-row pattern sets the last row to 31 and the cursor wraps there', () => {
    const order = new Uint8Array(256); order[0] = 5; order[1] = 0xFF;
    useGTUltraStore.setState({ cursor: { ...useGTUltraStore.getState().cursor, channel: 0, row: 0 },
      playbackPos: { row: 0, position: 0, songPos: 0 }, patternLength: 0x3F });
    useGTUltraStore.getState().updateOrderData(0, order);
    useGTUltraStore.getState().updatePatternData(5, 32, new Uint8Array(32 * 4));
    expect(useGTUltraStore.getState().patternLength).toBe(31);
    useGTUltraStore.getState().moveCursor('up');
    expect(useGTUltraStore.getState().cursor.row).toBe(31);
  });

  it('the last row follows the cursor channel and the play position', () => {
    const gt = () => useGTUltraStore.getState();
    const order0 = new Uint8Array(256); order0[0] = 5; order0[1] = 6; order0[2] = 0xFF;
    const order1 = new Uint8Array(256); order1[0] = 7; order1[1] = 0xFF;
    gt().setCursor({ channel: 0, row: 0 });
    gt().updatePlaybackPos({ position: 0, row: 0 });
    gt().updateOrderData(0, order0);
    gt().updateOrderData(1, order1);
    gt().updatePatternData(5, 32, new Uint8Array(32 * 4));
    gt().updatePatternData(6, 16, new Uint8Array(16 * 4));
    gt().updatePatternData(7, 64, new Uint8Array(64 * 4));
    expect(gt().patternLength).toBe(31);
    gt().updatePlaybackPos({ position: 1 });
    expect(gt().patternLength).toBe(15);
    gt().updatePlaybackPos({ position: 0 });
    gt().setCursor({ channel: 1 });
    expect(gt().patternLength).toBe(63);
  });
});

describe('FT2 panel Row input reads the GT row', () => {
  it('shows the cursor row when stopped and the playing row during playback', () => {
    const cursor = { channel: 0, row: 7, column: 0, digit: 0 };
    expect(gtDisplayRow({ playing: false, playbackPos: { row: 3, position: 0, songPos: 0 }, cursor })).toBe(7);
    expect(gtDisplayRow({ playing: true, playbackPos: { row: 3, position: 0, songPos: 0 }, cursor })).toBe(3);
  });
});
