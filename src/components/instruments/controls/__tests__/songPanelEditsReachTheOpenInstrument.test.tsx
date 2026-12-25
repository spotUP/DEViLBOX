/**
 * The panels of song-format instruments sent every edit to instrument 1 of the song, whichever instrument was open.
 * Formats whose engine plays the whole song take the instrument's own index in the module's table, here read back from
 * the instrument's address in the file. Formats whose engine holds only keyboard voices apply a pushed value to the
 * voices of every instrument: there the edit goes to the open instrument's config alone.
 */
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import type { InstrumentConfig } from '@/types/instrument';

const { updateNativeSynthConfig } = vi.hoisted(() => ({ updateNativeSynthConfig: vi.fn() }));
vi.mock('@engine/ToneEngine', async (original) => ({ ...(await original<object>()), getToneEngine: () => ({ updateNativeSynthConfig }) }));
vi.mock('@components/controls/Knob', () => ({
  Knob: ({ label, value, max, onChange }: { label?: string; value: number; max: number; onChange: (v: number) => void }) =>
    <button data-testid="knob" onClick={() => onChange(value < max ? value + 1 : value - 1)}>{label}</button>,
}));

// The panels also write the edit to the emulated Amiga, which does not run here.
vi.mock('@/engine/uade/UADEChipEditor', () => ({
  UADEChipEditor: class { constructor() { return new Proxy(this, { get: () => async () => new Uint8Array(256) }); } },
}));
// The pattern grid of the Future Composer panel starts a worker, which the test environment lacks.
vi.mock('@components/tracker/PatternEditorCanvas', () => ({
  PatternEditorCanvas: ({ onFormatCellChange }: { onFormatCellChange?: (channel: number, row: number, column: string, value: number) => void }) =>
    <button data-testid="cell" onClick={() => onFormatCellChange?.(0, 1, 'semitone', 37)} />,
}));
vi.mock('@components/common/CustomSelect', () => ({
  CustomSelect: ({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: Array<{ value: string; label: string }> }) =>
    <select data-testid="select" value={value} onChange={(e) => onChange(e.target.value)}>{options.map((o) => <option key={o.label} value={o.value}>{o.label}</option>)}</select>,
}));

import { SynthTypeDispatcher, type EditorMode } from '@components/instruments/editors/SynthTypeDispatcher';
import { SynthControlsRouter } from '@components/tracker/SynthControlsRouter';
import { parseModuleToSong } from '@/lib/import/parseModuleToSong';
import { setDevilboxAudioContext } from '@/utils/audio-context';
import * as defaults from '@/types/instrument/defaults';
import { deltaMusic2Params } from '@/engine/deltamusic2/deltaMusic2Params';
import { inStereo2Params } from '@/engine/instereo2/inStereo2Params';
import { digMugParams } from '@/engine/digmug/digMugParams';
import { useFormatStore } from '@/stores/useFormatStore';
import { UADEEngine } from '@/engine/uade/UADEEngine';
import { DeltaMusic2Engine } from '@/engine/deltamusic2/DeltaMusic2Engine';
import { DigMugEngine } from '@/engine/digmug/DigMugEngine';
import { InStereo2Engine } from '@/engine/instereo2/InStereo2Engine';
import { SonicArrangerEngine } from '@/engine/sonic-arranger/SonicArrangerEngine';
import { SonicArrangerSynth } from '@/engine/sonic-arranger/SonicArrangerSynth';
import { SoundMonEngine } from '@/engine/soundmon/SoundMonEngine';
import { SoundMonSynth } from '@/engine/soundmon/SoundMonSynth';
import { FCEngine } from '@/engine/fc/FCEngine';
import { FredEngine } from '@/engine/fred/FredEngine';
import { FuturePlayerEngine } from '@/engine/futureplayer/FuturePlayerEngine';
import { HippelCoSoEngine } from '@/engine/hippelcoso/HippelCoSoEngine';
import { OctaMEDEngine } from '@/engine/octamed/OctaMEDEngine';
import { RobHubbardEngine } from '@/engine/robhubbard/RobHubbardEngine';
import { SidMon1Engine } from '@/engine/sidmon1/SidMon1Engine';

