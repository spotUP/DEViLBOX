/** OPENFW-HW-UI: Chordism and DUB-1 are in the hardware UI registry and their FM-1 panels render and edit the instrument. */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, fireEvent, screen, waitFor, act } from '@testing-library/react';
import fs from 'fs';
import path from 'path';

vi.mock('@engine/ToneEngine', () => {
  // The panel keys play through the engine's note path (usePanelKeys); `notes` is what reached it
  const notes: Array<[on: boolean, note: string]> = [];
  const engine = {
    instruments: new Map(), notes, ensureInstrumentReady: async () => undefined,
    getInstrumentKey: (id: number) => id,
    triggerNoteAttack: (_id: number, note: string) => { notes.push([true, note]); },
    triggerNoteRelease: (_id: number, note: string) => { notes.push([false, note]); },
  };
  return { getToneEngine: () => engine, ToneEngine: { getInstance: () => engine } };
});
vi.mock('@/engine/chordism/chordismPresets', () => ({
  loadChordismWasmData: () => Promise.resolve({ params: [], presets: [{ name: 'Test Preset', values: [] }] }),
}));
// The browser loader fetches public/fm1dub; the test reads the same files from disk.
vi.mock('@/engine/fm1dub/fm1dubWasm', async (orig) => {
  const m = await orig<typeof import('@/engine/fm1dub/fm1dubWasm')>();
  const dir = path.resolve(__dirname, '../../../../../public/fm1dub');
  let cached: ReturnType<typeof m.readFm1DubWasmData> | null = null;
  return {
    ...m,
    loadFm1DubWasmData: () => (cached ??= m.readFm1DubWasmData(
      fs.readFileSync(path.join(dir, 'Fm1Dub.js'), 'utf8'), fs.readFileSync(path.join(dir, 'Fm1Dub.wasm')))),
  };
});
// The DUB-1 screen module, from disk; the test keeps the instance to read the firmware's values.
const uiBox: { ui: import('@/engine/fm1dub/fm1dubUiWasm').Fm1DubUi | null } = { ui: null };
/** a ready-made set's download: from disk, as slow as a test makes it */
const setDelay: Record<string, number> = {};
vi.mock('@/engine/fm1dub/fm1dubUiWasm', async (orig) => {
  const m = await orig<typeof import('@/engine/fm1dub/fm1dubUiWasm')>();
  const dir = path.resolve(__dirname, '../../../../../public/fm1dub-ui');
  return {
    ...m,
    loadFm1DubUi: async () => (uiBox.ui = await m.createFm1DubUi(
      fs.readFileSync(path.join(dir, 'Fm1DubUI.js'), 'utf8'), fs.readFileSync(path.join(dir, 'Fm1DubUI.wasm')))),
    loadFm1DubReadySets: async () => JSON.parse(fs.readFileSync(path.join(dir, 'sets/sets.json'), 'utf8')),
    fetchFm1DubReadySet: async (file: string) => {
      await new Promise(done => setTimeout(done, setDelay[file] ?? 0));
      return new Uint8Array(fs.readFileSync(path.join(dir, 'sets', file)));
    },
  };
});
// The K-WASUB engine data (presets) and screen module, from disk the same way.
vi.mock('@/engine/kwasub/kwasubWasm', async (orig) => {
  const m = await orig<typeof import('@/engine/kwasub/kwasubWasm')>();
  const dir = path.resolve(__dirname, '../../../../../public/kwasub');
  let cached: ReturnType<typeof m.readKWasubWasmData> | null = null;
  return {
    ...m,
    loadKWasubWasmData: () => (cached ??= m.readKWasubWasmData(
      fs.readFileSync(path.join(dir, 'KWasub.js'), 'utf8'), fs.readFileSync(path.join(dir, 'KWasub.wasm')))),
  };
});
const kwBox: { ui: import('@/engine/kwasub/kwasubUiWasm').KWasubUi | null } = { ui: null };
vi.mock('@/engine/kwasub/kwasubUiWasm', async (orig) => {
  const m = await orig<typeof import('@/engine/kwasub/kwasubUiWasm')>();
  const dir = path.resolve(__dirname, '../../../../../public/kwasub-ui');
  return {
    ...m,
    loadKWasubUi: async () => (kwBox.ui = await m.createKWasubUi(
      fs.readFileSync(path.join(dir, 'KWasubUI.js'), 'utf8'), fs.readFileSync(path.join(dir, 'KWasubUI.wasm')))),
  };
});
import { HardwareUIWrapper, hasHardwareUI, hardwareUIIsDefault } from '../HardwareUIWrapper';
import { CHORDISM_HW_PAGES } from '../ChordismHardwareUI';
import { VIBE_BUTTON_NAME, vibePanelScale } from '../VibePanel';
import { VIBE_VIEWS, VibeViewSelect, getVibeView, setVibeView } from '../vibeView';
import { fireParamLiveSubscribers } from '@/midi/performance/parameterRouter';
import { BRAIDS_MODEL_CODES, DEFAULT_BRAIDS } from '@/engine/braids/BraidsSynth';
import { DEFAULT_PLAITS, PLAITS_ENGINE_NAMES } from '@/engine/plaits/PlaitsSynth';
import { DEFAULT_ELEMENTS, ELEMENTS_MODEL_NAMES } from '@/engine/elements/ElementsSynth';
import { DEFAULT_RINGS, RINGS_FX_NAMES, RINGS_MODEL_NAMES, RINGS_SOURCE_NAMES } from '@/engine/rings/RingsSynth';
import { DEFAULT_LACE } from '@/engine/lace/LaceSynth';
import { DEFAULT_TULLE, TULLE_SAMPLE_NAMES } from '@/engine/tulle/TulleSynth';
import { TULLE_PRESETS } from '@/engine/tulle/tullePresets';
import { DEFAULT_BASS303 } from '@/engine/bass303/Bass303Synth';
import { BASS303_PRESETS, bass303FromUpstream } from '@/engine/bass303/bass303Presets';
import { LACE_PRESETS } from '@/engine/lace/lacePresets';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { CHORDISM_PARAMS, DEFAULT_CHORDISM } from '@/engine/chordism/chordismParams';
import { DEFAULT_FM1DUB, FM1DUB_VOICE } from '@/engine/fm1dub/fm1dubParams';
import { DEFAULT_KWASUB } from '@/engine/kwasub/kwasubParams';
import { DEFAULT_MONK } from '@/engine/monk/monkParams';
import { Fm1DubSynth } from '@/engine/fm1dub/Fm1DubSynth';
import { KWasubSynth } from '@/engine/kwasub/KWasubSynth';
import { KWASUB_CLOSE_WORDS } from '@/engine/kwasub/kwasubUiWasm';
import { getToneEngine } from '@engine/ToneEngine';
import type { InstrumentConfig, SynthType } from '@typedefs/instrument';

