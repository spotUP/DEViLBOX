/**
 * A pattern change during playback (same patterns, new currentPatternIndex)
 * must not re-post the song's patterns to the render worker: the structured
 * clone cost scaled with the song and froze main thread and grid once per
 * pattern (FM1DUB-STUTTER-2, 2026-12-16).
 */
import { describe, it, expect, vi } from 'vitest';
import { feedWorkerFromTracker } from '../trackerWorkerFeed';
import type { TrackerWorkerMsg } from '@engine/renderer/worker-types';

const pattern = () => ({ channels: [{}, {}] });

describe('feedWorkerFromTracker', () => {
  it('posts only the index when the patterns are unchanged', () => {
    const patterns = [pattern(), pattern()];
    const posts: TrackerWorkerMsg[] = [];
    const snapshot = vi.fn(() => []);
    feedWorkerFromTracker({ patterns, currentPatternIndex: 1 }, { patterns, currentPatternIndex: 0 }, (m) => posts.push(m), snapshot);
    expect(snapshot).not.toHaveBeenCalled();
    expect(posts).toEqual([{ type: 'patterns', currentPatternIndex: 1, awaitLayout: false }]);
  });

  it('posts the patterns when they changed', () => {
    const posts: TrackerWorkerMsg[] = [];
    feedWorkerFromTracker({ patterns: [pattern()], currentPatternIndex: 0 }, { patterns: [pattern()], currentPatternIndex: 0 }, (m) => posts.push(m), () => []);
    expect(posts[0]).toMatchObject({ type: 'patterns', patterns: [] });
  });
});
