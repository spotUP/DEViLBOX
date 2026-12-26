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

import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useUpRoughTingStore } from '@stores/useUpRoughTingStore';
import { UP_ROUGH_TING_PARAMS } from '@engine/upRoughTing/upRoughTingParams';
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
  useUpRoughTingStore.setState({ pads: {} });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); engine.synth = undefined; });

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
    press('Group Bass');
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
    synth.sounding = [0, 1 << 4, 0, 0]; // a pad of another group: no light in this one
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
});
