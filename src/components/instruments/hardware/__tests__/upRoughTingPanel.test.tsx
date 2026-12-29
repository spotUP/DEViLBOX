/** The front on a stored instrument: every control reaches the store, by hand and by MIDI, and a pad plays its note. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const engine = vi.hoisted(() => ({ attack: vi.fn(), release: vi.fn(), synth: undefined as unknown }));
vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => ({
    ensureInstrumentReady: async () => {}, triggerNoteAttack: engine.attack, triggerNoteRelease: engine.release,
    getInstrument: () => engine.synth, instruments: new Map(), invalidateInstrument: () => {},
  }),
}));

// a pack file opens as the pack of made tones the test names: the wasm reader has its own tests
const packs = vi.hoisted(() => ({ next: null as unknown }));
vi.mock('@engine/upRoughTing/upRoughTingPacks', async (actual) => ({ ...(await actual<typeof import('@engine/upRoughTing/upRoughTingPacks')>()), openTingPack: async () => packs.next }));

const kits = vi.hoisted(() => ({ file: vi.fn(async () => ({ bytes: new Uint8Array(4), notices: ['Swing is left out.'] })), saved: vi.fn() }));
vi.mock('@engine/upRoughTing/upRoughTingKitFile', () => ({ tingKitFile: kits.file }));
vi.mock('@components/dialogs/coverDesigner/coverExport', () => ({ downloadBlob: kits.saved }));

import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useTrackerStore } from '@stores/useTrackerStore';
import { useTransportStore } from '@stores/useTransportStore';
import { useHistoryStore } from '@stores/useHistoryStore';
import { notify } from '@stores/useNotificationStore';
import type { TingPack } from '@engine/upRoughTing/upRoughTingPacks';
import { useUpRoughTingStore } from '@stores/useUpRoughTingStore';
import { UP_ROUGH_TING_PARAMS } from '@engine/upRoughTing/upRoughTingParams';
import { TING_SCALES, tingKeys } from '@engine/upRoughTing/upRoughTingKit';
import { routeParameterToEngine } from '@/midi/performance/parameterRouter';
import type { InstrumentConfig } from '@typedefs/instrument';
import { UpRoughTingPanel } from '../up-rough-ting/UpRoughTingPanel';
import { UpRoughTingLogo } from '@components/ui/UpRoughTingLogo';

const ID = 1;
const SOUND = { number: 1, name: 'one', rate: 22050, channels: 1 as const, pcm: btoa('\0'.repeat(300)) };
const stored = () => useInstrumentStore.getState().instruments.find((i) => i.id === ID)!.upRoughTing!;
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const slider = (name: RegExp) => screen.getByRole('slider', { name });

beforeEach(() => {
  const instrument = { id: ID, name: 'Ting', type: 'synth', synthType: 'UpRoughTing', effects: [], volume: 0, pan: 0, upRoughTing: { pad: { 0: { sound: 1 } }, sounds: [SOUND] } };
  useInstrumentStore.setState({ instruments: [instrument as unknown as InstrumentConfig], currentInstrumentId: ID });
  useUpRoughTingStore.setState({ pads: {}, packs: {} });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); engine.synth = undefined; });

/** A pack of `count` made tones, and the file input opens it. */
const openPack = async (count: number, read: TingPack['read'] = (i) => new Int16Array(100).fill(i + 1), tempo?: number): Promise<TingPack> => {
  const pack: TingPack = {
    name: 'tones', pak: false, presets: [], projects: [], notices: [], close: vi.fn(),
    sounds: Array.from({ length: count }, (_, i) => ({ name: `tone ${i + 1}`, rate: 22050, channels: 1 as const, bits: 16, frames: 100, ...(tempo && { tempo, followsTempo: true }) })),
    read,
  };
  packs.next = pack;
  const before = useUpRoughTingStore.getState().packs[ID];
  fireEvent.change(screen.getByLabelText('Sample or pack file'), { target: { files: [{ name: 'tones.zip', arrayBuffer: async () => new ArrayBuffer(0) }] } });
  await waitFor(() => expect(useUpRoughTingStore.getState().packs[ID]).not.toBe(before));
  return pack;
};

/** What the panel uses of the synth. */
const fakeSynth = () => ({ sounding: [0, 0, 0, 0] as readonly number[], waiting: [0, 0, 0, 0] as readonly number[], watchers: new Set<() => void>(), applyConfig: vi.fn(), triggerAttack: vi.fn(), songAttack: vi.fn(), releaseNote: vi.fn(), triggerRelease: vi.fn() });

