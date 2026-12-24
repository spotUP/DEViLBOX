/** GoatTracker sounds on drum pads all played instrument 63 of the song, and their presets never reached the engine. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

vi.mock('tone', async (importOriginal) => ({
  ...(await importOriginal<typeof import('tone')>()),
  getContext: () => ({ rawContext: { createGain: () => ({ gain: { value: 0 }, connect: () => {}, disconnect: () => {} }) } }),
}));
vi.mock('@engine/ToneEngine', () => import('@/test/mocks/silentToneEngine'));
vi.mock('@stores/useNotificationStore', () => ({ notify: { warning: vi.fn(), error: vi.fn(), success: vi.fn(), info: vi.fn() } }));
import { notify } from '@stores/useNotificationStore';
import { SID_PRESETS, presetTablePrograms } from '@constants/gtultraPresets';
import { gtPresetConfig } from '@constants/synthPresets/gtultra';
import { DEFAULT_GTULTRA, type InstrumentConfig } from '@typedefs/instrument';
import { PAD_INSTRUMENT_BASE } from '@typedefs/drumpad';
import { InstrumentFactory } from '@engine/InstrumentFactory';
import type { GTUltraSynth } from '@engine/gtultra/GTUltraSynth';
import { useDrumPadStore } from '@stores/useDrumPadStore';
import { useFormatStore } from '@stores/useFormatStore';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useGTUltraStore, type GTInstrumentView } from '@stores/useGTUltraStore';
import { watchPadSlots } from '../gtPadSlots';

const empty = (): GTInstrumentView => ({ ad: 0, sr: 0, vibdelay: 0, gatetimer: 0, firstwave: 0, name: '', wavePtr: 0, pulsePtr: 0, filterPtr: 0, speedPtr: 0 });
const table = () => ({ left: new Uint8Array(255), right: new Uint8Array(255) });
const lead = { ...empty(), ad: 0x12, sr: 0x34, firstwave: 0x21, name: 'Lead' };
const inst = (n: number) => useGTUltraStore.getState().instrumentData[n];
const slotNamed = (name: string) => useGTUltraStore.getState().instrumentData.findIndex((i) => i.name === name);
const snapshot = () => { const { instrumentData, tableData } = useGTUltraStore.getState(); return JSON.stringify([instrumentData, tableData]); };

const [bass, pluck] = SID_PRESETS.filter((p) => presetTablePrograms(p).length > 0);
const sound = (padId: number, preset = bass): InstrumentConfig => ({
  id: PAD_INSTRUMENT_BASE + padId, name: preset.name, type: 'synth', synthType: 'GTUltraSynth', volume: 0, pan: 0, effects: [], gtUltra: gtPresetConfig(preset),
} as InstrumentConfig);
const setPad = (padId: number, preset = bass) => useDrumPadStore.getState().updatePad(padId, { synthConfig: sound(padId, preset) });

let ready: boolean;
let jam: ReturnType<typeof vi.fn>;
let jamOff: ReturnType<typeof vi.fn>;
/** Instrument numbers the engine was told to play. */
const played = () => jam.mock.calls.map((c) => c[2] as number);
const synths: GTUltraSynth[] = [];
const voice = (padId: number) => {
  const synth = InstrumentFactory.createInstrument(sound(padId)) as unknown as GTUltraSynth;
  synths.push(synth);
  return synth;
};
const hit = (padId: number) => { jam.mockClear(); voice(padId).triggerAttack('C4'); return played()[0]; };

/** A song with instruments in slots 1 and 3; its patterns also play the blank slot 2. */
function loadSong(instrumentData = Array.from({ length: 64 }, (_, n) => (n === 1 || n === 3 ? lead : empty()))): void {
  useGTUltraStore.setState({
    instrumentData, tableData: { wave: table(), pulse: table(), filter: table(), speed: table() },
    patternData: new Map([[0, { length: 1, data: new Uint8Array([0x70, 2, 0, 0]) }]]),
  });
}

let unwatch: () => void;
beforeEach(async () => {
  vi.clearAllMocks();
  ready = true;
  jam = vi.fn();
  jamOff = vi.fn();
  const spies: Record<string, unknown> = { jamNoteOn: jam, jamNoteOff: jamOff };
  const engine = new Proxy(spies, { get: (calls, key) => (key === 'songReady' ? ready : (calls[String(key)] ??= vi.fn())) });
  useGTUltraStore.setState({ engine: engine as unknown as ReturnType<typeof useGTUltraStore.getState>['engine'], sidModel: 1, sidCount: 1 });
  useFormatStore.setState({ editorMode: 'goattracker' });
  useInstrumentStore.setState({ instruments: [{ ...sound(0), id: 1, name: 'Lead' }], currentInstrumentId: 1 });
  loadSong();
  for (const pad of [1, 2, 3]) useDrumPadStore.getState().clearPad(pad);
  unwatch = watchPadSlots();
  voice(1); // the slot module loads with the first pad voice
  await vi.dynamicImportSettled();
});
afterEach(() => { unwatch(); synths.splice(0).forEach((s) => s.dispose()); vi.useRealTimers(); });

