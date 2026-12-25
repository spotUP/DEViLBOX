// Every enabled knob of the SID 303 voice panel changes the rendered audio on every chip engine (owner 2026-12-16:
// "most dont change audio"). The real panel path (applySid303VoicePanelChange) drives the real WASM through a
// stand-in engine that makes the same C calls as GTUltra.worklet.js; each knob's render is compared with the
// untouched song. Table of the measured numbers: thoughts/shared/research/2026-12-16-sid303-knob-audit.md.
import { describe, expect, it, vi } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

vi.mock('@engine/ToneEngine', () => import('@/test/mocks/silentToneEngine'));
import type { TB303Config } from '@typedefs/instrument';
import type { Sid303LiveEnvelopeMessage } from '@engine/gtultra/GTUltraEngine';
import { useGTUltraStore, chipEngineFromId } from '@/stores/useGTUltraStore';
import { getSid303, installSid303 } from '../sid303';
import {
  applySid303VoicePanelChange, getSid303VoiceKnobs, resetSid303VoiceKnobs, sid303ChipSet, sid303EnabledParams, sid303VoicePanelConfig,
} from '../sid303KnobAdapter';

const DIR = join(__dirname, '../../../../public/gtultra');
const SONG = join(__dirname, '../../../../public/data/songs/goat-tracker-ultra/test/sid303-acid-test.sng');
const RATE = 48000, TICK = RATE / 50, FRAMES = 400;
interface M { cwrap: (n: string, r: string | null, a: string[]) => (...a: (number | string)[]) => number; _malloc: (n: number) => number; HEAPU8: Uint8Array; HEAPF32: Float32Array }
type Change = (cur: TB303Config) => Partial<TB303Config>;

const fish = (c: Partial<NonNullable<TB303Config['devilFish']>>): Change => (cur) => ({ devilFish: { ...cur.devilFish!, ...c } });
let small = false; // audit only: a tenth of the knob travel instead of the far end
const far = (now: number) => (small ? now + (now < 0.5 ? 0.1 : -0.1) : now < 0.5 ? 0.95 : 0.05);
/** One turn per panel control, written the way JC303StyledKnobPanel writes it. `prep` runs in the baseline too. */
const KNOBS: Record<string, { change: Change; prep?: Change }> = {
  cutoff: { change: (c) => ({ filter: { ...c.filter, cutoff: small ? 0.6 : 0.8 } }) },
  resonance: { change: (c) => ({ filter: { ...c.filter, resonance: small ? 0.4 : 0.3 } }) },
  tuning: { change: () => ({ tuning: small ? 0.6 : 0.9 }) },
  envMod: { change: (c) => ({ filterEnvelope: { ...c.filterEnvelope, envMod: far(c.filterEnvelope.envMod) } }) },
  decay: { change: (c) => ({ filterEnvelope: { ...c.filterEnvelope, decay: far(c.filterEnvelope.decay) } }) },
  accent: { change: (c) => ({ accent: { ...c.accent, amount: far(c.accent.amount) } }) },
  waveform: { change: (c) => ({ oscillator: { ...c.oscillator, waveformBlend: (c.oscillator.waveformBlend ?? 0) < 0.5 ? 1 : 0 } }) },
  pulseWidth: { prep: (c) => ({ oscillator: { ...c.oscillator, waveformBlend: 1 } }), change: (c) => ({ oscillator: { ...c.oscillator, pulseWidth: far(c.oscillator.pulseWidth ?? 0) } }) },
  slideTime: { change: (c) => ({ slide: { ...c.slide!, time: far(c.slide?.time ?? 0) } }) },
  filterFmDepth: { change: (c) => fish({ filterFmDepth: far(c.devilFish!.filterFmDepth) })(c) },
  softAttack: { change: (c) => fish({ softAttack: far(c.devilFish!.softAttack) })(c) },
  normalDecay: { change: (c) => fish({ normalDecay: far(c.devilFish!.normalDecay) })(c) },
  accentDecay: { change: (c) => fish({ accentDecay: far(c.devilFish!.accentDecay) })(c) },
  lpBpMix: { change: (c) => fish({ lpBpMix: (c.devilFish!.lpBpMix ?? 0) < 0.5 ? 1 : 0 })(c) },
  accentSweepEnabled: { change: (c) => fish({ accentSweepEnabled: !c.devilFish!.accentSweepEnabled })(c) },
  sweepSpeed: { prep: fish({ accentSweepEnabled: true }), change: (c) => fish({ sweepSpeed: c.devilFish!.sweepSpeed === 'fast' ? 'slow' : 'fast' })(c) },
  filterTracking: { change: (c) => fish({ filterTracking: far(c.devilFish!.filterTracking) })(c) },
  filterInputDrive: { change: (c) => fish({ filterInputDrive: far(c.devilFish!.filterInputDrive ?? 0) })(c) },
  // Min against max with Devil Fish on in both renders, so only the accent rise time differs
  accentSoftAttack: { prep: fish({ accentSoftAttack: 0 }), change: fish({ accentSoftAttack: 1 }) },
};