/** The engine as the panel finds it running, with what it is sent. */
function running(engineClass: object) {
  const engine = { setInstrumentParam: vi.fn(), writeByte: vi.fn(), output: { gain: { value: 1 }, connect() {}, disconnect() {} } };
  const statics = engineClass as { getInstance(): unknown; hasInstance(): boolean };
  vi.spyOn(statics, 'getInstance').mockReturnValue(engine);
  vi.spyOn(statics, 'hasInstance').mockReturnValue(true);
  return engine;
}
const noop = () => {};
beforeEach(() => { vi.spyOn(UADEEngine, 'getInstance').mockReturnValue({} as UADEEngine); });
type Edit = (updates: Partial<InstrumentConfig>) => void;
const DOORS: Array<[string, (mode: EditorMode, inst: InstrumentConfig, edit: Edit) => React.ReactElement]> = [
  ['instrument editor', (mode, inst, edit) => (
    <SynthTypeDispatcher editorMode={mode} instrument={inst} handleChange={edit} onChange={noop}
      vizMode={'oscilloscope' as never} setVizMode={noop} uiMode="simple" setUIMode={noop} vstUiMode="custom"
      setVstUiMode={noop} isBaked={false} isBaking={false} handleBake={async () => {}} handleBakePro={async () => {}}
      handleUnbake={noop} />
  )],
  ['tracker panel', (_mode, inst, edit) => <SynthControlsRouter instrument={inst} onUpdate={edit} />],
];
/** Turn every knob of the panel's first page, one at a time. */
async function turnKnobs(): Promise<void> {
  const count = (await screen.findAllByTestId('knob', undefined, { timeout: 20000 })).length;
  for (let i = 0; i < count; i++) act(() => { fireEvent.click(screen.getAllByTestId('knob')[i]); });
}

type Ram = NonNullable<InstrumentConfig['uadeChipRam']>;
/** Address of the fifth instrument in almighty.sa: its table starts at 16176, 152 bytes each. */
const SONIC_ARRANGER_FIFTH = 16176 + 4 * 152;

interface SongRow {
  name: string; mode: EditorMode; synthType: string; record: keyof InstrumentConfig; song: string; engine: object;
  /** The instrument's 0-based place in the module's instrument table, from its address in the file. */
  index: (ram: Ram, bytes: Uint8Array) => number;
  /** Changes the file first, where no bundled song has a suitable instrument. */
  prepare?: (bytes: Uint8Array) => void;
  /** Samples that come before the synths in the instrument list; the bundled songs of the format have none. */
  samplesFirst?: number;
  params?: (inst: InstrumentConfig) => Record<string, unknown>;
}
const SONGS: SongRow[] = [
  { name: 'Delta Music 2', mode: 'deltamusic2', synthType: 'DeltaMusic2Synth', record: 'deltaMusic2', song: 'delta-music-2/anthrox_intro.dm2', engine: DeltaMusic2Engine, index: (ram, bytes) => {
    // 127 word offsets, for instruments 1 to 127, lie before the instruments.
    const table = ram.sections.instrumentTable;
    const offsets = [0, ...Array.from({ length: 127 }, (_, i) => (bytes[table - 256 + i * 2] << 8) | bytes[table - 255 + i * 2])];
    return offsets.lastIndexOf(ram.instrBase - table);
  }, params: (i) => deltaMusic2Params(i.deltaMusic2) },
  { name: 'InStereo! 2', mode: 'instereo2', synthType: 'InStereo2Synth', record: 'inStereo2', song: 'instereo!-2.0/stereo_feeling.is20', engine: InStereo2Engine, index: (ram) => (ram.instrBase - ram.sections.instTable) / 1010, samplesFirst: 6, params: (i) => inStereo2Params(i.inStereo2) },
  { name: 'Digital Mugician', mode: 'digmug', synthType: 'DigMugSynth', record: 'digMug', song: 'digital-mugician/believe.dmu', engine: DigMugEngine, index: (ram) => (ram.instrBase - ram.sections.sampleTable) / 16, params: (i) => digMugParams(i.digMug, true) },
  { name: 'Sonic Arranger', mode: 'sonic-arranger', synthType: 'SonicArrangerSynth', record: 'sonicArranger', song: 'sonic-arranger/almighty.sa', engine: SonicArrangerEngine, index: (ram) => (ram.instrBase - ram.sections.instTable) / 152,
    // The bundled songs hold sampled instruments only: the type word of the fifth is set to synth.
    prepare: (bytes) => { bytes[SONIC_ARRANGER_FIFTH + 1] = 1; } },
  { name: 'SoundMon', mode: 'soundmon', synthType: 'SoundMonSynth', record: 'soundMon', song: 'bp-soundmon-2/nicktune1.bp', engine: SoundMonEngine, index: (ram) => ram.instrBase / 32 - 1 },
];
const reachable = async (row: SongRow): Promise<Array<{ inst: InstrumentConfig; index: number }>> => {
  const bytes = new Uint8Array(readFileSync(`public/data/songs/${row.song}`));
  row.prepare?.(bytes);
  const song = await parseModuleToSong(new File([bytes], row.song.split('/')[1]));
  return song.instruments.filter((i) => i.synthType === row.synthType && i[row.record])
    .map((inst) => ({ inst: { ...inst, id: inst.id + (row.samplesFirst ?? 0) }, index: row.index(inst.uadeChipRam!, bytes) }));
};