describe('GoatTracker sound on a drum pad', () => {
  it('gives two pads two free slots with their own presets, and touches no used slot', () => {
    setPad(1, bass);
    setPad(2, pluck);
    const a = hit(1), b = hit(2);
    // 1 and 3 hold instruments, 2 is played by a pattern
    expect([a, b]).toEqual([4, 5]);
    expect(inst(a)).toMatchObject({ ad: bass.ad, sr: bass.sr, firstwave: bass.waveform, name: 'Drum Pad 1' });
    expect(inst(b)).toMatchObject({ ad: pluck.ad, sr: pluck.sr, firstwave: pluck.waveform, name: 'Drum Pad 2' });
    expect([inst(1), inst(2), inst(3)]).toEqual([lead, empty(), lead]);
  });

  it('lists the slot in the song and keeps the selected instrument', () => {
    setPad(1);
    const slot = hit(1);
    expect(useInstrumentStore.getState().instruments.find((i) => i.id === slot)?.name).toBe('Drum Pad 1');
    expect(useInstrumentStore.getState().currentInstrumentId).toBe(1);
  });

  it('adds no instrument to a song of another format, and stays off its instrument numbers', () => {
    useFormatStore.setState({ editorMode: 'classic' });
    useInstrumentStore.setState({ instruments: [1, 2, 3, 4, 5].map((id) => ({ ...sound(0), id, name: `Sample ${id}`, synthType: 'Sampler' as const })) });
    setPad(1);
    expect(hit(1)).toBe(6);
    expect(useInstrumentStore.getState().instruments).toHaveLength(5);
  });

  it('keeps its slot when it plays again and when its sound changes, and leaves no old table rows', () => {
    setPad(1, bass);
    const slot = hit(1);
    const first = snapshot();
    expect(hit(1)).toBe(slot);
    expect(snapshot()).toBe(first);
    setPad(1, pluck);
    expect(hit(1)).toBe(slot);
    expect(inst(slot)).toMatchObject({ ad: pluck.ad, sr: pluck.sr, name: 'Drum Pad 1' });
    setPad(1, bass);
    hit(1);
    expect(snapshot()).toBe(first);
  });

  it('plays the edited envelope of the pad', () => {
    setPad(1);
    const slot = hit(1);
    useDrumPadStore.getState().updatePad(1, { synthConfig: { ...sound(1), gtUltra: { ...DEFAULT_GTULTRA, ...gtPresetConfig(bass), ad: 0x5a } } });
    expect(hit(1)).toBe(slot);
    expect(inst(slot).ad).toBe(0x5a);
  });

  it('finds its slot again in the saved song, and takes a new one in another song', () => {
    setPad(1);
    loadSong(Array.from({ length: 64 }, (_, n) => (n === 20 ? { ...lead, name: 'Drum Pad 1' } : n < 5 ? lead : empty())));
    expect(hit(1)).toBe(20);
    loadSong(Array.from({ length: 64 }, (_, n) => (n > 0 && n < 10 ? lead : empty())));
    useInstrumentStore.setState({ instruments: [{ ...sound(0), id: 1, name: 'Lead' }] });
    expect(hit(1)).toBe(10);
  });

  it('moves a changed pad to a free slot when patterns play its slot', () => {
    setPad(1, bass);
    const slot = hit(1);
    useGTUltraStore.setState({ patternData: new Map([[0, { length: 1, data: new Uint8Array([0x70, slot, 0, 0]) }]]) });
    expect(hit(1)).toBe(slot);
    const before = inst(slot);
    setPad(1, pluck);
    expect(hit(1)).not.toBe(slot);
    expect(inst(slot)).toEqual(before);
  });

  it('frees the slot and its table rows when the sound is removed or replaced', () => {
    const before = snapshot();
    setPad(1);
    const slot = hit(1);
    useDrumPadStore.getState().clearPad(1);
    expect(snapshot()).toBe(before);
    expect(useInstrumentStore.getState().instruments.some((i) => i.id === slot)).toBe(false);
    setPad(1);
    hit(1);
    useDrumPadStore.getState().updatePad(1, { synthConfig: { ...sound(1), synthType: 'Synth', gtUltra: undefined } });
    expect(slotNamed('Drum Pad 1')).toBe(-1);
  });

  it('warns, plays nothing and changes nothing when every slot is used', () => {
    loadSong(Array.from({ length: 64 }, () => lead));
    const before = snapshot();
    setPad(1);
    expect(hit(1)).toBeUndefined();
    expect(snapshot()).toBe(before);
    expect(notify.warning).toHaveBeenCalledTimes(1);
  });

  it('waits for a loading song, so it never takes a slot that song uses, and a released hit does not hang', () => {
    vi.useFakeTimers();
    ready = false;
    setPad(1);
    const before = snapshot();
    const synth = voice(1);
    synth.triggerAttack('C4');
    synth.triggerRelease();
    vi.advanceTimersByTime(400);
    expect(jam).not.toHaveBeenCalled();
    expect(snapshot()).toBe(before);
    ready = true;
    vi.advanceTimersByTime(60);
    expect(played()).toEqual([4]);
    vi.advanceTimersByTime(250);
    expect(jamOff).toHaveBeenCalledTimes(1);
  });
});
