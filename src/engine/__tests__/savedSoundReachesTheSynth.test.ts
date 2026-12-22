// @vitest-environment node
/**
 * "Most melodies sound off key": every JX10 instrument played the factory default "5th Sweep Pad" (second
 * oscillator 7 semitones down) whatever sound the song had saved. On worklet 'ready' the synth called
 * applyConfig(this.config), which only sends values that differ from this.config: it sent nothing.
 * Six synths had it, and setPreset had it in two more.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

vi.mock('@/utils/audio-context', () => {
  const node = () => ({ connect() {}, disconnect() {}, gain: { value: 0 } });
  const ctx = { sampleRate: 48000, destination: {}, createGain: node, audioWorklet: { addModule: async () => {} } };
  return { getDevilboxAudioContext: () => ctx, noteToMidi: () => 60 };
});
vi.mock('@engine/audio/workletKeepalive', () => ({ connectKeepalive: () => {} }));

import { MdaJX10Synth, JX10_PRESETS } from '@/engine/mda-jx10/MdaJX10Synth';
import { MdaEPianoSynth, EPIANO_PRESETS } from '@/engine/mda-epiano/MdaEPianoSynth';
import { MdaDX10Synth, DX10_PRESETS } from '@/engine/mda-dx10/MdaDX10Synth';
import { RaffoSynthEngine, RAFFO_PRESETS } from '@/engine/raffo/RaffoSynth';
import { SfizzSynthEngine, SFIZZ_PRESETS } from '@/engine/sfizz/SfizzSynth';
import { AeolusSynthEngine, AEOLUS_PRESETS } from '@/engine/aeolus/AeolusSynth';
import { SynthV1Engine, SYNTHV1_PRESETS } from '@/engine/synthv1/SynthV1Synth';
import { AMSynthSynth, AMSYNTH_PRESETS } from '@/engine/amsynth/AMSynthSynth';
import { VL1SynthEngine, VL1_PRESETS } from '@/engine/vl1/VL1Synth';

type Message = { type: string; [k: string]: unknown };
type Synth = { ensureInitialized(): Promise<void>; setPreset(name: string): void };
const CASES: Array<[string, new (c?: never) => Synth, Record<string, object>]> = [
  ['JX10', MdaJX10Synth, JX10_PRESETS],
  ['ePiano', MdaEPianoSynth, EPIANO_PRESETS],
  ['DX10', MdaDX10Synth, DX10_PRESETS],
  ['Raffo', RaffoSynthEngine, RAFFO_PRESETS],
  ['Sfizz', SfizzSynthEngine, SFIZZ_PRESETS],
  ['Aeolus', AeolusSynthEngine, AEOLUS_PRESETS],
  ['SynthV1', SynthV1Engine, SYNTHV1_PRESETS],
  ['AMSynth', AMSynthSynth, AMSYNTH_PRESETS],
  ['VL1', VL1SynthEngine, VL1_PRESETS],
];

let sent: Message[] = [];
beforeEach(() => {
  sent = [];
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.stubGlobal('fetch', async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8), text: async () => '' }));
  vi.stubGlobal('AudioWorkletNode', class {
    port = {
      onmessage: null as ((e: { data: unknown }) => void) | null,
      postMessage: (m: Message) => {
        if (m.type === 'init') this.ready();
        else sent.push(m);
      },
    };
    // The VL1 worklet has no init message: it reports ready on its own
    constructor(_ctx: unknown, processor: string) { if (/vl1/i.test(processor)) this.ready(); }
    ready() { queueMicrotask(() => { sent = []; this.port.onmessage?.({ data: { type: 'ready' } }); }); }
    connect() {}
    disconnect() {}
  });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const sound = () => sent.filter((m) => m.type !== 'watchVoices');

async function start(Synth: new (c?: never) => Synth, config?: object): Promise<Synth> {
  const synth = new Synth(config as never);
  await synth.ensureInitialized();
  await new Promise((r) => setTimeout(r, 0));
  return synth;
}

describe('the sound saved in a song reaches the synth', () => {
  it.each(CASES)('%s starts with its saved sound, not the default', async (_name, Synth, presets) => {
    for (const config of Object.values(presets).slice(1, 4)) {
      await start(Synth);
      const byDefault = sound();
      await start(Synth, config);
      expect(sound().length).toBeGreaterThan(3);
      expect(sound()).not.toEqual(byDefault);
    }
  });

  it.each(CASES)('%s sends the same sound for a chosen preset as for a saved one', async (_name, Synth, presets) => {
    const [name, config] = Object.entries(presets)[2];
    await start(Synth, config);
    const saved = sound();
    const synth = await start(Synth);
    sent = [];
    synth.setPreset(name);
    for (const message of saved) expect(sound()).toContainEqual(message);
  });

  it('JX10 Analog Bass 2 tells the engine its own second oscillator tuning', async () => {
    await start(MdaJX10Synth as never, JX10_PRESETS['Analog Bass 2']);
    expect(sound()).toContainEqual({ type: 'setParam', index: 1, value: 0.25 });
  });

  it('no synth pushes its own config through a function that skips unchanged values', () => {
    const root = resolve(__dirname, '..');
    const files = (readdirSync(root, { recursive: true }) as string[]).filter((f) => f.endsWith('.ts') && !f.includes('__tests__'));
    const faulty = files.filter((f) => {
      const src = readFileSync(resolve(root, f), 'utf8').replace(/\/\/.*$/gm, '');
      const skipsUnchanged = /[!=]== *this\.config\[|const prev = this\.config\b/.test(src);
      return skipsUnchanged && /this\.(applyConfig|sendConfig|updateConfig)\(this\.config\)/.test(src);
    });
    expect(files.length).toBeGreaterThan(300);
    expect(faulty).toEqual([]);
  });
});
