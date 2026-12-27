/**
 * A new Sonic Arranger instrument in an empty song: the key goes through the real synth, instrument store, exporter
 * and replayer (configKeyboardCopy.ts); only the audio graph is left out.
 */
import { afterEach, expect, it, vi } from 'vitest';
import { SonicArrangerSynth } from '../SonicArrangerSynth';
import { SonicArrangerEngine } from '../SonicArrangerEngine';
import { buildInstrumentConfig, useInstrumentStore } from '@stores/useInstrumentStore';
import { applySynthTypeDefaults } from '@stores/instrument/synthTypeDefaults';
import { startWorklet } from '@/engine/__tests__/workletHarness';
import { renderTicks, rmsPerTick, totalRms } from '@/engine/__tests__/keyboardPreviewHarness';

vi.mock('@/engine/wasm/engineKeyHold', () => ({ holdEngineOutput: () => undefined, releaseEngineOutput: () => undefined }));
vi.mock('@/utils/audio-context', async (original) => ({
  ...(await original<typeof import('@/utils/audio-context')>()),
  getDevilboxAudioContext: () => ({ createGain: () => ({ gain: { value: 1 } }) }),
}));

afterEach(() => vi.restoreAllMocks());

const emscriptenTransform = (c: string) => c
  .replace(/import\.meta\.url/g, "'.'").replace(/export\s+default\s+\w+;?/g, '')
  .replace(/self\.location\.href/g, "'.'")
  .replace(/_scriptName=globalThis\.document\?\.currentScript\?\.src/, '_scriptName="."')
  .replace(/var\s+wasmBinary;/, 'var wasmBinary = Module["wasmBinary"];')
  .replace('HEAPU8=new Uint8Array(b);', 'HEAPU8=Module["HEAPU8"]=new Uint8Array(b);')
  .replace('HEAPF32=new Float32Array(b);', 'HEAPF32=Module["HEAPF32"]=new Float32Array(b);');

/** The worklet after the first key of a new instrument. */
async function newInstrumentKey() {
  const w = await startWorklet('sonic-arranger', 'SonicArranger', emscriptenTransform);
  const messages: Record<string, unknown>[] = [];
  vi.spyOn(SonicArrangerEngine, 'getInstance').mockReturnValue({
    output: {},
    ready: () => Promise.resolve(),
    previewLoad: (buffer: ArrayBuffer) => messages.push({ type: 'previewLoad', buffer }),
    noteOn: (instrument: number, note: number) => messages.push({ type: 'noteOn', instrument, note }),
    setInstrumentParam: (instrument: number, param: string, value: number) => messages.push({ type: 'setInstrumentParam', instrument, param, value }),
  } as unknown as SonicArrangerEngine);

  const config = buildInstrumentConfig(1, { synthType: 'SonicArrangerSynth', type: 'synth', name: 'New' });
  applySynthTypeDefaults(config, 'SonicArrangerSynth', false);
  useInstrumentStore.setState({ instruments: [config], currentInstrumentId: 1 });
  const synth = new SonicArrangerSynth();
  synth.instrumentId = 1;
  synth.triggerAttack('C3');
  await vi.waitFor(() => expect(messages.some((m) => m.type === 'noteOn')).toBe(true), 20000);

  for (const m of messages) await w.send(m);
  return { ...w, note: messages.find((m) => m.type === 'noteOn')!.note };
}

it('a new Sonic Arranger instrument sounds on its first key', async () => {
  const w = await newInstrumentKey();
  const ticks = rmsPerTick(renderTicks(w.proc, 25, 0), 25);
  expect(totalRms(ticks), `level per tick ${ticks.map((v) => v.toFixed(3)).join(' ')}`).toBeGreaterThan(0.01);
}, 60000);

// SONIC-ARRANGER-VIBRATO-ZERO: the level divides the vibrato, and the knob (and a new instrument) can hold 0
it('Vibrato Level 0 plays the note without vibrato instead of stopping the player', async () => {
  const w = await newInstrumentKey();
  const render = async (vibratoLevel: number) => {
    for (const [param, value] of Object.entries({ vibratoDelay: 0, vibratoSpeed: 18, vibratoLevel })) {
      await w.send({ type: 'setInstrumentParam', instrument: 0, param, value, preview: true });
    }
    await w.send({ type: 'noteOn', instrument: 1, note: w.note });
    return renderTicks(w.proc, 25, 0);
  };
  const flat = await render(32767);   // deeper than any table value: every step divides to 0
  expect(totalRms(rmsPerTick(flat, 25))).toBeGreaterThan(0.01);
  expect(await render(160)).not.toEqual(flat);
  expect(await render(0)).toEqual(flat);
}, 60000);
