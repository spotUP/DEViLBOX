// @vitest-environment node
/**
 * With a song loaded, an edited Delta Music 1 or 2 or InStereo! 1 or 2 instrument sounded as the file had it: the key played the
 * song's copy of the module and the editor's values never went to that copy. An instrument nobody edited must sound
 * exactly as the file has it. The path is the app's: import, instrument factory, synth, engine class, real worklet and WASM.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadSharedWorkletScripts, songBuffer, startWorklet, stereoOutputs } from './workletHarness';

vi.mock('@/utils/audio-context', async (orig) => {
  const node = () => ({ gain: { value: 1 }, connect: () => {}, disconnect: () => {} });
  const context = { createGain: node, destination: {}, sampleRate: 48000 };
  return { ...(await orig<typeof import('@/utils/audio-context')>()), getDevilboxAudioContext: () => context };
});

import { DeltaMusic1Engine } from '@/engine/deltamusic1/DeltaMusic1Engine';
import { DeltaMusic2Engine } from '@/engine/deltamusic2/DeltaMusic2Engine';
import { InStereo1Engine } from '@/engine/instereo1/InStereo1Engine';
import { InStereo2Engine } from '@/engine/instereo2/InStereo2Engine';
import { InstrumentFactory } from '@/engine/InstrumentFactory';
import { parseModuleToSong } from '@/lib/import/parseModuleToSong';
import { useFormatStore } from '@/stores/useFormatStore';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import type { InstrumentConfig } from '@/types/instrument';

type Values = Record<string, number | number[] | Record<string, number>[]>;
interface Row {
  name: string; dir: string; stem: string; engine: object; synthType: string; song: string;
  record: 'deltaMusic1' | 'deltaMusic2' | 'inStereo1' | 'inStereo2';
  file: 'deltaMusic1FileData' | 'deltaMusic2FileData' | 'inStereo1FileData' | 'inStereo2FileData';
  /** How many instruments to try: some controls work on a table that only some of them fill. */
  tries?: number;
  /** A sound that passes through every stage of the player, and one changed value per control. */
  base: Values; edits: Values;
}
const pad = (head: number[], length: number) => [...head, ...new Array<number>(length - head.length).fill(0)];
const ROWS: Row[] = [
  {
    name: 'Delta Music 1', dir: 'deltamusic1', stem: 'DeltaMusic1', engine: DeltaMusic1Engine, synthType: 'DeltaMusic1Synth',
    song: 'delta-music/crusaders1.dm', record: 'deltaMusic1', file: 'deltaMusic1FileData',
    base: {
      volume: 32, attackStep: 16, attackDelay: 0, decayStep: 4, decayDelay: 2, sustain: 0, releaseStep: 2, releaseDelay: 2,
      vibratoWait: 4, vibratoStep: 3, vibratoLength: 4, bendRate: 0, portamento: 0, tableDelay: 1,
      // Two waves in turn: 0xFF jumps back to the start.
      arpeggio: pad([0, 4, 7], 8), table: pad([0, 1, 0xFF, 0], 48),
    },
    edits: {
      volume: 16, attackStep: 8, attackDelay: 6, decayStep: 8, decayDelay: 6, sustain: 10, releaseStep: 8, releaseDelay: 6,
      vibratoWait: 20, vibratoStep: 8, vibratoLength: 9, bendRate: 3, portamento: 4, tableDelay: 9,
      arpeggio: pad([0, 5, 7], 8), table: pad([1, 1, 0xFF, 0], 48),
    },
  },
  {
    name: 'InStereo! 1', dir: 'instereo1', stem: 'InStereo1', engine: InStereo1Engine, synthType: 'InStereo1Synth',
    song: 'instereo!/fantasi8.is', record: 'inStereo1', file: 'inStereo1FileData',
    base: { volume: 40, waveformLength: 64, adsrLength: 64, egMode: 2, egStartLen: 10, vibratoDelay: 5, vibratoSpeed: 10, vibratoLevel: 40, portamentoSpeed: 0 },
    edits: { volume: 20, waveformLength: 32, adsrLength: 0, egMode: 0, egStartLen: 40, vibratoDelay: 30, vibratoSpeed: 20, vibratoLevel: 10, portamentoSpeed: 4 },
  },
  {
    name: 'Delta Music 2', dir: 'deltamusic2', stem: 'DeltaMusic2', engine: DeltaMusic2Engine, synthType: 'DeltaMusic2Synth',
    song: 'delta-music-2/anthrox_intro.dm2', record: 'deltaMusic2', file: 'deltaMusic2FileData',
    base: {
      volTable: [[40, 240, 4], [10, 160, 4], [10, 120, 4], [10, 80, 4], [10, 40, 4]].map(([speed, level, sustain]) => ({ speed, level, sustain })),
      vibTable: [[2, 4, 8], [2, 4, 8], [2, 4, 8], [2, 4, 8], [2, 4, 8]].map(([speed, delay, sustain]) => ({ speed, delay, sustain })),
      pitchBend: 0,
    },
    edits: {
      volTable: [[10, 100, 4], [10, 60, 4], [10, 40, 4], [10, 20, 4], [10, 10, 4]].map(([speed, level, sustain]) => ({ speed, level, sustain })),
      vibTable: [[8, 8, 2], [8, 8, 2], [8, 8, 2], [8, 8, 2], [8, 8, 2]].map(([speed, delay, sustain]) => ({ speed, delay, sustain })),
      pitchBend: 3,
    },
  },
  {
    name: 'InStereo! 2', dir: 'instereo2', stem: 'InStereo2', engine: InStereo2Engine, synthType: 'InStereo2Synth',
    song: 'instereo!-2.0/spaceflight.is20', record: 'inStereo2', file: 'inStereo2FileData', tries: 12,
    // Sustain point and sustain speed act after a key-off in the song; a let-go key stops at once, so no key plays them.
    base: {
      volume: 40, waveformLength: 64, vibratoDelay: 5, vibratoSpeed: 10, vibratoLevel: 40, portamentoSpeed: 0,
      adsrLength: 20, adsrRepeat: 15, amfLength: 10, amfRepeat: 20,
      egMode: 1, egStartLen: 10, egStopRep: 40, egSpeedUp: 32, egSpeedDown: 4,
    },
    edits: {
      volume: 20, waveformLength: 32, vibratoDelay: 30, vibratoSpeed: 20, vibratoLevel: 10, portamentoSpeed: 4,
      adsrLength: 5, adsrRepeat: 2, amfLength: 2, amfRepeat: 5,
      egMode: 0, egStartLen: 20, egStopRep: 80, egSpeedUp: 8, egSpeedDown: 255,
    },
  },
];
interface Voice { triggerAttack(note: string): void; triggerRelease(note: string): void }