afterEach(() => { cleanup(); setVibeView('editor'); uiBox.ui = null; kwBox.ui = null; });

const mount = (synthType: SynthType, extra: Partial<InstrumentConfig>) => {
  useInstrumentStore.setState({ instruments: [{ id: 1, name: 'Test', synthType, ...extra } as InstrumentConfig] });
  return render(<HardwareUIWrapper synthType={synthType} parameters={{}} onParamChange={() => undefined} instrumentId={1} />);
};

describe('open-firmware hardware UIs', () => {
  it('registers the open-firmware synths as hardware UI alternatives, knob panel first', () => {
    for (const type of ['Chordism', 'Fm1Dub', 'KWasub', 'Braids', 'Plaits', 'Elements', 'Rings', 'Lace', 'Tulle', 'Bass303', 'Fm1Amb', 'Monk'] as const) {
      expect(hasHardwareUI(type)).toBe(true);
      expect(hardwareUIIsDefault(type)).toBe(false);
    }
    expect(hardwareUIIsDefault('TB303')).toBe(true);
  });

  it('Chordism: every page knob is an engine parameter, and the page buttons change the screen', () => {
    const keys = new Set(CHORDISM_PARAMS.map(d => d.key));
    for (const [, name, knobs] of CHORDISM_HW_PAGES) {
      for (const key of knobs) if (key !== null) expect(keys.has(key), `${name}: ${key}`).toBe(true);
    }
    mount('Chordism', { chordism: DEFAULT_CHORDISM });
    expect(screen.getByTestId('fm1-screen').textContent).toContain('Chord');
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Effects' }));
    expect(screen.getByTestId('fm1-screen').textContent).toContain('Plate Reverb');
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Effects' }));
    expect(screen.getByTestId('fm1-screen').textContent).toContain('Shimmer');
  });

  it('Chordism: KNOB 1-4 carry the page parameters\' MIDI keys, and a routed CC turns the knob', () => {
    mount('Chordism', { chordism: DEFAULT_CHORDISM });
    const keyOf = (n: number) => screen.getByRole('slider', { name: `Knob ${n}` }).getAttribute('data-param-key');
    expect([1, 2, 3, 4].map(keyOf)).toEqual(CHORDISM_HW_PAGES[0][2].map(k => `chordism.${k}`));
    fireParamLiveSubscribers('chordism.chord_type', 1);
    expect(screen.getByRole('slider', { name: 'Knob 1' }).style.getPropertyValue('--a')).toBe('135deg');
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Effects' }));
    expect(keyOf(1)).toBe('chordism.reverb_mix');
  });

  it('DUB-1: a firmware knob writes the store, and a store change reaches the firmware', async () => {
    mount('Fm1Dub', { fm1dub: DEFAULT_FM1DUB });
    await waitFor(() => expect(uiBox.ui).not.toBeNull());
    const ui = uiBox.ui!;
    const params = () => useInstrumentStore.getState().instruments[0].fm1dub!.params;
    fireEvent.keyDown(screen.getByRole('slider', { name: 'Knob 2' }), { key: 'ArrowUp' });
    fireEvent.keyDown(screen.getByRole('slider', { name: 'Knob 2' }), { key: 'ArrowUp' });
    await waitFor(() => expect(params().some(v => v !== undefined)).toBe(true));
    const k = params().findIndex(v => v !== undefined);
    expect(params()[k]).toBe(ui.parGet(k));

    const next = [...params()];
    next[226] = ui.parGet(226) + 3;   // DJ filter, as the knob panel or MIDI would write it
    useInstrumentStore.getState().updateInstrument(1, { fm1dub: { ...DEFAULT_FM1DUB, params: next } });
    await waitFor(() => expect(ui.parGet(226)).toBe(next[226]));
  });

  it('K-WASUB: the firmware draws its screen, a firmware knob writes the store, and a store change reaches the firmware', async () => {
    mount('KWasub', { kwasub: DEFAULT_KWASUB });
    await waitFor(() => expect(kwBox.ui).not.toBeNull());
    const ui = kwBox.ui!;
    expect(screen.getByTestId('kwasub-screen')).toBeTruthy();
    await waitFor(() => expect(ui.blits()).toBeGreaterThan(0));
    const params = () => useInstrumentStore.getState().instruments[0].kwasub!.params;
    // the firmware's start screen stays until a touch, and that touch does nothing else (ksub_ui.c ui_input)
    const knob1 = screen.getByRole('slider', { name: 'Knob 1' });
    fireEvent.keyDown(knob1, { key: 'ArrowUp' });
    const shown = ui.blits();
    await waitFor(() => expect(ui.blits()).toBeGreaterThan(shown));
    for (let i = 0; i < 3; i++) fireEvent.keyDown(knob1, { key: 'ArrowUp' });
    await waitFor(() => expect(params().some(v => v !== undefined)).toBe(true));
    const k = params().findIndex(v => v !== undefined);
    expect(params()[k]).toBe(ui.parGet(k));

    const next = [...params()];
    const j = (k + 1) % ui.numParams;
    next[j] = ui.parGet(j) === 0 ? 1 : 0;   // as the knob panel or MIDI would write it
    useInstrumentStore.getState().updateInstrument(1, { kwasub: { ...DEFAULT_KWASUB, params: next } });
    await waitFor(() => expect(ui.parGet(j)).toBe(next[j]));
  });

  it('K-WASUB: a panel key plays the engine at the firmware octave (every session starts at -1: F2)', async () => {
    const got = (getToneEngine() as unknown as { notes: Array<[boolean, string]> }).notes;
    mount('KWasub', { kwasub: DEFAULT_KWASUB });
    await waitFor(() => expect(kwBox.ui).not.toBeNull());
    for (const [k, name] of [[0, 'F2'], [7, 'C3'], [26, 'G4']] as const) {
      got.length = 0;
      const key = screen.getByTestId(`vibe-key-${k}`);
      await act(async () => { fireEvent.pointerDown(key); });
      fireEvent.pointerUp(key);
      expect(got, `key ${k}`).toEqual([[true, name], [false, name]]);
    }
  });

  it('DUB-1: a panel key plays the engine from F3 up, the drum kit two octaves down where its drums are', async () => {
    const got = (getToneEngine() as unknown as { notes: Array<[boolean, string]> }).notes;
    for (const [voice, names] of [[FM1DUB_VOICE.chord, ['F3', 'C4', 'G5']], [FM1DUB_VOICE.kit, ['F1', 'C2', 'G3']]] as const) {
      uiBox.ui = null;
      mount('Fm1Dub', { fm1dub: { ...DEFAULT_FM1DUB, voice } });
      await waitFor(() => expect(uiBox.ui).not.toBeNull());
      for (const [i, k] of [0, 7, 26].entries()) {
        got.length = 0;
        const key = screen.getByTestId(`vibe-key-${k}`);
        await act(async () => { fireEvent.pointerDown(key); });
        fireEvent.pointerUp(key);
        expect(got, `voice ${voice} key ${k}`).toEqual([[true, names[i]], [false, names[i]]]);
      }
      cleanup();
    }
  });

  it('DUB-1: a key is silent while REC makes it a control, and a note begun before REC still ends', async () => {
    const got = (getToneEngine() as unknown as { notes: Array<[boolean, string]> }).notes;
    uiBox.ui = null;
    mount('Fm1Dub', { fm1dub: DEFAULT_FM1DUB });
    await waitFor(() => expect(uiBox.ui).not.toBeNull());
    got.length = 0;
    const key = screen.getByTestId('vibe-key-0');
    await act(async () => { fireEvent.pointerDown(key); });
    fireEvent.pointerDown(screen.getByRole('button', { name: VIBE_BUTTON_NAME.REC }));
    await waitFor(() => expect(uiBox.ui!.keyNote(0)).toBe(-1));
    fireEvent.pointerUp(key);
    expect(got).toEqual([[true, 'F3'], [false, 'F3']]);
    await act(async () => { fireEvent.pointerDown(key); });
    fireEvent.pointerUp(key);
    expect(got.length).toBe(2);
  });

  it('DUB-1: each key shows the firmware\'s light from the start, before any click', async () => {
    mount('Fm1Dub', { fm1dub: DEFAULT_FM1DUB });
    await waitFor(() => expect(uiBox.ui).not.toBeNull());
    const ui = uiBox.ui!;
    const expected = (k: number) => (ui.litKeys() & (1 << k) ? '1' : '0');
    await waitFor(() => {
      for (let k = 0; k < 27; k++) expect(screen.getByTestId(`vibe-key-${k}`).getAttribute('data-lit')).toBe(expected(k));
    });
    expect(ui.litKeys()).not.toBe(0);   // the firmware lights the scale's keys at boot: the lit colour is on show unclicked
  });

  // DUB1-PLAY-SILENT: PLAY ran the piece in the silent screen module only
  it('DUB-1: PLAY reaches the instrument\'s synth, and closing the panel stops it', async () => {
    const got: number[] = [];
    const synth = Object.create(Fm1DubSynth.prototype) as Fm1DubSynth;
    synth.panelCommands = words => { got.push(...words); };
    const { instruments } = getToneEngine();
    instruments.set(1, synth);
    uiBox.ui = null;
    const { unmount } = mount('Fm1Dub', { fm1dub: DEFAULT_FM1DUB });
    await waitFor(() => expect(uiBox.ui).not.toBeNull());
    const plays = () => got.filter(w => w >>> 24 === 2).map(w => (w >>> 16) & 1);
    const button = screen.getByRole('button', { name: VIBE_BUTTON_NAME.PLAY });
    fireEvent.pointerDown(button);
    await waitFor(() => expect(plays()).toEqual([1]));
    fireEvent.pointerUp(button);
    expect(uiBox.ui!.playing()).toBe(true);
    act(() => synth.onPanelStopped?.());                 // the tracker's Stop: the panel follows
    await waitFor(() => expect(uiBox.ui!.playing()).toBe(false));
    fireEvent.pointerDown(button);
    await waitFor(() => expect(plays().filter(Boolean).length).toBe(2));
    unmount();
    expect(plays().at(-1)).toBe(0);
    instruments.delete(1);
  });

  // KWASUB-PLAY-SILENT: the same for the K-WASUB (its queue words: 4 the sequencer, the value in the next byte)
  it('K-WASUB: PLAY reaches the instrument\'s synth, and closing the panel stops it', async () => {
    const got: number[] = [];
    const synth = Object.create(KWasubSynth.prototype) as KWasubSynth;
    synth.panelCommands = words => { got.push(...words); };
    const { instruments } = getToneEngine();
    instruments.set(1, synth);
    const { unmount } = mount('KWasub', { kwasub: DEFAULT_KWASUB });
    await waitFor(() => expect(kwBox.ui).not.toBeNull());
    await waitFor(() => expect(kwBox.ui!.blits()).toBeGreaterThan(0));
    const plays = () => got.filter(w => (w & 0xff) === 4 && w < 0x80000000).map(w => (w >>> 8) & 1);
    const button = screen.getByRole('button', { name: VIBE_BUTTON_NAME.PLAY });
    // PLAY acts on the release, and held for 600 ms it is HOLD: each edge lasts 60 ms of the firmware's own time, since
    // this page's frames run faster than the clock
    const ui = kwBox.ui!;
    const frames = () => act(() => new Promise<void>(done => {
      const tick = ui.tick;
      let left = 60;
      ui.tick = ms => { tick(ms); left -= ms; if (left <= 0) { ui.tick = tick; done(); } };
    }));
    const click = async () => { fireEvent.pointerDown(button); await frames(); fireEvent.pointerUp(button); await frames(); };
    await click();                                       // the start screen takes the first touch
    expect(plays()).toEqual([]);
    await click();
    await waitFor(() => expect(plays()).toEqual([1]));
    expect(kwBox.ui!.playing()).toBe(true);
    act(() => synth.onPanelStopped?.());                 // the tracker's Stop: the panel follows
    await waitFor(() => expect(kwBox.ui!.playing()).toBe(false));
    await click();
    await waitFor(() => expect(plays()).toEqual([1, 1]));
    unmount();
    expect(got.slice(-1)).toEqual(KWASUB_CLOSE_WORDS);
    instruments.delete(1);
  });

  // DUB1-SET-AUTOLOAD
  it.each(['KWasub', 'Fm1Dub'] as const)('%s: Stop ends the music while the PLAY lamp is dark, and starts nothing when stopped', async (type) => {
    // the panel stops by itself when the instrument has no synth to play on
    const synth = Object.create((type === 'KWasub' ? KWasubSynth : Fm1DubSynth).prototype) as KWasubSynth | Fm1DubSynth;
    synth.panelCommands = () => undefined;
    getToneEngine().instruments.set(1, synth);
    mount(type, type === 'KWasub' ? { kwasub: DEFAULT_KWASUB } : { fm1dub: DEFAULT_FM1DUB });
    const box = () => (type === 'KWasub' ? kwBox.ui : uiBox.ui);
    await waitFor(() => expect(box()?.blits()).toBeGreaterThan(0));
    const ui = box()!;
    ui.litButtons = () => 0;                             // the dark phase of the blink, held
    const frames = () => act(() => new Promise<void>(done => {
      const tick = ui.tick;
      let left = 60;
      ui.tick = ms => { tick(ms); left -= ms; if (left <= 0) { ui.tick = tick; done(); } };
    }));
    const click = async (name: string) => {
      const button = screen.getByRole('button', { name });
      fireEvent.pointerDown(button); await frames(); fireEvent.pointerUp(button); await frames();
    };
    for (let i = 0; i < 2 && !ui.playing(); i++) await click(VIBE_BUTTON_NAME.PLAY);   // K-WASUB's start screen takes the first touch
    expect(ui.playing()).toBe(true);
    await click('Stop');
    expect(ui.playing()).toBe(false);
    await click('Stop');
    expect(ui.playing()).toBe(false);
    getToneEngine().instruments.delete(1);
  });

  // FM1-PANEL-STOP-MISSES: in the MORPH A/B window the firmware's PLAY moves the morph and leaves the sequencer alone
  it('K-WASUB: Stop ends the music in the MORPH A/B window too, for the instrument as well', async () => {
    const got: number[] = [];
    const synth = Object.create(KWasubSynth.prototype) as KWasubSynth;
    synth.panelCommands = words => { got.push(...words); };
    getToneEngine().instruments.set(1, synth);
    mount('KWasub', { kwasub: DEFAULT_KWASUB });
    await waitFor(() => expect(kwBox.ui?.blits()).toBeGreaterThan(0));
    const ui = kwBox.ui!;
    const frames = () => act(() => new Promise<void>(done => {
      const tick = ui.tick;
      let left = 60;
      ui.tick = ms => { tick(ms); left -= ms; if (left <= 0) { ui.tick = tick; done(); } };
    }));
    const click = async (name: string) => {
      const button = screen.getByRole('button', { name });
      fireEvent.pointerDown(button); await frames(); fireEvent.pointerUp(button); await frames();
    };
    const PLAY = VIBE_BUTTON_NAME.PLAY;
    for (let i = 0; i < 2 && !ui.playing(); i++) await click(PLAY);   // the start screen takes the first touch
    // SEL walks the windows; MORPH A/B is the one where PLAY does not stop the sequencer
    let inMorph = false;
    for (let i = 0; i < 20 && !inMorph; i++) {
      await click(VIBE_BUTTON_NAME.SEL);
      await click(PLAY);
      inMorph = ui.playing();
      if (!inMorph) await click(PLAY);
    }
    expect(inMorph).toBe(true);
    const plays = () => got.filter(w => (w & 0xff) === 4 && w < 0x80000000).map(w => (w >>> 8) & 1);
    expect(plays().slice(-1)).toEqual([1]);
    await click('Stop');
    expect(ui.playing()).toBe(false);
    expect(plays().slice(-1)).toEqual([0]);
    getToneEngine().instruments.delete(1);
  }, 20000);

  it('DUB-1: a chosen set loads into the pieces at once, of two quick choices only the last', async () => {
    uiBox.ui = null;
    mount('Fm1Dub', { fm1dub: DEFAULT_FM1DUB });
    await waitFor(() => expect(uiBox.ui).not.toBeNull());
    const ui = uiBox.ui!;
    const loads = vi.spyOn(ui, 'loadSet');
    const pick = async (label: RegExp) => {
      fireEvent.click(await screen.findByText('Ready-made sets'));
      const option = await screen.findByText(label);
      fireEvent.mouseDown(option); fireEvent.click(option);
    };
    setDelay['winter-set.dub1'] = 300;
    await pick(/^Winter Set:/);
    await pick(/^4 to 5 a\.m\.:/);
    await waitFor(() => expect(loads).toHaveBeenCalledTimes(1));
    await new Promise(done => setTimeout(done, 500));
    expect(loads).toHaveBeenCalledTimes(1);
    expect(Buffer.from(loads.mock.calls[0][0])).toEqual(
      fs.readFileSync(path.resolve(__dirname, '../../../../../public/fm1dub-ui/sets/four-to-five.dub1')));
    const params = useInstrumentStore.getState().instruments[0].fm1dub!.params;
    expect(params.filter(v => v !== undefined).length).toBeGreaterThan(10);
    params.forEach((v, k) => { if (v !== undefined) expect(v).toBe(ui.parGet(k)); });
  });

  it('DUB-1: the panel carries the DUB-1 name, not the player\'s wordmark', async () => {
    const { container } = mount('Fm1Dub', { fm1dub: DEFAULT_FM1DUB });
    await waitFor(() => expect(uiBox.ui).not.toBeNull());
    const mark = container.querySelector('.wordmark')!.textContent;
    expect(mark).toBe('DUB-1Dub Techno Machine');
    expect(container.textContent).not.toMatch(/VIBE|FIRMWARE NOT WAR/);
  });

  it('every open-firmware synth draws the shared panel under its own name', async () => {
    const cases: [SynthType, Partial<InstrumentConfig>, string][] = [
      ['Fm1Dub', { fm1dub: DEFAULT_FM1DUB }, 'DUB-1Dub Techno Machine'],
      ['KWasub', { kwasub: DEFAULT_KWASUB }, 'K-WASUBBass Synthesizer'],
      ['Chordism', { chordism: DEFAULT_CHORDISM }, 'CHORDISMChord Synth'],
      ['Tulle', { tulle: DEFAULT_TULLE }, 'TULLEGrain Synth'],
      ['Bass303', { bass303: DEFAULT_BASS303 }, 'BASS303Acid Synth'],
      ['Monk', { monk: DEFAULT_MONK }, 'MONKVocal Synth'],
    ];
    for (const [type, extra, mark] of cases) {
      const { container } = mount(type, extra);
      await waitFor(() => expect(container.querySelector('.vibe-panel .wordmark')?.textContent, type).toBe(mark));
      expect(container.querySelectorAll('[data-testid^="vibe-key-"]').length, type).toBe(27);
      cleanup();
    }
  });

  it('every open-firmware synth draws the Full, Rack and Display views, and the Editor view leaves the panel as Full', async () => {
    const cases: [SynthType, Partial<InstrumentConfig>][] = [
      ['Fm1Dub', { fm1dub: DEFAULT_FM1DUB }], ['KWasub', { kwasub: DEFAULT_KWASUB }], ['Chordism', { chordism: DEFAULT_CHORDISM }],
      ['Tulle', { tulle: DEFAULT_TULLE }], ['Bass303', { bass303: DEFAULT_BASS303 }],
      ['Monk', { monk: DEFAULT_MONK }],
    ];
    for (const [type, extra] of cases) {
      const { container } = mount(type, extra);
      const device = () => container.querySelector('.vibe-panel .device')!;
      const keys = () => container.querySelectorAll('[data-testid^="vibe-key-"]').length;
      await waitFor(() => expect(device(), type).not.toBeNull());
      const well = container.querySelector('.well');
      for (const view of ['editor', 'full'] as const) {
        act(() => setVibeView(view));
        expect(device().getAttribute('data-view'), `${type} ${view}`).toBe('full');
        expect(keys(), `${type} ${view}`).toBe(27);
        expect(container.querySelector('.wordmark'), `${type} ${view}`).not.toBeNull();
      }
      act(() => setVibeView('rack'));   // the player's box view: 1600 x 620, no keybed, no pads, no wordmark, knobs kept
      expect(device().getAttribute('data-view'), type).toBe('rack');
      expect(device().classList.contains('boxview'), type).toBe(true);
      expect(container.querySelector<HTMLElement>('.vibe-panel')!.style.getPropertyValue('--h'), type).toBe('620');
      expect(keys(), type).toBe(0);
      expect(container.querySelector('.wordmark'), type).toBeNull();
      expect(screen.getAllByRole('slider').length, type).toBeGreaterThanOrEqual(7);
      act(() => setVibeView('display'));   // the screen alone with the F keys' captions; a click goes back to Rack
      expect(device().getAttribute('data-view'), type).toBe('display');
      expect(container.querySelectorAll('.biglabels span').length, type).toBe(6);
      expect(screen.queryAllByRole('slider').length, type).toBe(0);
      expect(container.querySelector('.well'), `${type}: the screen is not remounted`).toBe(well);
      fireEvent.click(device());
      expect(device().getAttribute('data-view'), type).toBe('rack');
      act(() => setVibeView('display'));
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(getVibeView(), type).toBe('rack');
      cleanup();
    }
  });

  it('the View select offers Editor, Full, Rack, Display and switches through all four; Display is not stored', () => {
    expect(VIBE_VIEWS.map(v => v.label)).toEqual(['Editor', 'Full', 'Rack', 'Display']);
    render(<VibeViewSelect />);
    const select = () => document.querySelector('select, [role="combobox"], button')!;
    for (const { value } of VIBE_VIEWS) {
      act(() => setVibeView(value));
      expect(getVibeView()).toBe(value);
      expect(select().textContent ?? '', value).toContain(VIBE_VIEWS.find(v => v.value === value)!.label);
    }
    expect(localStorage.getItem('devilbox.vibe.view.v2')).toBe('rack');   // Display lies over the last stored view
  });

  it('Braids: the display shows the model code, the encoder steps the model, every pot and jack writes instrument.braids', () => {
    mount('Braids', { braids: DEFAULT_BRAIDS });
    const braids = () => useInstrumentStore.getState().instruments[0].braids!;
    const display = () => screen.getByTestId('braids-display').textContent!.trim();
    expect(display()).toBe(BRAIDS_MODEL_CODES[DEFAULT_BRAIDS.model]);
    fireEvent.keyDown(screen.getByRole('slider', { name: 'Encoder (Model)' }), { key: 'ArrowUp' });
    expect(braids().model).toBe(DEFAULT_BRAIDS.model + 1);
    expect(display()).toBe(BRAIDS_MODEL_CODES[DEFAULT_BRAIDS.model + 1]);
    for (const [name, key] of [['Fine', 'fine'], ['Coarse', 'coarse'], ['FM', 'fmAmount'], ['Timbre', 'timbre'],
      ['Modulation', 'timbreAmount'], ['Color', 'color']] as const) {
      fireEvent.keyDown(screen.getByRole('slider', { name }), { key: 'ArrowUp' });
      expect(braids()[key], name).toBeGreaterThan(DEFAULT_BRAIDS[key]);
    }
    for (const [name, key] of [['FM Jack', 'fmSource'], ['Timbre Jack', 'timbreSource'], ['Color Jack', 'colorSource']] as const) {
      fireEvent.click(screen.getByRole('button', { name }));
      expect(braids()[key], name).toBe(1);
    }
    // encoder click steps the menu page: META, then the settings
    fireEvent.click(screen.getByRole('button', { name: 'Encoder Click' }));
    expect(display()).toBe('OFF');
    fireEvent.keyDown(screen.getByRole('slider', { name: 'Encoder (Meta Mode)' }), { key: 'ArrowUp' });
    expect(braids().meta).toBe(1);
  });

  it('Plaits: a faceplate knob writes instrument.plaits, Engine and Bank step the engine', () => {
    expect(hasHardwareUI('Plaits')).toBe(true);
    mount('Plaits', { plaits: DEFAULT_PLAITS });
    const plaits = () => useInstrumentStore.getState().instruments[0].plaits!;
    fireEvent.keyDown(screen.getByRole('slider', { name: 'Timbre' }), { key: 'ArrowUp' });
    expect(plaits().timbre).toBeGreaterThan(DEFAULT_PLAITS.timbre);
    fireEvent.click(screen.getByRole('button', { name: 'Engine' }));
    expect(plaits().engine).toBe(DEFAULT_PLAITS.engine + 1);
    fireEvent.click(screen.getByRole('button', { name: 'Bank' }));
    expect(plaits().engine).toBe(DEFAULT_PLAITS.engine + 1 + 8);
    fireEvent.click(screen.getByRole('radio', { name: PLAITS_ENGINE_NAMES[DEFAULT_PLAITS.engine + 8] }));
    expect(plaits().engine).toBe(DEFAULT_PLAITS.engine + 8);

    // the drawn jacks: a CV jack steps its source, Trigger toggles its patched flag
    const timbreJack = screen.getByRole('button', { name: 'Timbre Jack' });
    expect(timbreJack.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(timbreJack);
    expect(plaits().timbreSource).toBe(1);
    expect(screen.getByRole('button', { name: 'Timbre Jack' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Trigger Jack' }));
    expect(plaits().triggerPatched).toBe(DEFAULT_PLAITS.triggerPatched >= 0.5 ? 0 : 1);
    // every other config key has a control on the faceplate or in the settings beside it
    for (const name of ['Frequency', 'Harmonics', 'Morph', 'Timbre Amount', 'FM Amount', 'Morph Amount',
      'Decay', 'Gate Colour', 'Oscillator Rate', 'Depth', 'Aux Mix', 'Release', 'Volume']) {
      expect(screen.getByRole('slider', { name }), name).toBeTruthy();
    }
    for (const name of ['Model Jack', 'FM Jack', 'Morph Jack', 'Harmonics Jack', 'Level Jack']) {
      expect(screen.getByRole('button', { name }), name).toBeTruthy();
    }
    expect(screen.getByTitle('Frequency Range')).toBeTruthy();
  });

  it('Elements: Play held gates one note; the click that ends the press starts no second note', async () => {
    const { ElementsFaceplate } = await import('../ElementsHardwareUI');
    const gates: boolean[] = [];
    render(<ElementsFaceplate config={DEFAULT_ELEMENTS} onChange={() => undefined} onGate={(on) => gates.push(on)} />);
    const play = screen.getByRole('button', { name: 'Play' });
    fireEvent.pointerDown(play);
    fireEvent.pointerUp(play);
    fireEvent.click(play);
    expect(gates).toEqual([true, false]);
  });

  it('Elements: every pot, attenuverter and jack of the drawn panel writes instrument.elements', () => {
    const { container } = mount('Elements', { elements: DEFAULT_ELEMENTS });
    expect(container.querySelector('svg'), 'a drawn panel').toBeTruthy();
    const columns = ['Bow Timbre', 'Flow', 'Blow Timbre', 'Mallet', 'Strike Timbre', 'Geometry', 'Brightness', 'Damping', 'Position', 'Space'];
    for (const name of ['Contour', 'Bow', 'Blow', 'Strike', 'Coarse', 'Fine', 'FM Amount', ...columns, ...columns.map((c) => `${c} Amount`)]) {
      expect(screen.getByRole('slider', { name }), name).toBeTruthy();
    }
    for (const name of [...columns, 'FM', 'Strength']) {
      expect(screen.getByRole('button', { name: `${name} Jack` }), name).toBeTruthy();
    }
    expect(screen.getByRole('button', { name: 'Play' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Damping Jack' }));
    expect(useInstrumentStore.getState().instruments[0].elements!.dampingSource).toBe(DEFAULT_ELEMENTS.dampingSource + 1);
    fireEvent.keyDown(screen.getByRole('slider', { name: 'Space Amount' }), { key: 'ArrowUp' });
    expect(useInstrumentStore.getState().instruments[0].elements!.spaceAmount).toBeGreaterThan(DEFAULT_ELEMENTS.spaceAmount);
    fireEvent.click(screen.getByRole('button', { name: 'Ominous Voice' }));
    expect(useInstrumentStore.getState().instruments[0].elements!.easterEgg).toBe(1);
    const el = () => useInstrumentStore.getState().instruments[0].elements!;
    fireEvent.keyDown(screen.getByRole('slider', { name: 'Geometry' }), { key: 'ArrowUp' });
    expect(el().geometry).toBeGreaterThan(DEFAULT_ELEMENTS.geometry);
    fireEvent.click(screen.getByRole('button', { name: 'Model' }));
    expect(el().model).toBe(DEFAULT_ELEMENTS.model + 1);
    fireEvent.click(screen.getByRole('radio', { name: ELEMENTS_MODEL_NAMES[2] }));
    expect(el().model).toBe(2);
  });

  it('Rings: knobs, buttons, attenuverters and jacks of the drawn panel write instrument.rings', () => {
    mount('Rings', { rings: DEFAULT_RINGS });
    const rg = () => useInstrumentStore.getState().instruments[0].rings!;
    fireEvent.keyDown(screen.getByRole('slider', { name: 'Structure' }), { key: 'ArrowUp' });
    expect(rg().structure).toBeGreaterThan(DEFAULT_RINGS.structure);
    fireEvent.click(screen.getByRole('button', { name: 'Polyphony' }));
    expect(rg().polyphony).toBe((DEFAULT_RINGS.polyphony + 1) % 3);
    fireEvent.click(screen.getByRole('button', { name: 'Resonator' }));
    expect(rg().model).toBe((DEFAULT_RINGS.model + 1) % 3);
    expect(rg().fx).toBe(DEFAULT_RINGS.fx);
    for (const name of ['Brightness', 'Frequency', 'Damping', 'Structure', 'Position']) {
      expect(screen.getByRole('slider', { name }), name).toBeTruthy();
      expect(screen.getByRole('slider', { name: `${name} Attenuverter` }), name).toBeTruthy();
      expect(screen.getByRole('button', { name: `${name} Jack` }), name).toBeTruthy();
    }
    fireEvent.keyDown(screen.getByRole('slider', { name: 'Damping Attenuverter' }), { key: 'ArrowUp' });
    expect(rg().dampingAmount).toBeGreaterThan(DEFAULT_RINGS.dampingAmount);
    fireEvent.click(screen.getByRole('button', { name: 'Brightness Jack' }));
    expect(rg().brightnessSource).toBe((DEFAULT_RINGS.brightnessSource + 1) % RINGS_SOURCE_NAMES.length);
    for (const [name, key] of [['Strum Jack', 'strumPatched'], ['Volt per Octave Jack', 'notePatched'], ['Even Jack', 'evenPatched']] as const) {
      fireEvent.click(screen.getByRole('button', { name }));
      expect(rg()[key], name).toBe(DEFAULT_RINGS[key] >= 0.5 ? 0 : 1);
    }
  });

  it('Rings: in Disastrous Peace the Resonator button steps the effect', () => {
    mount('Rings', { rings: { ...DEFAULT_RINGS, model: RINGS_MODEL_NAMES.length - 1 } });
    const rg = () => useInstrumentStore.getState().instruments[0].rings!;
    fireEvent.click(screen.getByRole('button', { name: 'Resonator' }));
    expect(rg().model).toBe(RINGS_MODEL_NAMES.length - 1);
    expect(rg().fx).toBe((DEFAULT_RINGS.fx + 1) % RINGS_FX_NAMES.length);
  });

  it('Lace: a panel knob writes instrument.lace, and the panel shows the upstream preset by name', () => {
    // Lace has its own drawn front panel (MODULE_VIEW_SYNTHS), not the FM-1 device panel.
    const { container } = mount('Lace', { lace: DEFAULT_LACE });
    const lace = () => useInstrumentStore.getState().instruments[0].lace!;
    expect(container.querySelector('svg[aria-label$="front panel"]')).not.toBeNull();
    expect(container.textContent).toContain(LACE_PRESETS[0].name);
    fireEvent.keyDown(screen.getByRole('slider', { name: 'Brightness' }), { key: 'ArrowUp' });
    expect(lace().bright).toBeGreaterThan(DEFAULT_LACE.bright);
  });

  it('Tulle: a panel knob writes instrument.tulle, and the panel shows the upstream preset by name', () => {
    mount('Tulle', { tulle: DEFAULT_TULLE });
    const tulle = () => useInstrumentStore.getState().instruments[0].tulle!;
    expect(screen.getByTestId('fm1-screen').textContent).toContain(TULLE_PRESETS[0].name);
    fireEvent.keyDown(screen.getByRole('slider', { name: 'Knob 2' }), { key: 'ArrowUp' });
    expect(tulle().position).toBeCloseTo(DEFAULT_TULLE.position + 0.01);
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Algorithm Down' }));
    expect(tulle().sample).toBe(DEFAULT_TULLE.sample - 1);
  });

  it('Bass303: a panel knob writes instrument.bass303, the panel shows the upstream preset, and the algorithm jog flips the wave', () => {
    const preset = bass303FromUpstream(BASS303_PRESETS[0]);
    mount('Bass303', { bass303: preset });
    const bass = () => useInstrumentStore.getState().instruments[0].bass303!;
    expect(screen.getByTestId('fm1-screen').textContent).toContain(BASS303_PRESETS[0].name);
    fireEvent.keyDown(screen.getByRole('slider', { name: 'Knob 2' }), { key: 'ArrowUp' });
    expect(bass().resonance).toBeCloseTo(preset.resonance + 0.01);
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Algorithm Up' }));
    expect(bass().wave).toBe(1 - preset.wave);
  });

  it('Tulle: the sample wraps both ways, from the last row to the first and back', () => {
    mount('Tulle', { tulle: { ...DEFAULT_TULLE, sample: TULLE_SAMPLE_NAMES.length - 1 } });
    const sample = () => useInstrumentStore.getState().instruments[0].tulle!.sample;
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Algorithm Up' }));
    expect(sample()).toBe(0);
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Algorithm Down' }));
    expect(sample()).toBe(TULLE_SAMPLE_NAMES.length - 1);
  });

  it('DUB-1: the 1600 x 860 panel fills its box by the tighter side and never overflows', () => {
    expect(vibePanelScale(3200, 2000)).toBe(2);           // width-bound
    expect(vibePanelScale(3200, 860)).toBe(1);            // height-bound
    expect(vibePanelScale(800, 0)).toBe(0.5);             // no height (unsized host): by width
    for (const [w, h] of [[1234, 567], [987, 1500], [1600, 860]]) {
      const s = vibePanelScale(w, h);
      expect(1600 * s).toBeLessThanOrEqual(w + 1e-9);
      expect(860 * s).toBeLessThanOrEqual(h + 1e-9);
      expect(Math.max(1600 * s / w, 860 * s / h)).toBeCloseTo(1);   // one side touches: as big as fits
    }
  });

  // OPENFW-PIANO-ROLL-OCTAVE: a key sent as a bare MIDI number played 53 Hz for F3 (21 semitones low). The keys go
  // through the engine's note path by name, as the tracker's notes do.
  it('PANEL-KEYS-PLAY-ALL: an FM-1 key shows its press, a held pointer plays the keys it slides onto, a lost pointer and a closing panel let go', async () => {
    const got = (getToneEngine() as unknown as { notes: Array<[boolean, string]> }).notes;
    got.length = 0;
    const view = mount('Chordism', { chordism: DEFAULT_CHORDISM });
    const f = await screen.findByTestId('vibe-key-0');
    const fSharp = screen.getByTestId('vibe-key-1');
    await act(async () => { fireEvent.pointerDown(f); });
    expect(f.getAttribute('aria-pressed')).toBe('true');
    fireEvent.pointerLeave(f);
    await act(async () => { fireEvent.pointerEnter(fSharp, { buttons: 1 }); });
    expect(got).toEqual([[true, 'F3'], [false, 'F3'], [true, 'F#3']]);
    fireEvent.pointerCancel(fSharp);
    expect(fSharp.getAttribute('aria-pressed')).toBe('false');
    await act(async () => { fireEvent.pointerEnter(f, { buttons: 0 }); });
    await act(async () => { fireEvent.pointerDown(f); });
    view.unmount();
    expect(got).toEqual([[true, 'F3'], [false, 'F3'], [true, 'F#3'], [false, 'F#3'], [true, 'F3'], [false, 'F3']]);
  });

  it('every FM-1 panel key reaches the synth at the pitch the tracker sends for the same note', async () => {
    const cases: [SynthType, Partial<InstrumentConfig>][] = [
      ['Chordism', { chordism: DEFAULT_CHORDISM }],
      ['Monk', { monk: DEFAULT_MONK }],   // AMB-1 shares this FM1Panel key path; its panel waits on WASM data the test has not
    ];
    const got = (getToneEngine() as unknown as { notes: Array<[boolean, string]> }).notes;
    for (const [type, extra] of cases) {
      mount(type, extra);
      for (const [k, name] of [[0, 'F3'], [7, 'C4'], [19, 'C5'], [26, 'G5']] as const) {
        got.length = 0;
        const key = await screen.findByTestId(`vibe-key-${k}`);
        await act(async () => { fireEvent.pointerDown(key); });
        fireEvent.pointerUp(key);
        expect(got, `${type} key ${k}`).toEqual([[true, name], [false, name]]);
      }
      cleanup();
    }
  });
});
