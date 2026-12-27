/**
 * The pad's insert rendered offline with real Web Audio nodes: dry until touched, dry again
 * (sample for sample) after the release, Hold, off slots, and the session that follows the store.
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { installRealWebAudio } from '@/test/audio/realWebAudio';
import type { PadSlot, PadProgram } from '@/lib/xypad/padPrograms';
import type { PadSlotNode, XyPadDeps } from '../XyPadEngine';

let engineModule: typeof import('../XyPadEngine');
let session: typeof import('../padSession');
let storeModule: typeof import('@/stores/useXyPadStore');

const RATE = 48000;
const WET = 0.25; // the test slot: a plain gain, so the wet path is the input times this

interface Made { program: PadProgram; disposed: boolean; applied: { values: Record<string, number>; bpm: number; on: boolean }[] }

function fakeDeps(ctx: BaseAudioContext, made: Made[]): XyPadDeps {
  return {
    ctx,
    async createSlotNode(program): Promise<PadSlotNode> {
      const gain = ctx.createGain();
      gain.gain.value = WET;
      const record: Made = { program, disposed: false, applied: [] };
      made.push(record);
      return {
        input: gain,
        output: gain,
        apply: (values, bpm, on) => { record.applied.push({ values, bpm, on }); },
        dispose: () => { record.disposed = true; gain.disconnect(); },
      };
    },
    createLimiter() {
      const node = ctx.createGain();
      return { node, dispose: () => node.disconnect() };
    },
  };
}

const slots = (...on: boolean[]): PadSlot[] =>
  on.map((isOn, i) => ({ on: isOn, program: ['lowPass', 'dubEcho', 'stutter', 'vocoder'][i], depth: 1, axes: 'normal' as const }));

/** Render `seconds` of a ramp through the pad; `script` maps a time to what happens then. */
async function render(seconds: number, on: boolean[], script: Record<number, (e: InstanceType<typeof engineModule.XyPadEngine>) => void>):
  Promise<{ input: Float32Array; output: Float32Array; made: Made[] }> {
  const ctx = new OfflineAudioContext(1, RATE * seconds, RATE);
  const made: Made[] = [];
  const engine = new engineModule.XyPadEngine(fakeDeps(ctx, made));
  await engine.setSlots(slots(...on));
  const buffer = ctx.createBuffer(1, RATE * seconds, RATE);
  const input = buffer.getChannelData(0);
  for (let i = 0; i < input.length; i++) input[i] = 0.25 + 0.5 * Math.sin(i / 37);
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(engine.input);
  engine.output.connect(ctx.destination);
  source.start();
  for (const [time, act] of Object.entries(script)) {
    void ctx.suspend(Number(time)).then(() => { act(engine); void ctx.resume(); });
  }
  const rendered = await ctx.startRendering();
  return { input: Float32Array.from(input), output: rendered.getChannelData(0), made };
}

const at = (seconds: number): number => Math.round(seconds * RATE);
const same = (a: Float32Array, b: Float32Array, from: number, to: number): boolean => {
  for (let i = at(from); i < at(to); i++) if (a[i] !== b[i]) return false;
  return true;
};

beforeAll(async () => {
  installRealWebAudio();
  engineModule = await import('../XyPadEngine');
  session = await import('../padSession');
  storeModule = await import('@/stores/useXyPadStore');
});

// The session loads the format store in the background (song load ends a touch); let that load
// finish before the worker closes.
afterAll(async () => { await import('@/stores/useFormatStore'); }, 60_000);