describe('Up Rough Ting panel', () => {
  it('turns every pad, group and master control from the front', () => {
    render(<UpRoughTingPanel instrumentId={ID} />);
    const turned = new Set<string>();
    const move = (name: RegExp): void => {
      const before = stored();
      for (const key of ['ArrowUp', 'ArrowDown', 'Home', 'End']) {
        fireEvent.keyDown(slider(name), { key });
        const now = stored();
        for (const block of ['pad', 'group', 'master'] as const) for (const { key: k } of UP_ROUGH_TING_PARAMS[block]) {
          if (now[block]?.[0]?.[k] !== before[block]?.[0]?.[k]) turned.add(`${block}.${k}`);
        }
      }
    };
    const pages = (mode: string, count: number): void => {
      press(mode);
      for (let i = 0; i < count; i++) { move(/^Knob X/); move(/^Knob Y/); press('Plus'); }
    };
    move(/Volume/);
    pages('Edit', 6); pages('Chop', 1);
    const bpm = useTransportStore.getState().bpm;
    press('Tempo'); move(/^Knob X/);
    // the tempo is the song's: the knob turns that one
    if (useTransportStore.getState().bpm !== bpm) turned.add('master.tempo');
    act(() => useTransportStore.getState().setBPM(bpm));
    pages('Output', 4); pages('Effect', 8);
    press('Sound'); move(/^Knob X/); move(/^Knob Y/);
    if (stored().master?.[0]?.effect) turned.add('master.effect');
    // the box view's one choice sets exactly that effect's bit
    if (stored().master?.[0]?.effects === 1 << (stored().master![0].effect - 1)) turned.add('master.effects');
    for (const pad of ['7', '8', '9', '4', '5', '6', '1', '2', '3', 'Dot', '0', 'Enter']) {
      press('Fader');
      fireEvent.click(screen.getByRole('button', { name: new RegExp(`^Pad ${pad}: fader moves`) }));
      move(/^Fader/);
    }
    if (stored().group?.[0]?.faderTarget) turned.add('group.faderTarget');
    press('Minus');
    if (stored().pad?.[0]?.sound === 0) turned.add('pad.sound');
    const all = (['pad', 'group', 'master'] as const).flatMap((b) => UP_ROUGH_TING_PARAMS[b].map((p) => `${b}.${p.key}`));
    expect(all.filter((k) => !turned.has(k))).toEqual([]);
    expect(all.length).toBeGreaterThan(0);
  });

  it('the voice section: preset, sample, level, handle, shake, input gain, play and microphone reach the store or the synth', async () => {
    const synth = { ...fakeSynth(), voicePlaying: 0, microphoneOpen: false, voicePlay: vi.fn(), openMicrophone: vi.fn(async () => {}), closeMicrophone: vi.fn() };
    engine.synth = synth;
    const preset = { position: 1, name: 'Echo', comment: '', rows: [{ effect: 'DELAY', values: { time: 0.5 } }], handle: { row: 0, param: 'time', depth: 0.2 } };
    useUpRoughTingStore.getState().setVoicePresets(ID, [preset]);
    render(<UpRoughTingPanel instrumentId={ID} />);
    expect(synth.openMicrophone).not.toHaveBeenCalled(); // asked only at the press
    press('Voice Preset: Off');
    expect(stored().voice).toMatchObject({ name: 'Echo', values: { preset: 2 }, rows: [{ effect: 8, values: { 0: 5000 } }], handle: { row: 0, param: 0, depth: 2000 } });
    press('Voice Preset: 2');
    expect(stored().voice?.rows).toBeUndefined();
    press('Voice Sample: 1');
    expect(stored().voice?.values?.slot).toBe(2);
    fireEvent.keyDown(slider(/Voice Level/), { key: 'Home' });
    fireEvent.keyDown(slider(/^Handle$/), { key: 'End' });
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Shake' }));
    expect(stored().voice?.values).toMatchObject({ level: 0, handle: 10000, shake: 10000 });
    fireEvent.pointerUp(screen.getByRole('button', { name: 'Shake' }));
    expect(stored().voice?.values?.shake).toBe(0);
    press('Main');
    fireEvent.keyDown(slider(/^Knob X/), { key: 'End' });
    fireEvent.keyDown(slider(/^Knob Y/), { key: 'End' });
    expect(stored().voice?.values).toMatchObject({ inputGain: 255, inputSend: 255 });
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Play Voice Sample' }));
    press('Microphone');
    await waitFor(() => expect(synth.openMicrophone).toHaveBeenCalledTimes(1));
    expect(synth.voicePlay).toHaveBeenCalledWith(true);
    // by MIDI: a control, a value of the chain, the preset and the play button
    press('Voice Preset: Off');
    routeParameterToEngine('upRoughTing.voice.lfoShape', 1, ID);
    routeParameterToEngine('upRoughTing.voice.0.echo', 0.5, ID);
    routeParameterToEngine('upRoughTing.voice.play', 0, ID);
    await waitFor(() => expect(stored().voice).toMatchObject({ values: { lfoShape: 3 }, rows: [{ values: { 5: 5000 } }] }));
    await waitFor(() => expect(synth.voicePlay).toHaveBeenCalledWith(false));
    routeParameterToEngine('upRoughTing.voice.preset', 0, ID);
    await waitFor(() => expect(stored().voice?.rows).toBeUndefined());
  });

  it('a pad plays its own note in the chosen group and lets it go', async () => {
    render(<UpRoughTingPanel instrumentId={ID} />);
    press('Group B Bass');
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Pad Dot' }));
    // Bass starts at note 48, and the dot is the lowest pad
    await waitFor(() => expect(engine.attack).toHaveBeenCalledWith(ID, 'C3', expect.anything(), 0.8, expect.anything()));
    fireEvent.pointerUp(screen.getByRole('button', { name: 'Pad Dot' }));
    expect(engine.release).toHaveBeenCalledWith(ID, 'C3', expect.anything(), expect.anything());
    expect(useUpRoughTingStore.getState().pads[ID]).toBe(12);
  });

  it('a MIDI knob turns the chosen pad, its group and the master', async () => {
    useUpRoughTingStore.getState().choosePad(ID, 14);
    routeParameterToEngine('upRoughTing.pad.attack', 1, ID);
    routeParameterToEngine('upRoughTing.group.level', 0, ID);
    routeParameterToEngine('upRoughTing.master.volume', 0, ID);
    await waitFor(() => {
      expect(stored().pad?.[14]?.attack).toBe(255);
      expect(stored().group?.[1]?.level).toBe(0);
      expect(stored().master?.[0]?.volume).toBe(0);
    });
    expect(stored().sounds).toHaveLength(1);
  });

  it('Sound opens the list: find a sound, hear it on the chosen pad through the synth, and Cancel puts the pad back', async () => {
    const synth = fakeSynth();
    engine.synth = synth;
    const [instrument] = useInstrumentStore.getState().instruments;
    useInstrumentStore.setState({ instruments: [{ ...instrument, upRoughTing: { ...instrument.upRoughTing, sounds: [SOUND, { ...SOUND, number: 27, name: 'two' }] } }] });
    render(<UpRoughTingPanel instrumentId={ID} />);
    press('Sound');
    expect(screen.getByText('14 of 14 sounds')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Find a sound by name or number'), { target: { value: 'tw' } });
    expect(screen.getByText('2 of 14 sounds')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Find a sound by name or number'), { target: { value: '2' } });
    press('Hear 27 two');
    await waitFor(() => expect(synth.songAttack).toHaveBeenCalledWith('C2', undefined, 0.8, undefined, -1));
    // the synth has the sound before the pad plays it
    expect(synth.applyConfig.mock.invocationCallOrder[0]).toBeLessThan(synth.songAttack.mock.invocationCallOrder[0]);
    expect(synth.applyConfig.mock.calls[0][0].pad[0].sound).toBe(27);
    expect(stored().pad?.[0]?.sound).toBe(27);
    press('Cancel');
    expect(stored().pad?.[0]?.sound).toBe(1);
    expect(screen.queryByText(/sounds$/)).toBeNull();

    press('Sound');
    press('Hear 27 two');
    press('Use this sound');
    expect(stored().pad?.[0]?.sound).toBe(27);
  });

  it('the list gives a synth sound: the pad becomes a synth pad, Cancel puts the sample pad back, and a MIDI knob turns the preset of the pad', async () => {
    const synth = fakeSynth();
    engine.synth = synth;
    render(<UpRoughTingPanel instrumentId={ID} />);
    press('Sound');
    press('Hear 1002 Wide Lead');
    await waitFor(() => expect(synth.songAttack).toHaveBeenCalledWith('C2', undefined, 0.8, undefined, -1));
    expect(synth.applyConfig.mock.calls[0][0].pad[0]).toMatchObject({ source: 1, synthPreset: 3, sound: 1 });
    press('Cancel');
    expect(stored().pad?.[0]).toEqual({ sound: 1 });

    press('Sound');
    press('Hear 1002 Wide Lead');
    press('Use this sound');
    expect(stored().pad?.[0]).toMatchObject({ source: 1, synthPreset: 3 });
    routeParameterToEngine('upRoughTing.synth.cutoff', 0);
    await waitFor(() => expect(stored().synth?.[2]?.cutoff).toBe(0));
    // a control without use stays as it is
    routeParameterToEngine('upRoughTing.synth.wavePosition', 1);
    await new Promise((done) => setTimeout(done, 50));
    expect(stored().synth?.[2]?.wavePosition).toBeUndefined();

    // a sample from the same list makes it a sample pad again
    press('Sound');
    press('Hear 1 one');
    press('Use this sound');
    expect(stored().pad?.[0]?.source ?? 0).toBe(0);
  });

  it('Cancel of the list keeps a knob turned meanwhile, and hearing never stops the loops that run', async () => {
    const synth = fakeSynth();
    engine.synth = synth;
    render(<UpRoughTingPanel instrumentId={ID} />);
    await openPack(1);
    await waitFor(() => expect(stored().sounds).toHaveLength(2));
    const own = stored().pad?.[0]?.sound;
    press('Sound');
    press('Hear 1 one');
    await waitFor(() => expect(synth.songAttack).toHaveBeenCalledTimes(1));
    routeParameterToEngine('upRoughTing.pad.attack', 1, ID);
    routeParameterToEngine('upRoughTing.master.volume', 0, ID);
    await waitFor(() => expect(stored().master?.[0]?.volume).toBe(0));
    press('Cancel');
    expect(stored().pad?.[0]).toMatchObject({ sound: own, attack: 255 });
    expect(stored().master?.[0]?.volume).toBe(0);
    expect(stored().sounds).toHaveLength(2);
    // a release without a note ends every loop; the list lets go only the pad it played
    expect(synth.releaseNote.mock.calls).toEqual([['C2', undefined, -1]]);
    expect(synth.triggerRelease).not.toHaveBeenCalled();
  });

  it('one Undo brings the kit back after a pack or a project, Redo loads it again, and the history holds no copy of the samples', async () => {
    useHistoryStore.setState({ undoStack: [], redoStack: [] });
    useTransportStore.setState({ bpm: 120 });
    engine.synth = fakeSynth();
    render(<UpRoughTingPanel instrumentId={ID} />);
    const before = useInstrumentStore.getState().instruments[0];
    const pack = await openPack(48, undefined, 100);
    await waitFor(() => expect(stored().sounds).toHaveLength(48));
    const loaded = stored(), { undoStack } = useHistoryStore.getState();
    expect(undoStack).toHaveLength(1);
    expect(undoStack[0].tempo).toEqual({ before: 120, after: useTransportStore.getState().bpm });
    expect(undoStack[0].instruments![0].before).toBe(before);
    expect(undoStack[0].instruments![0].after!.upRoughTing!.sounds).toBe(loaded.sounds);

    act(() => useTrackerStore.getState().undoEdit());
    expect(stored().sounds).toEqual([SOUND]);
    expect(stored().pad).toEqual({ 0: { sound: 1 } });
    // number 1 is the old sound again, so the open pack gives its own first sound another number
    expect(useUpRoughTingStore.getState().packs[ID].numbers).not.toContain(1);
    act(() => useTrackerStore.getState().redoEdit());
    expect(stored().sounds).toEqual(loaded.sounds);
    expect(stored().pad).toEqual(loaded.pad);

    pack.projects.push({ name: 'P1', other: 0, pads: [{ pad: 0, sound: 1 }] });
    act(() => { const open = useUpRoughTingStore.getState().packs[ID]; useUpRoughTingStore.getState().setPack(ID, { ...open }); });
    press('Open project');
    expect(stored().pad).not.toEqual(loaded.pad);
    act(() => useTrackerStore.getState().undoEdit());
    expect(stored().pad).toEqual(loaded.pad);
    expect(stored().sounds).toEqual(loaded.sounds);
  });

  it('Use this sound puts the sound on a chosen pad of groups B, C and D, also a sound of the open pack', async () => {
    localStorage.clear();
    engine.synth = fakeSynth();
    const { container } = render(<UpRoughTingPanel instrumentId={ID} />);
    await openPack(3);
    await waitFor(() => expect(stored().pad?.[2]?.sound).toBe(3));
    fireEvent.click(screen.getByRole('tab', { name: 'Desktop view' }));
    for (const pad of [12, 25, 38]) {
      fireEvent.pointerDown(container.querySelector(`[role="button"][data-pad="${pad}"]`)!);
      fireEvent.pointerUp(container.querySelector(`[role="button"][data-pad="${pad}"]`)!);
      press('Sound list of this pad');
      press('Hear 2 tone 2');
      press('Use this sound');
      expect(stored().pad?.[pad]?.sound, `pad ${pad}`).toBe(2);
    }
    expect([0, 1, 2].map((p) => stored().pad?.[p]?.sound)).toEqual([1, 2, 3]);
    localStorage.clear();
  });

  it('a click on a row of the list chooses that sound, like Hear', async () => {
    engine.synth = fakeSynth();
    const [instrument] = useInstrumentStore.getState().instruments;
    useInstrumentStore.setState({ instruments: [{ ...instrument, upRoughTing: { ...instrument.upRoughTing, sounds: [SOUND, { ...SOUND, number: 27, name: 'two' }] } }] });
    render(<UpRoughTingPanel instrumentId={ID} />);
    press('Sound');
    fireEvent.click(screen.getByText('two'));
    expect(stored().pad?.[0]?.sound).toBe(27);
    expect(screen.getByText('two').closest('tr')?.className).toContain('bg-dark-bgActive');
    press('Hear 1 one'); // the button is one choice, not two
    expect(stored().pad?.[0]?.sound).toBe(1);
    press('Use this sound');
    expect(stored().pad?.[0]?.sound).toBe(1);
  });

  it('shows the Group heading and names the four groups by letter and name, on the keys and on the display', () => {
    render(<UpRoughTingPanel instrumentId={ID} />);
    expect(screen.getByText('Group').tagName).toBe('text');
    for (const name of ['A Drums', 'B Bass', 'C Chords', 'D Shots']) expect(screen.getByRole('button', { name: `Group ${name}` }).textContent).toContain(name);
    press('Group C Chords');
    expect(screen.getByRole('status', { name: 'Display' }).textContent).toContain('C Chords');
  });

  it('the drawn display follows the instrument: group, pad, sound, mode, levels and marks', () => {
    const { container } = render(<UpRoughTingPanel instrumentId={ID} />);
    // of the marks, the ones this test moves; the marks of the pattern, undo, compressor, synth, loop, stretch and channels are in upRoughTingBoxCombinations.test.tsx
    const moved = ['recording', 'playing', 'loaded', 'noSoundYet', 'keys', 'fine', 'choosingTarget'];
    const lit = (what: string): (string | null)[] => [...container.querySelectorAll(`[data-ting-display] [data-${what}][data-lit="true"]`)].map((e) => e.getAttribute(`data-${what}`)).filter((name) => what !== 'mark' || moved.includes(name ?? ''));
    const digits = (): number[] => [...container.querySelectorAll('[data-digit]')].map((d) => d.querySelectorAll('polygon[data-lit="true"]').length);
    // pad 0 of group A (the key Dot, ninth on the front) holds sound 1
    expect([lit('group'), lit('mode'), lit('readout'), lit('mark')]).toEqual([['Drums'], ['Sound'], ['Sound'], ['loaded']]);
    expect(digits()).toEqual([0, 0, 0, 2]);
    expect(container.querySelector('[data-pad][data-chosen="true"]')?.getAttribute('data-pad')).toBe('9');
    // another group: its mark, and its pad is empty, so no sound mark and two dashes
    press('Group B Bass');
    expect([lit('group'), lit('mark')]).toEqual([['Bass'], []]);
    expect(digits()).toEqual([0, 0, 1, 1]);
    // the level bars are the Level the group is set to, moved by the fader
    const steps = (): string | null | undefined => container.querySelector('[data-level="Bass"]')?.getAttribute('data-steps');
    const before = steps();
    for (let i = 0; i < 40; i++) fireEvent.keyDown(slider(/^Fader: Level/), { key: 'ArrowDown', shiftKey: true });
    expect(steps()).toBe('0');
    expect(before).not.toBe('0');
    // another mode: its word, what the digits count, the page marks, and the mark of a key
    press('Tempo');
    expect([lit('mode'), lit('readout')]).toEqual([['Tempo'], ['BPM']]);
    expect(digits().some((n) => n > 0)).toBe(true);
    press('Edit');
    expect([lit('mode'), lit('page')]).toEqual([['Edit'], ['0']]);
    press('Plus');
    expect(lit('page')).toEqual(['1']);
    press('Fine');
    expect(lit('mark')).toEqual(['fine']);
    // a sound chosen from the list is on the digits and lights the sound mark
    press('Group A Drums'); press('Sound'); press('Sound');
    fireEvent.click(screen.getByText('one'));
    press('Use this sound');
    expect(lit('mark')).toEqual(['loaded', 'fine']);
    expect(digits()).toEqual([0, 0, 0, 2]);
  });

  it('a pack with more sounds than pads: the sounds left out stay in the list after the panel was closed, until the instrument is deleted', async () => {
    const warned = vi.spyOn(notify, 'warning').mockImplementation(() => '');
    const first = render(<UpRoughTingPanel instrumentId={ID} />);
    const pack = await openPack(50);
    await waitFor(() => expect(warned).toHaveBeenCalledWith(expect.stringMatching(/^2 sounds of the pack found no pad, all 48 are in use: tone 49, tone 50\. Press Sound twice for the list/)));
    first.unmount();
    expect(pack.close).not.toHaveBeenCalled();
    render(<UpRoughTingPanel instrumentId={ID} />);
    press('Sound');
    expect(screen.getByText('62 of 62 sounds')).toBeTruthy();
    fireEvent.click(screen.getByText('tone 50'));
    expect(stored().sounds?.some((s) => s.name === 'tone 50')).toBe(true);
    useInstrumentStore.setState({ instruments: [] });
    expect(pack.close).toHaveBeenCalledTimes(1);
    expect(useUpRoughTingStore.getState().packs[ID]).toBeUndefined();
  });

  it('a pack replaces every pad, ends what sounds and chooses the first pad; a pack that cannot be read changes nothing', async () => {
    const failed = vi.spyOn(notify, 'error').mockImplementation(() => '');
    const synth = fakeSynth();
    engine.synth = synth;
    const [instrument] = useInstrumentStore.getState().instruments;
    const pad = Object.fromEntries(Array.from({ length: 48 }, (_, i) => [i, { sound: 1, pan: 5 }]));
    useInstrumentStore.setState({ instruments: [{ ...instrument, upRoughTing: { ...instrument.upRoughTing, pad } }] });
    useUpRoughTingStore.setState({ pads: { [ID]: 14 } });
    render(<UpRoughTingPanel instrumentId={ID} />);
    const before = stored();
    await openPack(2, () => { throw new Error('tone 2 is damaged'); });
    await waitFor(() => expect(failed).toHaveBeenCalledWith('tone 2 is damaged'));
    expect(stored()).toBe(before);
    expect(synth.triggerRelease).not.toHaveBeenCalled();
    await openPack(2);
    await waitFor(() => expect(stored().pad).toEqual({ 0: { sound: 1 }, 1: { sound: 2 } }));
    expect(stored().sounds?.map((s) => s.name)).toEqual(['tone 1', 'tone 2']);
    expect(synth.triggerRelease).toHaveBeenCalledTimes(1);
    expect(useUpRoughTingStore.getState().pads[ID]).toBe(0);
    expect(screen.getByRole('button', { name: 'Group A Drums' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('a pack sets the tempo of a song without notes, so its loops keep their pitch; a song with notes keeps its tempo and the shift is told', async () => {
    const warned = vi.spyOn(notify, 'warning').mockImplementation(() => '');
    const song = (note: number) => useTrackerStore.setState({ patterns: [{ channels: [{ rows: [{ note }] }] }] } as unknown as Partial<ReturnType<typeof useTrackerStore.getState>>);
    const before = useTrackerStore.getState().patterns;
    render(<UpRoughTingPanel instrumentId={ID} />);
    song(0);
    useTransportStore.setState({ bpm: 125 });
    await openPack(2, undefined, 85);
    await waitFor(() => expect(useTransportStore.getState().bpm).toBe(85));
    expect(warned).not.toHaveBeenCalled();
    song(49);
    useTransportStore.setState({ bpm: 125 });
    await openPack(2, undefined, 85);
    await waitFor(() => expect(warned).toHaveBeenCalledWith(expect.stringMatching(/loops play 7 semitones higher/)));
    expect(useTransportStore.getState().bpm).toBe(125);
    useTrackerStore.setState({ patterns: before });
  });

  it('marks the chosen pad, and lights the pads the synth says are sounding', async () => {
    const synth = fakeSynth();
    engine.synth = synth;
    const { container } = render(<UpRoughTingPanel instrumentId={ID} />);
    expect(container.querySelector('[data-chosen-pad]')?.getAttribute('data-chosen-pad')).toBe('Dot');
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Pad 7' }));
    fireEvent.pointerUp(screen.getByRole('button', { name: 'Pad 7' }));
    expect(container.querySelector('[data-chosen-pad]')?.getAttribute('data-chosen-pad')).toBe('7');
    await waitFor(() => expect(synth.watchers.size).toBe(1));
    const dark = container.querySelector('svg')!.innerHTML;
    synth.sounding = [1 << 4, 0, 0, 0];
    act(() => synth.watchers.forEach((tell) => tell()));
    const lit = container.querySelector('svg')!.innerHTML;
    expect(lit).not.toBe(dark);
    const lamps = (): (string | null)[] => [...container.querySelectorAll('[data-sounding][data-lit="true"]')].map((e) => e.getAttribute('data-sounding'));
    expect([lamps(), container.querySelectorAll('[data-pad][data-lit="true"]').length]).toEqual([['Drums'], 1]);
    synth.sounding = [0, 1 << 4, 0, 0]; // a pad of another group: no pad lights in this one, only the lamp of that group on the display
    act(() => synth.watchers.forEach((tell) => tell()));
    expect([lamps(), container.querySelectorAll('[data-pad][data-lit="true"]').length]).toEqual([['Bass'], 0]);
    synth.sounding = [0, 0, 0, 0];
    act(() => synth.watchers.forEach((tell) => tell()));
    expect(container.querySelector('svg')!.innerHTML).toBe(dark);
  });

  it('the lights of one panel stay live after a second panel of the instrument closes', () => {
    const synth = fakeSynth();
    engine.synth = synth;
    const first = render(<UpRoughTingPanel instrumentId={ID} />), second = render(<UpRoughTingPanel instrumentId={ID} />);
    const lit = (panel: typeof first): number => panel.container.querySelectorAll('[data-pad][data-lit="true"]').length;
    const sound = (bits: number): void => { synth.sounding = [bits, 0, 0, 0]; act(() => synth.watchers.forEach((tell) => tell())); };
    sound(1 << 4);
    expect([lit(first), lit(second)]).toEqual([1, 1]);
    second.unmount();
    sound(0);
    expect(lit(first)).toBe(0);
    first.unmount();
    expect(synth.watchers.size).toBe(0);
  });

  it('Tempo shows and turns the tempo of the song, which is the one the synth plays', () => {
    act(() => useTransportStore.setState({ bpm: 125, beatTicks: 24 }));
    render(<UpRoughTingPanel instrumentId={ID} />);
    press('Tempo');
    const said = () => document.body.textContent!;
    expect(said()).toContain('Tempo 125.0');
    act(() => useTransportStore.setState({ bpm: 90 }));
    expect(said()).toContain('Tempo 90.0');
    // speed 3: four rows are 12 ticks, so the beat is twice as fast as the BPM number
    act(() => useTransportStore.setState({ bpm: 90, beatTicks: 12 }));
    expect(said()).toContain('Tempo 180.0');
    fireEvent.keyDown(slider(/^Knob X/), { key: 'Home' });
    expect(useTransportStore.getState().bpm).toBe(20); // 40 beats a minute
    expect(said()).toContain('Tempo 40.0');
    expect(stored().master?.[0]?.tempo).toBeUndefined();
    act(() => useTransportStore.setState({ bpm: 125, beatTicks: 24 }));
  });

  it('Effect of the box view names an effect that is on, also when the desktop view switched it', () => {
    const chain = (master: Record<string, number>) => act(() => useInstrumentStore.setState((s) => ({ instruments: s.instruments.map((i) => (i.id === ID ? { ...i, upRoughTing: { ...i.upRoughTing, master: { 0: master } } } : i)) })));
    render(<UpRoughTingPanel instrumentId={ID} />);
    press('Effect');
    const said = () => document.body.textContent!;
    const name = (kind: number) => UP_ROUGH_TING_PARAMS.master.find((p) => p.key === 'effect')!.options![kind];
    chain({ effect: 0, effects: 0b110 }); // two on, none chosen in the box view
    expect(said()).not.toContain('Effect Off');
    expect(said()).toContain(`${name(2)}  X `);
    chain({ effect: 2, effects: 0b100 }); // the chosen one is off again
    expect(said()).toContain(`${name(3)}  X `);
    press('Plus');
    expect(stored().master?.[0]).toMatchObject({ effect: 4, effects: 0b1000 });
    chain({ effect: 4, effects: 0 });
    expect(said()).toContain('Effect Off');
  });

  it('the MIDI route of Tempo turns the tempo of the song and stores none', async () => {
    useTransportStore.getState().setBPM(120);
    routeParameterToEngine('upRoughTing.master.tempo', 0.25, ID); // 40 to 300 BPM
    await waitFor(() => expect(useTransportStore.getState().bpm).toBe(105));
    expect(stored().master?.[0]?.tempo).toBeUndefined();
  });

  it('the MIDI route of Main Effect sets the bits the core reads', async () => {
    useInstrumentStore.setState((s) => ({ instruments: s.instruments.map((i) => (i.id === ID ? { ...i, upRoughTing: { ...i.upRoughTing, master: { 0: { effects: 0b11 } } } } : i)) }));
    routeParameterToEngine('upRoughTing.master.effect', 3 / 7, ID);
    await waitFor(() => expect(stored().master?.[0]).toMatchObject({ effect: 3, effects: 0b100 }));
    routeParameterToEngine('upRoughTing.master.effect', 0, ID);
    await waitFor(() => expect(stored().master?.[0]).toMatchObject({ effect: 0, effects: 0 }));
  });

  it('draws the sound and the envelope of the chosen pad, and the envelope moves with Attack', async () => {
    let strokes: string[] = [], path: number[] = [];
    const context = new Proxy({} as Record<string, unknown>, {
      get: (_t, prop: string) => {
        if (prop === 'beginPath') return () => { path = []; };
        if (prop === 'moveTo' || prop === 'lineTo') return (x: number, y: number) => { path.push(Math.round(x), Math.round(y)); };
        if (prop === 'stroke' || prop === 'fill') return () => { if (path.length > 4) strokes.push(path.join()); };
        return () => {};
      },
      set: () => true,
    });
    const silent = new Proxy({} as Record<string, unknown>, { get: () => () => {}, set: () => true });
    // only the plots (full-width canvases) are recorded
    const spy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      return (this.style.width === '100%' ? context : silent) as never;
    });
    // the test page has no layout: give each plot a width
    vi.stubGlobal('ResizeObserver', class {
      cb: (entries: Array<{ contentRect: { width: number; height: number } }>) => void;
      constructor(cb: (entries: Array<{ contentRect: { width: number; height: number } }>) => void) { this.cb = cb; }
      observe() { this.cb([{ contentRect: { width: 300, height: 72 } }]); }
      disconnect() {}
    });
    try {
      render(<UpRoughTingPanel instrumentId={ID} />);
      expect(screen.getByText('Sound And Trim')).toBeTruthy();
      expect(screen.getByText('Attack And Release')).toBeTruthy();
      await waitFor(() => expect(strokes.length).toBeGreaterThan(0));
      const before = [...strokes];
      strokes = [];
      routeParameterToEngine('upRoughTing.pad.attack', 1, ID);
      await waitFor(() => { expect(stored().pad?.[0]?.attack).toBe(255); expect(strokes.length).toBeGreaterThan(0); });
      expect(strokes.some((stroke) => !before.includes(stroke))).toBe(true);
    } finally { spy.mockRestore(); vi.unstubAllGlobals(); }
  });

  it('Keys spreads the chosen pad over the twelve pads in the scale, Minus and Plus move the octave, and leaving gives the pads back', async () => {
    const synth = fakeSynth();
    engine.synth = synth;
    render(<UpRoughTingPanel instrumentId={ID} />);
    const hit = (pad: string): void => { fireEvent.pointerDown(screen.getByRole('button', { name: `Pad ${pad}` })); fireEvent.pointerUp(screen.getByRole('button', { name: `Pad ${pad}` })); };
    /** A pad held until its note started: a pad let go before the synth is ready plays nothing. */
    const sounds = async (pad: string, name: string): Promise<void> => {
      engine.attack.mockClear();
      fireEvent.pointerDown(screen.getByRole('button', { name: `Pad ${pad}` }));
      await waitFor(() => expect(engine.attack).toHaveBeenCalledWith(ID, name, expect.anything(), 0.8, expect.anything()));
      fireEvent.pointerUp(screen.getByRole('button', { name: `Pad ${pad}` }));
    };
    hit('4'); // the chosen pad: place 6 of Drums
    engine.attack.mockClear();
    // the cap on the front; the editor has a Keys toggle of the same name
    const keysCap = (): void => { fireEvent.click(screen.getAllByRole('button', { name: 'Keys' })[0]); };
    keysCap();
    expect(synth.triggerRelease, 'the loops that run go on').not.toHaveBeenCalled();
    expect(tingKeys(stored())).toMatchObject({ on: true, pad: 6, octave: 0 });
    // major, key C: the fifth step, note 67
    await sounds('5', 'G4');
    expect(useUpRoughTingStore.getState().pads[ID], 'no pad is chosen in Keys').toBe(6);
    press('Plus');
    expect(tingKeys(stored()).octave).toBe(1);
    await sounds('1', 'C5');
    fireEvent.keyDown(slider(/^Knob Y/), { key: 'End' });
    expect(tingKeys(stored()).key).toBe(11);
    routeParameterToEngine('upRoughTing.keys.scale', 1, ID);
    await waitFor(() => expect(tingKeys(stored()).scale).toBe(TING_SCALES.length - 1));
    keysCap();
    expect(tingKeys(stored()).on).toBe(false);
    await sounds('5', 'G2'); // the pad itself again: note 36 + place 7
  });
});

describe('Up Rough Ting logo', () => {
  it('has its name for a screen reader, and two logos on one page keep their own mask', () => {
    const { container } = render(<><UpRoughTingLogo /><UpRoughTingLogo /></>);
    expect(screen.getAllByRole('img', { name: 'Up Rough Ting' })).toHaveLength(2);
    const masks = [...container.querySelectorAll('mask')].map((mask) => mask.id);
    expect(masks).toHaveLength(2);
    expect(masks[0]).not.toBe(masks[1]);
    // each logo points at its own mask, never at the other one
    for (const id of masks) expect(container.querySelectorAll(`[mask="url(#${id})"]`).length).toBe(1);
  });

  it('has one Load Pack above both views: it opens the file input, names the open pack and opens a project of it', async () => {
    localStorage.clear();
    const { container } = render(<UpRoughTingPanel instrumentId={ID} />);
    const click = vi.fn();
    (screen.getByLabelText('Sample or pack file') as HTMLInputElement).click = click;
    const line = () => container.querySelector('[data-ting-pack]')!.textContent;
    expect(line()).toBe('No pack open, 1 sound stored in the instrument');
    for (const tab of ['Hardware view', 'Desktop view']) {
      fireEvent.click(screen.getByRole('tab', { name: tab }));
      expect(screen.getAllByText('Load Pack')).toHaveLength(1);
      press('Load Pack');
    }
    expect(click).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('button', { name: 'Open project' })).toBeNull();
    const pack = await openPack(3);
    expect(line()).toBe('tones');
    // a pack with a project: the bar opens it, pad 0 of the file gets sound 2 of the pack
    const open = useUpRoughTingStore.getState().packs[ID]!;
    const withProject: TingPack = { ...pack, sounds: pack.sounds.map((s, i) => ({ ...s, number: i + 1 })), projects: [{ name: 'riddim', other: 0, pads: [{ pad: 0, sound: 2 }] }] };
    act(() => useUpRoughTingStore.getState().setPack(ID, { ...open, pack: withProject }));
    press('Open project');
    expect(Object.values(stored().pad!).map((p) => p.sound).filter(Boolean)).toEqual([open.numbers[1]]);
    localStorage.clear();
  });

  it('the switch of a bank in the desktop view presses its loop pads through the note path, together', async () => {
    localStorage.clear();
    const loop = { sound: 1, playMode: 3 };
    useInstrumentStore.setState({ instruments: [{ ...useInstrumentStore.getState().instruments[0], upRoughTing: { pad: { 12: loop, 14: loop }, sounds: [SOUND] } } as unknown as InstrumentConfig] });
    render(<UpRoughTingPanel instrumentId={ID} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Desktop view' }));
    fireEvent.click(screen.getByRole('button', { name: /^Loops of B Bass on or off/ }));
    // Bass starts at note 48: pads 12 and 14, each pressed and let go
    await waitFor(() => expect(engine.release.mock.calls.map((c) => c[1])).toEqual(['C3', 'D3']));
    expect(engine.attack.mock.calls.map((c) => c[1])).toEqual(['C3', 'D3']);
    localStorage.clear();
  });

  it('shows the desktop view over the same instrument: a knob turned there is the value the hardware view shows, and the choice of view is kept', () => {
    localStorage.clear();
    const { container } = render(<UpRoughTingPanel instrumentId={ID} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Desktop view' }));
    const amplitude = () => container.querySelector('[data-row="pad.amplitude"] [role="slider"]')!;
    fireEvent.keyDown(amplitude(), { key: 'ArrowDown' });
    const set = stored().pad![0].amplitude, shown = amplitude().getAttribute('aria-valuenow');
    expect(set).toBeLessThan(100);
    // a pad of the desk plays its own note: pad 13 is note 36 + 13
    fireEvent.pointerDown(container.querySelector('[data-pad="13"]')!);
    expect(useUpRoughTingStore.getState().pads[ID]).toBe(13);
    fireEvent.pointerDown(container.querySelector('[role="button"][data-pad="0"]')!);
    fireEvent.click(screen.getByRole('tab', { name: 'Hardware view' }));
    expect(container.querySelector('[data-row="pad.amplitude"]')).toBeNull();
    expect(stored().pad![0].amplitude).toBe(set);
    fireEvent.click(screen.getByRole('tab', { name: 'Desktop view' }));
    expect(amplitude().getAttribute('aria-valuenow')).toBe(shown);
    cleanup();
    // a new panel opens in the view chosen last
    const again = render(<UpRoughTingPanel instrumentId={ID} />);
    expect(again.container.querySelector('[data-row="pad.amplitude"]')).not.toBeNull();
    localStorage.clear();
  });
});

describe('Up Rough Ting panel: Chop to Pads', () => {
  it('fills the pads after the chosen one from the desktop view, and one Undo brings them all back', () => {
    useHistoryStore.setState({ undoStack: [], redoStack: [] });
    useInstrumentStore.setState((s) => ({ instruments: s.instruments.map((i) => ({ ...i, upRoughTing: { ...i.upRoughTing, pad: { 0: { sound: 1 }, 2: { pan: 3 }, 4: { sound: 1, pitch: 2 } } } })) }));
    render(<UpRoughTingPanel instrumentId={ID} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Desktop view' }));
    const before = stored().pad;
    fireEvent.click(screen.getByRole('button', { name: 'Chop in 4 parts' }));
    fireEvent.click(screen.getByRole('button', { name: /^Chop one in 4 equal parts/ }));
    // the sound is 150 frames
    expect(stored().pad).toEqual({
      0: { sound: 1 }, 1: { sound: 1, trimStart: 0, trimLength: 37 }, 2: { sound: 1, trimStart: 37, trimLength: 37 },
      3: { sound: 1, trimStart: 74, trimLength: 37 }, 4: { sound: 1, trimStart: 111, trimLength: 39 },
    });
    expect(useHistoryStore.getState().undoStack).toHaveLength(1);
    act(() => useTrackerStore.getState().undoEdit());
    expect(stored().pad).toEqual(before);
  });

  it('Save Amiga Kit saves the file and tells what is not in it', async () => {
    const warn = vi.spyOn(notify, 'warning');
    render(<UpRoughTingPanel instrumentId={ID} />);
    press('Save Amiga Kit');
    await waitFor(() => expect(kits.saved).toHaveBeenCalledWith(expect.any(Blob), expect.stringMatching(/\.kit$/)));
    expect(kits.file).toHaveBeenCalledWith(ID);
    expect(warn).toHaveBeenCalledWith('Swing is left out.');
  });
});
