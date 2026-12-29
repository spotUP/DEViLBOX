/**
 * Owner, 2026-12-29: after Stop the effects kept running for a minute; they are to rest "until it is silent".
 * The danger is an echo that is cut while it still repeats. Here real effects render their tail after a hit, the
 * real signal gate (public/worklets/idle-gate.js) listens to that output block by block, and its reports drive
 * the real idle state on a clock that runs with the audio. The master must be in for every block that can be
 * heard, and out soon after the last one.
 */
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { installRealWebAudio } from '@/test/audio/realWebAudio';

const RATE = 48000;
/** The gate's threshold, -80 dBFS. */
const HEARD = 1e-4;
/** Three blocks are 8 ms exactly at 48 kHz: the clock moves in whole milliseconds. */
const STEP_BLOCKS = 3;
const STEP_MS = 8;

type Gate = { port: { postMessage: (m: { sounding: boolean }) => void }; process(inputs: Float32Array[][]): boolean };
let Tone: typeof import('tone');
let idle: typeof import('../masterIdle');
let presence: typeof import('../signalPresence');
let SignalPresence: new () => Gate;

beforeAll(async () => {
  installRealWebAudio();
  Tone = await import('tone');
  idle = await import('../masterIdle');
  presence = await import('../signalPresence');
  const g = globalThis as unknown as Record<string, unknown>;
  const before = { register: g.registerProcessor, base: g.AudioWorkletProcessor, flag: g.__dbxIdleGate };
  g.__dbxIdleGate = undefined;
  g.registerProcessor = (name: string, cls: new () => Gate) => { if (name === 'signal-presence') SignalPresence = cls; };
  g.AudioWorkletProcessor = class { port = { postMessage: (_m: unknown) => undefined, onmessage: null }; };
  new Function(readFileSync(join(process.cwd(), 'public/worklets/idle-gate.js'), 'utf8'))();
  g.registerProcessor = before.register; g.AudioWorkletProcessor = before.base; g.__dbxIdleGate = before.flag;
}, 300_000);
afterEach(() => { vi.useRealTimers(); presence._setSignalWatchedForTest(false); presence._setSoundingForTest(false); });

/** One drum-like hit of 0.15 s through the effect `build` makes, rendered for `seconds`. Left channel. */
async function tailOf(build: () => { input: unknown; connect(to: unknown): unknown }, seconds: number): Promise<Float32Array> {
  const raw = new OfflineAudioContext(2, RATE * seconds, RATE);
  const outer = Tone.getContext();
  Tone.setContext(new Tone.OfflineContext(raw as unknown as OfflineAudioContext));
  try {
    const hit = raw.createBuffer(1, RATE * 0.15, RATE);
    let seed = 3;
    hit.getChannelData(0).forEach((_, i, d) => { seed = (seed * 16807) % 2147483647; d[i] = (seed / 2147483647 - 0.5) * Math.exp(-i / (RATE * 0.03)); });
    const source = new AudioBufferSourceNode(raw, { buffer: hit });
    const effect = build();
    Tone.connect(source, effect.input as never);
    effect.connect(raw.destination);
    source.start(0);
    return (await raw.startRendering()).getChannelData(0).slice();
  } finally {
    Tone.setContext(outer);
  }
}

interface Run { cutAtSec: number | null; lastHeardSec: number; silenceReports: number; cutWhileHeard: boolean }

/** The song stops at `stopSec`; the gate hears `sound` from the start. When does the master leave? */
function stopAndListen(sound: Float32Array, stopSec: number): Run {
  vi.useFakeTimers();
  presence._setSignalWatchedForTest(true);
  presence._setSoundingForTest(false);
  const master = idle.installMasterIdleUnplug(() => undefined, () => undefined, () => false);
  const gate = new SignalPresence();
  let silenceReports = 0;
  gate.port.postMessage = (m) => { if (!m.sounding) silenceReports++; presence._setSoundingForTest(m.sounding); };
  idle.holdMasterAwake('transport', true);
  let lastHeard = 0;
  for (let i = 0; i < sound.length; i++) if (Math.abs(sound[i]) > HEARD) lastHeard = i;
  let cutAtSec: number | null = null, cutWhileHeard = false, stopped = false;
  for (let at = 0; at + 128 * STEP_BLOCKS <= sound.length; at += 128 * STEP_BLOCKS) {
    if (!stopped && at / RATE >= stopSec) { stopped = true; idle.holdMasterAwake('transport', false); }
    for (let b = 0; b < STEP_BLOCKS; b++) gate.process([[sound.subarray(at + b * 128, at + (b + 1) * 128)]]);
    vi.advanceTimersByTime(STEP_MS);
    if (!idle.isMasterPluggedIn()) {
      if (cutAtSec === null) cutAtSec = (at + 128 * STEP_BLOCKS) / RATE;
      if (at <= lastHeard) cutWhileHeard = true;
    }
  }
  master.dispose();
  return { cutAtSec, lastHeardSec: lastHeard / RATE, silenceReports, cutWhileHeard };
}

