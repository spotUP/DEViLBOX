/**
 * Amiga Hybrid: a knob on the panel reaches the ear. The effects and the song settings are written into the file the stores
 * hold, a playing song and a held key get the edit, and the saved file carries it.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { installWasmNodeFetches } from '@lib/import/__tests__/helpers/dwNodeFetch';
import {
  HYBRID_SONG_PARAMS, HYBRID_WAVE_GENERATORS, HYBRID_WAVE_PARAMS, hybridWaveValue, hybridSongMax, hybridSongParam, hybridSongValue, withHybridSongValue, type AmigaHybridConfig, type HybridSongBlocks,
} from '@/engine/amigahybrid/amigaHybridParams';
import { AmigaHybridEngine } from '@/engine/amigahybrid/AmigaHybridEngine';
import { AmigaHybridKeyEngine } from '@/engine/amigahybrid/AmigaHybridKeyEngine';
import { AmigaHybridControls } from '@components/instruments/controls/AmigaHybridControls';
import { hybridSamplePlot, hybridSongPlots } from '@components/instruments/curves/amigaHybridCurves';
import { describeAmigaHybrid, getAmigaHybridWasm, readHybridSample, readHybridWavetables, writeHybridBlock, type AmigaHybridWasmModule } from '@/lib/import/formats/amigaHybridWasm';
import { parseAmigaHybridFile } from '@/lib/import/formats/AmigaHybridParser';
import { exportAmigaHybrid } from '@/lib/export/AmigaHybridExporter';
import { readHybridSong, recordHybridPatchEdit, setHybridSongValue } from '@/lib/song/amigaHybridSongEdits';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';
import { routeParameterToEngine } from '@/midi/performance/parameterRouter';
import { useFormatStore } from '@/stores/useFormatStore';
import { useHistoryStore } from '@/stores/useHistoryStore';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { useProjectStore } from '@/stores/useProjectStore';
import { useTrackerStore } from '@/stores/useTrackerStore';
import { useTransportStore } from '@/stores/useTransportStore';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { songBuffer, startWorklet, stereoOutputs } from './workletHarness';

vi.mock('@components/controls/Knob', () => ({
  Knob: (p: { paramKey?: string; min: number; label?: string; onChange: (v: number) => void }) =>
    <button data-knob={p.paramKey} onClick={() => p.onChange(p.min)}>{p.label}</button>,
}));

/** The replayer as it is once the song has played: the edit route sends nothing without one. */
const replayer = vi.hoisted(() => {
  let song: unknown = null;
  return { loadedInstruments: [] as unknown[], get song() { return song; }, set song(s: unknown) { song = s; this.loadedInstruments = (s as { instruments: unknown[] } | null)?.instruments ?? []; } };
});
vi.mock('@engine/TrackerReplayer', () => {
  const peek = () => (replayer.song ? {
    getSong: () => replayer.song, loadedInstruments: replayer.loadedInstruments, markInstrumentReplaced() {}, unmarkInstrumentReplaced() {},
    updateInstrument: (c: { id: number }) => { const s = replayer.song as { instruments: Array<{ id: number }> }; s.instruments = s.instruments.map((i) => (i.id === c.id ? c : i)); },
  } : null);
  return { peekTrackerReplayer: peek, getTrackerReplayer: peek };
});
vi.mock('@/utils/audio-context', async (original) => ({ ...(await original<object>()), getDevilboxAudioContext: () => ({ createGain: () => ({ gain: { value: 1 }, connect() {}, disconnect() {} }) }) }));

const DIR = 'public/data/songs/amiga-hybrid';
const SONG = `${DIR}/test-song.hyb`, EFFECTS = `${DIR}/test-song-effects.hyb`, FOUR = `${DIR}/test-song-four-channels.hyb`;
let m: AmigaHybridWasmModule;
let restoreFetch = (): void => {};

beforeAll(async () => {
  restoreFetch = installWasmNodeFetches([['amiga-hybrid', 'AmigaHybrid']]);
  m = await getAmigaHybridWasm();
});
afterAll(() => restoreFetch());
beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});
afterEach(() => { replayer.song = null; useTransportStore.setState({ isPlaying: false }); cleanup(); vi.restoreAllMocks(); });

const file = (): ArrayBuffer => useFormatStore.getState().amigaHybridFileData!;
const blocks = (): HybridSongBlocks => readHybridSong(m, file());
const value = (key: string): number => hybridSongValue(blocks(), hybridSongParam(key)!);
const set = (key: string, v: number): Promise<void> => setHybridSongValue(hybridSongParam(key)!, v);
const tracks = (f: ArrayBuffer): number[] => {
  const v = new DataView(f);
  return [...new Uint8Array(f, v.getUint32(0x20), v.getUint8(0x10))];
};