const js = readFileSync(join(DIR, 'GTUltra.js'), 'utf8');
const wasmBinary = readFileSync(join(DIR, 'GTUltra.wasm'));
const song = new Uint8Array(readFileSync(SONG));

/** Render the test song on chip engine `id`, turning `knob` (if any) one tick into playback. Mono samples. */
async function render(id: number, knob?: string): Promise<Float32Array> {
  const f = new Function('require', '__dirname', '__filename', `${js}\nreturn createGTUltra;`)(createRequire(import.meta.url), DIR, join(DIR, 'GTUltra.js')) as (o: object) => Promise<M>;
  const m = await f({ wasmBinary, locateFile: () => '/x', print: () => {}, printErr: () => {} });
  const n = (name: string, args: number) => m.cwrap(name, 'number', Array<string>(args).fill('number'));
  n('gt_init', 2)(RATE, 1);
  const buf = m._malloc(65536);
  m.HEAPU8.set(song, buf);
  expect(n('gt_load_sng', 2)(buf, song.length)).toBe(1);
  n('gt_set_engine', 1)(id);

  const bytes = (ptr: number, len: number) => m.HEAPU8.slice(ptr, ptr + len);
  const table = (t: number) => ({ left: bytes(n('gt_get_ltable_ptr', 1)(t), 255), right: bytes(n('gt_get_rtable_ptr', 1)(t), 255) });
  const setTable = n('gt_set_table_entry', 4);
  // The C calls GTUltra.worklet.js makes for each GTUltraEngine message the SID 303 code sends
  const calls: Record<string, (...a: never[]) => void> = {
    setInstrumentName: (i: number, name: string) => m.cwrap('gt_set_instrument_name', null, ['number', 'string'])(i, name),
    setInstrumentAD: (i: number, v: number) => n('gt_set_instrument_ad', 3)(i, v >> 4, v & 15),
    setInstrumentSR: (i: number, v: number) => n('gt_set_instrument_sr', 3)(i, v >> 4, v & 15),
    setInstrumentFirstwave: n('gt_set_instrument_firstwave', 2), setInstrumentTablePtr: n('gt_set_instrument_table_ptr', 3),
    setInstrumentVibdelay: n('gt_set_instrument_vibdelay', 2), setInstrumentGatetimer: n('gt_set_instrument_gatetimer', 2),
    setTableEntry: (t: number, side: number, row: number, v: number) => {
      const l = m.HEAPU8[n('gt_get_ltable_ptr', 1)(t) + row], r = m.HEAPU8[n('gt_get_rtable_ptr', 1)(t) + row];
      setTable(t, row, side === 0 ? v : l, side === 0 ? r : v);
    },
    setPatternCell: (pat: number, row: number, col: number, v: number) => {
      const cell = bytes(n('gt_get_pattern_ptr', 1)(pat) + row * 4, 4);
      cell[col] = v;
      n('gt_set_pattern_cell', 6)(pat, row, cell[0], cell[1], cell[2], cell[3]);
    },
    liveFilter: (first: number, cut: number, res: number, rec: boolean) => n('gt_live_filter', 4)(first, cut, res, rec ? 1 : 0),
    setLiveFilterOffset: (sid: number, cut: number, res: number, rec: boolean, voice = -1) => n('gt_set_live_filter_offset', 5)(sid, cut, res, rec ? 1 : 0, voice),
    setLiveTune: n('gt_set_live_tune', 2), setLiveSelfOsc: n('gt_set_live_self_osc', 3),
    devilsidPatchSet: n('gt_devilsid_patch_set', 2), devilsidSetInstrFlags: n('gt_devilsid_set_instr_flags', 2),
    setLiveEnvelope: (instr: number, e: Sid303LiveEnvelopeMessage) =>
      n('gt_set_live_envelope', 10)(instr, e.on ? 1 : 0, e.accent ? 1 : 0, e.depth, e.accentDepth, e.decayFrames, e.accentDecayFrames, e.fm, e.sweepDepth, e.sweepFrames),
  };
  const engine = new Proxy(calls, { get: (t, k: string) => t[k] ?? (() => { throw new Error(`stand-in engine: no ${k}`); }) });

  useGTUltraStore.setState({
    engine: engine as never, sidModel: 1, sidCount: 1, chipEngine: chipEngineFromId(id), recordMode: false, playing: false,
    tableData: { wave: table(0), pulse: table(1), filter: table(2), speed: table(3) },
    orderData: [0, 1, 2].map((ch) => bytes(n('gt_get_order_ptr', 2)(0, ch), 256)),
    patternData: new Map(Array.from({ length: 208 }, (_, p) => { const length = n('gt_get_pattern_length', 1)(p); return [p, { length, data: bytes(n('gt_get_pattern_ptr', 1)(p), length * 4) }] as const; })),
  });
  for (let i = 0; i < 64; i++) useGTUltraStore.getState().updateInstrumentData(i, bytes(n('gt_get_instrument_ptr', 1)(i), 32));
  resetSid303VoiceKnobs();
  // as setSid303ChipEngine: DevilSID compiles a set differently
  if (id === 2) for (let slot = 1; slot + 3 <= 63; slot++) { const set = getSid303(slot); if (set) installSid303(slot, set.cfg, set.voice); }

  const turn = (change?: Change) => {
    if (!change) return;
    for (let v = 0; v < (id === 0 ? 1 : 3); v++) applySid303VoicePanelChange(0, change(sid303VoicePanelConfig(getSid303VoiceKnobs(0, v), sid303ChipSet(0, v))), v);
  };
  const k = knob ? KNOBS[knob] : undefined;
  const L = m._malloc(TICK * 4), R = m._malloc(TICK * 4), out = new Float32Array(FRAMES * TICK);
  const renderAudio = n('gt_render_audio', 3);
  n('gt_play', 3)(0, 0, 0);
  for (let fr = 0; fr < FRAMES; fr++) {
    if (fr === 1) turn(k?.change);
    renderAudio(L, R, TICK);
    out.set(new Float32Array(m.HEAPU8.buffer, L, TICK), fr * TICK);
  }
  void R;
  return out;
}

