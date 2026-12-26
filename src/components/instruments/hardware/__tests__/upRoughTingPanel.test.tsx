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

import { useInstrumentStore } from '@stores/useInstrumentStore';
import { notify } from '@stores/useNotificationStore';
import type { TingPack } from '@engine/upRoughTing/upRoughTingPacks';
import { useUpRoughTingStore } from '@stores/useUpRoughTingStore';
import { UP_ROUGH_TING_PARAMS } from '@engine/upRoughTing/upRoughTingParams';
import { TING_SCALES, tingKeys } from '@engine/upRoughTing/upRoughTingKit';
import { routeParameterToEngine } from '@/midi/performance/parameterRouter';
import type { InstrumentConfig } from '@typedefs/instrument';
import { UpRoughTingPanel } from '../up-rough-ting/UpRoughTingPanel';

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
const openPack = async (count: number): Promise<TingPack> => {
  const pack: TingPack = {
    name: 'tones', pak: false, presets: [], projects: [], notices: [], close: vi.fn(),
    sounds: Array.from({ length: count }, (_, i) => ({ name: `tone ${i + 1}`, rate: 22050, channels: 1 as const, bits: 16, frames: 100 })),
    read: (i) => new Int16Array(100).fill(i + 1),
  };
  packs.next = pack;
  const before = useUpRoughTingStore.getState().packs[ID];
  fireEvent.change(screen.getByLabelText('Sample or pack file'), { target: { files: [{ name: 'tones.zip', arrayBuffer: async () => new ArrayBuffer(0) }] } });
  await waitFor(() => expect(useUpRoughTingStore.getState().packs[ID]).not.toBe(before));
  return pack;
};

/** What the panel uses of the synth. */
const fakeSynth = () => ({ sounding: [0, 0, 0, 0] as readonly number[], onSounding: null as (() => void) | null, applyConfig: vi.fn(), triggerAttack: vi.fn(), triggerRelease: vi.fn() });

describe('Up Rough Ting panel', () => {
  it('turns all 54 pad, group and master controls from the front', () => {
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
    pages('Edit', 6); pages('Chop', 1); pages('Tempo', 1); pages('Output', 4); pages('Effect', 8);
    press('Sound'); move(/^Knob X/); move(/^Knob Y/);
    if (stored().master?.[0]?.effect) turned.add('master.effect');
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
    expect(all).toHaveLength(54);
  });

  it('the voice section: preset, sample, level, handle, shake, input gain, play and microphone reach the store or the synth', async () => {
    const synth = { ...fakeSynth(), voicePlaying: 0, microphoneOpen: false, onVoice: null, voicePlay: vi.fn(), openMicrophone: vi.fn(async () => {}), closeMicrophone: vi.fn() };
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
    expect(screen.getByText('2 of 2 sounds')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Find a sound by name or number'), { target: { value: 'tw' } });
    expect(screen.getByText('1 of 2 sounds')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Find a sound by name or number'), { target: { value: '2' } });
    press('Hear 27 two');
    await waitFor(() => expect(synth.triggerAttack).toHaveBeenCalledWith('C2', undefined, 0.8));
    // the synth has the sound before the pad plays it
    expect(synth.applyConfig.mock.invocationCallOrder[0]).toBeLessThan(synth.triggerAttack.mock.invocationCallOrder[0]);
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
    const lit = (what: string): (string | null)[] => [...container.querySelectorAll(`[data-ting-display] [data-${what}][data-lit="true"]`)].map((e) => e.getAttribute(`data-${what}`));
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
    const pack = await openPack(13);
    // pad 0 holds a sound, so eleven pads were empty and two tones found none
    await waitFor(() => expect(warned).toHaveBeenCalledWith(expect.stringMatching(/^2 sounds of the pack found no empty pad in group A Drums: tone 12, tone 13\. Press Sound twice for the list/)));
    first.unmount();
    expect(pack.close).not.toHaveBeenCalled();
    render(<UpRoughTingPanel instrumentId={ID} />);
    press('Sound');
    expect(screen.getByText('14 of 14 sounds')).toBeTruthy();
    fireEvent.click(screen.getByText('tone 13'));
    expect(stored().sounds?.some((s) => s.name === 'tone 13')).toBe(true);
    useInstrumentStore.setState({ instruments: [] });
    expect(pack.close).toHaveBeenCalledTimes(1);
    expect(useUpRoughTingStore.getState().packs[ID]).toBeUndefined();
  });

  it('a pack on a full group goes to the next group, the front follows and the message names both groups', async () => {
    const warned = vi.spyOn(notify, 'warning').mockImplementation(() => '');
    const [instrument] = useInstrumentStore.getState().instruments;
    const pad = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i, { sound: 1 }]));
    useInstrumentStore.setState({ instruments: [{ ...instrument, upRoughTing: { ...instrument.upRoughTing, pad } }] });
    render(<UpRoughTingPanel instrumentId={ID} />);
    await openPack(2);
    await waitFor(() => expect(useUpRoughTingStore.getState().pads[ID]).toBe(12));
    expect(warned).toHaveBeenCalledWith('Group A Drums is full: the pack is on group B Bass.');
    expect(screen.getByRole('button', { name: 'Group B Bass' }).getAttribute('aria-pressed')).toBe('true');
    expect(stored().pad?.[12]?.sound).toBeGreaterThan(1);
    expect(stored().pad?.[0]?.sound).toBe(1);
  });

  it('marks the chosen pad, and lights the pads the synth says are sounding', async () => {
    const synth = fakeSynth();
    engine.synth = synth;
    const { container } = render(<UpRoughTingPanel instrumentId={ID} />);
    expect(container.querySelector('[data-chosen-pad]')?.getAttribute('data-chosen-pad')).toBe('Dot');
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Pad 7' }));
    fireEvent.pointerUp(screen.getByRole('button', { name: 'Pad 7' }));
    expect(container.querySelector('[data-chosen-pad]')?.getAttribute('data-chosen-pad')).toBe('7');
    await waitFor(() => expect(synth.onSounding).toBeTruthy());
    const dark = container.querySelector('svg')!.innerHTML;
    synth.sounding = [1 << 4, 0, 0, 0];
    act(() => synth.onSounding!());
    const lit = container.querySelector('svg')!.innerHTML;
    expect(lit).not.toBe(dark);
    const lamps = (): (string | null)[] => [...container.querySelectorAll('[data-sounding][data-lit="true"]')].map((e) => e.getAttribute('data-sounding'));
    expect([lamps(), container.querySelectorAll('[data-pad][data-lit="true"]').length]).toEqual([['Drums'], 1]);
    synth.sounding = [0, 1 << 4, 0, 0]; // a pad of another group: no pad lights in this one, only the lamp of that group on the display
    act(() => synth.onSounding!());
    expect([lamps(), container.querySelectorAll('[data-pad][data-lit="true"]').length]).toEqual([['Bass'], 0]);
    synth.sounding = [0, 0, 0, 0];
    act(() => synth.onSounding!());
    expect(container.querySelector('svg')!.innerHTML).toBe(dark);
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
