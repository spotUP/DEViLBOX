/**
 * The Speed knob of a C64 SID instrument stored a number nobody read. It now reaches the playing tune, the next start,
 * the saved song and the MIDI knob, and stays apart from the pitch slider, which writes the engine's speed as well.
 */
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getSynthLayout } from '@/constants/synthLayouts';
import { getNKSParametersForSynth } from '@/midi/performance/synthParameterMaps';
import { routeParameterToEngine } from '@/midi/performance/parameterRouter';
import { sidSongSpeed } from '@engine/sidSongSpeed';
import type { InstrumentConfig } from '@typedefs/instrument';

const song = { setSongSpeed: vi.fn() };
vi.mock('@engine/TrackerReplayer', async (load) => ({ ...(await load<object>()), peekTrackerReplayer: () => ({ getC64SIDEngine: () => song }) }));
vi.mock('@engine/ToneEngine', () => ({ getToneEngine: () => new Proxy({ instruments: new Map() }, { get: (t, k) => (k in t ? (t as Record<string | symbol, unknown>)[k] : () => undefined) }) }));

import { C64SIDEngine } from '../../C64SIDEngine';
import { JSSIDEngine } from '../engines/JSSIDEngine';
import { ScriptNodePlayerEngine } from '../engines/ScriptNodePlayerEngine';
import { JSIDPlay2Engine } from '../engines/JSIDPlay2Engine';
import { USPlayerEngine } from '../engines/USPlayerEngine';
import { useInstrumentStore } from '@/stores/useInstrumentStore';

let frames: FrameRequestCallback[] = [];
vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frames.push(f));
const runFrames = () => { const run = frames; frames = []; run.forEach((f) => f(0)); };

const sid = (id: number, parameters?: Record<string, unknown>) =>
  ({ id, name: `Voice ${id}`, type: 'synth', synthType: 'C64SID', effects: [], volume: -12, pan: 0, ...(parameters && { parameters }) }) as unknown as InstrumentConfig;
const speeds = () => useInstrumentStore.getState().instruments.map((i) => i.parameters?.playbackRate);

/** A C64SIDEngine around one backend, without its loader. */
function around(backend: object, type: string): C64SIDEngine {
  const header = new Uint8Array(128);
  header.set([0x50, 0x53, 0x49, 0x44, 0, 2, 0, 0x7c, 0x10, 0, 0x10, 0, 0x10, 3, 0, 1, 0, 1]); // PSID version 2, one tune at $1000
  const engine = new C64SIDEngine(header);
  Object.assign(engine, { engine: backend, engineType: type, audioContext: {} });
  return engine;
}

describe('the knob', () => {
  beforeEach(() => {
    song.setSongSpeed.mockClear();
    useInstrumentStore.setState({ instruments: [sid(1), sid(2, { sidModel: '8580' }), sid(3)], currentInstrumentId: 1 });
  });

  it('is the same stored value for the panel and for MIDI', () => {
    expect(getSynthLayout('C64SID')).toMatchObject({ configKey: 'parameters' });
    expect(getNKSParametersForSynth('C64SID').map((p) => p.id)).toContain('c64sid.playbackRate');
  });

  it('turned in the panel: the playing song follows, and every voice of the song holds the one speed', () => {
    useInstrumentStore.getState().updateInstrument(1, { parameters: { playbackRate: 2 } });
    expect(song.setSongSpeed).toHaveBeenLastCalledWith(2);
    expect(speeds()).toEqual([2, 2, 2]);
    expect(useInstrumentStore.getState().instruments[1].parameters?.sidModel).toBe('8580');
  });

  it('turned by MIDI: the same, over the whole range', () => {
    for (const [turn, speed] of [[1, 4], [0, 0.25]]) {
      routeParameterToEngine('c64sid.playbackRate', turn, 2);
      runFrames(); runFrames();
      expect(song.setSongSpeed).toHaveBeenLastCalledWith(speed);
      expect(speeds()).toEqual([speed, speed, speed]);
    }
  });

  it('is read from a saved song at the start; without one the tune plays as written', () => {
    const reopened = JSON.parse(JSON.stringify([sid(1, { playbackRate: 1.5 }), sid(2, { playbackRate: 1.5 })])) as InstrumentConfig[];
    expect(sidSongSpeed(reopened)).toBe(1.5);
    expect([sidSongSpeed([sid(1)]), sidSongSpeed([])]).toEqual([1, 1]);
    const start = readFileSync('src/engine/replayer/NativeEngineRouting.ts', 'utf8');
    expect(start.match(/setSongSpeed\(sidSpeed\)/g)).toHaveLength(2); // the SF2 start and the plain SID start
  });
});

