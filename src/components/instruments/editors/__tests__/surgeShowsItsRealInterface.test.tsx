// Regression SURGE-REAL-INTERFACE (owner 2026-12-25, after Add Instrument > Surge: "it has one column only ... some
// menu/tab bar is flying in the middle of the page no harware ui"). The Surge XT and Odin2 editors never showed their
// drawn editor: their branch of the dispatcher had no switch and ignored the mode. The knob panel stood in one of two
// page columns, so it got half the width.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { UnifiedInstrumentEditor } from '@components/instruments/editors/UnifiedInstrumentEditor';
import { SynthControlsRouter } from '@components/tracker/SynthControlsRouter';
import { hasHardwareUI } from '@components/instruments/hardware/HardwareUIWrapper';
import { MAME_GENERIC_TYPES } from '@components/instruments/hardware/MAMEGenericHardware';
import { getChipCapabilities } from '@engine/mame/MAMEMacroTypes';
import { getChipSynthDef } from '@constants/chipParameters';
import type { InstrumentConfig, SynthType } from '@typedefs/instrument';

vi.mock('@engine/ToneEngine', async (original) => ({
  ...(await original<object>()),
  getToneEngine: () => new Proxy({}, { get: () => () => undefined }),
}));
vi.mock('@components/instruments/hardware/HardwareUIWrapper', async (original) => ({
  ...(await original<object>()),
  HardwareUIWrapper: ({ synthType }: { synthType: SynthType }) => <div data-testid="drawn-editor">{synthType}</div>,
}));
vi.mock('@components/visualization/MAMEOscilloscope', () => ({ MAMEOscilloscope: () => <div data-testid="oscilloscope" /> }));
const panel = () => <div data-testid="knob-panel" />;
vi.mock('@components/instruments/controls/SurgeControls', () => ({ SurgeControls: panel }));
vi.mock('@components/instruments/controls/Odin2Controls', () => ({ Odin2Controls: panel }));

afterEach(cleanup);

describe.each<SynthType>(['Surge', 'Odin2'])('a new %s instrument', (synthType) => {
  const open = () => render(
    <UnifiedInstrumentEditor instrument={{ id: 1, name: 'New', synthType } as InstrumentConfig} onChange={() => undefined} />,
  );

  it('opens on its real drawn interface, not on the knob panel', async () => {
    open();
    expect((await screen.findByTestId('drawn-editor')).textContent).toBe(synthType);
    expect(screen.queryByTestId('knob-panel')).toBeNull();
  });

  it('has one switch to the knob panel and back, and the panel gets the whole width', async () => {
    open();
    await screen.findByTestId('drawn-editor');
    fireEvent.click(screen.getByTitle('Switch to Simple Controls'));
    const knobs = await screen.findByTestId('knob-panel');
    expect(screen.queryByTestId('drawn-editor')).toBeNull();
    // The page flows its content in two columns; one panel in it would get half the width.
    expect([...knobs.closest('.synth-editor-content')!.classList]).toContain('synth-editor-content--no-columns');
    fireEvent.click(screen.getByTitle('Switch to Hardware UI'));
    expect(await screen.findByTestId('drawn-editor')).toBeTruthy();
    expect(screen.queryByTestId('knob-panel')).toBeNull();
  });
});

// Owner 2026-12-26: "once i cycle away hardware ui i see a weird generic ui with just shitloads of knobs in a panel".
// The modal keeps one editor mounted; the view chosen for one instrument stayed on for every next one.
describe('the view belongs to one instrument', () => {
  const instrument = (id: number, synthType: SynthType) => ({ id, name: synthType, synthType }) as InstrumentConfig;
  const show = (i: InstrumentConfig) => <UnifiedInstrumentEditor instrument={i} onChange={() => undefined} />;

  it.each<[SynthType, SynthType]>([['Vital', 'Surge'], ['Vital', 'MAMEPS1SPU'], ['Surge', 'Odin2']])(
    'after %s, %s opens on its drawn panel', async (first, next) => {
      const { rerender } = render(show(instrument(1, first)));
      const toKnobs = screen.queryByTitle('Switch to Simple Controls');
      if (toKnobs) fireEvent.click(toKnobs);
      expect(screen.queryByTestId('drawn-editor')).toBeNull();
      rerender(show(instrument(2, next)));
      expect((await screen.findByTestId('drawn-editor')).textContent).toBe(next);
    });

  it('an edit of the same instrument keeps the chosen view', () => {
    const { rerender } = render(show(instrument(1, 'Surge')));
    fireEvent.click(screen.getByTitle('Switch to Simple Controls'));
    rerender(show({ ...instrument(1, 'Surge'), name: 'Edited' }));
    expect(screen.queryByTestId('drawn-editor')).toBeNull();
  });
});

