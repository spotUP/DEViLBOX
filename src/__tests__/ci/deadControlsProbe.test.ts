/**
 * Measuring tool for the dead-control audit (thoughts/shared/research/dead-controls-audit-2026-12-21.md).
 * Runs only when asked: DEAD_CONTROLS_OUT=<file.jsonl> [DEAD_CONTROLS_SYNTHS=MonoSynth,Synare] npx vitest run <this file>
 *
 * Every probe renders offline: note 1 at 0.02 s, the change at 0.3 s while it is held, note 2 at 0.6 s. The render is
 * compared with one that makes no change, so "held" and "next" say which note heard it. One JSON line per synth,
 * written as it finishes; a synth already in the file is skipped.
 */
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, it, beforeAll } from 'vitest';
import { installRealWebAudio, letEnginesStart, resolveWorkletsFromPublic, servePublicToFetch, audioLoadsSettled, realDelay } from '@/test/audio/realWebAudio';
import { fft } from '@/components/instruments/curves/spectrumMath';
import type { InstrumentConfig, SynthType } from '@typedefs/instrument';
import type { ControlDescriptor } from '@/types/synthPanel';
import { drumParamKey, REBIRTH_LAYOUTS } from '@engine/rebirthdrums/rebirthDrumLayout';
import { FURNACE_EDITOR_SOUNDS } from './furnaceEditorSounds';
import { PART_ON_SOUNDS } from './partOnSounds';

const OUT = process.env.DEAD_CONTROLS_OUT;
const ONLY = process.env.DEAD_CONTROLS_SYNTHS?.split(',');
const PARTS = (process.env.DEAD_CONTROLS_PARTS ?? 'lane,midi,xy,panel').split(',');
const RATE = 44100;
const SECONDS = 1.1;
const EDIT_AT = 0.3;
const NEXT_AT = 0.6;
const ID = 1;
const RELEASE_AT = 0.56;
/** Per synth; the sweep tool stops a synth at 180 s, so a longer budget is for a direct run. */
const BUDGET_MS = 1000 * Number(process.env.DEAD_CONTROLS_SECONDS ?? 100);

interface Diff { band: number; level: number; same: boolean }
/** `made`: the synth built with the value (panel only). `met`: probed with every switch on and every amount up. */
interface Row { sound?: string; part: string; key: string; value: unknown; held: Diff; next: Diff; made?: Diff; met?: true; recreated: boolean; error?: string }

/** Largest third-octave difference (dB, bands within 40 dB of the loudest) and level difference between two windows. */
function compare(a: Float32Array, b: Float32Array, from: number, to: number): Diff {
  const i0 = Math.round(from * RATE);
  const i1 = Math.round(to * RATE);
  let same = true;
  let ea = 0;
  let eb = 0;
  for (let i = i0; i < i1; i++) {
    if (Math.abs(a[i] - b[i]) > 1e-6) same = false;
    ea += a[i] * a[i];
    eb += b[i] * b[i];
  }
  const db = (e: number) => 10 * Math.log10(e + 1e-12);
  const bands = (x: Float32Array): number[] => {
    const n = 8192;
    const re = new Float64Array(n);
    const im = new Float64Array(n);
    for (let i = 0; i < n; i++) re[i] = (x[i0 + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));
    fft(re, im);
    const out = new Array<number>(28).fill(0);
    for (let k = 4; k < n / 2; k++) {
      const band = Math.floor(3 * Math.log2((k * RATE) / n / 25));
      if (band >= 0 && band < 28) out[band] += re[k] * re[k] + im[k] * im[k];
    }
    return out.map(db);
  };
  const A = bands(a);
  const B = bands(b);
  const top = Math.max(...A, ...B);
  let band = 0;
  A.forEach((v, i) => { if (Math.max(v, B[i]) > top - 40) band = Math.max(band, Math.abs(Math.max(v, top - 60) - Math.max(B[i], top - 60))); });
  return { band: +band.toFixed(2), level: +(db(eb) - db(ea)).toFixed(2), same };
}