describe('jsSID', () => {
  it('multiplies the knob and the pitch slider, and keeps the speed when a tune or subsong starts', async () => {
    const setSpeedMultiplier = vi.fn();
    const backend = new JSSIDEngine(new Uint8Array(128));
    Object.assign(backend, { jsSID: new Proxy({ setSpeedMultiplier }, { get: (t, k) => (k in t ? t.setSpeedMultiplier : () => undefined) }) });
    const engine = around(backend, 'jssid');
    await engine.play();
    expect(setSpeedMultiplier.mock.calls.filter(([v]) => typeof v === 'number' && v !== 1 && v < 1)).toEqual([]);
    engine.setSongSpeed(2);
    expect(setSpeedMultiplier).toHaveBeenLastCalledWith(2);
    engine.setPlaybackRate(1.5); // the slider does not overwrite the knob
    expect(setSpeedMultiplier).toHaveBeenLastCalledWith(3);
    engine.stop?.();
    await engine.play();
    expect(setSpeedMultiplier).toHaveBeenLastCalledWith(3);
    expect(engine.getSongSpeed()).toBe(2);
  });
});

describe('WebSID, TinyRSID and WebSIDPlay', () => {
  const player = new Function('window', `${readFileSync('public/deepsid/scriptprocessor_player.min.js', 'utf8')};return OutputTransformer;`)(globalThis);
  const source = new Float32Array(882);
  const heard = (transformer: any) => transformer._updateResampleBuffer(source, 882, transformer._sampleRate, transformer._inputSampleRate);

  it.each(['websid', 'tinyrsid', 'websidplay'] as const)('%s: a frame of the tune lasts 1 / speed as long, on every start', (type) => {
    const backend = { getChannels: () => 1, readFloatSample: () => 0, getProcessorBufSize: () => 1024 };
    const transformer = new player(backend);
    const engine = new ScriptNodePlayerEngine(new Uint8Array(128), type);
    const start = () => { transformer._sampleRate = transformer._inputSampleRate = 48000; Reflect.get(engine, 'startVarispeed').call(engine); };
    Object.assign(engine, { adapter: { _transformer: transformer } });
    const song = around(engine, type);
    start();
    expect(heard(transformer)).toBe(882);
    for (const [speed, frames] of [[2, 441], [0.25, 3528], [1, 882]]) {
      song.setSongSpeed(speed);
      expect(heard(transformer)).toBe(frames);
    }
    song.setSongSpeed(2);
    song.setPlaybackRate(1); // a scratch or slider move
    start();
    expect(heard(transformer)).toBe(441);
  });
});

describe('JSIDPlay2', () => {
  /** A ramp from the worker, read by the player at a speed. */
  function read(speed: number): { out: Float32Array; clocks: number } {
    const engine = new JSIDPlay2Engine(new Uint8Array(128), { bufferSize: 256 });
    const postMessage = vi.fn();
    const node = { onaudioprocess: null as null | ((e: unknown) => void), connect() {}, disconnect() {} };
    vi.useFakeTimers();
    Object.assign(engine, { worker: { postMessage } });
    void engine.play({ createScriptProcessor: () => node, sampleRate: 44100, destination: {} } as unknown as AudioContext);
    around(engine, 'jsidplay2').setSongSpeed(speed);
    for (let c = 0; c < 20; c++) {
      const chunk = Float32Array.from({ length: 100 }, (_, i) => c * 100 + i);
      (Reflect.get(engine, 'sampleBufferL') as Float32Array[]).push(chunk);
      (Reflect.get(engine, 'sampleBufferR') as Float32Array[]).push(chunk);
    }
    postMessage.mockClear();
    vi.advanceTimersByTime(400);
    const clocks = postMessage.mock.calls.length;
    const out = new Float32Array(256);
    node.onaudioprocess!({ outputBuffer: { getChannelData: () => out } });
    engine.stop();
    vi.useRealTimers();
    return { out, clocks };
  }

  it.each([1, 2, 0.25, 1.5])('at speed %d reads the emulation that much faster and asks for that much of it', (speed) => {
    const { out, clocks } = read(speed);
    out.forEach((v, i) => expect(v).toBeCloseTo(i * speed, 3));
    expect(clocks).toBe(100 * speed);
  });
});

it('the USB-SID hardware player has no speed: the rows of the grid stay on the written tempo', () => {
  const engine = around(new USPlayerEngine(new Uint8Array(128), { mode: 'webusb', chipModel: '6581', clockSpeed: 985248 }), 'usplayer');
  engine.setSongSpeed(2);
  expect(engine.getSongSpeed()).toBe(1);
});
