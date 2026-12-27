// @vitest-environment node
/**
 * With a song loaded, an edited Delta Music 1 or 2, InStereo! 1 or 2 or Digital Mugician instrument sounded as the file had it: the key played the
 * song's copy of the module and the editor's values never went to that copy. An instrument nobody edited must sound
 * exactly as the file has it. An edited table must also be heard in the playing song. A key that is held must follow an
 * edit at once: a panel knob or MIDI controller (the store) and an automation lane (the live update alone). The path is the app's: import, instrument factory, synth, engine class, real worklet and WASM.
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
import { deltaMusic2Params } from '@/engine/deltamusic2/deltaMusic2Params';
import { DigMugEngine } from '@/engine/digmug/DigMugEngine';
import { digMugLevel, digMugParams, digMugSongWave, digMugWaveCount, withDefinitionByte } from '@/engine/digmug/digMugParams';
import { InStereo1Engine } from '@/engine/instereo1/InStereo1Engine';
import { InStereo2Engine } from '@/engine/instereo2/InStereo2Engine';
import { inStereo2Params } from '@/engine/instereo2/inStereo2Params';
import { SonicArrangerEngine } from '@/engine/sonic-arranger/SonicArrangerEngine';
import { SoundMonEngine } from '@/engine/soundmon/SoundMonEngine';
import { previewSong } from '@/engine/wholeSongKeyboard/configKeyboardCopy';
import { InstrumentFactory } from '@/engine/InstrumentFactory';
import { exportSonicArranger } from '@/lib/export/SonicArrangerExporter';
import { parseModuleToSong } from '@/lib/import/parseModuleToSong';
import { useFormatStore } from '@/stores/useFormatStore';
import { routeEngineUpdate, useInstrumentStore } from '@/stores/useInstrumentStore';
import { DEFAULT_SONIC_ARRANGER } from '@/types/instrument';
import type { DeltaMusic2Config, DigMugConfig, InStereo2Config, InstrumentConfig } from '@/types/instrument';

type Values = Record<string, number | boolean | number[] | Record<string, number>[]>;
interface Row {
  name: string; dir: string; stem: string; engine: object; synthType: string; module: string;
  record: 'deltaMusic1' | 'deltaMusic2' | 'inStereo1' | 'inStereo2' | 'digMug' | 'sonicArranger';
  file: 'deltaMusic1FileData' | 'deltaMusic2FileData' | 'inStereo1FileData' | 'inStereo2FileData' | 'digMugFileData' | 'sonicArrangerFileData';
  /** How many instruments to try: some controls work on a table that only some of them fill. */
  tries?: number;
  /** A sound that passes through every stage of the player, and one changed value per control. */
  base: Values; edits: Values;
  /** What else a control needs before it is heard. */
  needs?: Record<string, Values>;
  /** Tables to hear in the playing song too, as the player's own names: from the instrument record, or given here. */
  song?: { params: (values: Values) => Record<string, unknown>; controls: string[]; base?: Record<string, number>; edits?: Record<string, Record<string, number>> };
}
const run = (name: string, count: number, value: (i: number) => number) => Object.fromEntries(Array.from({ length: count }, (_, i) => [`${name}${i}`, value(i)]));
const pad = (head: number[], length: number) => [...head, ...new Array<number>(length - head.length).fill(0)];
const ROWS: Row[] = [
  {
    name: 'Delta Music 1', dir: 'deltamusic1', stem: 'DeltaMusic1', engine: DeltaMusic1Engine, synthType: 'DeltaMusic1Synth',
    module: 'delta-music/crusaders1.dm', record: 'deltaMusic1', file: 'deltaMusic1FileData',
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
    module: 'instereo!/fantasi8.is', record: 'inStereo1', file: 'inStereo1FileData',
    base: { volume: 40, waveformLength: 64, adsrLength: 64, egMode: 2, egStartLen: 10, vibratoDelay: 5, vibratoSpeed: 10, vibratoLevel: 40, portamentoSpeed: 0 },
    edits: { volume: 20, waveformLength: 32, adsrLength: 0, egMode: 0, egStartLen: 40, vibratoDelay: 30, vibratoSpeed: 20, vibratoLevel: 10, portamentoSpeed: 4 },
  },
  {
    name: 'Delta Music 2', dir: 'deltamusic2', stem: 'DeltaMusic2', engine: DeltaMusic2Engine, synthType: 'DeltaMusic2Synth',
    module: 'delta-music-2/anthrox_intro.dm2', record: 'deltaMusic2', file: 'deltaMusic2FileData',
    base: {
      volTable: [[40, 240, 4], [10, 160, 4], [10, 120, 4], [10, 80, 4], [10, 40, 4]].map(([speed, level, sustain]) => ({ speed, level, sustain })),
      vibTable: [[2, 4, 8], [2, 4, 8], [2, 4, 8], [2, 4, 8], [2, 4, 8]].map(([speed, delay, sustain]) => ({ speed, delay, sustain })),
      pitchBend: 0, table: pad([0, 0, 0xFF, 0], 48),
    },
    song: { params: (v) => deltaMusic2Params(v as unknown as DeltaMusic2Config), controls: ['table', 'waveformPCM'] },
    // Wave 0 starts with the player's own noise, so a drawing is judged on wave 1.
    needs: { waveformPCM: { table: pad([1, 1, 0xFF, 0], 48), waveNumber: 1, waveDrawn: true } },
    edits: {
      waveformPCM: Array.from({ length: 256 }, (_, i) => (i % 32 < 16 ? 127 : -127)),
      table: pad([1, 1, 0xFF, 0], 48),
      volTable: [[10, 100, 4], [10, 60, 4], [10, 40, 4], [10, 20, 4], [10, 10, 4]].map(([speed, level, sustain]) => ({ speed, level, sustain })),
      vibTable: [[8, 8, 2], [8, 8, 2], [8, 8, 2], [8, 8, 2], [8, 8, 2]].map(([speed, delay, sustain]) => ({ speed, delay, sustain })),
      pitchBend: 3,
    },
  },
  {
    name: 'InStereo! 2', dir: 'instereo2', stem: 'InStereo2', engine: InStereo2Engine, synthType: 'InStereo2Synth',
    module: 'instereo!-2.0/spaceflight.is20', record: 'inStereo2', file: 'inStereo2FileData', tries: 12,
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
      adsrTable: new Array<number>(128).fill(60), lfoTable: Array.from({ length: 128 }, (_, i) => (i % 2 ? 100 : -100)),
      egTable: Array.from({ length: 128 }, (_, i) => (i % 2) * 90),
      waveform1: Array.from({ length: 256 }, (_, i) => (i % 16 < 8 ? 100 : -100)), waveform2: Array.from({ length: 256 }, (_, i) => (i % 32 < 16 ? 90 : -90)),
    },
    // The second waveform sounds where the envelope generator holds an odd value.
    needs: { egTable: { egMode: 2 }, waveform2: { egMode: 2, egTable: new Array<number>(128).fill(1) } },
    // An arpeggio plays only on a track line that names it, so no key plays one.
    song: {
      params: (v) => inStereo2Params(v as unknown as InStereo2Config), controls: ['adsrTable', 'lfoTable', 'egTable', 'waveform1', 'waveform2'],
      base: { ...run('arpLength', 3, () => 3), ...run('arpRepeat', 3, () => 3), ...run('arpValue', 42, (i) => i % 14) },
      edits: { arpLength: run('arpLength', 3, () => 0), arpRepeat: run('arpRepeat', 3, () => 1), arpValue: run('arpValue', 42, (i) => (i % 14) + 5) },
    },
  },
];
interface Voice { triggerAttack(note: string): void; triggerRelease(note: string): void }

