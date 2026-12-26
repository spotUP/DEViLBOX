/**
 * The envelope and sample map editor writes the fields the FastTracker 2 view reads, one undo step per gesture.
 */
import { describe, it, expect, vi, beforeEach, beforeAll, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { InstrumentConfig } from '@typedefs/instrument';

const engine = vi.hoisted(() => ({
  triggerNoteAttack: vi.fn(), triggerNoteRelease: vi.fn(), ensureInstrumentReady: vi.fn(() => Promise.resolve()), invalidateInstrument: vi.fn(),
}));
vi.mock('@engine/ToneEngine', () => ({ getToneEngine: () => engine }));

import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useHistoryStore } from '@stores/useHistoryStore';
import { useTrackerStore } from '@stores/useTrackerStore';
import { mappedSampleConfig } from '@engine/keyVoiceConfig';
import { EnvelopeMapEditor, keyAt } from '../EnvelopeMapEditor';

const sample = (url: string) => ({ url, baseNote: 'C3', detune: 0, loop: false, loopStart: 0, loopEnd: 0, playbackRate: 1 });
const instrument = {
  id: 1, name: 'Bass', type: 'sample', synthType: 'Sampler', sample: sample('a'), effects: [], volume: 0, pan: 0,
  metadata: {
    importedFrom: 'XI',
    multiSamples: [
      { sample: sample('a'), finetune: 0, relativeNote: 0, defaultVolume: 64, name: 'Low' },
      { sample: sample('b'), finetune: 3, relativeNote: 12, defaultVolume: 64, name: 'High' },
    ],
    sampleMap: Array(96).fill(0),
  },
} as unknown as InstrumentConfig;

const stored = () => useInstrumentStore.getState().instruments.find((i) => i.id === 1)!;
const Live = () => <EnvelopeMapEditor instrument={useInstrumentStore((s) => s.instruments.find((i) => i.id === 1)!)} />;
const undo = () => act(() => { useTrackerStore.getState().undoEdit(); });

describe('EnvelopeMapEditor', () => {
  beforeAll(() => {
    SVGElement.prototype.setPointerCapture = () => {};
    // jsdom has no layout: every drawing is as wide as its own units.
    vi.spyOn(SVGElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: SVGElement) {
      const width = Number(this.getAttribute('width') ?? this.getAttribute('viewBox')?.split(' ')[2]);
      return { left: 0, top: 0, width } as DOMRect;
    });
  });
  afterEach(cleanup);
  beforeEach(() => {
    localStorage.removeItem('devilbox-envelope-shapes-v1');
    useHistoryStore.getState().clearHistory();
    useInstrumentStore.setState({ instruments: [structuredClone(instrument)], currentInstrumentId: 1 });
    vi.clearAllMocks();
  });

  it('draws a point with one press and drag, as one undo step', () => {
    render(<Live />);
    const drawing = screen.getByRole('application', { name: /Volume Envelope/ });
    fireEvent.pointerDown(drawing, { clientX: 10 + 2 * 50, clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(drawing, { clientX: 10 + 2 * 60, clientY: 138 - 2 * 20, pointerId: 1 });
    expect(stored().metadata?.originalEnvelope).toBeUndefined(); // nothing is stored while the drag runs
    fireEvent.pointerUp(drawing, { pointerId: 1 });
    expect(stored().metadata?.originalEnvelope?.points).toEqual([{ tick: 0, value: 64 }, { tick: 60, value: 20 }, { tick: 324, value: 64 }]);
    expect(stored().sample?.url).toBe('a');
    undo();
    expect(stored().metadata?.originalEnvelope).toBeUndefined();
  });

  it.each([['Volume Envelope', 'originalEnvelope'], ['Panning Envelope', 'panningEnvelope']] as const)('an edit of a %s that is off switches it on in the same undo step, and On still switches it off', (name, field) => {
    const off = { enabled: false, points: [{ tick: 0, value: 32 }, { tick: 324, value: 32 }], sustainPoint: null, loopStartPoint: null, loopEndPoint: null };
    useInstrumentStore.setState({ instruments: [structuredClone({ ...instrument, metadata: { ...instrument.metadata, [field]: off } } as InstrumentConfig)] });
    render(<Live />);
    const panel = within(screen.getByRole('region', { name }));
    fireEvent.keyDown(panel.getByRole('application'), { key: 'ArrowDown' });
    expect(stored().metadata?.[field]).toMatchObject({ enabled: true, points: [{ tick: 0, value: 31 }, { tick: 324, value: 32 }] });
    undo();
    expect(stored().metadata?.[field]).toEqual(off);
    fireEvent.keyDown(panel.getByRole('application'), { key: 'ArrowDown' });
    fireEvent.click(panel.getByRole('button', { name: 'On' }));
    expect(stored().metadata?.[field]?.enabled).toBe(false);
  });

  it('pastes a shape of one envelope into the other', () => {
    render(<Live />);
    const volume = within(screen.getByRole('region', { name: 'Volume Envelope' }));
    const panning = within(screen.getByRole('region', { name: 'Panning Envelope' }));
    fireEvent.click(volume.getByRole('button', { name: 'Use Shape' }));
    expect(stored().metadata?.originalEnvelope).toMatchObject({ enabled: true, sustainPoint: 0 });
    fireEvent.click(volume.getByRole('button', { name: 'Copy' }));
    fireEvent.click(panning.getByRole('button', { name: 'Paste' }));
    expect(stored().metadata?.panningEnvelope?.points).toEqual([{ tick: 0, value: 63 }, { tick: 16, value: 0 }]);
  });

  it('maps the keys dragged over to the chosen sample, plays the pressed key with it, and undoes', async () => {
    render(<Live />);
    fireEvent.click(screen.getByRole('button', { name: /High/ }));
    const board = screen.getByRole('img', { name: /Keyboard/ });
    fireEvent.pointerDown(board, { clientX: 7 * 16 * 4 + 4, clientY: 60, pointerId: 1 }); // C of octave 4: key 48
    fireEvent.pointerMove(board, { clientX: 7 * 16 * 4 + 2 * 16 + 8, clientY: 60, pointerId: 1 }); // E: key 52
    await act(async () => {});
    fireEvent.pointerUp(board, { pointerId: 1 });
    const map = stored().metadata!.sampleMap!;
    expect(map.slice(46, 55)).toEqual([0, 0, 1, 1, 1, 1, 1, 0, 0]);
    const [, note, , , played] = engine.triggerNoteAttack.mock.calls[0] as unknown as [number, string, number, number, InstrumentConfig];
    expect(played.sample?.url).toBe('b');
    expect(mappedSampleConfig(stored(), note).sample?.url).toBe('b');
    expect(engine.triggerNoteRelease).toHaveBeenCalled();
    undo();
    expect(stored().metadata!.sampleMap!.every((s) => s === 0)).toBe(true);
  });

  it('finds black and white keys', () => {
    expect([keyAt(2, 60), keyAt(16, 10), keyAt(16, 60), keyAt(3 * 16, 10), keyAt(9999, 60)]).toEqual([0, 1, 2, 5, 95]);
  });
});