/** How the probe's two notes are struck. `seeded`: main-thread noise repeats, so two renders of a drum can be compared. */
interface Strike { note: string; accent?: boolean; seeded?: boolean; slideTo?: string }
/** The default Drum Kit has no drum on C3; its bass drum is MIDI 36. */
const STRIKE_NOTE: Record<string, string> = { DrumKit: 'C2' };
interface Sound extends Partial<Strike> { name: string; releaseAt?: number }

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** A drum reads only its own knobs, so each knob is heard on its own drum; the Accent knob on an accented bass drum. */
const drumSounds = (kit: '808' | '909'): Array<Sound & { controls: Array<[string, unknown[]]> }> => {
  const { groups, voices } = REBIRTH_LAYOUTS[kit];
  return groups.flatMap((g) => g.knobs.map((knob) => {
    const id = g.voices.find((v) => knob.key.startsWith(v)) ?? g.voices[0] ?? 'bd';
    const midi = voices.find((v) => v.id === id)!.note;
    return { name: id, note: `${NOTE_NAMES[midi % 12]}${Math.floor(midi / 12) - 1}`, accent: g.voices.length === 0, seeded: true, controls: [[`rebirth${kit}.${drumParamKey(g.id, knob.key)}`, [0, 1]]] };
  }));
};

const setPath = (base: Record<string, unknown>, path: string, value: unknown): Record<string, unknown> => {
  const [head, ...rest] = path.split('.');
  const child = base[head];
  if (Array.isArray(base)) return base.map((v, i) => (i !== Number(head) ? v : rest.length ? setPath(v as Record<string, unknown>, rest.join('.'), value) : value)) as unknown as Record<string, unknown>;
  return { ...base, [head]: rest.length ? setPath((child ?? {}) as Record<string, unknown>, rest.join('.'), value) : value };
};

/** Numbers and switches in the instrument's own config, for a synth whose editor is not a declared layout. */
const leaves = (value: unknown, path = ''): Array<[string, number | boolean]> => {
  if (typeof value === 'number' || typeof value === 'boolean') return [[path, value]];
  if (!value || typeof value !== 'object' || Array.isArray(value) || ArrayBuffer.isView(value)) return [];
  return Object.entries(value).flatMap(([k, v]) => leaves(v, path ? `${path}.${k}` : k));
};
const NOT_SOUND = new Set(['id', 'name', 'type', 'synthType', 'effects', 'metadata', 'sample', 'currentPreset', 'volume', 'pan', 'monophonic', 'isLive', 'lfo']);

/** The name of the chosen preset only: the editor writes the preset's own values beside it. */
const PRESET_LABELS = new Set(['chordism.preset', 'monk.preset']);

/** Editors with controls of their own only: the general oscillator, envelope and filter of the record are not drawn. */
const GENERAL_FIELDS = new Set(['oscillator', 'envelope', 'filter']);
const EDITORS_WITHOUT_GENERAL_FIELDS = new Set(['davidwhittaker', 'fred', 'hippelst', 'jamcracker', 'klystrack', 'musicline', 'narrator', 'octamed', 'opl3', 'robhubbard', 'sidmon', 'sidmon1', 'v2']);

/** Instrument records whose default lives beside the engine, as SynthTypeDispatcher's editors import it. */
const OWN_RECORDS = ['braids', 'lace', 'vibeHost', 'tulle', 'bass303', 'dfdAcid', 'miniTone303', 'atek303', 'fm1amb', 'fm1dub', 'kwasub', 'dubplate', 'loafbreaker', 'chordism', 'monk', 'vl1', 'calfMono'];
const ENGINE_MODULES = import.meta.glob<Record<string, unknown>>('/src/engine/*/*{Synth,Params}.ts');

const controlValues = (c: ControlDescriptor): unknown[] => {
  switch (c.type) {
    case 'toggle': return [true, false];
    case 'switch3way': return [0, 1, 2];
    case 'select': return c.options.map((o) => o.value).slice(0, 6);
    default: return [c.min ?? 0, c.max ?? 1];
  }
};