type Play = (act: () => void, blocks: number, silent?: boolean) => Promise<void>;
type Script = (voice: Voice, play: Play) => Promise<void>;

/** One instrument played on C3, then C4, then let go; `asFile`: the editor's values are kept from the player. `script`: other keys. */
async function render(row: Row, inst: InstrumentConfig, file: ArrayBuffer | null, asFile = false, script?: Script): Promise<Float32Array> {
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
  const play: Play = async (act, blocks, silent) => {
    const before = sent.length;
    act();
    if (!silent) await vi.waitFor(() => expect(sent.length).toBeGreaterThan(before), { timeout: 5000 });
    await new Promise((r) => setTimeout(r, 5));
    await Promise.all(sent);
    for (let b = 0; b < blocks; b++) {
      const out = stereoOutputs(1);
      w.proc.process([], out);
      for (const side of out[0]) audio.push(...side);
    }
  };
  if (script) { await script(voice, play); return Float32Array.from(audio); }
  await play(() => voice.triggerAttack('C3'), 380);
  await play(() => voice.triggerAttack('C4'), 380);
  await play(() => voice.triggerRelease('C4'), 190);
  return Float32Array.from(audio);
}
/** The first 40 seconds of the song, with these parameters set as the panel sets them. */
async function playSong(row: Row, file: ArrayBuffer, sends: Array<[number, string, number]>): Promise<Float32Array> {
  loadSharedWorkletScripts();
  delete (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope;
  const w = await startWorklet(row.dir, row.stem, (code) => code.replace('self.location.href', "''"));
  await w.send({ type: 'loadModule', moduleData: file.slice(0) });
  for (const [instrument, param, value] of sends) await w.send({ type: 'setInstrumentParam', instrument, param, value });
  await w.send({ type: 'play' });
  const audio = new Float32Array(15000 * 256);
  for (let b = 0; b < 15000; b++) {
    const out = stereoOutputs(1);
    w.proc.process([], out);
    audio.set(out[0][0], b * 256);
    audio.set(out[0][1], b * 256 + 128);
  }
  return audio;
}
const difference = (a: Float32Array, b: Float32Array) => a.reduce((most, v, i) => Math.max(most, Math.abs(v - b[i])), 0);

describe.each(ROWS)('$name: the key plays the instrument as the editor shows it', { timeout: 180000 }, (row) => {
  afterEach(() => { vi.restoreAllMocks(); });

  it('an unedited song instrument sounds as the file has it, and every edited control is heard', async () => {
    (globalThis as { self?: unknown }).self = { location: { href: '' } };
    const song = await parseModuleToSong(new File([songBuffer(`public/data/songs/${row.module}`)], row.module.split('/')[1]));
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
      const plain = await render(row, edited(row.base), file);
      for (const control of [...dead]) {
        const from = { ...row.base, ...row.needs?.[control] };
        const base = row.needs?.[control] ? await render(row, edited(from), file) : plain;
        const change = difference(base, await render(row, edited({ ...from, [control]: row.edits[control] }), file));
        console.log(`[MEASURED] ${row.name} instrument ${inst.id} ${control}: ${change.toFixed(4)}`);
        if (change > 0.005) dead.delete(control);
      }
    }
    expect([...dead], 'controls with no effect on the key').toEqual([]);
  });
});