async function open(path: string): Promise<TrackerSong> {
  const song = await parseAmigaHybridFile(songBuffer(path), 'test.hyb');
  useFormatStore.setState({
    amigaHybridFileData: song.amigaHybridFileData as ArrayBuffer, uadeEditableFileData: song.uadeEditableFileData as ArrayBuffer,
    uadeEditableFileName: 'test.hyb', uadePatternLayout: song.uadePatternLayout, songFormat: 'AmigaHybrid',
  } as never);
  useTrackerStore.setState({ patterns: song.patterns, patternOrder: song.songPositions } as never);
  useInstrumentStore.setState({ instruments: song.instruments, currentInstrumentId: 1 } as never);
  setGridBaseline(baselineOf(song.patterns)); // as applySong does, after the patterns
  useProjectStore.getState().setMetadata({ name: 'test' });
  return song;
}

/** Loudness of `calls` blocks of the real worklet after `messages`. */
async function heard(messages: unknown[], calls: number): Promise<number> {
  const { proc, send } = await startWorklet('amiga-hybrid', 'AmigaHybrid');
  for (const message of messages) await send(message);
  let sum = 0;
  for (let i = 0; i < calls; i++) {
    const out = stereoOutputs(1);
    proc.process([], out);
    sum += out[0][0].reduce((s, v) => s + v * v, 0);
  }
  return Math.sqrt(sum / (calls * 128));
}

