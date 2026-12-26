// Symptom: in the sample instrument editor the loop points cannot be dragged.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, fireEvent, act, waitFor, cleanup } from '@testing-library/react';
import { useInstrumentStore } from '@/stores';
import { SampleEditor } from '@/components/instruments/SampleEditor';
import type { InstrumentConfig } from '@typedefs/instrument';

const invalidateInstrument = vi.hoisted(() => vi.fn());
vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => ({ invalidateInstrument, getInstrument: vi.fn(), updateToneJsSynthInPlace: vi.fn() }),
}));

const FRAMES = 8000;
const RATE = 8000;

function wavBytes(): ArrayBuffer {
  const buf = new ArrayBuffer(44 + FRAMES * 2);
  const v = new DataView(buf);
  const s = (o: number, t: string) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
  s(0, 'RIFF'); v.setUint32(4, 36 + FRAMES * 2, true); s(8, 'WAVE'); s(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, RATE, true); v.setUint32(28, RATE * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  s(36, 'data'); v.setUint32(40, FRAMES * 2, true);
  for (let i = 0; i < FRAMES; i++) v.setInt16(44 + i * 2, Math.round(Math.sin(i / 20) * 12000), true);
  return buf;
}

function Harness({ id }: { id: number }) {
  const inst = useInstrumentStore((s) => s.instruments.find((i) => i.id === id)) as InstrumentConfig;
  return <SampleEditor instrument={inst} />;
}

const sampleOf = () => useInstrumentStore.getState().instruments.find((i) => i.id === 1)!.sample!;

describe('sample editor loop handles', () => {
  beforeEach(() => {
    vi.stubGlobal('AudioBuffer', class {
      readonly length: number; readonly sampleRate: number; readonly numberOfChannels: number; readonly duration: number;
      private ch: Float32Array[];
      constructor(o: { numberOfChannels: number; length: number; sampleRate: number }) {
        this.length = o.length; this.sampleRate = o.sampleRate; this.numberOfChannels = o.numberOfChannels;
        this.duration = o.length / o.sampleRate;
        this.ch = Array.from({ length: o.numberOfChannels }, () => new Float32Array(o.length));
      }
      getChannelData(c: number) { return this.ch[c]; }
      copyToChannel(d: Float32Array, c: number) { this.ch[c].set(d); }
    });
    // jsdom has no Web Audio. The editor decodes through decodeAudioWithWavFallback on
    // an AudioContext; native decode rejects like browsers do on low-rate WAVs, so the
    // WAV parser fallback runs. Context rate = file rate, so no resample is needed.
    vi.stubGlobal('AudioContext', class {
      readonly sampleRate = RATE;
      decodeAudioData() { return Promise.reject(new Error('EncodingError')); }
    });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(wavBytes(), { headers: { 'content-type': 'audio/wav' } })));
    vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue(
      { left: 0, top: 0, right: 1000, bottom: 150, width: 1000, height: 150, x: 0, y: 0, toJSON: () => ({}) } as DOMRect);
    useInstrumentStore.setState({
      instruments: [{
        id: 1, name: 'S', type: 'sample', synthType: 'Sampler', volume: -6, pan: 0, effects: [],
        parameters: {},
        sample: { url: 'data:audio/wav;base64,AAAA', baseNote: 'C4', detune: 0, loop: true, loopType: 'forward',
          loopStart: 2000, loopEnd: 6000, sampleRate: RATE, reverse: false, playbackRate: 1 },
      } as unknown as InstrumentConfig],
    });
  });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it('dragging a loop handle on the waveform moves loopStart / loopEnd and rebuilds the playing sampler', async () => {
    const invalidate = invalidateInstrument;
    invalidate.mockClear();
    const { container } = render(<Harness id={1} />);
    const canvas = container.querySelector('canvas') as HTMLCanvasElement;
    expect(canvas).toBeTruthy();
    // wait for the buffer to decode: the loop handle only exists then. The decoded
    // buffer is what renders the info line, so wait for that, not a fixed delay
    // (50 ms lost the race on a loaded machine and the drag hit no handle).
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    await waitFor(() => expect(container.querySelector('[data-sample-info="loaded"]')).toBeTruthy(), { timeout: 10000 });

    // loopStart handle sits at 2000/8000 = 0.25 -> x 250 of 1000
    fireEvent.pointerDown(canvas, { clientX: 250, clientY: 75, pointerId: 1 });
    await act(async () => { fireEvent.pointerMove(window, { clientX: 100, clientY: 75, pointerId: 1 }); });
    await act(async () => { fireEvent.pointerUp(window, { pointerId: 1 }); });
    expect(sampleOf().loopStart).toBe(800);
    expect(sampleOf().loopEnd).toBe(6000);
    expect(invalidate).toHaveBeenCalledWith(1);

    // loopEnd handle at 6000/8000 = 0.75
    invalidate.mockClear();
    fireEvent.pointerDown(canvas, { clientX: 750, clientY: 10, pointerId: 1 });
    await act(async () => { fireEvent.pointerMove(window, { clientX: 900, clientY: 10, pointerId: 1 }); });
    await act(async () => { fireEvent.pointerUp(window, { pointerId: 1 }); });
    expect(sampleOf().loopEnd).toBe(7200);
    expect(sampleOf().loopStart).toBe(800);
    expect(invalidate).toHaveBeenCalledWith(1);
  });

  it('the Reverb, Delay and Loop Fold buttons write the sample and its loop', async () => {
    const { getByText, findByText } = render(<Harness id={1} />);
    const loop = () => ({ start: sampleOf().loopStart, end: sampleOf().loopEnd, on: sampleOf().loop });
    await waitFor(() => expect((getByText('Reverb') as HTMLElement).closest('button')!.disabled).toBe(false), { timeout: 10000 });
    for (const name of ['Reverb', 'Delay']) {
      const url = sampleOf().url;
      fireEvent.click(getByText(name));
      fireEvent.click(await findByText(`Apply ${name}`));
      await waitFor(() => expect(sampleOf().url).not.toBe(url), { timeout: 10000 });
      expect(loop()).toEqual({ start: 2000, end: 6000, on: true });
    }
    fireEvent.click(getByText('Loop Fold'));
    await waitFor(() => expect(loop()).toEqual({ start: 0, end: FRAMES / 2, on: true }), { timeout: 10000 });
  });
  // Owner 2026-12-26: "cluttered and hard to navigate with everything on the same page". The editor is
  // split into pages; this proves no group was lost in the move and that a page change keeps the work.
  it('every group is reachable on its page, and the selection survives a page change', async () => {
    const { container, getByRole } = render(<Harness id={1} />);
    await waitFor(() => expect(container.querySelector('[data-sample-info="loaded"]')).toBeTruthy(), { timeout: 10000 });
    const names = (el: Element) => Array.from(el.querySelectorAll('button')).map((b) => (b.textContent || b.title).trim());
    const pageOf = (id: string) => container.querySelector(`[data-sample-page="${id}"]`) as HTMLElement | null;
    const menuText = () => Array.from(document.body.querySelectorAll('[data-context-menu]')).map((m) => m.textContent).join(' ');

    // Always in view, whatever the page.
    for (const name of ['Replace Sample', 'Play', 'Save to Disk', 'Remove']) expect(names(container)).toContain(name);
    for (const title of ['Undo (Ctrl+Z)', 'Redo (Ctrl+Shift+Z)', 'Zoom In (+)', 'Zoom Out (-)', 'Zoom to Selection']) expect(container.querySelector(`button[title="${title}"]`)).toBeTruthy();

    // A selection made now must still be there after every page was visited.
    const canvas = container.querySelector('canvas') as HTMLCanvasElement;
    fireEvent.pointerDown(canvas, { clientX: 400, clientY: 75, pointerId: 1 });
    await act(async () => { fireEvent.pointerMove(window, { clientX: 500, clientY: 75, pointerId: 1 }); });
    await act(async () => { fireEvent.pointerUp(window, { pointerId: 1 }); });
    const selection = () => container.querySelector('[data-sample-info="loaded"]')!.textContent!.match(/Selection: [^)]+\)/)?.[0];
    await waitFor(() => expect(selection()).toBeTruthy());
    const before = selection();

    const groups: Array<[id: string, tab: string, buttons: string[], menus: Record<string, string[]>]> = [
      ['sample', 'Sample', ['Loop Fold', 'Loop Fold Cross-fade'], {}],
      ['edit', 'Edit', ['Crop', 'Delete', 'Silence', 'Fade In', 'Fade Out', 'Normalize', 'Amplify', 'Reverse'],
        { 'Paste Special': ['Paste Replace', 'Paste Mix'], 'More Edits': ['Insert Silence', 'Resize', 'Resample', 'Speed', 'Grain Stretch', 'Beat Sync', 'Volume +3 dB', 'Volume -3 dB', 'Remove DC Offset'] }],
      ['effects', 'Effects', ['Reverb', 'Delay', 'Echo', 'Convolution', 'Compressor', 'Saturation', 'Repeat Last Effect'],
        { 'More Effects': ['Swept Filter', 'Exciter', 'Spectrum Filter', 'Vocoder', 'Flanger', 'Enhance', 'AmigaPal 8-Bit', 'Amiga Resampler', 'MPC Resampler'] }],
      ['generate', 'Generate', ['MilkySynth', 'Additive Synth', 'Waveform Studio', 'Text to Speech', 'Separate Stems', 'Audio to MIDI'], {}],
      ['envelopes', 'Envelopes', [], {}],
      ['map', 'Map', [], {}],
      ['slices', 'Slices', [], {}],
    ];
    expect(Array.from(container.querySelectorAll('[role="tab"]')).map((t) => t.textContent)).toEqual(groups.map((g) => g[1]));
    for (const [id, tab, buttons, menus] of groups) {
      fireEvent.click(getByRole('tab', { name: tab }));
      const shown = Array.from(container.querySelectorAll<HTMLElement>('[data-sample-page]')).filter((p) => !p.hidden);
      expect(shown.map((p) => p.dataset.samplePage)).toEqual([id]);
      const page = pageOf(id)!;
      for (const name of buttons) expect(names(page), `${tab}: ${name}`).toContain(name);
      for (const [menu, items] of Object.entries(menus)) {
        fireEvent.click(Array.from(page.querySelectorAll('button')).find((b) => b.textContent?.trim() === menu)!);
        for (const item of items) expect(menuText(), `${tab} > ${menu}: ${item}`).toContain(item);
      }
    }
    expect(pageOf('slices')!.textContent).toContain('Beat Slicer');
    fireEvent.click(getByRole('tab', { name: 'Map' }));
    expect(pageOf('map')!.textContent).toContain('Sample Map');
    fireEvent.click(getByRole('tab', { name: 'Envelopes' }));
    expect(pageOf('envelopes')!.querySelectorAll('section').length).toBe(2);

    // One entry point per action.
    for (const name of ['Reverb', 'Crop', 'MilkySynth', 'Save to Disk', 'Loop Fold']) expect(names(container).filter((n) => n === name).length, name).toBe(1);
    expect(selection()).toBe(before);
  });
});