describe.each(ROWS.filter((r) => r.song))('$name: an edited table is heard in the playing song', { timeout: 180000 }, (row) => {
  it('every table', async () => {
    const file = songBuffer(`public/data/songs/${row.module}`);
    const { params, controls, base = {}, edits = {} } = row.song!;
    const everywhere = (values: Record<string, unknown>) => Array.from({ length: 63 }, (_, i) =>
      Object.entries(values).filter((e): e is [string, number] => typeof e[1] === 'number').map(([p, v]): [number, string, number] => [i, p, v])).flat();
    const all: Array<[string, Record<string, unknown>, Record<string, unknown>]> = [
      ...controls.map((c): [string, Record<string, unknown>, Record<string, unknown>] => {
        const from = { ...row.base, ...row.needs?.[c] };
        return [c, params(from), params({ ...from, [c]: row.edits[c] })];
      }),
      ...Object.entries(edits).map(([c, e]): [string, Record<string, unknown>, Record<string, unknown>] => [c, { ...params(row.base), ...base }, { ...params(row.base), ...base, ...e }]),
    ];
    const dead: string[] = [];
    for (const [control, from, to] of all) {
      const change = difference(await playSong(row, file, everywhere(from)), await playSong(row, file, everywhere(to)));
      console.log(`[MEASURED] ${row.name} playing song ${control}: ${change.toFixed(4)}`);
      if (change <= 0.005) dead.push(control);
    }
    expect(dead, 'tables with no effect on the song').toEqual([]);
  });
});