describe('the song controls', () => {
  it('every one is on the panel, has a MIDI route, and writes a file the player takes', async () => {
    await open(EFFECTS);
    const config = useInstrumentStore.getState().instruments[0].amigaHybrid!;
    const { container, getAllByText } = render(<AmigaHybridControls config={config} onChange={() => {}} />);
    await waitFor(() => expect(container.querySelector('[data-knob="amigaHybrid.masterLevel"]')).toBeTruthy());
    for (const def of HYBRID_SONG_PARAMS) {
      expect(getAllByText(def.label).length, def.key).toBeGreaterThan(0);
      if (def.bit === undefined && !def.options && !def.toggle) expect(container.querySelector(`[data-knob="amigaHybrid.${def.key}"]`), def.key).toBeTruthy();
    }
    for (const def of HYBRID_SONG_PARAMS.filter((d) => d.key !== 'fourChannels')) {
      const top = def.options ? def.options[def.options.length - 1].value : hybridSongMax(blocks(), def);
      for (const [n, want] of [[0, def.options ? def.options[0].value : def.min], [1, top]] as const) {
        routeParameterToEngine(`amigaHybrid.${def.key}`, n);
        // The player has no delay time 0 in a delay that is on.
        await vi.waitFor(() => expect(value(def.key), `${def.key} at ${n}`).toBe(def.unit === 'delay' && n === 0 ? Math.max(value(def.key), 0) && 1 : want));
      }
    }
    expect(Buffer.from(useFormatStore.getState().uadeEditableFileData!).equals(Buffer.from(file())), 'play and save hold the same').toBe(true);
  });

  it('the wavetable editor: every control is on the panel, the values have a MIDI route, and the edit reaches the playing song and the saved file', async () => {
    replayer.song = await open(SONG);
    const swapModule = vi.fn<(song: ArrayBuffer) => void>();
    vi.spyOn(AmigaHybridEngine, 'hasInstance').mockReturnValue(true);
    vi.spyOn(AmigaHybridEngine, 'getInstance').mockReturnValue({ swapModule } as unknown as AmigaHybridEngine);
    useTransportStore.setState({ isPlaying: true });
    const tables = () => readHybridWavetables(m, new Uint8Array(file()));
    const config = useInstrumentStore.getState().instruments[0].amigaHybrid!;
    const { container, getByText, getAllByText } = render(<AmigaHybridControls config={config} onChange={() => {}} />);
    await waitFor(() => expect(getByText('Add Wavetable')).toBeTruthy());
    expect(container.textContent).toContain('This song has no wavetables');
    fireEvent.click(getByText('Add Wavetable'));
    await waitFor(() => expect(container.querySelector('[data-knob="amigaHybrid.wavetableFrames"]')).toBeTruthy(), { timeout: 20000 });
    expect(tables()).toEqual([HYBRID_WAVE_GENERATORS[0].make()]);
    for (const label of ['Wavetable', 'Frame', 'Harmonic', 'Remove Last Wavetable', ...HYBRID_WAVE_PARAMS.map((d) => d.label), ...HYBRID_WAVE_GENERATORS.map((g) => g.label)]) {
      expect(getAllByText(label).length, label).toBeGreaterThan(0);
    }
    fireEvent.click(getByText('Organ Drawbars'));
    await vi.waitFor(() => expect(tables()).toEqual([HYBRID_WAVE_GENERATORS[3].make()]));
    fireEvent.click(container.querySelector('[data-knob="amigaHybrid.wavetableHarmonicLevel"]')!); // the knob of this test gives the lowest value
    await vi.waitFor(() => expect(tables()[0].levels[0]).toBe(0));
    // [key, MIDI value, what the wavetable holds then]; 64 frames leave room for 32 harmonics
    const routes = [['wavetableFrames', 0, 2], ['wavetableFrames', 1, 64], ['wavetableHarmonics', 0, 0], ['wavetableHarmonics', 1, 5], ['wavetableHarmonicLevel', 1, 255], ['wavetableHarmonicLevel', 0, 0]] as const;
    expect([...new Set(routes.map(([key]) => key))]).toEqual(HYBRID_WAVE_PARAMS.map((d) => d.key));
    for (const [key, n, want] of routes) {
      routeParameterToEngine(`amigaHybrid.${key}`, n);
      await vi.waitFor(() => expect(hybridWaveValue(tables()[0], key), `${key} at ${n}`).toBe(want));
    }
    expect(() => describeAmigaHybrid(m, new Uint8Array(file()))).not.toThrow();
    expect(Buffer.from(useFormatStore.getState().uadeEditableFileData!).equals(Buffer.from(file())), 'play and save hold the same').toBe(true);
    await vi.waitFor(() => expect(readHybridWavetables(m, new Uint8Array(swapModule.mock.calls.at(-1)![0]))).toEqual(tables()), { timeout: 20000 });
    fireEvent.click(getByText('Remove Last Wavetable'));
    await vi.waitFor(() => expect(tables()).toEqual([]));
    expect(container.textContent).toContain('This song has no wavetables');
  }, 60000);

  it('two knobs moved at once both land', async () => {
    await open(EFFECTS);
    await Promise.all([set('reverbSize', 11), set('chorusRate', 22)]);
    expect([value('reverbSize'), value('chorusRate')]).toEqual([11, 22]);
  });

  it('a delay with no time gets the shortest one when it is switched on', async () => {
    await open(SONG);
    await set('delay1On', 0);
    await set('delay1Left', 0);
    expect(value('delay1Left')).toBe(0);
    await set('delay1On', 1);
    expect([value('delay1On'), value('delay1Left')]).toEqual([1, 1]);
  });

  it('another mix rate keeps the tempo, and the instruments show their times at it', async () => {
    await open(SONG);
    const before = value('tempo');
    await set('mixRate', 1);
    expect([value('mixRate'), value('tempo')]).toEqual([1, before]);
    expect(new Set(useInstrumentStore.getState().instruments.map((i) => i.amigaHybrid?.period))).toEqual(new Set([161]));
  });

  it('four channels puts the tracks on channels 0 to 3, and back on their side', async () => {
    await open(SONG);
    expect(tracks(file()).some((t) => t > 3), 'the song has panned tracks').toBe(true);
    const count = tracks(file()).length;
    await set('fourChannels', 1);
    expect([value('fourChannels'), tracks(file())]).toEqual([1, Array.from({ length: count }, (_, i) => i & 3)]);
    await set('fourChannels', 0);
    expect(tracks(file())).toEqual(Array.from({ length: count }, (_, i) => [0, 255, 255, 0][i & 3]));
  });

  it('a refused block leaves the file with its tracks', () => {
    const source = new Uint8Array(songBuffer(FOUR));
    const { song } = readHybridSong(m, source.slice().buffer);
    song[0] ^= 1;
    song[7] = 0; // no ticks per row
    expect(writeHybridBlock(m, source, -2, song)).toBeNull();
  });

  it('the plots move with every effect value but the master level', async () => {
    await open(EFFECTS);
    const b = blocks();
    for (const def of HYBRID_SONG_PARAMS) {
      if (def.block || def.group === 'notDucked' || def.key === 'masterLevel') continue;
      const at = (v: number): string => JSON.stringify(hybridSongPlots(withHybridSongValue(b, def, v), ['a', 'b'])[def.group]?.map((p) => [p.series, p.readout ?? '']));
      expect(at(hybridSongMax(b, def)), def.key).not.toBe(at(def.min));
      expect(at(def.min), def.key).not.toMatch(/null|NaN/);
    }
  });
});

