/**
 * ProTrekkr keyboard and worklet, without a browser:
 *  - a key on an imported instrument reaches the engine as noteOn {instrument, raw note};
 *  - the real worklet with the real WASM plays, reports its row, seeks, mutes and previews a key.
 */
import { describe, it, expect, vi } from 'vitest';
import { parseModuleToSong } from '@/lib/import/parseModuleToSong';
import { useFormatStore } from '@/stores/useFormatStore';
import { loadSharedWorkletScripts, songBuffer, startWorklet, stereoOutputs } from './workletHarness';

vi.mock('@/utils/audio-context', async (orig) => {
  const actual = await orig<typeof import('@/utils/audio-context')>();
  const gain = () => ({ gain: { value: 1 }, connect() {}, disconnect() {} });
  return { ...actual, getDevilboxAudioContext: () => ({ createGain: gain }) };
});

const SONG = 'public/data/songs/protrekkr/primitive.ptk';
const TRACK_OUTPUT = 5;   // main mix + 4 isolation slots come first

describe('ProTrekkr keyboard', () => {
  it('imported instruments keep a keyboard voice; a key reaches the engine with the instrument and note', async () => {
    const song = await parseModuleToSong(new File([songBuffer(SONG)], 'primitive.ptk'));
    const inst = song.instruments.find((i) => i.synthType === 'ProTrekkrSynth');
    expect(inst, 'import keeps ProTrekkrSynth').toBeDefined();
    expect(song.instruments.every((i) => i.synthType !== 'Sampler')).toBe(true);

    const { ProTrekkrEngine } = await import('@/engine/protrekkr/ProTrekkrEngine');
    const sent: Array<Record<string, unknown>> = [];
    const fake = Object.create(ProTrekkrEngine.prototype) as Record<string, unknown>;
    fake.workletNode = { port: { postMessage: (m: Record<string, unknown>) => sent.push(m) } };
    fake.output = { connect() {}, disconnect() {} };
    fake.ready = async () => {};
    vi.spyOn(ProTrekkrEngine, 'getInstance').mockReturnValue(fake as never);

    useFormatStore.getState().applyEditorMode(song as never);
    expect(useFormatStore.getState().protrekkrFileData, 'load stores the module bytes').toBeTruthy();

    const { InstrumentFactory } = await import('@/engine/InstrumentFactory');
    const synth = InstrumentFactory.createInstrument(inst as never) as unknown as {
      name: string; triggerAttack(n: string): void; triggerRelease(): void;
    };
    expect(synth.name).toBe('ProTrekkrSynth');
    synth.triggerAttack('C4');
    expect(sent.some((m) => m.type === 'previewLoad')).toBe(true);
    const on = sent.filter((m) => m.type === 'noteOn');
    expect(on).toHaveLength(1);
    expect(on[0]).toMatchObject({ instrument: inst!.id, note: 60 });   // C4 = MIDI 60 = grid pitch 49 = raw 60
    synth.triggerRelease();
    expect(sent.some((m) => m.type === 'noteOff')).toBe(true);
  }, 180_000);   // the first import compiles the whole load path
});

describe('ProTrekkr worklet', () => {
  type Posted = { type?: string; songPos?: number; row?: number; channels?: number; message?: string };

  async function start() {
    loadSharedWorkletScripts();
    const w = await startWorklet('protrekkr', 'ProTrekkr');
    await w.send({ type: 'loadModule', moduleData: songBuffer(SONG) });
    const posted = w.posted as Posted[];
    expect(posted.filter((p) => p.type === 'error')).toEqual([]);
    const tracks = posted.find((p) => p.type === 'moduleLoaded')!.channels!;
    for (let c = 0; c < tracks; c++) await w.send({ type: 'dubChannelEnable', channel: c });   // a track output is silent until its send opens
    /** Peak of the main mix and of every track output over `count` quanta. */
    const run = (count: number) => {
      const peaks = new Array<number>(1 + tracks).fill(0);
      for (let i = 0; i < count; i++) {
        const outs = stereoOutputs(TRACK_OUTPUT + tracks);
        w.proc.process([], outs);
        const at = (o: Float32Array[]) => o[0].reduce((a, v) => Math.max(a, Math.abs(v)), 0);
        peaks[0] = Math.max(peaks[0], at(outs[0]));
        for (let c = 0; c < tracks; c++) peaks[1 + c] = Math.max(peaks[1 + c], at(outs[TRACK_OUTPUT + c]));
      }
      return peaks;
    };
    return { ...w, posted, tracks, run };
  }

  it('is silent until play, then sounds and reports rows in order; stop goes back to the first row', async () => {
    const { send, posted, run } = await start();
    expect(run(50)[0]).toBe(0);
    await send({ type: 'play' });
    expect(run(1500)[0]).toBeGreaterThan(0.05);
    const rows = posted.filter((p) => p.type === 'position').map((p) => p.songPos! * 128 + p.row!);
    expect(rows[0]).toBe(0);
    expect(rows.length).toBeGreaterThan(8);
    expect(rows).toEqual([...rows].sort((a, b) => a - b));
    await send({ type: 'stop' });
    expect(run(50)[0]).toBe(0);
    posted.length = 0;
    await send({ type: 'play' });
    run(4);
    expect(posted.find((p) => p.type === 'position')).toMatchObject({ songPos: 0, row: 0 });
  });

  it('starts at the row it is sent to', async () => {
    const { send, posted, run } = await start();
    await send({ type: 'seekToRow', songPos: 2, row: 5 });
    await send({ type: 'play' });
    run(4);
    expect(posted.find((p) => p.type === 'position')).toMatchObject({ songPos: 2, row: 5 });
  });

  it('a muted track leaves the mix, the others stay', async () => {
    const { send, tracks, run } = await start();
    await send({ type: 'play' });
    const open = run(2500);
    const loud = open.slice(1).map((p, c) => ({ p, c })).filter((t) => t.p > 0.01);
    expect(loud.length).toBeGreaterThan(1);
    await send({ type: 'stop' });
    await send({ type: 'setMuteMask', mutedVoices: 1 << loud[0].c });
    await send({ type: 'play' });
    const one = run(2500);
    expect(one[1 + loud[0].c]).toBe(0);
    expect(one[1 + loud[1].c]).toBeGreaterThan(0.01);
    await send({ type: 'stop' });
    await send({ type: 'setMuteMask', mutedVoices: 2 ** tracks - 1 });
    await send({ type: 'play' });
    expect(run(2500)[0]).toBeLessThan(0.001);
  });

  it('a key sounds while the song is stopped and fades after the key is released', async () => {
    const { send, run } = await start();
    await send({ type: 'previewLoad', buffer: songBuffer(SONG) });
    await send({ type: 'noteOn', instrument: 8, note: 72, volume: 1 });
    expect(run(200)[0]).toBeGreaterThan(0.01);
    await send({ type: 'noteOff' });
    run(3000);
    expect(run(100)[0]).toBeLessThan(0.001);
  });
});