/** One edit per control of the Digital Mugician panel, as the panel makes it; null where the instrument has no use for it. */
const DIGMUG_EDITS: Record<string, (c: DigMugConfig, file: ArrayBuffer) => Partial<DigMugConfig> | null> = {
  'Wave 1': (c, file) => {
    const next = (c.native!.definition[0] + 1) % Math.min(32, digMugWaveCount(file)), wave = digMugSongWave(file, next);
    return c.pcmData ? null : { native: withDefinitionByte(c.native!, 0, next, wave), waveformData: wave?.slice(0, c.waveformData?.length) };
  },
  'Wave 3': (c, file) => source(c, 12, (c.native!.definition[12] + 1) % digMugWaveCount(file)),
  'Wave 4': (c, file) => source(c, 13, (c.native!.definition[13] + 1) % digMugWaveCount(file)),
  'Blend Pos': (c) => source(c, 6, (c.native!.definition[6] + 40) & 0x7F),
  'Morph Spd': (c) => source(c, 14, c.native!.definition[14] === 1 ? 9 : 1),
  Volume: (c) => ({ volume: digMugLevel(c) > 32 ? 8 : 60 }),
  Arpeggio: () => ({ arpTable: [0, 12, 7, 0, 12, 7, 0, 12] }),
  'drawn wave': (c) => c.waveformData ? { waveformData: c.waveformData.map((_, i) => (i % 16 < 8 ? 100 : 156)) } : null,
  'Loop Start': (c) => c.pcmData && c.loopLength ? { loopStart: c.loopStart ? 0 : c.pcmData.length >> 1 } : null,
  'Loop Length': (c) => c.pcmData ? { loopLength: c.loopLength ? 0 : c.pcmData.length, loopStart: c.loopLength ? c.loopStart : 0 } : null,
};
/** A definition byte that only an instrument effect reads. */
const source = (c: DigMugConfig, offset: number, value: number) =>
  c.pcmData || !c.native!.definition[11] ? null : { native: withDefinitionByte(c.native!, offset, value) };

describe('Digital Mugician: the key and the playing song have the instrument as the editor shows it', { timeout: 600000 }, () => {
  afterEach(() => { vi.restoreAllMocks(); });
  it('an unedited instrument sounds as the file has it, and every control with a field is heard', async () => {
    (globalThis as { self?: unknown }).self = { location: { href: '' } };
    const deadOnKey = new Set(Object.keys(DIGMUG_EDITS)), deadInSong = new Set(deadOnKey);
    for (const path of ['digital-mugician/believe.dmu', 'digital-mugician/flight.dmu', 'digital-mugician-2/cockwise.mug', 'digital-mugician-2/snickle.mug']) {
      const row: Row = { name: 'Digital Mugician', dir: 'digmug', stem: 'DigMug', engine: DigMugEngine, synthType: 'DigMugSynth', module: path, record: 'digMug', file: 'digMugFileData', base: {}, edits: {} };
      const song = await parseModuleToSong(new File([songBuffer(`public/data/songs/${path}`)], path.split('/')[1]));
      const file = song.digMugFileData!;
      const plainSong = await playSong(row, file, []);
      expect(plainSong.some((v) => Math.abs(v) > 0.01), path).toBe(true);
      const instruments = song.instruments.filter((i) => i.digMug?.native);
      expect(instruments.length).toBeGreaterThan(1);
      for (const inst of instruments) {
        const c = inst.digMug!, before = digMugParams(c, true);
        const plain = await render(row, inst, file);
        expect(difference(plain, await render(row, inst, file, true)), `${path} unedited instrument ${inst.id}`).toBe(0);
        for (const [control, edit] of Object.entries(DIGMUG_EDITS)) {
          const updates = deadOnKey.has(control) || deadInSong.has(control) ? edit(c, file) : null;
          if (!updates) continue;
          const next = { ...c, ...updates };
          if (deadOnKey.has(control)) {
            const change = difference(plain, await render(row, { ...inst, digMug: next }, file));
            console.log(`[MEASURED] ${path} instrument ${inst.id} key ${control}: ${change.toFixed(4)}`);
            if (change > 0.005) deadOnKey.delete(control);
          }
          if (deadInSong.has(control)) {
            const sends = Object.entries(digMugParams(next, true)).filter(([p, v]) => p in before && before[p] !== v).map(([p, v]): [number, string, number] => [c.sampleIndex! - 1, p, v]);
            const change = difference(plainSong, await playSong(row, file, sends));
            console.log(`[MEASURED] ${path} instrument ${inst.id} song ${control}: ${change.toFixed(4)}`);
            if (change > 0.005) deadInSong.delete(control);
          }
        }
      }
    }
    // Version 1 of the replayer sets the effect index to 0 at each note, so a key never starts at the edited one;
    // no bundled version 2 song has an instrument with a wave effect.
    expect({ key: [...deadOnKey], song: [...deadInSong] }, 'controls with no effect').toEqual({ key: ['Blend Pos'], song: [] });
  });
});