describe('X/Y pad engine', () => {
  it('is dry until touched, wet while touched, and exactly dry after the release fade', async () => {
    const { input, output } = await render(1, [true], {
      0.25: (e) => e.down(0.5, 0), // the bottom edge: the low pass slot is at full level there
      0.5: (e) => e.up(),
    });
    expect(same(input, output, 0, 0.24)).toBe(true);
    const mid = at(0.4);
    expect(output[mid]).toBeCloseTo(input[mid] * WET, 5);
    expect(same(input, output, 0.5 + engineModule.PAD_RELEASE_SECONDS + 0.01, 1)).toBe(true);
  });

  it('runs the slots in series and leaves an off slot out, with no node for it', async () => {
    const { input, output, made } = await render(0.5, [true, false, true], { 0.1: (e) => e.down(0.2, 0) });
    expect(made.map((m) => m.program.id)).toEqual(['lowPass', 'stutter']);
    expect(output[at(0.4)]).toBeCloseTo(input[at(0.4)] * WET * WET, 5);
    expect(made[0].applied.at(-1)?.on).toBe(true);
    expect(made[0].applied.at(-1)?.values.frequency).toBeGreaterThan(80);
  });

  it('keeps the effect after the pointer lets go while Hold is on, and returns to dry when Hold goes off', async () => {
    const { input, output } = await render(1, [true], {
      0.1: (e) => { e.setHold(true); e.down(0.5, 0); },
      0.2: (e) => e.up(),
      0.6: (e) => e.setHold(false),
    });
    expect(output[at(0.5)]).toBeCloseTo(input[at(0.5)] * WET, 5);
    expect(same(input, output, 0.6 + engineModule.PAD_RELEASE_SECONDS + 0.01, 1)).toBe(true);
  });

  it('returns to dry when a release is forced during a touch, Hold or not', async () => {
    const { input, output } = await render(0.6, [true], {
      0.1: (e) => { e.setHold(true); e.down(0.5, 0.5); },
      0.3: (e) => e.release(),
    });
    expect(same(input, output, 0.3 + engineModule.PAD_RELEASE_SECONDS + 0.01, 0.6)).toBe(true);
  });

  it('is dry at full level after quick presses, moves and releases in any order, and builds no node for a press', async () => {
    let seed = 7;
    const random = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const script: Record<number, (e: InstanceType<typeof engineModule.XyPadEngine>) => void> = {};
    for (let i = 0; i < 60; i++) {
      const [act, again, x, y] = [random(), random(), random(), random()];
      script[(4 + i) * 0.016] = (e) => {
        if (act < 0.45) e.down(x, y); else if (act < 0.6) e.move(x, y); else if (act < 0.8) e.up(); else e.release();
        // Press and release inside one block: both see the same clock.
        if (again < 0.3) { e.down(y, x); e.up(); }
      };
    }
    script[1.04] = (e) => { e.down(0.5, 0); e.up(); };
    const { input, output, made } = await render(2, [true, false, true], script);
    expect(same(input, output, 1.04 + engineModule.PAD_RELEASE_SECONDS + 0.01, 2)).toBe(true);
    expect(made).toHaveLength(2);
    expect(made.every((m) => m.applied.at(-1)?.on === false)).toBe(true);
  });

  it('drops the node of a slot that is switched off, and every node on dispose', async () => {
    const ctx = new OfflineAudioContext(1, RATE, RATE);
    const made: Made[] = [];
    const engine = new engineModule.XyPadEngine(fakeDeps(ctx, made));
    await engine.setSlots(slots(true, true));
    await engine.setSlots(slots(false, true));
    expect(made.map((m) => m.disposed)).toEqual([true, false]);
    engine.dispose();
    expect(made.every((m) => m.disposed)).toBe(true);
  });

  it('gives a new tempo to the slots during a touch', async () => {
    const ctx = new OfflineAudioContext(1, RATE, RATE);
    const made: Made[] = [];
    const engine = new engineModule.XyPadEngine(fakeDeps(ctx, made));
    await engine.setSlots(slots(true));
    engine.down(0.5, 0.5);
    engine.setBpm(174);
    expect(made[0].applied.at(-1)).toMatchObject({ bpm: 174, on: true });
  });
});

