/**
 * An edit is heard while the knob still turns: the first one is sent at once, then one per interval, and the last always.
 * The old 300 ms timer restarted at every edit, so 40 edits 50 ms apart sent one module, after the last of them.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

let song: Record<string, unknown>;
let knob = 0;
let engine = 'Nuade';
let clock = Date.now();
const sent: { at: number; knob: number }[] = [];
let exportMs = 0;
let running = 0;
let mostRunning = 0;
const send = async () => {
  sent.push({ at: Date.now(), knob });
  mostRunning = Math.max(mostRunning, ++running);
  if (exportMs) await new Promise((r) => setTimeout(r, exportMs));
  running--;
};

vi.mock('@engine/TrackerReplayer', async (orig) => ({ ...(await orig<object>()), peekTrackerReplayer: () => ({ getSong: () => song }) }));
vi.mock('@/engine/replayer/liveCellEdits', async (orig) => ({ ...(await orig<object>()), playingDescriptor: () => ({ key: engine }) }));
vi.mock('@/engine/replayer/engineModuleSwap', () => ({ applyEditedModuleToEngine: () => send() }));
vi.mock('@/engine/uade/liveModuleEdits', async (orig) => ({ ...(await orig<object>()), applyEditedModuleToChipRam: () => send() }));
vi.mock('@/lib/song/liveSong', async (orig) => ({ ...(await orig<object>()), liveTrackerSong: () => song }));
vi.mock('@/lib/export/PumaTrackerExporter', () => ({ exportPumaTrackerFile: () => new Uint8Array(4) }));
vi.mock('@/engine/pumatracker/PumaTrackerEngine', () => ({ PumaTrackerEngine: { hasInstance: () => true, getInstance: () => ({ loadTune: () => send() }) } }));

import { debouncedWasmEngineReexport } from '../useTrackerStore';
import { useTransportStore } from '../useTransportStore';

const SYNTRACKER = { patterns: [], uadePatternLayout: { formatId: 'synTracker' } };
const PUMATRACKER = { patterns: [{ importMetadata: { sourceFormat: 'PumaTracker' } }], pumaTrackerFileData: new ArrayBuffer(4) };

/** Turn the knob `edits` times, 50 ms apart, then let everything settle. The time of the first edit and of the last. */
async function turn(edits: number) {
  const first = Date.now();
  for (knob = 1; ; knob++) {
    debouncedWasmEngineReexport(true);
    if (knob === edits) break;
    await vi.advanceTimersByTimeAsync(50);
  }
  const last = Date.now();
  await vi.advanceTimersByTimeAsync(5000);
  return { first, last };
}

beforeEach(async () => {
  // loaded now, so that the late-bound imports answer without real time passing
  await Promise.all([
    import('@/engine/replayer/liveCellEdits'), import('@/engine/replayer/engineModuleSwap'), import('@/engine/uade/liveModuleEdits'),
    import('@/lib/song/liveSong'), import('@/lib/export/PumaTrackerExporter'), import('@/engine/pumatracker/PumaTrackerEngine'),
  ]);
  useTransportStore.setState({ isPlaying: true });
  sent.length = 0;
  engine = 'Nuade';
  exportMs = mostRunning = 0;
  vi.useFakeTimers();
  vi.setSystemTime(clock += 60_000); // later than the last send of the test before, which ran ahead of the real time
});
afterEach(async () => {
  await vi.advanceTimersByTimeAsync(5000);
  vi.useRealTimers();
});

it('sends the first edit at once, then one per interval, and the last', async () => {
  song = SYNTRACKER;
  engine = 'UADE';
  const { first, last } = await turn(40);
  expect(sent[0].at - first).toBeLessThan(50);
  expect(sent.length).toBeGreaterThanOrEqual(7);
  expect(sent.length).toBeLessThanOrEqual(9);
  for (let i = 1; i < sent.length; i++) expect(sent[i].at - sent[i - 1].at).toBeGreaterThanOrEqual(300);
  expect(sent.at(-1)!.knob).toBe(40);
  expect(sent.at(-1)!.at - last).toBeLessThanOrEqual(300);
});

it('sends every step to nuade, which writes it into the playing module', async () => {
  song = SYNTRACKER;
  const { first, last } = await turn(40);
  expect(sent[0].at - first).toBeLessThan(50);
  expect(sent.length).toBeGreaterThanOrEqual(35);
  for (let i = 1; i < sent.length; i++) expect(sent[i].at - sent[i - 1].at).toBeGreaterThanOrEqual(50);
  expect(sent.at(-1)!.knob).toBe(40);
  expect(sent.at(-1)!.at - last).toBeLessThanOrEqual(50);
});

it('never runs two exports at a time, and a slow one does not lose the last edit', async () => {
  song = SYNTRACKER;
  exportMs = 700;
  await turn(40);
  expect(mostRunning).toBe(1);
  expect(sent.length).toBeLessThanOrEqual(5);
  expect(sent.at(-1)!.knob).toBe(40);
});

it('a song the engine can only reload from the start is reloaded once, when the edits pause', async () => {
  song = PUMATRACKER;
  const { last } = await turn(40);
  expect(sent.map((s) => s.knob)).toEqual([40]);
  expect(sent[0].at - last).toBeGreaterThanOrEqual(300);
});