describe('Delta Music 2: a drawn wave in an exported file', () => {
  it('replaces the wave for every instrument that shares it', async () => {
    const song = await parseModuleToSong(new File([songBuffer('public/data/songs/delta-music-2/anthrox_intro.dm2')], 'anthrox_intro.dm2'));
    const synths = song.instruments.filter((i) => i.deltaMusic2?.waveformPCM);
    const last = synths.at(-1)!;
    const waveNumber = last.deltaMusic2!.waveNumber!;
    const drawn = Array.from({ length: 256 }, (_, i) => (i % 32 < 16 ? 127 : -127));
    last.deltaMusic2 = { ...last.deltaMusic2!, waveformPCM: drawn, waveDrawn: true };
    const { exportDeltaMusic2 } = await import('@/lib/export/DeltaMusic2Exporter');
    const out = await exportDeltaMusic2({ ...song, deltaMusic2FileData: undefined, uadePatternLayout: undefined }); // built from the instruments, not the patched file
    const again = await parseModuleToSong(new File([await out.data.arrayBuffer()], 'again.dm2'));
    const sharing = again.instruments.filter((i) => i.deltaMusic2?.waveNumber === waveNumber);
    expect(sharing.length).toBeGreaterThan(0);
    for (const inst of sharing) expect(inst.deltaMusic2!.waveformPCM).toEqual(drawn);
  });
});

describe('Delta Music 2: a key with no song loaded', { timeout: 180000 }, () => {
  afterEach(() => { vi.restoreAllMocks(); });
  it('plays every wave of its sound table, as in the song', async () => {
    (globalThis as { self?: unknown }).self = { location: { href: '' } };
    const row = ROWS.find((r) => r.record === 'deltaMusic2')!;
    const song = await parseModuleToSong(new File([songBuffer(`public/data/songs/${row.module}`)], row.module.split('/')[1]));
    const synths = song.instruments.filter((i) => i.deltaMusic2?.isSample === false);
    expect(synths.length).toBeGreaterThan(1);
    for (const inst of synths) {
      const own = await render(row, inst, null);
      expect(difference(await render(row, inst, song.deltaMusic2FileData!), own), `instrument ${inst.id}`).toBeLessThan(1e-5);
    }
  });
});