describe('X/Y pad session', () => {
  let made: Made[];
  let detached: number;
  const settle = async (): Promise<void> => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

  beforeEach(async () => {
    session.resetPadSessionForTest();
    made = [];
    detached = 0;
    const store = storeModule.useXyPadStore;
    store.setState({ open: false, hold: false, touch: null, target: 'master', slots: storeModule.DEFAULT_PAD_SLOTS, error: null });
    session.startPadSession(
      async () => fakeDeps(new OfflineAudioContext(1, RATE, RATE), made),
      async () => () => { detached++; },
    );
    store.getState().setOpen(true);
    await settle();
  });

  it('builds nodes only for the slots that are on', () => {
    expect(made.map((m) => m.program.id)).toEqual(['stutter', 'lowPass']);
  });

  it('closing during a touch takes the pad out of the target and drops every node', async () => {
    const store = storeModule.useXyPadStore.getState();
    store.touchAt(0.3, 0.7);
    expect(made[0].applied.at(-1)?.on).toBe(true);
    store.setOpen(false);
    expect(detached).toBe(1);
    expect(made.every((m) => m.disposed)).toBe(true);
    expect(storeModule.useXyPadStore.getState().touch).toBeNull();
  });

  it('a held effect stays on when the pointer lets go, with no view mounted', () => {
    const store = storeModule.useXyPadStore.getState();
    store.setHold(true);
    store.touchAt(0.3, 0.7);
    store.letGo();
    expect(made[0].applied.at(-1)?.on).toBe(true);
    store.setHold(false);
    expect(made[0].applied.at(-1)?.on).toBe(false);
  });

  it('a new target ends the touch and moves the pad', async () => {
    const store = storeModule.useXyPadStore.getState();
    store.touchAt(0.3, 0.7);
    store.setTarget('deck:A');
    await settle();
    expect(made[0].applied.at(-1)?.on).toBe(false);
    expect(detached).toBe(1);
  });

  it('pressed while the pad still loads and held: it starts when the pad is ready, and ends at the release', async () => {
    const store = storeModule.useXyPadStore.getState();
    store.setOpen(false);
    made.length = 0;
    store.setOpen(true);
    store.touchAt(0.3, 0.7);
    await settle();
    expect(made[0].applied.at(-1)?.on).toBe(true);
    store.letGo();
    expect(made[0].applied.at(-1)?.on).toBe(false);
  });
});

describe('X/Y pad session: sample banks on the beat of the song', () => {
  it('tells the banks where the song is and when it stops, and a press on a waiting bank calls its start off', async () => {
    const [{ songRow }, { useTransportStore }] = await Promise.all([import('../../songClock'), import('@/stores/useTransportStore')]);
    const posted: Record<string, unknown>[] = [];
    const store = storeModule.useXyPadStore;
    session.resetPadSessionForTest();
    store.setState({ open: false, hold: false, touch: null, target: 'master', slots: storeModule.DEFAULT_PAD_SLOTS, error: null });
    session.startPadSession(async () => {
      const ctx = new OfflineAudioContext(1, RATE, RATE);
      return { ...fakeDeps(ctx, []), createBanks: () => ({ node: ctx.createGain(), key: 1, post: (m) => { posted.push(m); }, onStates: () => {}, dispose: () => {} }) };
    }, async () => () => {});
    store.getState().setOpen(true);
    for (let i = 0; i < 20; i++) await Promise.resolve();
    useTransportStore.setState({ isPlaying: true, speed: 6, bpm: 125, timeSignature: [4, 4] });
    posted.length = 0;
    songRow(0, 2.5); // a row that begins a beat
    songRow(1, 2.62); // inside the beat: swing may have moved it, so it is not passed on
    expect(posted).toEqual([{ type: 'set', song: { time: 2.5, beat: 0, sure: true, bpm: 125, beatsPerBar: 4 } }]);
    store.getState().setBankStates(['waiting', 'empty', 'empty', 'empty']);
    session.pressBank(0);
    session.pressBank(1);
    expect(posted.filter((m) => m.type === 'bank')).toEqual([{ type: 'bank', bank: 0, do: 'cancel', now: false }, { type: 'bank', bank: 1, do: 'record', now: false }]);
    useTransportStore.setState({ isPlaying: false });
    expect(posted.at(-1)).toEqual({ type: 'set', song: null });
    store.setState({ open: false });
  });
});