afterEach(() => { cleanup(); vi.restoreAllMocks(); updateNativeSynthConfig.mockClear(); });

describe.each(SONGS)('$name: a panel edit goes to the open instrument', { timeout: 60000 }, (row) => {
  it.each(DOORS)('%s', async (_door, panel) => {
    const later = (await reachable(row)).filter((i) => i.index > 0).at(-1);
    expect(later, 'an instrument after the first').toBeDefined();
    const { inst, index } = later!;
    const engine = running(row.engine);
    let edited = inst;
    const Panel = () => {
      const [open, setOpen] = useState(inst);
      edited = open;
      return panel(row.mode, open, (u) => setOpen((i) => ({ ...i, ...u })));
    };
    render(<Panel />);
    await turnKnobs();
    const sent = engine.setInstrumentParam.mock.calls;
    expect(sent.length).toBeGreaterThan(0);
    expect([...new Set(sent.map((c) => c[0]))]).toEqual([index]);
    // The key plays the song's instrument with the same names and values as the panel sends.
    if (row.params) expect(row.params(edited)[sent.at(-1)![1] as string]).toBe(sent.at(-1)![2]);
  });
});

const tab = (name: RegExp) => act(() => { fireEvent.click(screen.getAllByRole('tab', { name }).at(-1)!); });
const numbers = () => Array.from(document.querySelectorAll<HTMLInputElement>('input[type=number]'));
const enter = (input: HTMLInputElement | HTMLSelectElement, value: number) => act(() => { fireEvent.change(input, { target: { value: String(value) } }); });
const cell = (n: number) => act(() => { fireEvent.click(screen.getAllByTestId('cell')[n]); });
/** The parts of a panel past its first page of knobs: what to touch, and the player's names that must be sent. */
const PAGES: Array<[string, string, (i: InstrumentConfig) => boolean, () => void, RegExp[]]> = [
  ['Delta Music 2', 'sound table', () => true, () => {
    for (const t of screen.getAllByRole('tab')) { act(() => { fireEvent.click(t); }); if (numbers().length >= 48) break; }
    const input = numbers()[0];
    enter(input, Number(input.value) === 3 ? 4 : 3);
  }, [/^table0$/]],
  ['Delta Music 2', 'drawn wave', (i) => !!i.deltaMusic2?.waveformPCM, () => {
    tab(/Waveform/);
    act(() => { fireEvent.click(screen.getByText('square')); });
  }, [/^wave\d+Sample\d+$/]],
  ['InStereo! 2', 'arpeggios', () => true, () => {
    tab(/Arpeggio/);
    cell(1);
    for (const input of numbers().slice(0, 2)) enter(input, Number(input.value) === 3 ? 4 : 3);
  }, [/^arpValue15$/, /^arpLength0$/, /^arpRepeat0$/]],
  ['Digital Mugician', 'waves and arpeggio', (i) => !!i.digMug?.waveformData, () => {
    for (const slot of [1, 3, 4]) {
      const select = screen.getByText(`Wave ${slot}`).parentElement!.querySelector('select')!;
      enter(select, Number(select.value) === 1 ? 2 : 1);
    }
    tab(/Arpeggio/);
    cell(0);
    tab(/Sample/);
    act(() => { fireEvent.click(screen.getByText('square')); });
  }, [/^waveformNumber$/, /^sourceWave1$/, /^sourceWave2$/, /^ownArpeggio$/, /^arpStep1$/, /^wave\d+Sample\d+$/]],
  ['Digital Mugician', 'sample loop', (i) => !!i.digMug?.pcmData, () => {
    tab(/Sample/);
    enter(numbers()[0], 6);
    enter(numbers()[1], 0);
    enter(numbers()[1], 8);
  }, [/^loopStart$/]],
];
describe.each(PAGES)('%s: %s go to the song and to the key', { timeout: 60000 }, (name, _page, fits, touch, names) => {
  it.each(DOORS)('%s', async (_door, panel) => {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} });
    const row = SONGS.find((r) => r.name === name)!;
    const bytes = readFileSync(`public/data/songs/${row.song}`);
    if (name === 'Digital Mugician') useFormatStore.setState({ digMugFileData: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer });
    const { inst, index } = (await reachable(row)).filter((i) => i.index > 0 && fits(i.inst)).at(-1)!;
    const engine = running(row.engine);
    let edited = inst;
    const Panel = () => {
      const [open, setOpen] = useState(inst);
      edited = open;
      return panel(row.mode, open, (u) => setOpen((i) => ({ ...i, ...u })));
    };
    render(<Panel />);
    await screen.findAllByTestId('knob', undefined, { timeout: 20000 });
    touch();
    const sent = new Map(engine.setInstrumentParam.mock.calls.map(([, param, value]) => [param as string, value as number]));
    for (const wanted of names) expect([...sent.keys()].some((param) => wanted.test(param)), String(wanted)).toBe(true);
    expect([...new Set(engine.setInstrumentParam.mock.calls.map((c) => c[0]))]).toEqual([index]);
    const key = row.params!(edited);
    for (const [param, value] of sent) if (param in key) expect(key[param], param).toBe(value);
    vi.unstubAllGlobals();
  });
});