/** Controls the replayer reads while a note sounds. The volumes it copies at the note's start have their own test below. */
const HELD_EDITS: Record<Row['record'], Values> = {
  deltaMusic1: { volume: 5 }, inStereo1: { volume: 5 },
  // The Table Delay knob: dm2_sound_table_handler takes it at each step of the sound table.
  deltaMusic2: { tableDelay: 206 },
  // is2_do_adsr reads the length, the repeat and the table at each tick.
  inStereo2: { adsrLength: 5, adsrRepeat: 2, adsrTable: new Array<number>(128).fill(60) },
  digMug: { volume: 5, arpTable: [0, 12, 7, 0, 12, 7, 0, 12] },
  // do_vibrato reads the speed and the level at each tick.
  sonicArranger: { vibratoSpeed: 20, vibratoLevel: 10 },
};
/** A quarter of the instrument's volume. */
const quieter = (inst: InstrumentConfig): typeof HELD_EDITS => {
  const volume = (c?: { volume: number }) => ({ volume: (c?.volume ?? 0) >> 2 });
  return {
    deltaMusic1: volume(inst.deltaMusic1), inStereo1: volume(inst.inStereo1), inStereo2: volume(inst.inStereo2),
    digMug: volume(inst.digMug), sonicArranger: volume(inst.sonicArranger),
    deltaMusic2: { volTable: (inst.deltaMusic2?.volTable ?? []).map((e) => ({ ...e, level: e.level >> 2 })) },
  };
};
const HELD: Array<Pick<Row, 'name' | 'dir' | 'stem' | 'engine' | 'synthType' | 'module' | 'record' | 'file'>> = [
  ...ROWS,
  { name: 'Digital Mugician', dir: 'digmug', stem: 'DigMug', engine: DigMugEngine, synthType: 'DigMugSynth', module: 'digital-mugician/believe.dmu', record: 'digMug', file: 'digMugFileData' },
  { name: 'Sonic Arranger', dir: 'sonic-arranger', stem: 'SonicArranger', engine: SonicArrangerEngine, synthType: 'SonicArrangerSynth', module: 'exported.sa', record: 'sonicArranger', file: 'sonicArrangerFileData' },
];
const liveEngine = { updateNativeSynthConfig: () => {} } as unknown as Parameters<typeof routeEngineUpdate>[0];
/** The Sonic Arranger songs in the repository play samples only, so the app's exporter writes a song with two synth instruments. */
const sonicArrangerSong = async () => {
  const synth = (id: number, vibratoSpeed: number) => ({
    id, name: `Synth ${id}`, type: 'synth', synthType: 'SonicArrangerSynth', effects: [], volume: 0, pan: 0,
    sonicArranger: { ...DEFAULT_SONIC_ARRANGER, vibratoDelay: 0, vibratoSpeed, vibratoLevel: 160 },
  }) as InstrumentConfig;
  const { data } = await exportSonicArranger({ ...previewSong(synth(1, 18)), instruments: [synth(1, 18), synth(2, 31)] });
  return new Uint8Array(await data.arrayBuffer());
};
const minus = (a: Float32Array, b: Float32Array) => a.map((v, i) => v - b[i]);