/** Same as `render` but with the knob's `prep` (a switch the knob depends on) applied by a first module run. */
async function renderPair(id: number, knob: string): Promise<[Float32Array, Float32Array]> {
  const prep = KNOBS[knob].prep;
  if (!prep) return [await render(id), await render(id, knob)];
  const a = `${knob}#base`, b = `${knob}#turned`;
  KNOBS[a] = { change: prep };
  KNOBS[b] = { change: (c) => { const p = prep(c); const merged = { ...c, ...p } as TB303Config; return { ...p, ...KNOBS[knob].change(merged) }; } };
  return [await render(id, a), await render(id, b)];
}

const db = (x: number) => (x > 0 ? 20 * Math.log10(x) : -180);
const rms = (a: Float32Array) => Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length);
/** Phase-blind change in dB: mean over the 20 ms ticks of the larger of the level move and the brightness move. */
function toneMove(base: Float32Array, turned: Float32Array): number {
  const shape = (a: Float32Array, t: number) => {
    let e = 0, d = 0;
    for (let i = t * TICK + 1; i < (t + 1) * TICK; i++) { e += a[i] * a[i]; d += (a[i] - a[i - 1]) ** 2; }
    return [db(Math.sqrt(e / TICK)), db(Math.sqrt(d / (e || 1)))];
  };
  let sum = 0, n = 0;
  for (let t = 2; t < FRAMES; t++) {
    const [l0, b0] = shape(base, t), [l1, b1] = shape(turned, t);
    if (Math.max(l0, l1) < -50) continue;
    sum += Math.max(Math.abs(Math.max(l1, -60) - Math.max(l0, -60)), Math.abs(b1 - b0)); n++;
  }
  return n ? Math.round((sum / n) * 10) / 10 : 0;
}
const ENGINES = ['SID', 'SID3', 'DevilSID'];

describe('SID 303 voice panel: every enabled knob is audible on every chip engine', () => {
  it('renders the same audio twice when nothing is turned', async () => {
    for (const id of [0, 1, 2]) { const a = await render(id), b = await render(id); expect(db(rms(a))).toBeGreaterThan(-40); expect(a.every((v, i) => v === b[i])).toBe(true); }
  });

  const rows: Record<string, Record<string, number | 'hidden'>> = {};
  for (const [id, name] of ENGINES.entries()) {
    it(`${name}: each enabled knob moves the render by more than -40 dB of the song level`, async () => {
      const dead: string[] = [];
      for (const knob of Object.keys(KNOBS).filter((x) => !x.includes('#'))) {
        const [base, turned] = await renderPair(id, knob);
        const enabled = sid303EnabledParams(chipEngineFromId(id), sid303ChipSet(0, 0)).has(knob); // the store holds this engine's song now
        const rel = Math.round(db(rms(turned.map((v, i) => v - base[i]))) - db(rms(base)));
        (rows[knob] ??= {})[name] = enabled ? rel : 'hidden';
        if (process.env.SID303_AUDIT) {
          rows[knob][`${name} raw`] = rel;
          rows[knob][`${name} tone`] = toneMove(base, turned);
          small = true;
          const [b2, t2] = await renderPair(id, knob);
          small = false;
          rows[knob][`${name} small tone`] = toneMove(b2, t2);
          rows[knob][`${name} small raw`] = Math.round(db(rms(t2.map((v, i) => v - b2[i]))) - db(rms(b2)));
        }
        if (enabled && rel < -40) dead.push(`${knob} ${rel} dB`);
      }
      if (process.env.SID303_AUDIT) writeFileSync(process.env.SID303_AUDIT, JSON.stringify(rows, null, 1));
      expect(dead).toEqual([]);
    }, 600000);
  }
});