describe('X/Y pad session: quick target changes', () => {
  const settle = async (): Promise<void> => { for (let i = 0; i < 60; i++) await Promise.resolve(); };

  it('never leaves the pad in a target it was moved away from', async () => {
    session.resetPadSessionForTest();
    const inside: string[] = [];
    const store = storeModule.useXyPadStore;
    store.setState({ open: false, hold: false, touch: null, target: 'master', slots: storeModule.DEFAULT_PAD_SLOTS, error: null });
    session.startPadSession(
      async () => fakeDeps(new OfflineAudioContext(1, RATE, RATE), []),
      async (target) => {
        await Promise.resolve(); await Promise.resolve();
        inside.push(target);
        return () => { inside.splice(inside.indexOf(target), 1); };
      },
    );
    store.getState().setOpen(true);
    await Promise.resolve(); await Promise.resolve();
    store.getState().setTarget('deck:A');
    store.getState().setTarget('deck:B');
    await settle();
    expect(inside).toEqual(['deck:B']);
    store.getState().setTarget('deck:A');
    store.getState().setTarget('master');
    await settle();
    expect(inside).toEqual(['master']);
    store.getState().setOpen(false);
    await settle();
    expect(inside).toEqual([]);
  });
});

describe('X/Y pad session: audio export', () => {
  const settle = async (): Promise<void> => { for (let i = 0; i < 60; i++) await Promise.resolve(); };

  // "WAV export with pad lanes unchecked": the master pad sat behind the export tap, so the file was dry.
  it('a capture of the export tap holds the master pad, also one opened after the capture began', async () => {
    session.resetPadSessionForTest();
    const ctx = new OfflineAudioContext(1, RATE, RATE);
    const store = storeModule.useXyPadStore;
    store.setState({ open: false, hold: false, touch: null, target: 'master', slots: storeModule.DEFAULT_PAD_SLOTS, error: null });
    session.startPadSession(async () => fakeDeps(ctx, []));
    const song = ctx.createConstantSource();
    const before = ctx.createGain();
    const tap = ctx.createGain();
    song.connect(before).connect(tap).connect(ctx.destination);
    song.start();
    const back = session.padIntoExport(before, tap);
    store.getState().setOpen(true); // as the pad lanes do on their first row
    await settle();
    store.getState().touchAt(0.5, 0.5);
    void ctx.suspend(0.5).then(async () => { store.getState().setOpen(false); back(); await settle(); void ctx.resume(); });
    const out = (await ctx.startRendering()).getChannelData(0);
    expect(store.getState().error).toBeNull();
    expect(out[at(0.4)]).toBeGreaterThan(0);
    expect(Math.abs(out[at(0.4)] - 1)).toBeGreaterThan(0.2); // the effect, not the song alone
    expect(out[at(0.9)]).toBe(1); // after the capture: joined directly again
  });

  // "An audio export with a closed pad starts dry until the pad has loaded": the export waits for padLoaded.
  it('padLoaded waits for slow effects, so a touch right after it is wet from the first sample', async () => {
    session.resetPadSessionForTest();
    const ctx = new OfflineAudioContext(1, RATE, RATE);
    const store = storeModule.useXyPadStore;
    store.setState({ open: false, hold: false, touch: null, target: 'master', slots: storeModule.DEFAULT_PAD_SLOTS, error: null });
    const made: Made[] = [];
    session.startPadSession(async () => {
      await new Promise((done) => setTimeout(done, 30)); // the effects' code and wasm
      return fakeDeps(ctx, made);
    });
    const song = ctx.createConstantSource();
    const before = ctx.createGain();
    const tap = ctx.createGain();
    song.connect(before).connect(tap).connect(ctx.destination);
    song.start();
    const back = session.padIntoExport(before, tap);
    store.getState().setOpen(true);
    await settle();
    expect(made).toHaveLength(0); // still loading: a row played now would be dry
    await session.padLoaded();
    expect(made.length).toBeGreaterThan(0);
    store.getState().touchAt(0.5, 0.5);
    const out = (await ctx.startRendering()).getChannelData(0);
    store.getState().setOpen(false);
    back();
    expect(store.getState().error).toBeNull();
    expect(Math.abs(out[at(0.1)] - 1)).toBeGreaterThan(0.2); // the effect, 0.1 s in (the fade in is 0.03 s)
  });
});