/** Everything the last render() sent to the player. */
/** One instrument played on C3, then C4, then let go; `asFile`: the editor's values are kept from the player. */
async function render(row: Row, inst: InstrumentConfig, file: ArrayBuffer, asFile = false): Promise<Float32Array> {
  vi.restoreAllMocks();
  loadSharedWorkletScripts();
  delete (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope;
  const w = await startWorklet(row.dir, row.stem, (code) => code.replace('self.location.href', "''"));
  useFormatStore.setState({ [row.file]: file });
  useInstrumentStore.setState({ instruments: [inst] });
  const sent: Promise<void>[] = [];
  vi.spyOn((row.engine as { prototype: { initialize(): Promise<void> } }).prototype, 'initialize').mockResolvedValue(undefined);
  const engine = Object.assign(new (row.engine as unknown as new () => object)(), {
    ready: async () => {}, _resolveInit: null,
    workletNode: { port: { postMessage: (m: unknown) => { sent.push(w.send(structuredClone(m))); } }, connect() {}, disconnect() {} },
  }, asFile ? { previewSetInstrumentParam: () => {} } : {});
  vi.spyOn(row.engine as unknown as { getInstance(): unknown }, 'getInstance').mockReturnValue(engine);
  const voice = InstrumentFactory.createInstrument(inst) as unknown as Voice;
  const audio: number[] = [];
  const play = async (act: () => void, blocks: number) => {
    const before = sent.length;
    act();
    await vi.waitFor(() => expect(sent.length).toBeGreaterThan(before), { timeout: 5000 });
    await new Promise((r) => setTimeout(r, 5));
    await Promise.all(sent);
    for (let b = 0; b < blocks; b++) {
      const out = stereoOutputs(1);
      w.proc.process([], out);
      for (const side of out[0]) audio.push(...side);
    }
  };
  await play(() => voice.triggerAttack('C3'), 380);
  await play(() => voice.triggerAttack('C4'), 380);
  await play(() => voice.triggerRelease('C4'), 190);
  return Float32Array.from(audio);
}
const difference = (a: Float32Array, b: Float32Array) => a.reduce((most, v, i) => Math.max(most, Math.abs(v - b[i])), 0);

describe.each(ROWS)('$name: the key plays the instrument as the editor shows it', { timeout: 180000 }, (row) => {
  afterEach(() => { vi.restoreAllMocks(); });

  it('an unedited song instrument sounds as the file has it, and every edited control is heard', async () => {
    (globalThis as { self?: unknown }).self = { location: { href: '' } };
    const song = await parseModuleToSong(new File([songBuffer(`public/data/songs/${row.song}`)], row.song.split('/')[1]));
    const file = song[row.file]!;
    const reach = song.instruments.filter((i) => i.synthType === row.synthType);
    expect(reach.length).toBeGreaterThan(1);
    let sounding = 0;
    for (const inst of reach) {
      const heard = await render(row, inst, file);
      if (heard.some((v) => Math.abs(v) > 0.01)) sounding++;
      expect(difference(heard, await render(row, inst, file, true)), `unedited instrument ${inst.id}`).toBe(0);
    }
    expect(sounding).toBeGreaterThan(1);

    const wavetable = reach.filter((i) => row.record !== 'deltaMusic1' || (i.deltaMusic1?.table && !i.deltaMusic1.isSample)).slice(0, row.tries ?? 3);
    const dead = new Set(Object.keys(row.edits));
    for (const inst of wavetable) {
      const edited = (values: Values): InstrumentConfig => ({ ...inst, [row.record]: { ...inst[row.record], ...values } }) as InstrumentConfig;
      const base = await render(row, edited(row.base), file);
      for (const control of [...dead]) {
        const change = difference(base, await render(row, edited({ ...row.base, [control]: row.edits[control] }), file));
        console.log(`[MEASURED] ${row.name} instrument ${inst.id} ${control}: ${change.toFixed(4)}`);
        if (change > 0.005) dead.delete(control);
      }
    }
    expect([...dead], 'controls with no effect on the key').toEqual([]);
  });
});