/** Every control of Sid303Panel, by the mode that shows it. The acid base makes Rise Time and Pulse Width sound. */
const SID303_MODES: Array<{ set: object; controls: Array<[string, unknown[]]> }> = [
  { set: {}, controls: [...['cutoff', 'resonance', 'envMod', 'decay', 'accent', 'slideTime', 'gateLength', 'accentVolume'].map((k): [string, unknown[]] => [k, [0, 1]]), ['waveform', ['square']], ['original', [true]]] },
  { set: { devilFish: { accentDecay: 0.5, accentSweep: 0.25, sweepSpeed: 'normal', softAttack: 0, filterFm: 0 } },
    controls: [...['accentDecay', 'accentSweep', 'softAttack', 'filterFm'].map((k): [string, unknown[]] => [`devilFish.${k}`, [0, 1]]), ['devilFish.sweepSpeed', ['fast', 'slow']]] },
  { set: { acid: { passBand: 'low', envelope: 'rise', rise: 0.3, pulseWidth: 1, tailResonance: 1, accentResonance: 0, sawPulse: true, accentOnly: false } },
    controls: [...['rise', 'pulseWidth', 'tailResonance', 'accentResonance'].map((k): [string, unknown[]] => [`acid.${k}`, [0, 1]]),
      ['acid.passBand', ['lowBand', 'band']], ['acid.envelope', ['fall', 'riseFall', 'wah']], ['acid.sawPulse', [false]], ['acid.accentOnly', [true]]] },
];
/** GT Ultra: a pointer or the vibrato delay sounds only with table programs behind it (vibrato delay 0 = off, 255 = after 5 s).
 *  Table, left bytes, right bytes: pulse wave; moving pulse width; moving low pass; vibrato. */
const GT_TABLES: Array<[left: number[], right: number[]]> = [
  [[0x41, 0xff], [0x00, 0x00]], [[0x82, 0x7f, 0xff], [0x00, 0x20, 0x02]], [[0x90, 0x00, 0x7f, 0xff], [0xf1, 0x10, 0x02, 0x00]], [[0x08], [0xff]],
];
const GT_WITH_TABLES = { firstwave: 0x41, wavePtr: 1, pulsePtr: 1, filterPtr: 1, speedPtr: 1, vibdelay: 1 };
const SID303_NOTES: Array<Sound & { set?: object }> = [
  { name: 'plain', note: 'C3' }, { name: 'accent', note: 'C3', accent: true },
  // A slid note starts no new filter sweep: at the default Cutoff it is silent, and Slide Time looks dead.
  { name: 'slide', note: 'C3', slideTo: 'C4', releaseAt: 1.04, set: { cutoff: 0.5 } },
];

