/**
 * U3a (plan 2026-10-07-one-load-save-export-path): ONE audio export.
 *
 * The Export panel and MCP export_wav / export_stems both reach
 * audioExportService.exportAudio (the sentinel counts the calls), and the same
 * song comes out as the same bytes through both, whether it is computed on the
 * offline render page or recorded from the export tap. The tap and the page
 * are deterministic stand-ins (a fixed signal); everything above them is the
 * real code: the panel component, the MCP handlers, the service, the page's
 * opener (DJSongRender), the transport orchestration, the encoders.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, cleanup, waitFor, fireEvent, screen } from '@testing-library/react';
import React from 'react';

const tap = vi.hoisted(() => ({ connects: 0, rate: 2000, seed: 0, hold: false }));

vi.mock('tone', async (importOriginal) => {
  const actual = await importOriginal<typeof import('tone')>();
  // The signal depends on how many captures already ran only through `seed`,
  // which each test pins; the two callers therefore see the same stream.
  const ctx = {
    get sampleRate() { return tap.rate; },
    destination: {},
    createGain: () => ({ gain: { value: 0 }, connect: () => {} }),
    createBuffer: (ch: number, len: number, sr: number) => {
      const data = Array.from({ length: ch }, () => new Float32Array(len));
      return { numberOfChannels: ch, length: len, sampleRate: sr, getChannelData: (c: number) => data[c] };
    },
    createScriptProcessor: () => {
      const proc: { onaudioprocess: ((e: unknown) => void) | null; connect: () => void; disconnect: () => void } = {
        onaudioprocess: null, connect: () => {}, disconnect: () => {},
      };
      return proc;
    },
  };
  return { ...actual, getContext: () => ({ rawContext: ctx }) };
});
vi.mock('@/engine/ToneEngine', () => ({ getToneEngine: () => ({ exportTap: {} }) }));
vi.mock('@/utils/audio-context', () => ({
  getDevilboxAudioContext: () => ({ state: 'running', resume: async () => {} }),
  // The tap: connecting the capture processor to it plays the fixed signal into it.
  getNativeAudioNode: () => ({
    connect: (proc: { onaudioprocess: ((e: unknown) => void) | null }) => {
      tap.connects++;
      if (tap.hold) return;
      const total = 120 * tap.rate;
      for (let at = 0; at < total; at += 4096) {
        const l = new Float32Array(4096); const r = new Float32Array(4096);
        for (let i = 0; i < 4096; i++) {
          l[i] = 0.5 * Math.sin((at + i + tap.seed) * 0.05);
          r[i] = 0.25 * Math.sin((at + i + tap.seed) * 0.031);
        }
        proc.onaudioprocess?.({ playbackTime: at / tap.rate, inputBuffer: { numberOfChannels: 2, getChannelData: (c: number) => (c === 0 ? l : r) } });
      }
    },
    disconnect: () => {},
  }),
}));
vi.mock('@/stores/useNotificationStore', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
// Sentinel: the real service, counted.
vi.mock('../audioExportService', async (importOriginal) => {
  const real = await importOriginal<typeof import('../audioExportService')>();
  return { ...real, exportAudio: vi.fn(real.exportAudio) };
});

import { AudioExportPanel } from '../AudioExportPanel';
import { exportAudio } from '../audioExportService';
import { exportWav, exportStems } from '@/bridge/handlers/writeHandlers';
import { useTransportStore } from '@/stores/useTransportStore';
import { useTrackerStore } from '@/stores/useTrackerStore';
import { notify } from '@/stores/useNotificationStore';
import type { SongRenderReply, SongRenderRequest } from '@/engine/dj/DJSongRender';

const played = vi.fn(async () => {});
const downloads: Blob[] = [];

type Way = 'offline' | 'live';
const firstPatterns = useTrackerStore.getState().patterns;
/** A scratch command (effect 0x21) is timed by screen frames, so its song is recorded live. */
function loadSong(way: Way) {
  useTrackerStore.setState({
    patterns: way === 'offline' ? firstPatterns : firstPatterns.map((p) => ({
      ...p, channels: p.channels.map((c, i) => (i ? c : { ...c, rows: c.rows.map((row, r) => (r ? row : { ...row, effTyp: 0x21, eff: 0x11 })) })),
    })),
  });
}