describe('ducking and the compressor', () => {
  const COMPRESSOR = ['compressorThreshold', 'compressorRatio', 'compressorAttack', 'compressorRelease', 'compressorMakeup'];
  const values = (keys: string[]): number[] => keys.map(value);

  it('the switch starts with audible values, keeps those already set, and comes back with the ratio it had', async () => {
    await open(SONG);
    expect(blocks().effects.slice(18), 'a song from before has none of it').toEqual(Array(14).fill(0));
    await set('compressorOn', 1);
    expect(values(COMPRESSOR)).toEqual([120, 224, 32, 56, 64]);
    await set('compressorRatio', 100);
    await set('compressorOn', 0);
    expect([value('compressorOn'), ...values(COMPRESSOR)]).toEqual([0, 120, 0, 32, 56, 64]);
    await set('compressorOn', 1);
    expect([value('compressorOn'), value('compressorRatio')]).toEqual([1, 100]);

    await open(SONG);
    await set('compressorMakeup', 10);
    await set('compressorRatio', 50); // the knob switches it on too
    expect(values(COMPRESSOR)).toEqual([120, 50, 32, 56, 10]);
  });

  it('a duck source starts with an amount and a release, and ends at the last track', async () => {
    await open(SONG);
    await set('duckSource', 99);
    expect(values(['duckSource', 'duckAmount', 'duckRelease'])).toEqual([blocks().tracks, 215, 55]);
    await set('duckAmount', 40);
    await set('duckSource', 0);
    await set('duckSource', 1);
    expect(values(['duckSource', 'duckAmount', 'duckRelease'])).toEqual([1, 40, 55]);
    await set('notDucked1', 1);
    await set('notDucked16', 1);
    expect(blocks().effects.slice(28, 30)).toEqual([128, 1]);
  });

  it('stereo width is a signed byte', async () => {
    await open(SONG);
    await set('stereoWidth', -128);
    expect([value('stereoWidth'), blocks().effects[25]]).toEqual([-128, 128]);
  });
});

describe('undo', () => {
  const undo = async (dir: 'undoEdit' | 'redoEdit', done: () => void): Promise<void> => { useTrackerStore.getState()[dir](); await vi.waitFor(done, { timeout: 20000 }); };

  it('takes back a song edit in one step, a turned knob as one, and gives the first file back', async () => {
    await open(SONG);
    useHistoryStore.getState().clearHistory();
    const first = Buffer.from(file());
    await set('compressorOn', 1);
    await set('stereoWidth', 10);
    await set('stereoWidth', 20);
    await setHybridSongValue(hybridSongParam('reverbMotion')!, 1, true); // a controller records nothing
    await setHybridSongValue(hybridSongParam('reverbMotion')!, 0, true);
    expect(useHistoryStore.getState().undoStack.length).toBe(2);
    await undo('undoEdit', () => expect([value('stereoWidth'), value('compressorOn')]).toEqual([0, 1]));
    await undo('undoEdit', () => expect(first.equals(Buffer.from(file()))).toBe(true));
    expect(first.equals(Buffer.from(useFormatStore.getState().uadeEditableFileData!)), 'the file for saving too').toBe(true);
    await undo('redoEdit', () => expect(value('compressorRatio')).toBe(224));
  }, 60000);

  it('takes back an edit of the patch', async () => {
    await open(SONG);
    useHistoryStore.getState().clearHistory();
    const { id, amigaHybrid } = useInstrumentStore.getState().instruments.find((i) => i.amigaHybrid?.kind === 1)!;
    const now = (): number[] => useInstrumentStore.getState().getInstrument(id)!.amigaHybrid!.params;
    const before = [...amigaHybrid!.params];
    for (const v of [50, 90]) {
      const params = now().map((b, i) => (i === 45 ? v : b));
      recordHybridPatchEdit(id, { params });
      useInstrumentStore.getState().updateInstrument(id, { amigaHybrid: { ...amigaHybrid!, params } });
    }
    expect([useHistoryStore.getState().undoStack.length, now()[45]]).toEqual([1, 90]);
    await undo('undoEdit', () => expect(now()).toEqual(before));
    await undo('redoEdit', () => expect(now()[45]).toBe(90));
  }, 60000);
});

describe('names', () => {
  it('a title and instrument names are saved in a file that had none, and come back', async () => {
    const song = await parseAmigaHybridFile(songBuffer(SONG), 'test.hyb');
    song.name = 'Räksmörgås';
    song.instruments[1].name = 'Bass';
    const out = await exportAmigaHybrid(song);
    expect(out.warnings).toEqual([]);
    const back = await parseAmigaHybridFile(out.data, 'other.hyb');
    expect([back.name, back.instruments.map((i) => i.name)]).toEqual(['Räksmörgås', ['', 'Bass', '', '', '', '', '']]);
    expect(Buffer.from((await exportAmigaHybrid(back)).data).equals(Buffer.from(out.data))).toBe(true);

    back.instruments[0].name = 'A name of more than twenty-four letters';
    const cut = await exportAmigaHybrid(back);
    expect(cut.warnings).toEqual([expect.stringMatching(/was not saved in full/)]);
    expect((await parseAmigaHybridFile(cut.data, 'x.hyb')).instruments[0].name).toBe('A name of more than twent'.slice(0, 24));
  });
});