describe.each(HELD)('$name: a held key follows an edit of its instrument', { timeout: 180000 }, (held) => {
  const row: Row = { ...held, base: {}, edits: {} };
  const withEdit = (inst: InstrumentConfig, edits = HELD_EDITS) => ({ ...inst, [row.record]: { ...inst[row.record], ...edits[row.record] } }) as InstrumentConfig;
  const inStore = (inst: InstrumentConfig, edits = HELD_EDITS) => () => useInstrumentStore.setState((s) => ({ instruments: s.instruments.map((i) => (i.id === inst.id ? withEdit(inst, edits) : i)) }));
  const inLane = (inst: InstrumentConfig, edits = HELD_EDITS) => () => { routeEngineUpdate(liveEngine, inst.id, withEdit(inst, edits), { [row.record]: withEdit(inst, edits)[row.record] }, inst); };
  const load = async () => {
    (globalThis as { self?: unknown }).self = { location: { href: '' } };
    const bytes = row.record === 'sonicArranger' ? await sonicArrangerSong() : songBuffer(`public/data/songs/${row.module}`);
    const song = await parseModuleToSong(new File([bytes], row.module.split('/').at(-1)!));
    const instruments = song.instruments.filter((i) => i.synthType === row.synthType);
    expect(instruments.length).toBeGreaterThan(1);
    return { file: song[row.file]!, instruments };
  };
  afterEach(() => { vi.restoreAllMocks(); });

  it('on the copy of the song and on the copy made from the instrument, from the store and from a lane', async () => {
    const { file, instruments } = await load();
    for (const [copy, data] of [['song', file], ['own', null]] as const) {
      let store = 0, lane = 0;
      for (const inst of instruments.slice(0, 8)) {
        const key = (edit: () => void, asFile = false) => render(row, inst, data, asFile, async (voice, play) => {
          await play(() => voice.triggerAttack('C3'), 40);
          await play(edit, 300, true);
        });
        const plain = await key(() => {});
        if (data) expect(difference(plain, await key(() => {}, true)), `unedited instrument ${inst.id}`).toBe(0);
        store = Math.max(store, difference(plain, await key(inStore(inst))));
        lane = Math.max(lane, difference(plain, await key(inLane(inst))));
        if (store > 0.005 && lane > 0.005 && copy === 'own') break;
      }
      console.log(`[MEASURED] ${row.name} held key, ${copy} copy: store ${store.toFixed(4)}, lane ${lane.toFixed(4)}`);
      expect.soft(store, `${copy} copy, store`).toBeGreaterThan(0.005);
      expect.soft(lane, `${copy} copy, lane`).toBeGreaterThan(0.005);
    }
  });

  it.runIf(['deltaMusic2', 'inStereo2', 'sonicArranger'].includes(row.record))('gets quieter when its volume is turned down', async () => {
    const { file, instruments } = await load();
    const level = (a: Float32Array) => Math.sqrt(a.subarray(-100 * 256).reduce((sum, v) => sum + v * v, 0) / (100 * 256));
    let heard = 0;
    for (const inst of instruments.slice(0, 8)) {
      const key = async (edit: () => void) => level(await render(row, inst, file, false, async (voice, play) => {
        await play(() => voice.triggerAttack('C3'), 200);
        await play(edit, 300, true);
      }));
      const plain = await key(() => {});
      if (plain < 0.005) continue; // it has died away by itself
      heard++;
      expect.soft(await key(inStore(inst, quieter(inst))) / plain, `instrument ${inst.id}`).toBeLessThan(0.6);
    }
    expect(heard).toBeGreaterThan(0);
  });

  // Sonic Arranger has one keyboard voice, so there only the newest key can be edited.
  it.skipIf(row.record === 'sonicArranger')('with two instruments held on their own copies, the edit reaches only its own key', async () => {
    const { instruments } = await load();
    let most = 0;
    for (const first of instruments.slice(0, 5)) {
      const second = instruments.find((i) => i.id !== first.id)!;
      const keys = (both: boolean, edit: () => void) => render(row, first, null, false, async (voice, play) => {
        useInstrumentStore.setState({ instruments: [first, second] });
        const other = InstrumentFactory.createInstrument(second) as unknown as Voice;
        await play(() => voice.triggerAttack('C3'), 40);
        await play(() => { if (both) other.triggerAttack('C3'); }, 40, !both);
        await play(edit, 300, true);
      });
      const alone = minus(await keys(false, inStore(first)), await keys(false, () => {}));
      const together = minus(await keys(true, inStore(first)), await keys(true, () => {}));
      expect(difference(alone, together), `instruments ${first.id} and ${second.id}`).toBeLessThan(1e-5);
      most = Math.max(most, difference(alone, new Float32Array(alone.length)));
    }
    console.log(`[MEASURED] ${row.name} two held keys: ${most.toFixed(4)}`);
    expect(most).toBeGreaterThan(0.005);
  });

  it('and the song gets the edit of a controller or a lane', async () => {
    const { file, instruments } = await load();
    useFormatStore.setState({ [row.file]: file });
    const set = vi.fn();
    vi.spyOn(row.engine as unknown as { hasInstance(): boolean }, 'hasInstance').mockReturnValue(true);
    vi.spyOn(row.engine as unknown as { getInstance(): unknown }, 'getInstance').mockReturnValue({ setInstrumentParam: set });
    const inst = instruments.at(-1)!;
    inLane(inst)();
    await vi.waitFor(() => expect(set).toHaveBeenCalled(), { timeout: 5000 });
    const index = inst.digMug?.sampleIndex ?? inst.inStereo2?.instrumentNumber ?? inst.id;
    expect(new Set(set.mock.calls.map(([i]) => i))).toEqual(new Set([index - 1]));
  });
});

it('SoundMon: the song and the key, which play one module, get the edit of a controller or a lane', async () => {
  const set = vi.fn();
  vi.spyOn(SoundMonEngine, 'hasInstance').mockReturnValue(true);
  vi.spyOn(SoundMonEngine, 'getInstance').mockReturnValue({ setInstrumentParam: set } as unknown as SoundMonEngine);
  const inst = { id: 3, name: '', type: 'synth', synthType: 'SoundMonSynth', soundMon: { volume: 64, vibratoDepth: 1 }, effects: [], volume: 0, pan: 0 } as unknown as InstrumentConfig;
  const edited = { ...inst, soundMon: { ...inst.soundMon, vibratoDepth: 9 } } as InstrumentConfig;
  routeEngineUpdate(liveEngine, 3, edited, { soundMon: edited.soundMon }, inst);
  await vi.waitFor(() => expect(set).toHaveBeenCalled(), { timeout: 5000 });
  expect(set.mock.calls).toEqual([[2, 'lfoDepth', 9]]);
  vi.restoreAllMocks();
});
