/**
 * Offline renders of single instruments through the real engine, for the riddim softsynth conversions
 * (tools/riddim-softsynths/, report thoughts/spot/2026-12-26-riddim-softsynths.md). The rig is the one of
 * deadControlsProbe.test.ts, without its sweep. Runs only when asked:
 *   RIDDIM_JOB=<job.json> npx vitest run src/__tests__/ci/riddimSoftsynthRender.test.ts
 * job.json: { out: <dir>, renders: [{ name, config, note, seconds, releaseAt?, velocity?, edits?: [{ at, updates }] }] }.
 * Each render is written to <out>/<name>.f32 (mono, 44100 Hz, float32); an edit is `updateInstrument(id, updates)` at
 * `at` seconds, as the instrument editor makes it, and <out>/result.json says whether it rebuilt the synth.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, it, beforeAll } from 'vitest';
import { installRealWebAudio, letEnginesStart, resolveWorkletsFromPublic, servePublicToFetch, audioLoadsSettled, realDelay } from '@/test/audio/realWebAudio';
import type { InstrumentConfig } from '@typedefs/instrument';

const JOB = process.env.RIDDIM_JOB;
const RATE = 44100;
const ID = 1;
const STEP = 0.01;
interface Render { name: string; config: InstrumentConfig; note: string; seconds: number; releaseAt?: number; again?: number; velocity?: number; edits?: { at: number; updates: Partial<InstrumentConfig> }[] }

describe.skipIf(!JOB)('riddim softsynth render', () => {
  /* eslint-disable @typescript-eslint/no-explicit-any -- reaches private engine maps to plant an offline instance */
  let m: any;
  beforeAll(async () => {
    installRealWebAudio();
    resolveWorkletsFromPublic();
    servePublicToFetch();
    globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) => setTimeout(() => cb(performance.now()), 0)) as never;
    await import('@engine/registry/builtin');
    await import('@engine/registry/sdk');
    m = {
      Tone: await import('tone'), engine: (await import('@engine/ToneEngine')).getToneEngine(),
      store: (await import('@stores/useInstrumentStore')).useInstrumentStore,
      ...(await import('@engine/InstrumentFactory')), ...(await import('@engine/registry/SynthRegistry')), ...(await import('@/utils/audio-context')), ...(await import('@/types/synth')),
    };
  }, 600000);

  async function render(job: Render): Promise<{ audio: Float32Array; recreated: boolean; error?: string }> {
    const { Tone, engine, store } = m;
    // Seeded, so two renders of one noise patch are the same noise.
    let s = 0x2545f491;
    Math.random = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
    const config = { ...job.config, id: ID } as InstrumentConfig;
    const raw = new OfflineAudioContext(2, Math.round(job.seconds * RATE), RATE);
    const resumeRender = letEnginesStart(raw);
    const ctx = new Tone.OfflineContext(raw);
    Tone.setContext(ctx);
    m.setDevilboxAudioContext(raw as never);
    engine._nativeContext = null;
    store.setState({ instruments: [structuredClone(config)], currentInstrumentId: ID });
    engine.instruments.clear();
    const sink = new Tone.Gain(1).toDestination();
    engine.synthBus = sink;
    const inst: any = m.InstrumentFactory.createInstrument(structuredClone(config));
    if (!inst) throw new Error('factory returned null');
    if (typeof inst.connect === 'function' && !m.isDevilboxSynth(inst)) inst.connect(sink);
    else Tone.connect(inst.output, sink);
    engine.getSafeTime = (t: number) => Math.max(t, raw.currentTime) + 0.001;
    engine.getImmediateTime = () => raw.currentTime + 0.001;
    const key = engine.getInstrumentKey(ID, -1);
    engine.instruments.set(key, inst);
    engine.instrumentSynthTypes.set(key, config.synthType);
    if (inst.ready?.then) await Promise.race([inst.ready, realDelay(8000)]);
    await audioLoadsSettled(60, 8000);
    let error: string | undefined;
    let recreated = false;
    const now = (): InstrumentConfig => store.getState().instruments[0] ?? config;
    const run = (act: () => void) => { try { act(); } catch (e) { error = String(e).slice(0, 200); } };
    const at = (t: number) => Math.round(t / STEP);
    const acts = new Map<number, () => void>();
    acts.set(1, () => engine.triggerNoteAttack(ID, job.note, STEP, job.velocity ?? 1, now()));
    if (job.again) acts.set(at(job.again), () => engine.triggerNoteAttack(ID, job.note, job.again, job.velocity ?? 1, now()));
    if (job.releaseAt) acts.set(at(job.releaseAt), () => engine.triggerNoteRelease(ID, job.note, job.releaseAt, now()));
    for (const edit of job.edits ?? []) acts.set(at(edit.at), () => store.getState().updateInstrument(ID, edit.updates));
    const isEdit = new Set((job.edits ?? []).map((e) => at(e.at)));
    for (let k = 1; k < Math.floor(job.seconds / STEP); k++) {
      const t = +(k * STEP).toFixed(4);
      raw.suspend(t).then(async () => {
        ctx._currentTime = t;
        ctx.emit('tick');
        const act = acts.get(k);
        if (act) {
          run(act);
          await realDelay(6);
          if (isEdit.has(k)) { recreated ||= engine.instruments.get(key) !== inst; engine.instruments.set(key, inst); }
        }
        await resumeRender();
      }, () => undefined);
    }
    await realDelay(6);
    const buf = await raw.startRendering();
    const L = buf.getChannelData(0), R = buf.getChannelData(1);
    const audio = Float32Array.from(L, (v, i) => (v + R[i]) / 2);
    try { inst.dispose?.(); } catch { /* the audio is already taken */ }
    engine.instruments.clear();
    return { audio, recreated, error };
  }

  it('renders the job', async () => {
    const job = JSON.parse(readFileSync(JOB!, 'utf8')) as { out: string; renders: Render[] };
    mkdirSync(job.out, { recursive: true });
    const result: Record<string, { recreated: boolean; error?: string; peak: number }> = {};
    for (const r of job.renders) {
      const { audio, recreated, error } = await render(r).catch((e) => ({ audio: new Float32Array(0), recreated: false, error: String(e).slice(0, 200) }));
      writeFileSync(`${job.out}/${r.name}.f32`, Buffer.from(audio.buffer, audio.byteOffset, audio.byteLength));
      result[r.name] = { recreated, error, peak: audio.reduce((p, v) => Math.max(p, Math.abs(v)), 0) };
    }
    writeFileSync(`${job.out}/result.json`, JSON.stringify(result, null, 1));
  }, 3600000);
});
