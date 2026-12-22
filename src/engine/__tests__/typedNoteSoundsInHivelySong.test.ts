/**
 * Owner 2026-12-22: "ahx notes i enter dont play when i play the ahx song".
 *
 * Cause: a note typed in the Hively view was stored with instrument 0. The replayer starts a voice only on a step that
 * names an instrument, so a note on an empty row was silent. HivelyTracker stores the selected instrument with every
 * typed note (gui.c, UNT_STP_NOTEANDINS).
 *
 * The keystroke goes through the format editor's own key handler (handleFormatKey) and the view's write path
 * (hivelyCellChangeFor); the grid view's keystroke ends in useTrackerStore.setCell. The next play's module is what play
 * loads (editedModuleForPlay). The real worklet and WASM play it, on the blank AHX song, so any sound is the typed note.
 */
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { openWorklet, peak } from './helpers/workletHarness';

vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});
vi.mock('@stores/useInstrumentTypeStore', () => ({
  useInstrumentTypeStore: { getState: () => ({ resetClassified: () => {}, classifyInstruments: () => {} }) },
}));
vi.mock('@/stores/useNotificationStore', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/modland/ModlandDetector', () => ({ checkModlandFile: vi.fn(async () => ({ found: true })) }));
vi.mock('@/lib/songdb', () => ({ computeSongDBHash: () => '', lookupSongDB: async () => null }));
vi.mock('@engine/TrackerReplayer', async (orig) => {
  const replayer: object = new Proxy({}, { get: () => () => undefined });
  return { ...(await orig<object>()), getTrackerReplayer: () => replayer, peekTrackerReplayer: () => null };
});

const AMANDA = 'public/data/songs/ahx/amanda.ahx';
const BLANK = 'public/templates/ahx.ahx';
const setTrackStep = vi.fn();
const settle = () => new Promise((r) => setTimeout(r, 50));

async function load(rel: string): Promise<void> {
  const file = new File([new Uint8Array(readFileSync(rel))], basename(rel));
  const { importTrackerModule } = await import('@/lib/song/songBranches');
  await importTrackerModule({
    metadata: { title: basename(rel), type: 'MOD', channels: -1, patterns: -1, orders: -1, instruments: -1, samples: -1, duration: 0 },
    arrayBuffer: await file.arrayBuffer(), file,
  } as never, { useLibopenmpt: true } as never);
}

/** The module the next play loads. */
async function nextPlay(): Promise<ArrayBuffer> {
  const { liveTrackerSong } = await import('@/lib/song/liveSong');
  const { playingDescriptor } = await import('@/engine/replayer/liveCellEdits');
  const { editedModuleForPlay } = await import('@/engine/replayer/editedModuleForPlay');
  const song = liveTrackerSong();
  const desc = playingDescriptor(song);
  expect(desc?.key, 'the song plays on the Hively engine').toBe('Hively');
  const edited = await editedModuleForPlay(song, desc!);
  expect(edited, 'play loads the edited module').not.toBeNull();
  return edited instanceof Uint8Array ? edited.slice().buffer as ArrayBuffer : edited!.slice(0);
}

const stepIn = async (bytes: ArrayBuffer, position: number, channel: number, row: number) => {
  const { parseHivelyFile } = await import('@/lib/import/formats/HivelyParser');
  const native = parseHivelyFile(bytes.slice(0), 'song.ahx').hivelyNative!;
  return native.tracks[native.positions[position].track[channel]].steps[row];
};

async function openTune(bytes: ArrayBuffer) {
  const { hivelyTransform } = await import('@/engine/hively/HivelyEngine');
  const h = await openWorklet({ dir: 'hively', name: 'Hively', factory: 'createHively', transformJs: hivelyTransform });
  await h.send({ type: 'loadTune', buffer: bytes.slice(0), defStereo: 2 });
  await h.send({ type: 'play' });
  return h;
}

/** Press `z` in the Hively view's note column. */
async function pressNoteKey(channel: number, row: number, playing = false): Promise<void> {
  const { handleFormatKey } = await import('@/components/tracker/formatKeyboard');
  const { hivelyCellChangeFor } = await import('@/components/hively/hivelyEdit');
  const { HIVELY_COLUMNS } = await import('@/components/hively/hivelyAdapter');
  handleFormatKey({ key: 'z', preventDefault: () => {}, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, repeat: false } as unknown as KeyboardEvent, {
    columns: HIVELY_COLUMNS,
    channels: Array.from({ length: 4 }, () => ({ label: 'T', patternLength: 64, rows: [] })),
    isPlaying: () => playing, playbackRow: () => row,
    getCursor: () => ({ channelIndex: channel, rowIndex: row, columnIndex: 0 }), setCursor: () => {},
    getSelection: () => null, setSelection: () => {},
    onCellChange: hivelyCellChangeFor(0),
    copy: () => {}, clearSelection: () => {}, paste: () => {}, transpose: () => {},
    hexTyped: { current: null }, heldArrow: { current: null }, arrowRaf: { current: 0 },
  });
  await settle();
}

const selectInstrument = async (id: number) => {
  const { useInstrumentStore } = await import('@stores/useInstrumentStore');
  useInstrumentStore.setState({ currentInstrumentId: id });
};

describe('Hively: a typed note is heard when the song plays', { timeout: 120000 }, () => {
  beforeAll(async () => {
    await import('@stores');
    const { HivelyEngine } = await import('@/engine/hively/HivelyEngine');
    vi.spyOn(HivelyEngine, 'hasInstance').mockReturnValue(true);
    vi.spyOn(HivelyEngine, 'getInstance').mockReturnValue({ setPosition: () => {}, setTrackStep } as never);
  }, 120000);
  beforeEach(async () => {
    setTrackStep.mockClear();
    const { useEditorStore } = await import('@stores/useEditorStore');
    useEditorStore.setState({ recordMode: true, currentOctave: 3, editStep: 1 });
  });

  it('Hively view, a real AHX song: an empty row gets the note and the selected instrument, as one undo step', async () => {
    await load(AMANDA);
    const { useFormatStore } = await import('@stores/useFormatStore');
    const { undoHively } = await import('@/components/hively/hivelyEdit');
    const native = useFormatStore.getState().hivelyNative!;
    const track = native.positions[0].track.findIndex((t) => native.tracks[t].steps.some((s) => !s.note && !s.instrument));
    const row = native.tracks[native.positions[0].track[track]].steps.findIndex((s) => !s.note && !s.instrument);
    expect(row, 'the song has an empty row').toBeGreaterThanOrEqual(0);
    await selectInstrument(5);
    await pressNoteKey(track, row);
    const step = await stepIn(await nextPlay(), 0, track, row);
    expect(step.note).toBeGreaterThan(0);
    expect(step.instrument).toBe(5);
    undoHively();
    const back = useFormatStore.getState().hivelyNative!;
    expect(back.tracks[back.positions[0].track[track]].steps[row]).toMatchObject({ note: 0, instrument: 0 });
  });

  it('Hively view, song stopped: the next play sounds the note', async () => {
    await load(BLANK);
    const silent = readFileSync(BLANK);
    const blank = await openTune(silent.buffer.slice(silent.byteOffset, silent.byteOffset + silent.byteLength) as ArrayBuffer);
    expect(peak(await blank.render(200)), 'the blank song is silent').toBeLessThan(1e-6);
    await selectInstrument(8);
    await pressNoteKey(0, 0);
    const h = await openTune(await nextPlay());
    expect(peak(await h.render(200))).toBeGreaterThan(0.01);
  });

  it('Hively view, song playing: the running song sounds the note', async () => {
    await load(BLANK);
    const f = readFileSync(BLANK);
    const h = await openTune(f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength) as ArrayBuffer);
    await h.render(20);
    await selectInstrument(8);
    await pressNoteKey(1, 4, true);
    expect(setTrackStep).toHaveBeenCalledTimes(1);
    const [trackIdx, stepIdx, note, instrument, fx, fxParam, fxb, fxbParam] = setTrackStep.mock.calls[0] as number[];
    await h.send({ type: 'setTrackStep', trackIdx, stepIdx, note, instrument, fx, fxParam, fxb, fxbParam });
    expect(peak(await h.render(400))).toBeGreaterThan(0.01);
  });

  it('grid view: a note with its instrument reaches the next play and sounds', async () => {
    await load(BLANK);
    const { useTrackerStore } = await import('@stores/useTrackerStore');
    useTrackerStore.getState().setCell(2, 0, { note: 37, instrument: 8 });
    await settle();
    const bytes = await nextPlay();
    expect((await stepIn(bytes, 0, 2, 0)).instrument).toBe(8);
    const h = await openTune(bytes);
    expect(peak(await h.render(200))).toBeGreaterThan(0.01);
    // The Export dialog's dispatcher saves the open song as AHX, not HVL.
    const { liveTrackerSong } = await import('@/lib/song/liveSong');
    const { exportNativeSong } = await import('@/lib/export/nativeExportRouter');
    expect((await exportNativeSong(liveTrackerSong()))?.filename).toMatch(/\.ahx$/);
  });

  it('a pasted or cleared note leaves the instrument alone', async () => {
    await load(BLANK);
    const { hivelyCellChangeFor } = await import('@/components/hively/hivelyEdit');
    const { useFormatStore } = await import('@stores/useFormatStore');
    await selectInstrument(8);
    hivelyCellChangeFor(0)(0, 3, 'note', 25);
    const native = useFormatStore.getState().hivelyNative!;
    expect(native.tracks[native.positions[0].track[0]].steps[3]).toMatchObject({ note: 25, instrument: 0 });
  });
});