describe('Stop, then the effects ring out', () => {
  it('a dry hit: the master leaves about 12 s after it, not a minute after', async () => {
    const sound = await tailOf(() => new Tone.Gain(1), 30);
    const run = stopAndListen(sound, 0.5);
    console.info(`dry hit: last heard ${run.lastHeardSec.toFixed(2)} s, master out at ${run.cutAtSec?.toFixed(2)} s`);
    expect(run.cutWhileHeard).toBe(false);
    expect(run.cutAtSec).not.toBeNull();
    // The gate reports silence 2 s after the last sample over -80 dBFS; the hold is MASTER_REST_MS more.
    expect(run.cutAtSec! - run.lastHeardSec).toBeGreaterThanOrEqual(2 + idle.MASTER_REST_MS / 1000 - 0.05);
    expect(run.cutAtSec! - run.lastHeardSec).toBeLessThan(2 + idle.MASTER_REST_MS / 1000 + 0.1);
  });

  it('a long echo, 2.5 s between repeats that fall slowly: every repeat that can be heard is played', async () => {
    const sound = await tailOf(() => new Tone.FeedbackDelay({ delayTime: 2.5, maxDelay: 3, feedback: 0.75, wet: 1 }), 120);
    const run = stopAndListen(sound, 1);
    console.info(`long echo: last heard ${run.lastHeardSec.toFixed(2)} s, silent gaps reported ${run.silenceReports}, master out at ${run.cutAtSec?.toFixed(2)} s`);
    expect(run.lastHeardSec, 'the echo repeats for a long time').toBeGreaterThan(40);
    expect(run.silenceReports, 'the gate did call the gaps between repeats silence').toBeGreaterThan(10);
    expect(run.cutWhileHeard, 'cut while a repeat could still be heard').toBe(false);
    expect(run.cutAtSec).not.toBeNull();
    expect(run.cutAtSec! - run.lastHeardSec).toBeGreaterThanOrEqual(2 + idle.MASTER_REST_MS / 1000 - 0.05);
    expect(run.cutAtSec! - run.lastHeardSec).toBeLessThan(2 + idle.MASTER_REST_MS / 1000 + 0.1);
  }, 60_000);

  it('endless feedback (a frozen echo): the master never leaves', async () => {
    const sound = await tailOf(() => new Tone.FeedbackDelay({ delayTime: 2.5, maxDelay: 3, feedback: 1, wet: 1 }), 150);
    const run = stopAndListen(sound, 1);
    console.info(`endless feedback: last heard ${run.lastHeardSec.toFixed(2)} s of 150, master out at ${run.cutAtSec}`);
    expect(run.lastHeardSec, 'it still sounds at the end').toBeGreaterThan(145);
    expect(run.cutAtSec).toBeNull();
  }, 60_000);

  it('a dub tail (the Space Echo of the dub bus, with its tape hiss): played to its end, then the master leaves', async () => {
    const { SpaceEchoEffect } = await import('@engine/effects/SpaceEchoEffect');
    vi.spyOn(Math, 'random').mockReturnValue(0.5); // its wow rate is random
    vi.spyOn(console, 'error').mockImplementation(() => undefined); // its reverb worklet is not served here; mode 4 has no reverb
    const sound = await tailOf(() => new SpaceEchoEffect({ mode: 4, rate: 450, intensity: 0.62, echoVolume: 1, wet: 1 }) as never, 90);
    vi.restoreAllMocks();
    const run = stopAndListen(sound, 1);
    console.info(`dub tail: last heard ${run.lastHeardSec.toFixed(2)} s, silent gaps reported ${run.silenceReports}, master out at ${run.cutAtSec?.toFixed(2)} s`);
    expect(run.lastHeardSec, 'the tail is several repeats long').toBeGreaterThan(3);
    expect(run.lastHeardSec, 'and it ends').toBeLessThan(60);
    expect(run.cutWhileHeard).toBe(false);
    expect(run.cutAtSec).not.toBeNull();
    expect(run.cutAtSec! - run.lastHeardSec).toBeGreaterThanOrEqual(2 + idle.MASTER_REST_MS / 1000 - 0.05);
    expect(run.cutAtSec! - run.lastHeardSec).toBeLessThan(2 + idle.MASTER_REST_MS / 1000 + 0.1);
  }, 120_000);
});
