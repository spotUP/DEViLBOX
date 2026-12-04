// Symptom: Beat Slicer mode buttons stuck on Transient and detected slices never drew. The panel wrote
// through store actions that no-op when the instrument has no `sample` record (only parameters.sampleUrl)
// and never reach a view instrument; it now writes through the editor's own sample write.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { useInstrumentStore } from '@/stores';
import { SampleEditor } from '@/components/instruments/SampleEditor';
import type { InstrumentConfig } from '@typedefs/instrument';

vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => ({ invalidateInstrument: vi.fn(), getInstrument: vi.fn(), updateToneJsSynthInPlace: vi.fn(), previewSlice: vi.fn() }),
}));
vi.mock('@/hooks/useStemSeparation', () => ({
  useStemSeparation: () => ({ hasStems: false, isBusy: false, progress: 0, restoreFromCache: () => false,
    getStemBuffer: () => null, canSeparate: () => false, separate: vi.fn() }),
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

describe('beat slicer writes reach the editor', () => {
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
    // jsdom has no Web Audio: native decode rejects, so the shared WAV-parser fallback runs.
    vi.stubGlobal('AudioContext', class {
      readonly sampleRate = RATE;
      decodeAudioData() { return Promise.reject(new Error('EncodingError')); }
    });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(wavBytes(), { headers: { 'content-type': 'audio/wav' } })));
    useInstrumentStore.setState({
      instruments: [{
        id: 1, name: 'S', type: 'sample', synthType: 'Sampler', volume: -6, pan: 0, effects: [],
        parameters: { sampleUrl: 'data:audio/wav;base64,AAAA' },
      } as unknown as InstrumentConfig],
    });
  });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it('a mode click on an instrument with no sample record switches the mode', async () => {
    const view = render(<Harness id={1} />);
    await waitFor(() => expect(view.getByText('Slicer')).toBeTruthy());
    fireEvent.click(view.getByText('Slicer'));
    const grid = await waitFor(() => view.getByText('Grid'));
    fireEvent.click(grid);
    await waitFor(() => expect(useInstrumentStore.getState().instruments[0].sample?.sliceConfig?.mode).toBe('grid'));
    expect(useInstrumentStore.getState().instruments[0].sample?.url).toBe('data:audio/wav;base64,AAAA');
    await waitFor(() => expect(view.getByText('Grid').closest('button')?.className).toContain('btn-primary'));
  });
  it('a Generate dropdown stays open after the click that opens it', async () => {
    const view = render(<Harness id={1} />);
    await waitFor(() => expect(view.getByText('Slicer')).toBeTruthy());
    fireEvent.click(view.getByText('Slicer'));
    const trigger = await waitFor(() => view.getByText(/Jungle/));
    fireEvent.pointerDown(trigger); fireEvent.mouseDown(trigger); fireEvent.pointerUp(trigger); fireEvent.mouseUp(trigger);
    fireEvent.click(trigger);
    await waitFor(() => expect(document.body.querySelector('[data-context-menu]')).toBeTruthy());
    await new Promise((r) => setTimeout(r, 300));
    expect(document.body.querySelector('[data-context-menu]')?.textContent).toContain('Drum and Bass');
  });
  it('a typed seed is applied and invalid text puts the last seed back', async () => {
    const view = render(<Harness id={1} />);
    await waitFor(() => expect(view.getByText('Slicer')).toBeTruthy());
    fireEvent.click(view.getByText('Slicer'));
    const seedInput = () => view.getByTitle(/^Seed number/).querySelector('input') as HTMLInputElement;
    await waitFor(() => expect(seedInput()).toBeTruthy());
    fireEvent.change(seedInput(), { target: { value: '4242' } });
    fireEvent.blur(seedInput());
    await waitFor(() => expect(seedInput().value).toBe('4242'));
    fireEvent.change(seedInput(), { target: { value: 'abc' } });
    fireEvent.blur(seedInput());
    await waitFor(() => expect(seedInput().value).toBe('4242'));
  });
});