describe('from the knob to the ear', () => {
  const panel = (): ReturnType<typeof render> => render(<AmigaHybridControls
    config={useInstrumentStore.getState().instruments[0].amigaHybrid!}
    onChange={(u: Partial<AmigaHybridConfig>) => {
      const own = useInstrumentStore.getState().instruments[0];
      useInstrumentStore.getState().updateInstrument(own.id, { amigaHybrid: { ...own.amigaHybrid!, ...u } });
    }}
  />);

  it.each(['masterLevel', 'volume'])('%s turned down reaches the playing song and makes it quieter', async (key) => {
    replayer.song = await open(EFFECTS);
    const swapModule = vi.fn<(song: ArrayBuffer) => void>();
    vi.spyOn(AmigaHybridEngine, 'hasInstance').mockReturnValue(true);
    vi.spyOn(AmigaHybridEngine, 'getInstance').mockReturnValue({ swapModule } as unknown as AmigaHybridEngine);
    useTransportStore.setState({ isPlaying: true });
    const { container } = panel();
    await waitFor(() => expect(container.querySelector(`[data-knob="amigaHybrid.${key}"]`)).toBeTruthy());
    fireEvent.click(container.querySelector(`[data-knob="amigaHybrid.${key}"]`)!);
    await vi.waitFor(() => expect(swapModule).toHaveBeenCalled(), { timeout: 20000 });
    const start = { type: 'loadModule', moduleData: songBuffer(EFFECTS) };
    const swap = { type: 'swapModule', moduleData: swapModule.mock.calls.at(-1)![0] };
    const plain = await heard([start], 600), turned = await heard([start, swap], 600);
    expect(plain).toBeGreaterThan(0.005);
    expect(turned).toBeLessThan(plain);
  }, 60000);

  it('a held key follows a knob, a key let go does not', async () => {
    await open(SONG);
    const posted: Array<{ type: string; moduleData?: ArrayBuffer }> = [];
    vi.spyOn(AmigaHybridKeyEngine.prototype as unknown as { initialize: () => void }, 'initialize').mockImplementation(() => {});
    vi.spyOn(AmigaHybridKeyEngine.prototype, 'ready').mockResolvedValue(undefined);
    const engine = new (AmigaHybridKeyEngine as unknown as new () => AmigaHybridKeyEngine)();
    Object.assign(engine, { workletNode: { port: { postMessage: (x: { type: string }) => posted.push(x) }, disconnect() {} } });
    const turn = (v: number): void => {
      const own = useInstrumentStore.getState().instruments[0];
      const params = [...own.amigaHybrid!.params];
      params[0] = v;
      useInstrumentStore.getState().updateInstrument(own.id, { amigaHybrid: { ...own.amigaHybrid!, params } });
    };
    engine.noteOn(0, 49, 64);
    await vi.waitFor(() => expect(posted.map((p) => p.type)).toEqual(['loadModule', 'noteOn']));
    turn(0);
    await vi.waitFor(() => expect(posted.map((p) => p.type)).toEqual(['loadModule', 'noteOn', 'swapModule']));
    engine.noteOff();
    turn(90);
    await new Promise((r) => setTimeout(r, 50));
    expect(posted.map((p) => p.type)).toEqual(['loadModule', 'noteOn', 'swapModule', 'noteOff']);

    const quiet = await heard(posted.slice(0, 3), 100);
    expect(await heard(posted.slice(0, 2), 100)).toBeGreaterThan(0.004);
    expect(quiet).toBeLessThan(0.0005);
  });

  it('a held key sounds on after a change the player must open the song for', async () => {
    await open(SONG);
    const original = file();
    await set('softLimitOn', value('softLimitOn') ? 0 : 1);
    const start = [{ type: 'loadModule', moduleData: original, previewOnly: true }, { type: 'noteOn', instrument: 1, note: 49, velocity: 64 }];
    expect(await heard([...start, { type: 'swapModule', moduleData: file() }], 80)).toBeGreaterThan(0.004);
  });
});

