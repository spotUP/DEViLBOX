/**
 * Owner 2026-12-23: "100 HARD electronic music inspired punch lines that we
 * display randomly in the status field when devil box starts before it echos
 * all right".
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@engine/jingle/JingleEngine', () => ({
  STARTUP_JINGLE_URL: '/devilbox1.mp3',
  getJingleEngine: () => ({
    preload: () => Promise.resolve(), isReady: () => false, unlock: () => {}, play: () => {}, stop: () => {}, onEnd: () => {},
  }),
}));
vi.mock('@engine/jingle/JinglePatterns', () => ({ injectMouthPatterns: () => {}, teardownMouthPatterns: () => {} }));

const ready = vi.hoisted(() => ({ promise: Promise.resolve() }));
vi.mock('../revealGate', async (original) => ({ ...(await original<typeof import('../revealGate')>()), whenAppReady: () => ready.promise }));

import { START_PUNCH_LINES, START_PUNCH_LINE_MAX } from '@/constants/startPunchLines';
import { useSongLoadStore } from '@stores/useSongLoadStore';
import { useUIStore } from '@stores/useUIStore';
import { closeStartDialog, resetStartupSequenceForTest, showStartPunchLine, START_PUNCH_LINE_MS } from '../startupSequence';

const status = () => useUIStore.getState().statusMessage;

describe('start punch line', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    ready.promise = Promise.resolve();
    resetStartupSequenceForTest();
    useUIStore.getState().closeModal();
    useUIStore.getState().setStartupJingleStage('off');
    useUIStore.getState().setStatusMessage('All Right', true, 0);
  });
  afterEach(() => {
    useSongLoadStore.setState({ depth: 0, phase: 'idle' });
    vi.useRealTimers();
  });

  it('has 100 different lines that fit the status field', () => {
    expect(START_PUNCH_LINES).toHaveLength(100);
    expect(new Set(START_PUNCH_LINES.map((l) => l.toUpperCase())).size).toBe(100);
    expect(START_PUNCH_LINES.filter((l) => l.length > START_PUNCH_LINE_MAX || l.trim() !== l || l.length === 0)).toEqual([]);
  });

  it('shows one line at start, once, then "All Right"', async () => {
    await showStartPunchLine();
    const line = status();
    expect(START_PUNCH_LINES).toContain(line);
    vi.advanceTimersByTime(START_PUNCH_LINE_MS - 1);
    expect(status()).toBe(line);
    vi.advanceTimersByTime(1);
    expect(status()).toBe('All Right');
    await showStartPunchLine(); // strict mode second effect, a later dialog close, a view change
    expect(status()).toBe('All Right');
  });

  it('waits for the start dialog to close', async () => {
    useUIStore.getState().openModal('tips', { initialTab: 'tips' });
    await showStartPunchLine();
    expect(status()).toBe('All Right');
    closeStartDialog();
    await vi.advanceTimersByTimeAsync(0);
    expect(START_PUNCH_LINES).toContain(status());
  });

  it('gives way to a song load message at once and never comes back', async () => {
    await showStartPunchLine();
    useSongLoadStore.setState({ depth: 1, label: 'a.mod', phase: 'parse', startedAt: performance.now() });
    const loading = status();
    expect(loading.startsWith('Loading a.mod')).toBe(true);
    vi.advanceTimersByTime(START_PUNCH_LINE_MS * 2);
    expect(status().startsWith('Loading a.mod')).toBe(true);
  });

  it('waits for a song load message to end, then shows once', async () => {
    useSongLoadStore.setState({ depth: 1, label: 'a.mod', phase: 'parse', startedAt: performance.now() });
    void showStartPunchLine();
    await vi.advanceTimersByTimeAsync(0);
    expect(status().startsWith('Loading a.mod')).toBe(true);
    useSongLoadStore.setState({ depth: 0, phase: 'idle' });
    await vi.advanceTimersByTimeAsync(0);
    expect(START_PUNCH_LINES).toContain(status());
  });

  it('waits for the tempo message of a restored song (jingle and dialog off)', async () => {
    useUIStore.getState().setStatusMessage('BPM 128', false, 2000);
    void showStartPunchLine();
    await vi.advanceTimersByTimeAsync(1999);
    expect(status()).toBe('BPM 128');
    await vi.advanceTimersByTimeAsync(1);
    expect(START_PUNCH_LINES).toContain(status());
  });

  it('waits until the patterns are drawn', async () => {
    let drawn: () => void = () => {};
    ready.promise = new Promise<void>((resolve) => { drawn = resolve; });
    void showStartPunchLine();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(status()).toBe('All Right');
    drawn();
    await vi.advanceTimersByTimeAsync(0);
    expect(START_PUNCH_LINES).toContain(status());
  });

  it('waits until the jingle, which draws in the pattern, has ended', async () => {
    useUIStore.getState().setStartupJingleStage('playing');
    void showStartPunchLine();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(status()).toBe('All Right');
    useUIStore.getState().setStartupJingleStage('done');
    await vi.advanceTimersByTimeAsync(0);
    expect(START_PUNCH_LINES).toContain(status());
  });
});
