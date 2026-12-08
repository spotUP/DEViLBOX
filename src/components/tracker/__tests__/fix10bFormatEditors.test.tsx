// Regression: FIX-10B. GTUltra and Hippel ST instruments open their format editor (not the generic knobs)
// in both editor surfaces, and an edit is written through onUpdate as the instrument's config.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { SynthControlsRouter } from '@components/tracker/SynthControlsRouter';
import { getEditorMode } from '@components/instruments/editors/UnifiedInstrumentEditor';
import { readHstInstrument, writeHstInstrument } from '@/lib/import/formats/JochenHippelSTInstrument';
import type { InstrumentConfig } from '@/types';

afterEach(cleanup);

const GENERIC = 'generic-fallback-marker';
const crown = () => new Uint8Array(readFileSync('public/data/songs/hippel-st/crown england.hst'));

function inst(over: Partial<InstrumentConfig>): InstrumentConfig {
  return { id: 1, name: 'Test', type: 'synth', effects: [], volume: 0, pan: 0, ...over } as InstrumentConfig;
}

describe('FIX-10B format editors', () => {
  it('maps both synth types to their maximized format editor', () => {
    expect(getEditorMode({ synthType: 'GTUltraSynth' })).toBe('gtultra');
    expect(getEditorMode({ synthType: 'HippelStSynth' })).toBe('hippelst');
  });

  it('GTUltra instrument renders the SID editor in the knob panel', async () => {
    const onUpdate = vi.fn();
    const { container } = render(
      <SynthControlsRouter instrument={inst({ synthType: 'GTUltraSynth' })} onUpdate={onUpdate} fallback={<div>{GENERIC}</div>} />,
    );
    expect(await screen.findByRole('tab', { name: 'Instrument' })).toBeTruthy();
    expect(container.textContent).not.toContain(GENERIC);
  });

  it('Hippel ST instrument renders the Hippel editor and writes hippelSt', async () => {
    const cfg = readHstInstrument(crown(), 0)!;
    const onUpdate = vi.fn();
    const { container } = render(
      <SynthControlsRouter instrument={inst({ synthType: 'HippelStSynth', hippelSt: cfg })} onUpdate={onUpdate} fallback={<div>{GENERIC}</div>} />,
    );
    expect(await screen.findByRole('tab', { name: 'Sequences' })).toBeTruthy();
    expect(container.textContent).not.toContain(GENERIC);
    fireEvent.keyDown(screen.getByRole('slider', { name: 'Vol Speed' }), { key: 'ArrowUp' });
    expect(onUpdate).toHaveBeenCalled();
    const sent = onUpdate.mock.calls[0][0].hippelSt;
    expect(sent.volSpeed).toBe(cfg.volSpeed + 1);
    expect(sent.vseq).toEqual(cfg.vseq);
  });

  it('reads a crown england instrument and round-trips an edit through the image', () => {
    const image = crown();
    const cfg = readHstInstrument(image, 0);
    expect(cfg).not.toBeNull();
    expect(cfg!.vseq.length).toBeGreaterThan(0);
    expect(cfg!.fseq.length).toBeGreaterThan(0);
    const edited = { ...cfg!, volSpeed: (cfg!.volSpeed + 1) & 0xff, vibDepth: (cfg!.vibDepth + 2) & 0xff };
    const out = writeHstInstrument(image, 0, edited);
    expect(out).not.toBeNull();
    expect(readHstInstrument(out!, 0)).toEqual(edited);
    expect(readHstInstrument(image, 0)).toEqual(cfg); // input image untouched
  });
});