describe.skipIf(!OUT)('dead control probe', () => {
  /* eslint-disable @typescript-eslint/no-explicit-any -- reaches private engine maps to plant an offline instance */
  let m: any;
  beforeAll(async () => {
    installRealWebAudio();
    resolveWorkletsFromPublic();
    servePublicToFetch();
    globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) => setTimeout(() => cb(performance.now()), 0)) as never;
    // As main.tsx does: the synth descriptors.
    await import('@engine/registry/builtin');
    await import('@engine/registry/sdk');
    const Tone = await import('tone');
    const { getToneEngine } = await import('@engine/ToneEngine');
    const { useInstrumentStore } = await import('@stores/useInstrumentStore');
    m = {
      Tone, engine: getToneEngine(), store: useInstrumentStore,
      ...(await import('@engine/InstrumentFactory')),
      ...(await import('@engine/registry/SynthRegistry')),
      ...(await import('@/utils/audio-context')),
      ...(await import('@stores/instrument/presetOps')),
      buildInstrumentConfig: (await import('@stores/useInstrumentStore')).buildInstrumentConfig,
      ...(await import('@/midi/performance/parameterRouter')),
      ...(await import('@/midi/performance/synthParameterMaps')),
      ...(await import('@/midi/performance/storedKnobRoutes')),
      ...(await import('@/types/instrument/defaults')),
      ...(await import('@/midi/drumpadXYMap')),
      ...(await import('@constants/synthLayouts')),
      ...(await import('@constants/synthCategories/synthInfo')),
      ...(await import('@constants/synthCategories/helpers')),
      ...(await import('@stores/instrument/synthTypeDefaults')),
      ...(await import('@/types/synth')),
      ...(await import('@/lib/gtultra/sid303')),
      ...(await import('@components/instruments/editors/UnifiedInstrumentEditor')),
    };
  }, 600000);

  async function render(config: InstrumentConfig, edit: (() => void) | null, releaseAt = RELEASE_AT, strike: Strike = { note: STRIKE_NOTE[config.synthType ?? ''] ?? 'C3' }): Promise<{ audio: Float32Array; recreated: boolean; error?: string }> {
    const { Tone, engine, store } = m;
    if (strike.seeded) {
      let s = 0x2545f491;
      Math.random = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
    }
    const raw = new OfflineAudioContext(2, Math.round(SECONDS * RATE), RATE);
    const resumeRender = letEnginesStart(raw);
    const ctx = new Tone.OfflineContext(raw);
    Tone.setContext(ctx);
    m.setDevilboxAudioContext(raw as never);
    engine._nativeContext = null;
    store.setState({ instruments: [structuredClone(config)], currentInstrumentId: ID });
    engine.instruments.clear();
    const sink = new Tone.Gain(1).toDestination();
    // The Furnace engines are shared: their sound goes to the synth bus (routeNativeEngineOutput), not to `inst.output`.
    engine.synthBus = sink;
    // GT Ultra plays on one shared engine at the master effects input. A real key starts it; here the render ends before it
    // is up, and a worklet module added to an ended context never settles. So it starts first, with its song read back.
    const gt = config.synthType === 'GTUltraSynth' ? await import('@/engine/gtultra/startGTUltraEngine') : undefined;
    if (gt) {
      engine.masterEffectsInput = sink;
      (await import('@/engine/gtultra/GTUltraSynth') as any).GTUltraSynth._channelAlloc = 0;
      const running = await gt.startGTUltraEngine();
      for (let tries = 0; !running?.songReady && tries < 200; tries++) await realDelay(25);
      if (!running?.songReady) throw new Error('the GT Ultra engine did not start');
      if (!config.gtUltra?.sid303) GT_TABLES.forEach((sides, table) => sides.forEach((bytes, side) => bytes.forEach((v, row) => running.setTableEntry(table, side, row, v))));
      await realDelay(50);
    }
    const inst: any = m.InstrumentFactory.createInstrument(structuredClone(config));
    if (!inst) throw new Error('factory returned null');
    // As the app: a native synth is wired by its output; its own connect() may take native nodes only.
    if (typeof inst.connect === 'function' && !m.isDevilboxSynth(inst)) inst.connect(sink);
    else Tone.connect(inst.output, sink);
    // The engine's guards read the realtime context, which never runs here.
    engine.getSafeTime = (t: number) => Math.max(t, raw.currentTime) + 0.001;
    engine.getImmediateTime = () => raw.currentTime + 0.001;
    const key = engine.getInstrumentKey(ID, -1);
    engine.instruments.set(key, inst);
    engine.instrumentSynthTypes.set(key, config.synthType);
    if (inst.ready?.then) await Promise.race([inst.ready, realDelay(8000)]);
    if (typeof inst.ensureInitialized === 'function') await Promise.race([inst.ensureInitialized(), realDelay(8000)]);
    await audioLoadsSettled(60, 8000);
    let error: string | undefined;
    let recreated = false;
    const { note, accent, slideTo } = strike;
    const now = (): InstrumentConfig => store.getState().instruments[0] ?? config;
    const run = (act: () => void) => { try { act(); } catch (e) { error = String(e).slice(0, 160); } };
    const steps = Math.floor(SECONDS / 0.02) - 1;
    const at = (t: number) => Math.round(t / 0.02);
    for (let k = 1; k <= steps; k++) {
      const t = +(k * 0.02).toFixed(4);
      raw.suspend(t).then(async () => {
        ctx._currentTime = t;
        ctx.emit('tick');
        let acted = true;
        if (k === 1) run(() => engine.triggerNoteAttack(ID, note, t, 0.8, now(), undefined, accent));
        else if (k === at(EDIT_AT) && edit) {
          run(edit);
          await realDelay(8);
          recreated = engine.instruments.get(key) !== inst;
          engine.instruments.set(key, inst);
        } else if (k === at(releaseAt)) run(() => engine.triggerNoteRelease(ID, note, t, now()));
        else if (k === at(NEXT_AT)) run(() => engine.triggerNoteAttack(ID, slideTo ?? note, t, 0.8, now(), undefined, accent, !!slideTo));
        else acted = false;
        if (acted) await realDelay(6);
        await resumeRender();
      }, () => undefined);
    }
    await realDelay(6);
    const buf = await raw.startRendering();
    const L = buf.getChannelData(0);
    const R = buf.getChannelData(1);
    const audio = Float32Array.from(L, (v, i) => v + 0.7 * R[i]);
    try { inst.dispose?.(); } catch { /* the audio is already taken */ }
    engine.instruments.clear();
    gt?.stopGTUltraEngine();
    return { audio, recreated, error };
  }

  function editSid303(key: string, value: unknown): void {
    const now = m.getSid303(ID);
    if (!now) throw new Error('no SID 303 set in the engine');
    if (m.SID303_KNOB_KEYS.includes(key)) m.setSid303Knob(ID, key, value);
    // The panel marks a chosen Sweep Speed; without the mark a set keeps the sound it was saved with.
    else m.installSid303(ID, setPath(key === 'devilFish.sweepSpeed' ? setPath(now.cfg, 'devilFish.sweepRise', true) : now.cfg, key, value), now.voice);
  }

  it('measures', async () => {
    const done = new Set(existsSync(OUT!) ? readFileSync(OUT!, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l).synth) : []);
    // The runner stops a hung engine by this process id.
    writeFileSync(OUT! + '.pid', String(process.pid));
    const begun = existsSync(OUT! + '.begun') ? readFileSync(OUT! + '.begun', 'utf8').split('\n') : [];
    const types = (ONLY ?? Object.keys(m.SYNTH_INFO)) as SynthType[];
    const log = console.log;
    let unknownType = false;
    console.log = console.info = console.debug = console.error = () => undefined;
    console.warn = (text: unknown) => { if (String(text).startsWith('Unknown synth type')) unknownType = true; };
    // Emscripten glue on the main thread takes its web path, as in the page. On its Node path Sonix.js wants `require` and
    // `__dirname`, fails without them, and the probe hears the fallback wave.
    (process as { type?: string }).type = 'renderer';
    // The test loader hands out this module half loaded when a GT Ultra synth asks for it first (import cycle).
    await import('@/engine/gtultra/startGTUltraEngine');
    for (const synth of types) {
      if (done.has(synth)) continue;
      const started = performance.now();
      const inTime = () => performance.now() - started < BUDGET_MS;
      const record = (o: object) => appendFileSync(OUT!, JSON.stringify({ synth, ...o, sec: Math.round((performance.now() - started) / 1000) }) + '\n');
      if (begun.includes(synth)) { record({ status: 'crashed', error: 'the test process ended while this synth was measured' }); continue; }
      appendFileSync(OUT! + '.begun', `${synth}\n`);
      try {
        const config = m.buildInstrumentConfig(ID, { ...m.getInitialConfig(synth), synthType: synth, type: 'synth', name: synth }) as InstrumentConfig;
        // As a pick in the app: the format's own record (fred, octamed, dx7), the first preset, and a catalog variant's engine type.
        // Without it the probe measured a synth the app never makes: silent, or with only the general fields to turn.
        m.applySynthTypeDefaults(config, synth, false);
        if (config.gtUltra && !config.gtUltra.sid303) Object.assign(config.gtUltra, GT_WITH_TABLES);
        // A format editor without a record starts from the format's default and stores the whole of it with the first edit.
        const mode0 = m.getEditorMode(config).replace(/-/g, '').toLowerCase().replace(/^vl1synth$/, 'vl1');
        // InStereo! 1 shares the InStereo! 2 panel and keeps its own record (SynthTypeDispatcher).
        const editor = synth.startsWith('InStereo1') ? 'instereo1' : mode0;
        const [record0, start] = Object.entries({ ...m.EMPTY_BLOCK_START, tfmx: m.DEFAULT_TFMX, inStereo1: m.DEFAULT_INSTEREO1, inStereo2: m.DEFAULT_INSTEREO2 }).find(([k]) => k.toLowerCase() === editor) ?? [];
        if (record0) (config as unknown as Record<string, unknown>)[record0] ??= structuredClone(start);
        // The own-window synths keep that default beside their engine: DEFAULT_TULLE in engine/tulle.
        const own = OWN_RECORDS.find((k) => k.toLowerCase() === editor);
        if (own) for (const [path, load] of Object.entries(ENGINE_MODULES)) {
          if (!editor.startsWith(path.split('/').at(-2)!.replace(/-/g, ''))) continue;
          const [, value] = Object.entries(await load()).find(([k]) => k.replace(/_/g, '').toLowerCase() === `default${editor}`) ?? [];
          if (value) (config as unknown as Record<string, unknown>)[own] ??= structuredClone(value);
        }
        if (m.BRIDGE_ONLY_SYNTH_TYPES.has(synth)) { record({ status: 'bridge', error: 'plays in the native bridge app only' }); continue; }
        // Without its loaded descriptor the factory plays a plain Tone.Synth instead, on which every own control looks dead.
        await m.SynthRegistry.ensure(config.synthType);
        await render(config, null); // loads what the synth fetches on its first key; that key can be silent
        const ref = await render(config, null);
        if (unknownType) { unknownType = false; record({ status: 'fallback', error: 'the factory does not know this type and plays a plain Synth' }); continue; }
        const again = await render(config, null);
        const loud = Math.max(...[[0.04, 0.28], [0.32, 0.56], [0.62, 1.08]].map(([a, b]) => 10 * Math.log10(ref.audio.slice(a * RATE, b * RATE).reduce((s, v) => s + v * v, 0) / ((b - a) * RATE) + 1e-12)));
        if (!(loud > -85)) { record({ status: 'silent', loud: +loud.toFixed(1), error: ref.error }); continue; }
        const held = (x: Float32Array) => compare(ref.audio, x, 0.34, 0.55);
        const next = (x: Float32Array) => compare(ref.audio, x, 0.6, 1.06);
        const rows: Row[] = [];
        let truncated = 0;
        let noop: unknown;
        let mode: string | undefined;
        const probe = async (part: string, key: string, value: unknown, edit: () => void) => {
          if (!inTime()) { truncated++; return; }
          const r = await render(config, edit);
          rows.push({ part, key, value, held: held(r.audio), next: next(r.audio), recreated: r.recreated, error: r.error });
        };
        const live = () => m.engine.instruments.get(m.engine.getInstrumentKey(ID, -1));
        // The page of the type the instrument really has: SID303 is a catalog name for GTUltraSynth.
        const params = m.getNKSParametersForSynth(config.synthType);
        if (PARTS.includes('lane')) for (const p of params) if (p.isAutomatable) for (const v of [0, 1]) await probe('lane', p.id, v, () => live().set?.(p.id.split('.').pop(), v));
        const xy = m.getDrumPadXYMapping(synth);
        if (PARTS.includes('xy')) for (const axis of [xy.x, xy.y]) if (axis.target === 'synth') for (const v of axis.raw ? [axis.min, axis.max] : [0, 1]) {
          await probe('xy', axis.param, v, () => live().set?.(axis.param, v));
        }
        if (PARTS.includes('panel')) {
          // Only these editors draw the declared layout; the others have hand-made controls, probed through the config they write.
          mode = m.getEditorMode(config);
          const layout = ['layout', 'vstbridge', 'wobblebass'].includes(mode!) ? m.getInstrumentLayout(config) : undefined;
          const sections = layout ? [...(layout.sections ?? []), ...(layout.tabs ?? []).flatMap((t: any) => t.sections)] : [];
          const controls = (sections.flatMap((s: any) => s.controls) as ControlDescriptor[]).filter((c) => !c.key.startsWith('~'));
          const inst = config as unknown as Record<string, any>;
          const pathOf = (key: string) => {
            const inParameters = mode === 'vstbridge' && !(layout.configKey && inst[layout.configKey]);
            return [inParameters ? 'parameters' : layout.configKey, key].filter(Boolean).join('.');
          };
          const targets: Array<[string, unknown[]]> = layout
            ? controls.map((c) => [pathOf(c.key), controlValues(c)])
            // The Furnace editor, and an editor with its own record, write that record only, not the general oscillator, envelope and filter.
            : Object.entries(inst).filter(([k]) => !NOT_SOUND.has(k) && (mode !== 'furnace' || k === 'furnace') && (mode !== 'gtultra' || k === 'gtUltra') && (!(record0 ?? own) || k === (record0 ?? own)) && !(GENERAL_FIELDS.has(k) && EDITORS_WITHOUT_GENERAL_FIELDS.has(editor))).flatMap(([k, v]) => leaves(v, k)).filter(([k]) => !PRESET_LABELS.has(k)).slice(0, 80)
              .map(([k, v]) => [k, typeof v === 'boolean' ? [!v] : [0, Math.max(1, v * 2)]]);
          // A format's tables (envelopes, arpeggios, waves): every step at the other end of the smallest range, 0 and 1.
          if (record0) for (const [k, v] of Object.entries(inst[record0])) if (Array.isArray(v) && v.length && v.every((x) => typeof x === 'number')) targets.push([`${record0}.${k}`, [v.map(() => 0), v.map(() => 1)]]);
          // A byte table (OctaMED) is probed whole too: a byte behind the table's end is never reached.
          if (!record0 && !layout) for (const [root, rec] of Object.entries(inst)) if (!NOT_SOUND.has(root) && rec && typeof rec === 'object') for (const [k, v] of Object.entries(rec)) if (v instanceof Uint8Array) targets.push([`${root}.${k}`, [v.map(() => 0), v.map(() => 1)]]);
          const met = controls.reduce<Record<string, unknown>>((c, d) => {
            if (d.type === 'toggle' && /enabled|on$/i.test(d.key)) return setPath(c, pathOf(d.key), true);
            if ((d.type === 'knob' || d.type === 'slider') && /amount|depth|envmod|octaves|mix|sustain/i.test(d.key)) return setPath(c, pathOf(d.key), (d.min ?? 0) + 0.7 * ((d.max ?? 1) - (d.min ?? 0)));
            return c;
          }, layout ? inst : targets.reduce<Record<string, unknown>>((c, [k]) => {
            // No declared range here, so only a control that is at zero goes up.
            const own = k.split('.').reduce<unknown>((o, part) => (o as Record<string, unknown> | undefined)?.[part], inst);
            if (own === false && /enabled$/i.test(k)) return setPath(c, k, true);
            return own === 0 && /amount|depth|envmod|octaves|mix|sustain|rate/i.test(k) ? setPath(c, k, 0.7) : c;
          }, inst)) as unknown as InstrumentConfig;
          const update = (path: string, v: unknown) => () => {
            // The SID 303 panel writes its set in the GT Ultra engine, not the instrument record (Sid303Panel).
            if (path.startsWith('gtUltra.sid303.')) { editSid303(path.slice('gtUltra.sid303.'.length), v); return; }
            const now = m.store.getState().instruments[0];
            const root = path.split('.')[0];
            m.store.getState().updateInstrument(ID, { [root]: (setPath(now, path, v) as any)[root] });
          };
          const measure = async (base: InstrumentConfig, todo: Array<[string, unknown[]]>, isMet: boolean, sound?: Sound) => {
            if (!todo.length) return [];
            const strike = sound?.note ? { note: sound.note, accent: sound.accent, seeded: sound.seeded, slideTo: sound.slideTo } : undefined;
            const plain = await render(base, null, sound?.releaseAt, strike);
            // The same write with the value it already has: what any edit does to the sound, apart from this control.
            const first = todo[0][0];
            const own = first.split('.').reduce<any>((o, k) => o?.[k], base);
            const same = await render(base, update(first, own), sound?.releaseAt, strike);
            const ref2 = same.recreated ? plain : same;
            noop ??= { recreated: same.recreated, held: compare(plain.audio, same.audio, 0.34, 0.55), next: compare(plain.audio, same.audio, 0.6, 1.06) };
            const dead: Array<[string, unknown[]]> = [];
            for (const [path, values] of todo) {
              let heard = false;
              for (const v of values) {
                if (!inTime()) { truncated++; heard = true; continue; }
                const live = await render(base, update(path, v), sound?.releaseAt, strike);
                const row: Row = { part: layout ? 'panel' : 'leaf', key: path, value: v, held: compare(ref2.audio, live.audio, 0.34, 0.55), next: compare(ref2.audio, live.audio, 0.6, 1.06), recreated: live.recreated, error: live.error };
                if (isMet) row.met = true;
                if (sound) row.sound = sound.name;
                if (live.recreated || row.next.band < 1) {
                  const built = await render(setPath(base as any, path, v) as unknown as InstrumentConfig, null, sound?.releaseAt, strike);
                  row.made = compare(plain.audio, built.audio, 0.02, 1.06);
                  // The bands are read at the start of a window. A sound made for a key-up or a second note differs only later.
                  if (sound) row.made.band = Math.max(row.made.band, compare(plain.audio, built.audio, 0.34, 0.55).band, compare(plain.audio, built.audio, 0.6, 1.06).band);
                }
                if ((!live.recreated && Math.max(row.held.band, row.next.band) >= 1) || (row.made?.band ?? 0) >= 1) heard = true;
                rows.push(row);
              }
              if (!heard) dead.push([path, values]);
            }
            return dead;
          };
          // A chip with its own sounds is measured through those: the general record also holds FM fields its editor does not show.
          const kit = synth === 'ReRebirth808' ? '808' : synth === 'ReRebirth909' ? '909' : undefined;
          const sid303 = !!config.gtUltra?.sid303;
          const dead = kit || sid303 || FURNACE_EDITOR_SOUNDS[synth] ? [] : await measure(config, targets, false);
          let left = await measure(met, dead, true);
          const partOn = PART_ON_SOUNDS[synth];
          for (const sound of partOn?.sounds ?? []) {
            const base = Object.entries(sound.set).reduce<Record<string, unknown>>((c, [k, v]) => setPath(c, `${partOn.root}.${k}`, v), inst) as unknown as InstrumentConfig;
            const own = left.filter(([path]) => sound.keys.test(path.slice(partOn.root.length + 1)));
            const still = await measure(base, own.map(([path, v]) => [path, sound.values ?? v]), false, sound);
            left = left.filter((t) => !own.includes(t) || still.includes(t));
          }
          for (const sound of kit ? drumSounds(kit) : []) await measure(config, sound.controls, false, sound);
          // Each SID 303 mode on its own base; a control no plain note shows is tried on an accented and on a slid note.
          if (sid303) for (const { set, controls } of SID303_MODES) {
            let todo = controls.map(([k, v]): [string, unknown[]] => [`gtUltra.sid303.${k}`, v]);
            for (const how of SID303_NOTES) {
              const base = { ...config, gtUltra: { ...config.gtUltra, sid303: { ...m.DEFAULT_SID303, ...config.gtUltra!.sid303, ...set, ...how.set } } } as InstrumentConfig;
              todo = await measure(base, todo, false, how);
            }
          }
          for (const sound of FURNACE_EDITOR_SOUNDS[synth] ?? []) {
            // No macros from the first factory preset: they override the fields a sound sets.
            const base = { ...config, furnace: { ...config.furnace, macros: [], ...sound.furnace } } as InstrumentConfig;
            await measure(base, sound.controls.map(([k, v]) => [`furnace.${k}`, v]), false, sound);
          }
        }
        if (PARTS.includes('midi')) for (const p of params) for (const v of [0, 1]) await probe('midi', p.id, v, () => m.routeParameterToEngine(p.id, v, ID));
        record({ status: 'ok', mode, loud: +loud.toFixed(1), truncated, noop, floor: { held: held(again.audio), next: next(again.audio) }, error: ref.error, rows });
      } catch (e) {
        record({ status: 'failed', error: String((e as Error)?.stack ?? e).slice(0, 300) });
      }
    }
    log('probe done');
  }, 24 * 3600 * 1000);
});
