/**
 * The first Play of a song not analysed yet must play from where the user pressed Play: the capture for the genre
 * once sought a quarter into the song, which every engine answered with a jump or a second start.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';

const { startCapture, seekTo } = vi.hoisted(() => ({ startCapture: vi.fn(), seekTo: vi.fn() }));
vi.mock('@/engine/TrackerAudioCapture', () => ({
  startCapture, stopCapture: vi.fn(), finishCaptureEarly: vi.fn(() => null),
  isCurrentlyCapturing: vi.fn(() => false), getCurrentFileHash: vi.fn(() => null),
}));
vi.mock('@/engine/TrackerAnalysisCache', () => ({
  cacheAnalysis: vi.fn(async () => {}), getCachedAnalysis: vi.fn(async () => null), loadAllCachedAnalyses: vi.fn(async () => []),
}));
vi.mock('@/engine/TrackerAnalysisPipeline', () => ({ analyzeAudio: vi.fn(), extractGenreResult: vi.fn() }));
vi.mock('@/engine/TrackerReplayer', () => ({
  getTrackerReplayer: () => ({ seekTo, getCurrentPosition: () => 0 }), peekTrackerReplayer: () => null,
}));

import { useTrackerAnalysis } from '../useTrackerAnalysis';
import { useFormatStore } from '@/stores/useFormatStore';
import { useTrackerStore } from '@/stores/useTrackerStore';
import { useTransportStore } from '@/stores/useTransportStore';

describe('song analysis and the play position', () => {
  afterEach(() => {
    useTransportStore.setState({ isPlaying: false });
    useFormatStore.getState().reset();
  });

  it('captures a 40-position song without a seek', async () => {
    useTrackerStore.setState({ patternOrder: Array(40).fill(0), currentPositionIndex: 0 });
    useFormatStore.setState({ libopenmptFileData: new Uint8Array(64).fill(3).buffer, sourceFileName: null });
    useTransportStore.setState({ isPlaying: true });
    renderHook(() => useTrackerAnalysis());
    await waitFor(() => expect(startCapture).toHaveBeenCalled());
    expect(seekTo).not.toHaveBeenCalled();
  });
});
