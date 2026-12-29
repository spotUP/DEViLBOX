/**
 * A key on a standalone format synth must sound. Three causes that made it silent, one test each:
 *   1. the worklet profiler replaced the message scheduler's port handler, so a timed noteOff was applied on
 *      arrival, right after its noteOn (note with a duration = silence);
 *   2. Rob Hubbard dropped a key pressed while its voice was still being created;
 *   3. the default OctaMED volume table started with END, which holds the note-on volume of 0.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { RobHubbardSynth } from '../../robhubbard/RobHubbardSynth';
import { DEFAULT_OCTAMED } from '../../../types/instrument/defaults';

type Msg = { type: string; atTime?: number };
type Handler = ((e: { data: Msg }) => void) | null;

describe('standalone key is heard', () => {
  it('a timed message is held until its time when the profiler wraps the processor too', () => {
    const g = globalThis as Record<string, unknown>;
    delete g.__devilboxScheduledMessages;
    delete g.__dbxWorkletProfiler;
    // Like the real MessagePort: onmessage is a prototype accessor; the browser delivers to the stored slot.
    class FakePort {
      slot: Handler = null;
      get onmessage(): Handler { return this.slot; }
      set onmessage(fn: Handler) { this.slot = fn; }
      postMessage(): void {}
    }
    class Base { port = new FakePort(); process(): boolean { return true; } }
    const registered = new Map<string, unknown>();
    g.MessagePort = FakePort;
    g.AudioWorkletProcessor = Base;
    g.registerProcessor = (n: string, c: unknown) => { registered.set(n, c); };
    g.currentTime = 0;
    g.currentFrame = 0;
    // Page order: the profiler loads right after the context exists, the scheduler with the first engine.
    // eslint-disable-next-line no-new-func
    new Function(readFileSync('public/worklets/worklet-profiler.js', 'utf8'))();
    // eslint-disable-next-line no-new-func
    new Function(readFileSync('public/worklets/scheduled-messages.js', 'utf8'))();

    const applied: string[] = [];
    class Engine extends Base {
      constructor() { super(); this.port.onmessage = (e) => { applied.push(e.data.type); }; }
    }
    (g.registerProcessor as (n: string, c: unknown) => void)('x', Engine);
    const Proc = registered.get('x') as new () => { port: FakePort; process: () => boolean };
    const p = new Proc();
    const post = (m: Msg) => p.port.slot!({ data: m });
    post({ type: 'noteOn', atTime: 1.0 });
    post({ type: 'noteOff', atTime: 1.5 });
    p.process();
    expect(applied).toEqual([]);
    g.currentTime = 1.0; p.process();
    expect(applied).toEqual(['noteOn']);
    g.currentTime = 1.5; p.process();
    expect(applied).toEqual(['noteOn', 'noteOff']);
    post({ type: 'untimed' });
    expect(applied).toEqual(['noteOn', 'noteOff', 'untimed']);
  });

  it('Rob Hubbard plays a key pressed before its voice exists, at its own time, and drops none without a setup', async () => {
    const posted: Msg[] = [];
    const synth = Object.create(RobHubbardSynth.prototype) as RobHubbardSynth;
    const priv = synth as unknown as Record<string, unknown>;
    priv['engine'] = { sendMessage: (m: Msg) => { posted.push(m); } };
    priv['_disposed'] = false;
    priv['_playerHandle'] = -1;
    priv['_setup'] = null;
    synth.triggerAttack('C4', 1, 0.8);
    await Promise.resolve();
    expect(posted).toEqual([]); // no voice on the way: nothing to wait for
    let voiceReady: () => void = () => {};
    priv['_setup'] = new Promise<void>((r) => { voiceReady = r; });
    synth.triggerAttack('C4', 2.5, 0.8);
    synth.triggerRelease('C4', 3);
    expect(posted).toEqual([]);
    priv['_playerHandle'] = 0;
    voiceReady();
    await priv['_setup'];
    await Promise.resolve();
    expect(posted.map((m) => [m.type, m.atTime])).toEqual([['noteOn', 2.5], ['noteOff', 3]]);
  });

  it('the default OctaMED instrument sets a volume before its volume table ends', () => {
    // octamed_synth.c: note-on volume is 0; a command <= 0x40 sets it; 0xFF ends the table and holds.
    const end = DEFAULT_OCTAMED.voltbl.indexOf(0xFF);
    const sets = Array.from(DEFAULT_OCTAMED.voltbl.slice(0, end < 0 ? undefined : end)).filter((c) => c > 0 && c <= 0x40);
    expect(sets.length).toBeGreaterThan(0);
  });
});