// Owner 2026-12-26 on the MSM5232: "they are different but why? we only need one if we dont have a hardware ui".
// Later that day: "build a realistic generic hw ui that all synths without any hw ui can use". So a chip without a
// panel of its own has two views that differ: the shared drawn panel (default) and the plain chip panel.
describe('a chip without a drawn front panel of its own', () => {
  const open = (synthType: SynthType) => render(
    <UnifiedInstrumentEditor instrument={{ id: 1, name: 'Chip', synthType, parameters: {} } as unknown as InstrumentConfig} onChange={() => undefined} />,
  );
  const viewSwitch = () => screen.queryByTitle('Switch to Simple Controls') ?? screen.queryByTitle('Switch to Hardware UI');
  const keys = (container: HTMLElement, attribute: string) => [...container.querySelectorAll(`[${attribute}]`)].map((el) => el.getAttribute(attribute)).sort();

  it.each(MAME_GENERIC_TYPES)('%s: the drawn panel and the plain panel each hold every setting once', async (synthType) => {
    const def = getChipSynthDef(synthType)!;
    const { container } = open(synthType);
    await waitFor(() => expect(container.querySelector('[data-generic-panel]')).toBeTruthy(), { timeout: 10000 });
    expect(hasHardwareUI(synthType)).toBe(false);
    expect(screen.queryByTestId('drawn-editor')).toBeNull();

    const operatorKeys = Array.from({ length: def.operatorCount ?? 0 }, (_, i) => def.operatorParams!.map((p) => `op${i + 1}_${p.key}`)).flat();
    const speech = def.parameters.filter((p) => p.type === 'text' || p.type === 'vowelEditor');
    const onPanel = [...def.parameters.filter((p) => !speech.includes(p)).map((p) => p.key), ...operatorKeys].sort();
    // Hardware view: the drawn panel alone, no plain copy beside it
    expect(keys(container, 'data-panel-control')).toEqual(onPanel);
    expect(container.querySelector('[data-chip-panel]')).toBeNull();
    const extras = async () => {
      expect(container.querySelectorAll('input[type="text"], textarea').length)
        .toBeGreaterThanOrEqual(speech.filter((p) => p.type === 'text').length);
      if (speech.some((p) => p.type === 'text')) expect(screen.getByRole('button', { name: /speak/i })).toBeTruthy();
      if (speech.some((p) => p.type === 'vowelEditor')) expect(screen.getByText('Vowel Sequence')).toBeTruthy();
      expect(await screen.findByTestId('oscilloscope')).toBeTruthy();
      expect(await screen.findByText('Macros')).toBeTruthy();
      if (def.romConfig) expect(screen.getByText('ROM Banks')).toBeTruthy();
      if (getChipCapabilities(synthType.replace('MAME', '')).hasWavetable) expect(screen.getByText('Wavetables')).toBeTruthy();
      // Two page columns would give the panel half the width
      expect([...container.querySelector('.synth-editor-content')!.classList]).toContain('synth-editor-content--no-columns');
    };
    await extras();

    // Plain view: the chip panel alone
    fireEvent.click(screen.getByTitle('Switch to Simple Controls'));
    expect(container.querySelector('[data-generic-panel]')).toBeNull();
    expect(container.querySelectorAll('[data-chip-panel]')).toHaveLength(1);
    expect(keys(container, 'data-chip-param')).toEqual(onPanel);
    await extras();
    fireEvent.click(screen.getByTitle('Switch to Hardware UI'));
    expect(container.querySelector('[data-generic-panel]')).toBeTruthy();
  }, 20000);

  it('the synth strip shows the plain chip panel', async () => {
    const { container } = render(
      <SynthControlsRouter instrument={{ id: 1, name: 'Chip', synthType: 'MAMEMSM5232', parameters: {} } as unknown as InstrumentConfig} onUpdate={() => undefined} fallback={null} />,
    );
    await waitFor(() => expect(container.querySelector('[data-chip-panel="MAMEMSM5232"]')).toBeTruthy(), { timeout: 10000 });
    expect(viewSwitch()).toBeNull();
  }, 20000);

  it.each<SynthType>(['Surge', 'MAMEPS1SPU'])('%s has a drawn panel and keeps the switch', async (synthType) => {
    open(synthType);
    await screen.findByTestId('drawn-editor');
    expect(hasHardwareUI(synthType)).toBe(true);
    expect(viewSwitch()).toBeTruthy();
  });
});
