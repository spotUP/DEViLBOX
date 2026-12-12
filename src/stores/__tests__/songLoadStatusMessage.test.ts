/**
 * Owner 2026-12-12: "some status messages are showing in the devilbox footer
 * when loading songs etc. move them to our real status message". The load
 * progress now goes to useUIStore.statusMessage, and is cleared when the load
 * ends unless another part of the app posted a message meanwhile.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { useSongLoadStore } from '../useSongLoadStore';
import { useUIStore } from '../useUIStore';

afterEach(() => {
  useSongLoadStore.setState({ depth: 0 });
  useUIStore.getState().setStatusMessage('All Right', false, 0);
});

describe('song load progress in the status message', () => {
  it('shows the loading text and the phase, then restores the message', () => {
    useSongLoadStore.setState({ depth: 1, label: 'skateordie.rh', phase: 'parse', startedAt: performance.now() });
    expect(useUIStore.getState().statusMessage).toBe('Loading skateordie.rh - Building pattern grid (0 s)');
    useSongLoadStore.setState({ depth: 0, phase: 'idle' });
    expect(useUIStore.getState().statusMessage).toBe('All Right');
  });

  it('keeps a message another part of the app posted during the load', () => {
    useSongLoadStore.setState({ depth: 1, label: 'a.mod', phase: 'scan', startedAt: performance.now() });
    useUIStore.getState().setStatusMessage('Classifying instruments', false, 0);
    useSongLoadStore.setState({ phase: 'apply' });
    useSongLoadStore.setState({ depth: 0, phase: 'idle' });
    expect(useUIStore.getState().statusMessage).toBe('Classifying instruments');
  });
});
