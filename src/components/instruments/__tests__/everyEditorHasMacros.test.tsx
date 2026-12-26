/**
 * The editor of every synth with knobs that a macro can move shows one section "Macros and modulators". Geonkick draws
 * no EditorHeader, and the TB-303 and the two Aggressor 3o3 drew none, so they had no section.
 */
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';

vi.mock('@/components/tracker/PatternEditorCanvas', () => ({ PatternEditorCanvas: () => null }));
vi.mock('@/engine/ToneEngine', () => {
  const anything: unknown = new Proxy(() => anything, { get: (_t, key) => (key === 'instruments' ? new Map() : key === 'instancesOf' ? () => [] : key === 'then' || typeof key === 'symbol' ? undefined : () => null) });
  return { getToneEngine: () => anything };
});

import { EditorHeader, EditorWithMacros } from '@/components/instruments/shared/EditorHeader';
import { UnifiedInstrumentEditor } from '@/components/instruments/editors/UnifiedInstrumentEditor';
import { modulationTargets } from '@/hooks/useInstrumentModulators';
import { applySynthTypeDefaults } from '@stores/instrument/synthTypeDefaults';
import { buildInstrumentConfig, useInstrumentStore } from '@stores/useInstrumentStore';
import type { InstrumentConfig, SynthType } from '@typedefs/instrument';

const TITLE = 'Macros and modulators';
/** The way the synth menu and the agent tools make one. */
const make = (synthType: SynthType): InstrumentConfig => {
  const built = buildInstrumentConfig(0, { synthType });
  applySynthTypeDefaults(built, synthType, false);
  // A Geonkick knob is stored once it was turned; until then its value is inside the preset
  if (synthType === 'Geonkick') built.geonkick = { ...built.geonkick, knobs: { osc0Freq: 60 } } as InstrumentConfig['geonkick'];
  useInstrumentStore.setState({ instruments: [] });
  const id = useInstrumentStore.getState().createInstrument(built);
  return useInstrumentStore.getState().instruments.find((i) => i.id === id)!;
};

beforeAll(() => { vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} }); });
afterEach(cleanup);

it.each(['TB303', 'Buzz3o3', 'Buzz3o3DF', 'Geonkick', 'V2', 'DubSiren', 'Synare', 'SpaceLaser', 'Surge', 'Dexed', 'FurnaceGB', 'Synth'] as SynthType[])(
  'the editor of %s has the macro panel once', { timeout: 60_000 }, async (type) => {
    const instrument = make(type);
    expect(modulationTargets(instrument).length, 'sentinel: it has knobs to move').toBeGreaterThan(0);
    await act(async () => { render(<UnifiedInstrumentEditor instrument={instrument} onChange={() => {}} />); });
    expect(screen.getAllByRole('region', { name: TITLE })).toHaveLength(1);
  });

it('the panel moves into a header that comes later, and back when it goes', () => {
  const instrument = make('TB303');
  const editor = (header: boolean) => (
    <EditorWithMacros instrument={instrument}>{header && <EditorHeader instrument={instrument} onChange={() => {}} vizMode="oscilloscope" onVizModeChange={() => {}} />}</EditorWithMacros>
  );
  const { rerender } = render(editor(false));
  for (const header of [true, false, true]) {
    rerender(editor(header));
    expect(screen.getAllByRole('region', { name: TITLE })).toHaveLength(1);
  }
});