describe('the shape of the song and its samples', () => {
  const playing = async (path: string): Promise<ReturnType<typeof vi.fn<(song: ArrayBuffer) => void>>> => {
    replayer.song = await open(path);
    const swapModule = vi.fn<(song: ArrayBuffer) => void>();
    vi.spyOn(AmigaHybridEngine, 'hasInstance').mockReturnValue(true);
    vi.spyOn(AmigaHybridEngine, 'getInstance').mockReturnValue({ swapModule } as unknown as AmigaHybridEngine);
    useTransportStore.setState({ isPlaying: true });
    return swapModule;
  };
  const last = (swap: { mock: { calls: ArrayBuffer[][] } }): ReturnType<typeof describeAmigaHybrid> => describeAmigaHybrid(m, new Uint8Array(swap.mock.calls.at(-1)![0]));

  it('a changed order list reaches the playing song', async () => {
    const swapModule = await playing(SONG);
    useTrackerStore.getState().setPatternOrder([2, 0]);
    await vi.waitFor(() => expect(swapModule).toHaveBeenCalled(), { timeout: 20000 });
    expect(last(swapModule).orders).toEqual([2, 0]);
    const start = { type: 'loadModule', moduleData: songBuffer(SONG) };
    expect(await heard([start, { type: 'swapModule', moduleData: swapModule.mock.calls.at(-1)![0] }], 600)).toBeGreaterThan(0.004);
  }, 60000);

  it('an added track and an added pattern reach the playing song', async () => {
    const swapModule = await playing(SONG);
    const { tracks, patterns } = describeAmigaHybrid(m, new Uint8Array(file()));
    useTrackerStore.getState().addChannel();
    useTrackerStore.getState().addPattern(32);
    expect(useTrackerStore.getState().patterns[0].channels.length).toBe(tracks + 1);
    await vi.waitFor(() => {
      expect(swapModule).toHaveBeenCalled();
      expect([last(swapModule).tracks, last(swapModule).patterns.length]).toEqual([tracks + 1, patterns.length + 1]);
    }, { timeout: 20000 });
  }, 60000);

  it('a sound file picked on the panel is in both files, drawn, and saved', async () => {
    const song = await open(SONG);
    const own = song.instruments.find((i) => i.amigaHybrid?.kind === 0)!;
    useInstrumentStore.setState({ currentInstrumentId: own.id } as never);
    const wave = Float32Array.from({ length: 2000 }, (_, i) => Math.sin(i / 5));
    vi.stubGlobal('OfflineAudioContext', class { decodeAudioData() { return Promise.resolve({ length: 2000, numberOfChannels: 2, getChannelData: () => wave }); } });
    const { findByLabelText } = render(<AmigaHybridControls config={own.amigaHybrid!} onChange={() => {}} />);
    const picked = new File([new Uint8Array(4)], 'a.wav');
    Object.defineProperty(picked, 'arrayBuffer', { value: () => Promise.resolve(new ArrayBuffer(4)) });
    fireEvent.change(await findByLabelText('Sample file'), { target: { files: [picked] } });
    await waitFor(() => expect(readHybridSample(m, new Uint8Array(file()), own.id).data.length).toBe(2000));
    // The panel draws this text on a canvas.
    expect(hybridSamplePlot(readHybridSample(m, new Uint8Array(file()), own.id), '').readout).toMatch(/^0\.070 s, 2860\d Hz$/);
    expect(Buffer.from(useFormatStore.getState().uadeEditableFileData!).equals(Buffer.from(file()))).toBe(true);
    const out = await exportAmigaHybrid({ ...song, uadeEditableFileData: useFormatStore.getState().uadeEditableFileData! });
    expect(out.warnings).toEqual([]);
    expect(readHybridSample(m, out.data, own.id).data[8]).toBe(Math.min(127, Math.round(Math.sin(8 / 5) * 128)));
  });
});

