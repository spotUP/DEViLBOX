/**
 * Owner 2026-12-21: "we have 5 buttons per line in the instrument list hide them
 * inside a context menu instead". Each row keeps one actions button; every
 * per-row action lives in the instrument menu.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup, fireEvent, screen } from '@testing-library/react';
import { InstrumentList } from '../InstrumentList';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import type { InstrumentConfig } from '@typedefs/instrument';

afterEach(cleanup);

const inst = (id: number, synthType: string, name: string) => ({ id, name, synthType }) as unknown as InstrumentConfig;

describe.each(['ft2', 'default'] as const)('instrument row menu (%s)', (variant) => {
  it.each([
    ['HivelySynth', ['Save instrument as .ahi file', 'Load instrument from .ahi file']],
    ['Sampler', ['Save instrument as .mli file', 'Load instrument from .mli file']],
  ] as const)('a %s row has one actions button whose menu holds the row actions', (synthType, fileLabels) => {
    useInstrumentStore.setState({ instruments: [inst(1, synthType, 'one'), inst(2, 'Synth', 'two')], currentInstrumentId: 99 });
    const { container } = render(<InstrumentList variant={variant} />);
    const row = container.querySelector<HTMLElement>('[data-instrument-id="1"]')!;
    expect(row.querySelectorAll('button')).toHaveLength(1);
    fireEvent.click(row.querySelector('button[aria-label="Instrument actions"]')!);
    const menu = document.body.textContent ?? '';
    for (const label of ['Pop out editor', 'Duplicate', 'Delete', ...fileLabels]) expect(menu).toContain(label);
    expect(screen.queryByLabelText('Delete instrument')).toBeNull();
  });
});
