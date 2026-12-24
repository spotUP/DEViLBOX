/**
 * Owner 2026-12-16: song controls live only in the FT2 panel and the footer. TFMX songs, CheeseCutter subtunes,
 * SID Factory II songs and MaxTrax scores go through the one subsong control (FT2SubsongInput, subsongSwitch), and
 * the format views no longer carry their own subsong select or readout.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { subsongStatus, switchSubsong, tfmxValidSubsongs } from '../subsongSwitch';
import { useFormatStore } from '@stores/useFormatStore';
import { useCheeseCutterStore } from '@stores/useCheeseCutterStore';
import { useSF2Store } from '@stores/useSF2Store';
import { useTransportStore } from '@stores/useTransportStore';
import type { TFMXNativeData } from '@/types/tfmxNative';
import type { FormatStore } from '@stores/useFormatStore';

const parseTFMXFile = vi.fn();
vi.mock('@lib/import/formats/TFMXParser', () => ({ parseTFMXFile: (...a: unknown[]) => parseTFMXFile(...a) }));

/** Song table with slots 0, 2 and 5 in use (start <= end, end below 0x1ff). */
function tfmxNative(active: number): TFMXNativeData {
  const songStarts = Array(32).fill(0x4000);
  const songEnds = Array(32).fill(0);
  for (const i of [0, 2, 5]) { songStarts[i] = i * 4; songEnds[i] = i * 4 + 3; }
  return { songStarts, songEnds, songTempos: Array(32).fill(5), activeSubsong: active } as unknown as TFMXNativeData;
}

const base = (): FormatStore => useFormatStore.getState();

describe('format subsong sources', () => {
  afterEach(() => {
    useFormatStore.setState({ sidMetadata: null, sf2Subsongs: null, tfmxNative: null, maxTraxData: null, maxTraxScore: 0 });
    vi.restoreAllMocks();
  });

  it('CheeseCutter subtunes are their own source, ahead of the SID engine source', () => {
    const sidMetadata = { format: 'CheeseCutter', subsongs: 3, currentSubsong: 1 } as FormatStore['sidMetadata'];
    expect(subsongStatus({ ...base(), sidMetadata })).toEqual({ source: 'cheesecutter', count: 3, current: 1 });
  });

  it('CheeseCutter switch sets the store subtune and restarts play', async () => {
    useFormatStore.setState({ sidMetadata: { format: 'CheeseCutter', subsongs: 3, currentSubsong: 0 } as FormatStore['sidMetadata'] });
    useCheeseCutterStore.setState({ subtuneCount: 3, currentSubtune: 0 });
    const stop = vi.fn(); const play = vi.fn(async () => {});
    useTransportStore.setState({ isPlaying: true, stop, play });
    await switchSubsong(2);
    expect(useCheeseCutterStore.getState().currentSubtune).toBe(2);
    expect(useFormatStore.getState().sidMetadata?.currentSubsong).toBe(2);
    expect(stop).toHaveBeenCalled();
    expect(play).toHaveBeenCalled();
    useTransportStore.setState({ isPlaying: false });
  });

  it('SID Factory II songs mirror into the format store and switch through selectSong', async () => {
    const selectSong = vi.fn();
    useSF2Store.setState({ songCount: 3, currentSong: 0, selectSong });
    expect(useFormatStore.getState().sf2Subsongs).toEqual({ count: 3, current: 0 });
    expect(subsongStatus(base())).toEqual({ source: 'sf2', count: 3, current: 0 });
    await switchSubsong(1);
    expect(selectSong).toHaveBeenCalledWith(1);
    useSF2Store.setState({ currentSong: 1 });
    expect(useFormatStore.getState().sf2Subsongs).toEqual({ count: 3, current: 1 });
    useSF2Store.setState({ songCount: 1, currentSong: 0 });
    expect(useFormatStore.getState().sf2Subsongs).toBeNull();
  });

  it('TFMX songs count the valid song slots and switch re-parses at the slot', async () => {
    expect(tfmxValidSubsongs(tfmxNative(2))).toEqual([0, 2, 5]);
    useFormatStore.setState({ tfmxNative: tfmxNative(2), uadeEditableFileData: new ArrayBuffer(8), uadeEditableFileName: 'mdat.test' });
    expect(subsongStatus(base())).toEqual({ source: 'tfmx', count: 3, current: 1 });
    parseTFMXFile.mockReturnValue({ tfmxNative: tfmxNative(5), patterns: [], songPositions: [0], initialSpeed: 5, initialBPM: 125 });
    await switchSubsong(2);
    expect(parseTFMXFile).toHaveBeenCalledWith(expect.any(ArrayBuffer), 'mdat.test', 5);
    expect(useFormatStore.getState().tfmxNative?.activeSubsong).toBe(5);
  });

  it('a TFMX song switch takes the times, layout and speed of the new song and starts a playing song again', async () => {
    const transport = useTransportStore.getState();
    const play = vi.fn(async () => {}), stop = vi.fn();
    useTransportStore.setState({ isPlaying: true, play, stop });
    const table = [{ patternIndex: 0, row: 0, cumulativeJiffies: 0 }], layout = { formatId: 'tfmx' };
    useFormatStore.setState({ tfmxNative: tfmxNative(2), tfmxFileData: new ArrayBuffer(8), uadePatternLayout: null, tfmxTimingTable: null, uadeEditableFileData: new ArrayBuffer(8), uadeEditableFileName: 'mdat.test' });
    parseTFMXFile.mockReturnValue({ tfmxNative: tfmxNative(5), patterns: [], songPositions: [0], tfmxTimingTable: table, uadePatternLayout: layout, initialSpeed: 4, initialBPM: 140 });
    try {
      await switchSubsong(2);
      expect(useFormatStore.getState().tfmxTimingTable).toEqual(table);
      expect(useFormatStore.getState().uadePatternLayout).toEqual(layout);
      expect(useTransportStore.getState()).toMatchObject({ speed: 4, bpm: 140 });
      expect(stop).toHaveBeenCalledTimes(1);
      expect(play).toHaveBeenCalledTimes(1);
    } finally {
      useTransportStore.setState({ isPlaying: false, play: transport.play, stop: transport.stop });
      useFormatStore.setState({ tfmxFileData: null, tfmxTimingTable: null, uadePatternLayout: null });
    }
  });

  it('MaxTrax scores are the subsongs; the switch sets the shown score', async () => {
    useFormatStore.setState({ maxTraxData: { scores: [{}, {}] } as unknown as FormatStore['maxTraxData'] });
    expect(subsongStatus(base())).toEqual({ source: 'maxtrax', count: 2, current: 0 });
    await switchSubsong(1);
    expect(useFormatStore.getState().maxTraxScore).toBe(1);
  });

  it('the format views carry no subsong control of their own', () => {
    const src = (p: string) => readFileSync(resolve(__dirname, '../../../', p), 'utf8');
    expect(src('components/tfmx/TFMXView.tsx')).not.toMatch(/handleSubsongChange|label: `Song \$\{/);
    expect(src('components/cheesecut/CheeseCutterView.tsx')).not.toMatch(/Subtune \{/);
    expect(src('components/sidfactory2/SF2View.tsx')).not.toMatch(/Song \{currentSong/);
    expect(src('components/tracker/MaxTraxView.tsx')).not.toMatch(/setScoreIndex|label: `Score/);
  });

  it('MusicLine shows no channel count of its own (the FT2 panel owns Channels)', () => {
    const src = readFileSync(resolve(__dirname, '../../../components/musicline/MusicLineView.tsx'), 'utf8');
    expect(src).not.toMatch(/channels ·/);
  });
});
