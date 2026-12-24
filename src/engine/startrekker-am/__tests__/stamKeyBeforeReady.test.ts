/**
 * A StarTrekker AM key must sound on a fresh engine: a key before the worklet exists plays once it is ready
 * (a release waits behind it), and a new engine gets the keyboard copy again (the copy sent is tracked per engine).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { StartrekkerAMSynth } from '../StartrekkerAMSynth';
import { useFormatStore } from '@/stores/useFormatStore';

type Msg = { type: string; args: unknown[] };

const fakeEngine = (withNode: boolean) => {
  const sent: Msg[] = [];
  let resolveReady!: () => void;
  const readyP = new Promise<void>((r) => { resolveReady = r; });
  const e = {
    node: withNode ? {} : null,
    getWorkletNode() { return this.node; },
    ready: () => readyP,
    previewLoad: (...args: unknown[]) => { sent.push({ type: 'previewLoad', args }); },
    noteOn: (...args: unknown[]) => { sent.push({ type: 'noteOn', args }); },
    noteOff: (...args: unknown[]) => { sent.push({ type: 'noteOff', args }); },
  };
  const becomeReady = async () => { e.node = {}; resolveReady(); await readyP; await Promise.resolve(); };
  return { e, sent, becomeReady };
};

const synthOn = (engine: object): StartrekkerAMSynth => {
  const s = Object.create(StartrekkerAMSynth.prototype) as Record<string, unknown>;
  Object.assign(s, { engine, instrument: 1 });
  return s as unknown as StartrekkerAMSynth;
};

describe('StartrekkerAMSynth key on a fresh engine', () => {
  beforeEach(() => {
    useFormatStore.setState({ startrekkerAMFileData: new ArrayBuffer(8), startrekkerAMNtData: new ArrayBuffer(8) });
  });

  it('plays a key sent before the worklet exists once the engine is ready', async () => {
    const { e, sent, becomeReady } = fakeEngine(false);
    synthOn(e).triggerAttack('C4');
    expect(sent).toEqual([]);
    await becomeReady();
    expect(sent.map((m) => m.type)).toEqual(['previewLoad', 'noteOn']);
  });

  it('a key tapped before the engine is ready sounds, then ends', async () => {
    const { e, sent, becomeReady } = fakeEngine(false);
    const s = synthOn(e);
    s.triggerAttack('C4');
    s.triggerRelease('C4');
    await becomeReady();
    expect(sent.map((m) => m.type)).toEqual(['previewLoad', 'noteOn', 'noteOff']);
  });

  it('sends the keyboard copy again to a new engine for the same song', () => {
    const a = fakeEngine(true);
    const b = fakeEngine(true);
    synthOn(a.e).triggerAttack('C4');
    synthOn(b.e).triggerAttack('C4');
    expect(a.sent.map((m) => m.type)).toEqual(['previewLoad', 'noteOn']);
    expect(b.sent.map((m) => m.type)).toEqual(['previewLoad', 'noteOn']);
  });
});