/** The render page: what it was asked, and what it answers. The happy-dom iframe loads nothing, so its window is this one. */
const page = { requests: [] as SongRenderRequest[], answer: 'song' as 'song' | 'error' | 'nothing' };
const renderFrame = () => document.querySelector('iframe[data-render-page]');
const appendChild = document.body.appendChild.bind(document.body);
function openRenderPage<T extends Node>(node: T): T {
  if (!(node instanceof HTMLIFrameElement)) return appendChild(node);
  expect(node.src).toContain('dj-render.html');
  node.removeAttribute('src');
  node.setAttribute('data-render-page', '');
  const pageWindow = {
    postMessage: (request: SongRenderRequest) => {
      page.requests.push(request);
      if (page.answer === 'nothing') return;
      if (page.answer === 'error') { reply({ type: 'error', error: 'The song rendered silent' }); return; }
      const length = Math.round(request.seconds * tap.rate);
      reply({
        type: 'done',
        left: Float32Array.from({ length }, (_, i) => 0.4 * Math.sin(i * 0.05)),
        right: Float32Array.from({ length }, (_, i) => 0.2 * Math.sin(i * 0.031)),
      });
    },
  };
  const reply = (data: SongRenderReply) => setTimeout(() => {
    const event = new MessageEvent('message', { data });
    Object.defineProperty(event, 'source', { value: pageWindow });
    window.dispatchEvent(event);
  }, 0);
  Object.defineProperty(node, 'contentWindow', { value: pageWindow });
  const added = appendChild(node);
  reply({ type: 'ready' });
  return added;
}
class PlainAudioBuffer {
  readonly length: number; readonly numberOfChannels: number; readonly sampleRate: number;
  private readonly data: Float32Array[];
  constructor(o: { length: number; numberOfChannels: number; sampleRate: number }) {
    this.length = o.length; this.numberOfChannels = o.numberOfChannels; this.sampleRate = o.sampleRate;
    this.data = Array.from({ length: o.numberOfChannels }, () => new Float32Array(o.length));
  }
  getChannelData(c: number) { return this.data[c]; }
  copyToChannel(from: Float32Array, c: number) { this.data[c].set(from); }
}

function silenceTransport() {
  useTransportStore.setState({
    play: played, stop: vi.fn(), setCurrentRow: vi.fn(), setCurrentPattern: vi.fn(), setIsLooping: vi.fn(),
    isLooping: false,
  } as never);
}

async function panelWav(): Promise<Uint8Array> {
  downloads.length = 0;
  const handlerRef: React.MutableRefObject<(() => Promise<false | void>) | null> = { current: null };
  render(
    <AudioExportPanel
      handlerRef={handlerRef} selectedPatternIndex={0} setSelectedPatternIndex={() => {}}
      isRendering={false} setIsRendering={() => {}} renderProgress={0} setRenderProgress={() => {}}
    />,
  );
  await handlerRef.current!();
  cleanup();
  expect(downloads).toHaveLength(1);
  return new Uint8Array(await downloads[0].arrayBuffer());
}

async function mcpWav(): Promise<Uint8Array> {
  const started = await exportWav({});
  expect(started.status).toBe('capturing');
  let done: Record<string, unknown> = {};
  await waitFor(async () => {
    done = await exportWav({ captureId: started.captureId });
    expect(done.status).toBe('done');
  }, { timeout: 20000 });
  return Uint8Array.from(atob(done.wavBase64 as string), (c) => c.charCodeAt(0));
}