describe('a synth parameter goes to its own instrument', () => {
  it('SoundMon', () => {
    const engine = running(SoundMonEngine);
    const synth = new SoundMonSynth();
    synth.setSlot(5);
    for (const p of ['volume', 'lfoSpeed', 'lfoDepth', 'lfoDelay', 'adsrSpeed', 'adsrControl', 'waveTable', 'egControl']) synth.set(p, 0.5);
    expect(engine.setInstrumentParam.mock.calls.map((c) => c[0])).toEqual(new Array(8).fill(4));
  });
  it('Sonic Arranger', () => {
    const node = { connect() {}, disconnect() {}, gain: { value: 1 } };
    setDevilboxAudioContext({ createGain: () => node } as unknown as AudioContext);
    const engine = running(SonicArrangerEngine);
    const synth = new SonicArrangerSynth();
    synth.setInstrumentNumber(5);
    for (const p of ['volume', 'vibratoSpeed', 'vibratoLevel', 'vibratoDelay', 'portamentoSpeed', 'fineTuning', 'effect', 'effectArg1']) synth.set(p, 0.5);
    expect(engine.setInstrumentParam.mock.calls.map((c) => c[0])).toEqual(new Array(8).fill(4));
  });
});

const VOICES: Array<[string, EditorMode, string, keyof InstrumentConfig, object, object]> = [
  ['SidMon 1', 'sidmon1', 'SidMon1Synth', 'sidmon1', defaults.DEFAULT_SIDMON1, SidMon1Engine],
  ['Fred', 'fred', 'FredSynth', 'fred', defaults.DEFAULT_FRED, FredEngine],
  ['Future Composer', 'fc', 'FCSynth', 'fc', defaults.DEFAULT_FC, FCEngine],
  ['Hippel CoSo', 'hippelcoso', 'HippelCoSoSynth', 'hippelCoso', defaults.DEFAULT_HIPPEL_COSO, HippelCoSoEngine],
  ['Rob Hubbard', 'robhubbard', 'RobHubbardSynth', 'robHubbard', defaults.DEFAULT_ROB_HUBBARD, RobHubbardEngine],
  ['OctaMED', 'octamed', 'OctaMEDSynth', 'octamed', defaults.DEFAULT_OCTAMED, OctaMEDEngine],
  ['Future Player', 'futureplayer', 'FuturePlayerSynth', 'futurePlayer', { ...defaults.DEFAULT_FUTUREPLAYER, detailPtr: 0x4000 }, FuturePlayerEngine],
];
describe.each(VOICES)('%s: a panel edit leaves the other instruments alone', { timeout: 60000 }, (name, mode, synthType, record, config, engineClass) => {
  it.each(DOORS)('%s', async (_door, panel) => {
    const engine = running(engineClass);
    const inst = { id: 3, name: '', type: 'synth', synthType, effects: [], volume: -6, pan: 0, [record]: config } as unknown as InstrumentConfig;
    const edits: string[][] = [];
    render(panel(mode, inst, (u) => { edits.push(Object.keys(u)); }));
    await turnKnobs();
    expect(engine.setInstrumentParam).not.toHaveBeenCalled();
    // The store hands the open instrument's record to that instrument's own voices.
    expect(edits.length).toBeGreaterThan(0);
    for (const keys of edits) expect(keys).toEqual([record]);
    for (const [id] of updateNativeSynthConfig.mock.calls) expect(id).toBe(3);
    if (name === 'Future Player') {
      expect(engine.writeByte).toHaveBeenCalled();
      for (const [address] of engine.writeByte.mock.calls) expect(address - 0x4000).toBeLessThan(0x100);
    }
  });
});
