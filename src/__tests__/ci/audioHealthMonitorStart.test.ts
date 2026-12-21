/**
 * The audio health monitor runs in the app without anyone asking for it: App.tsx
 * creates the ToneEngine, and creating the ToneEngine starts the monitor.
 * On its own because Tone must load after the Web Audio implementation.
 */
import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { installRealWebAudio } from '@/test/audio/realWebAudio';

it('the app start-up path starts the audio health monitor', async () => {
  expect(readFileSync('src/App.tsx', 'utf8')).toMatch(/getToneEngine\(\)/);
  installRealWebAudio();
  const { getToneEngine } = await import('@engine/ToneEngine');
  getToneEngine();
  const { isAudioHealthMonitorRunning } = await import('@engine/audio/audioHealthMonitor');
  await vi.waitFor(() => expect(isAudioHealthMonitorRunning()).toBe(true), { timeout: 10000 });
}, 60000);