describe('one audio export (U3a)', () => {
  beforeEach(() => {
    tap.connects = 0; tap.seed = 0; tap.hold = false;
    vi.mocked(exportAudio).mockClear(); vi.mocked(notify.info).mockClear(); played.mockClear();
    page.requests.length = 0; page.answer = 'song';
    loadSong('offline');
    vi.stubGlobal('AudioBuffer', PlainAudioBuffer);
    vi.spyOn(document.body, 'appendChild').mockImplementation(openRenderPage);
    silenceTransport();
    URL.createObjectURL = (b: Blob | MediaSource) => { downloads.push(b as Blob); return 'blob:x'; };
    URL.revokeObjectURL = () => {};
    HTMLAnchorElement.prototype.click = () => {};
  });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.mocked(document.body.appendChild).mockRestore(); });

  it.each<Way>(['offline', 'live'])('the Export panel and MCP export_wav both run exportAudio and give the same audio for the same song (%s)', async (way) => {
    loadSong(way);
    const fromPanel = await panelWav();
    expect(exportAudio).toHaveBeenCalledTimes(1);
    expect(vi.mocked(exportAudio).mock.calls[0][0]).toMatchObject({ scope: 'song', format: 'wav', unmuteAll: true });
    const panelConnects = tap.connects;

    const fromMcp = await mcpWav();
    expect(exportAudio).toHaveBeenCalledTimes(2);
    expect(vi.mocked(exportAudio).mock.calls[1][0]).toMatchObject({ scope: 'song', format: 'wav' });

    // The render ran once per caller, one way only: on the page, or through the transport's play and the tap.
    const [taken, computed] = way === 'live' ? [1, 0] : [0, 1];
    expect(panelConnects).toBe(taken);
    expect(tap.connects).toBe(2 * taken);
    expect(played).toHaveBeenCalledTimes(2 * taken);
    expect(page.requests).toHaveLength(2 * computed);
    if (way === 'offline') {
      const [a, b] = page.requests.map(({ seconds, sampleRate, asExport }) => ({ seconds, sampleRate, asExport }));
      expect(b).toEqual(a);
    }
    expect(renderFrame()).toBeNull();
    expect(fromPanel.length).toBeGreaterThan(44 + 2000 * 4);
    expect(Array.from(fromMcp)).toEqual(Array.from(fromPanel));
  }, 60000);

  it('closing the dialog during an offline song render ends the page and saves nothing', async () => {
    downloads.length = 0;
    page.answer = 'nothing';
    const handlerRef: React.MutableRefObject<(() => Promise<false | void>) | null> = { current: null };
    const { unmount } = render(
      <AudioExportPanel
        handlerRef={handlerRef} selectedPatternIndex={0} setSelectedPatternIndex={() => {}}
        isRendering={false} setIsRendering={() => {}} renderProgress={0} setRenderProgress={() => {}}
      />,
    );
    const running = handlerRef.current!();
    await waitFor(() => expect(page.requests).toHaveLength(1));
    expect(renderFrame()).not.toBeNull();

    unmount();
    expect(await running).toBe(false);
    expect(renderFrame()).toBeNull();
    expect(notify.info).toHaveBeenCalledWith('Export cancelled');
    expect(notify.error).not.toHaveBeenCalled();
    expect(downloads).toHaveLength(0);
    // The cancelled render is not recorded live instead.
    expect(played).not.toHaveBeenCalled();
    expect(tap.connects).toBe(0);
  }, 5000);

  it('a song the render page refuses is recorded live', async () => {
    page.answer = 'error';
    const result = await exportAudio({ scope: 'song' });
    expect(result.method).toBe('live-capture');
    expect(page.requests).toHaveLength(1);
    expect(tap.connects).toBe(1);
    expect(renderFrame()).toBeNull();
  }, 60000);

  it.each(['song', 'stems'])('closing the dialog during a live %s render stops the song and saves nothing', async (scope) => {
    loadSong('live');
    downloads.length = 0;
    tap.hold = true; // the capture runs but never fills up
    useTransportStore.setState({ isLooping: true } as never);
    const handlerRef: React.MutableRefObject<(() => Promise<false | void>) | null> = { current: null };
    const { unmount } = render(
      <AudioExportPanel
        handlerRef={handlerRef} selectedPatternIndex={0} setSelectedPatternIndex={() => {}}
        isRendering={false} setIsRendering={() => {}} renderProgress={0} setRenderProgress={() => {}}
      />,
    );
    const { stop, setIsLooping } = useTransportStore.getState();
    const running = scope === 'song' ? handlerRef.current!() : null;
    if (!running) fireEvent.click(screen.getByText(/Export Stems/));
    await waitFor(() => expect(played).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(tap.connects).toBe(1));

    unmount();
    if (running) expect(await running).toBe(false);
    // Once before the capture, once when it is cancelled.
    await waitFor(() => expect(stop).toHaveBeenCalledTimes(2));
    expect(setIsLooping).toHaveBeenLastCalledWith(true);
    await waitFor(() => expect(notify.info).toHaveBeenCalledWith('Export cancelled'));
    expect(notify.error).not.toHaveBeenCalled();
    expect(downloads).toHaveLength(0);
    expect(tap.connects).toBe(1);
  }, 5000);

  it('a pattern export renders that pattern alone on the page', async () => {
    useTransportStore.setState({ bpm: 125, speed: 3 });
    const result = await exportAudio({ scope: 'pattern', patternIndex: 0 });
    useTransportStore.setState({ speed: 6 });
    // 60 ms a row at speed 3, and the 2 s tail.
    expect(page.requests[0].seconds).toBeCloseTo(useTrackerStore.getState().patterns[0].length * 0.06 + 2, 6);
    expect(result.method).toBe('offline');
    expect(page.requests.map((r) => r.asExport?.patternIndex)).toEqual([0]);
    expect(tap.connects).toBe(0);
  }, 60000);

  it.each<Way>(['offline', 'live'])('the stems button and MCP export_stems both run exportAudio (scope stems) and give the same stems (%s)', async (way) => {
    loadSong(way);
    downloads.length = 0;
    // Two channels keep the per-channel passes short.
    const { patterns } = useTrackerStore.getState();
    useTrackerStore.setState({ patterns: patterns.map((p) => ({ ...p, channels: p.channels.slice(0, 2) })) });
    const handlerRef: React.MutableRefObject<(() => Promise<false | void>) | null> = { current: null };
    render(
      <AudioExportPanel
        handlerRef={handlerRef} selectedPatternIndex={0} setSelectedPatternIndex={() => {}}
        isRendering={false} setIsRendering={() => {}} renderProgress={0} setRenderProgress={() => {}}
      />,
    );
    fireEvent.click(screen.getByText(/Export Stems/));
    await waitFor(() => expect(exportAudio).toHaveBeenCalledTimes(1), { timeout: 60000 });
    await waitFor(() => expect(downloads.length).toBeGreaterThan(0), { timeout: 60000 });
    cleanup();
    expect(vi.mocked(exportAudio).mock.calls[0][0]).toMatchObject({ scope: 'stems', format: 'wav' });
    const panelStems = await Promise.all(downloads.map(async (b) => new Uint8Array(await b.arrayBuffer())));

    const res = await exportStems({});
    expect(exportAudio).toHaveBeenCalledTimes(2);
    expect(vi.mocked(exportAudio).mock.calls[1][0]).toMatchObject({ scope: 'stems', format: 'wav' });
    const stems = res.stems as Array<{ wavBase64: string }>;
    expect(stems).toHaveLength(2);
    expect(res.method).toBe(way === 'offline' ? 'offline' : 'live-solo-capture');
    expect(page.requests.map((r) => r.asExport?.soloChannel)).toEqual(way === 'offline' ? [0, 1, 0, 1] : []);
    expect(tap.connects).toBe(way === 'offline' ? 0 : 4);
    expect(panelStems).toHaveLength(2);
    stems.forEach((s, i) => {
      expect(Array.from(Uint8Array.from(atob(s.wavBase64), (c) => c.charCodeAt(0)))).toEqual(Array.from(panelStems[i]));
    });
  }, 240000);
});