describe('frozen instruments', () => {
  const FROZEN = { length: 12, lowest: 40, highest: 52 };
  /** Kind, length, lowest and highest note as the instrument table of the file holds them. */
  const entry = (f: Uint8Array, id: number): number[] => {
    const at = new DataView(f.buffer, f.byteOffset).getUint32(0x2c) + (id - 1) * 24;
    return [0, 2, 8, 9].map((n) => f[at + n]);
  };
  const config = (id: number): AmigaHybridConfig => useInstrumentStore.getState().instruments.find((i) => i.id === id)!.amigaHybrid!;
  const edit = (id: number, u: Partial<AmigaHybridConfig>): void => useInstrumentStore.getState().updateInstrument(id, { amigaHybrid: { ...config(id), ...u } });
  const save = (song: TrackerSong): ReturnType<typeof exportAmigaHybrid> => exportAmigaHybrid({ ...song, instruments: useInstrumentStore.getState().instruments });

  it('the switch, length and notes are saved, come back, and outlive an edit, a new pattern and the way back to live', async () => {
    const song = await open(SONG);
    edit(2, { kind: 3, frozen: FROZEN });
    const out = await save(song);
    expect(out.warnings).toEqual([]);
    expect(entry(out.data, 2)).toEqual([3, 12, 40, 52]);
    expect(entry(out.data, 3)).toEqual([1, 0, 0, 0]);

    const back = await parseAmigaHybridFile(out.data, 'back.hyb');
    expect(back.instruments[1].amigaHybrid).toMatchObject({ kind: 3, frozen: FROZEN });
    expect(back.instruments[2].amigaHybrid!.frozen).toBeUndefined();
    useInstrumentStore.setState({ instruments: back.instruments } as never);
    edit(2, { params: config(2).params.map((v, i) => (i === 0 ? 77 : v)) });
    const pattern = { ...back.patterns[0], id: 'more' };
    const longer = await save({ ...back, patterns: [...back.patterns, pattern], songPositions: [...back.songPositions, back.patterns.length] });
    expect(longer.warnings).toEqual([]);
    expect(entry(longer.data, 2)).toEqual([3, 12, 40, 52]);
    const again = await parseAmigaHybridFile(longer.data, 'again.hyb');
    expect(again.instruments[1].amigaHybrid!.params[0]).toBe(77);

    edit(2, { kind: 1 });
    expect(entry((await save(back)).data, 2)).toEqual([1, 0, 0, 0]);
    edit(2, { kind: 3, frozen: { ...FROZEN, length: 0 } });
    expect((await save(back)).warnings).toEqual([expect.stringMatching(/instrument 2 was not saved/)]);
  });

  it('an instrument that shares the patch follows the sound and keeps its own switch', async () => {
    await open(SONG);
    useInstrumentStore.setState((s) => ({ instruments: s.instruments.map((i) => (i.id === 3 ? { ...i, amigaHybrid: { ...config(2) } } : i)) }));
    const params = config(2).params.map((v, i) => (i === 0 ? 55 : v));
    edit(2, { kind: 3, frozen: FROZEN, params });
    expect(config(3)).toMatchObject({ kind: 1, params });
    expect(config(3).frozen).toBeUndefined();
  });

  /** The panel of instrument 2, wired as SynthTypeDispatcher wires it. */
  const panel = (): ReturnType<typeof render> => render(<AmigaHybridControls config={config(2)} onChange={(u) => { recordHybridPatchEdit(2, u); edit(2, u); }} />);

  it('the panel freezes and thaws the instrument in the saved file, and undo takes back the switch and a whole turn', async () => {
    const song = await open(SONG);
    useHistoryStore.getState().clearHistory();
    const view = panel();
    fireEvent.click(view.getByRole('button', { name: 'Freeze' }));
    const start = config(2).frozen!;
    expect(config(2).kind).toBe(3);
    expect(entry((await save(song)).data, 2)).toEqual([3, start.length, start.lowest, start.highest]);
    for (const length of [25, 20, 15]) { recordHybridPatchEdit(2, { kind: 3, frozen: { ...start, length } }); edit(2, { frozen: { ...start, length } }); }
    expect(useHistoryStore.getState().undoStack.length).toBe(2);
    useTrackerStore.getState().undoEdit();
    await vi.waitFor(() => expect(config(2)).toMatchObject({ kind: 3, frozen: start }));
    useTrackerStore.getState().undoEdit();
    await vi.waitFor(() => expect(config(2).kind).toBe(1));
    useTrackerStore.getState().redoEdit();
    await vi.waitFor(() => expect(config(2).kind).toBe(3));
    view.rerender(<AmigaHybridControls config={config(2)} onChange={(u) => edit(2, u)} />);
    fireEvent.click(view.getByRole('button', { name: 'Freeze' }));
    expect(entry((await save(song)).data, 2)).toEqual([1, 0, 0, 0]);
  }, 60000);

  it('a turned knob of the rendering is sent once, when it rests; a live one is sent while it turns', async () => {
    await open(SONG);
    edit(2, { kind: 3, frozen: FROZEN });
    replayer.song = { ...await parseAmigaHybridFile(file(), 'x.hyb'), instruments: useInstrumentStore.getState().instruments };
    const swapped: number[] = [];
    vi.spyOn(AmigaHybridEngine, 'hasInstance').mockReturnValue(true);
    vi.spyOn(AmigaHybridEngine, 'getInstance').mockReturnValue({ swapModule: () => { swapped.push(Date.now()); } } as unknown as AmigaHybridEngine);
    useTransportStore.setState({ isPlaying: true });
    const turn = async (byte: number): Promise<number> => {
      for (let v = 1; v <= 16; v++) {
        edit(2, { params: config(2).params.map((b, i) => (i === byte ? v : b)) });
        await new Promise((r) => setTimeout(r, 50));
      }
      return Date.now() - 50;
    };
    await new Promise((r) => setTimeout(r, 1500)); // the sends of the edits above
    swapped.length = 0;
    const last = await turn(44); // Vowel: in the rendering
    await vi.waitFor(() => expect(swapped.length).toBe(1), { timeout: 5000 });
    expect(swapped[0]).toBeGreaterThanOrEqual(last + 250);
    await new Promise((r) => setTimeout(r, 700));
    expect(swapped.length).toBe(1);
    await turn(0); // Volume: live
    expect(swapped.length).toBeGreaterThan(3);
  }, 60000);

  it('the first turned knob of the rendering waits for its rest too', async () => {
    await open(SONG);
    edit(2, { kind: 3, frozen: FROZEN });
    await new Promise((r) => setTimeout(r, 1500)); // the send of the edit above
    replayer.song = { ...await parseAmigaHybridFile(file(), 'x.hyb'), instruments: useInstrumentStore.getState().instruments };
    const swapped: number[] = [];
    vi.spyOn(AmigaHybridEngine, 'hasInstance').mockReturnValue(true);
    vi.spyOn(AmigaHybridEngine, 'getInstance').mockReturnValue({ swapModule: () => { swapped.push(Date.now()); } } as unknown as AmigaHybridEngine);
    useTransportStore.setState({ isPlaying: true });
    const turned = Date.now();
    edit(2, { params: config(2).params.map((b, i) => (i === 44 ? b + 1 : b)) });
    await vi.waitFor(() => expect(swapped.length).toBe(1), { timeout: 5000 });
    expect(swapped[0]).toBeGreaterThanOrEqual(turned + 250);
  }, 60000);

  it('a held key hears a turned knob of the rendering once, a live one at once', async () => {
    await open(SONG);
    edit(2, { kind: 3, frozen: FROZEN });
    const posted: string[] = [];
    vi.spyOn(AmigaHybridKeyEngine.prototype as unknown as { initialize: () => void }, 'initialize').mockImplementation(() => {});
    vi.spyOn(AmigaHybridKeyEngine.prototype, 'ready').mockResolvedValue(undefined);
    const engine = new (AmigaHybridKeyEngine as unknown as new () => AmigaHybridKeyEngine)();
    Object.assign(engine, { workletNode: { port: { postMessage: (x: { type: string }) => posted.push(x.type) }, disconnect() {} } });
    engine.noteOn(1, 49, 64);
    await vi.waitFor(() => expect(posted).toEqual(['loadModule', 'noteOn']));
    for (let v = 1; v <= 10; v++) {
      edit(2, { params: config(2).params.map((b, i) => (i === 44 ? v : b)) });
      await new Promise((r) => setTimeout(r, 30));
    }
    expect(posted.length).toBe(2);
    await vi.waitFor(() => expect(posted.length).toBe(3), { timeout: 3000 });
    await new Promise((r) => setTimeout(r, 500));
    expect(posted.length).toBe(3);
    edit(2, { params: config(2).params.map((b, i) => (i === 0 ? 9 : b)) });
    await vi.waitFor(() => expect(posted.length).toBe(4), { timeout: 250, interval: 10 });
    engine.noteOff();
  }, 60000);

  it('the player renders it at load: the first note is the live one, and the cost meter gets its loop', async () => {
    const player = m as AmigaHybridWasmModule & {
      _hy_wasm_load(at: number, length: number, rate: number): number; _hy_wasm_set_pos(order: number, row: number): void;
      _hy_wasm_note_on(track: number, instrument: number, note: number, volume: number): void;
      _hy_wasm_mix_block(at: number): number; _hy_wasm_load_counts(at: number): void; _hy_wasm_replace(at: number, length: number): number;
    };
    const song = await open(SONG);
    const live = (await save(song)).data;
    edit(2, { kind: 3, frozen: { length: 20, lowest: 48, highest: 48 } });
    const frozen = (await save(song)).data;
    const at = player._malloc(live.length + 4096);
    const play = (f: Uint8Array): { sound: Buffer; loops: number } => {
      player.HEAPU8.set(f, at);
      expect(player._hy_wasm_load(at, f.length, 48000)).toBe(0);
      player._hy_wasm_set_pos(-1, 0);
      player._hy_wasm_load_counts(at);
      player._hy_wasm_note_on(0, 2, 48, 64);
      const sound: Buffer[] = [];
      for (let i = 0; i < 40; i++) sound.push(Buffer.from(player.HEAPU8.slice(at, at + 4 * player._hy_wasm_mix_block(at))));
      player._hy_wasm_load_counts(at);
      return { sound: Buffer.concat(sound), loops: new Int32Array(player.HEAPU8.buffer, at, 57).slice(52).reduce((a, b) => a + b) };
    };
    const [a, b] = [play(live), play(frozen)];
    expect(a.sound.some((v) => v !== 0)).toBe(true);
    expect(b.sound.equals(a.sound)).toBe(true);
    expect([a.loops, b.loops > 0]).toEqual([0, true]);

    // The volume goes into the sounding song; what is in the rendering, and the switch, need the song opened anew.
    const patch = new DataView(frozen.buffer, frozen.byteOffset).getUint32(new DataView(frozen.buffer, frozen.byteOffset).getUint32(0x2c) + 24 + 4);
    const replace = (f: Uint8Array): number => { player.HEAPU8.set(f, at); return player._hy_wasm_replace(at, f.length); };
    const changed = (byte: number): Uint8Array => { const f = frozen.slice(); f[patch + byte] ^= 1; return f; };
    expect([changed(0), changed(21), changed(44), live].map(replace)).toEqual([0, -2, -2, -2]);
    player._free(at);
  });
});
