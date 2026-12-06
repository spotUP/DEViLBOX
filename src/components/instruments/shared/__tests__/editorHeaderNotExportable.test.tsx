/**
 * Editors with their own header (customHeader) still show the "Not exportable"
 * mark when the song's format cannot hold the instrument's synth type.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import '@lib/formats/EditableFormatRegistry.builtins';
import { useFormatStore } from '@stores/useFormatStore';
import { EditorHeader } from '../EditorHeader';
import type { InstrumentConfig } from '@typedefs/instrument';

const tb303 = { id: 1, name: 'x', synthType: 'TB303' } as unknown as InstrumentConfig;
const sampler = { id: 2, name: 'y', synthType: 'Sampler' } as unknown as InstrumentConfig;
const mount = (inst: InstrumentConfig) => render(
  <EditorHeader instrument={inst} onChange={() => {}} vizMode={'oscilloscope' as never} onVizModeChange={() => {}}
    hideVisualization customHeader={<div>Own header</div>} />,
);

describe('EditorHeader custom header', () => {
  beforeEach(() => useFormatStore.getState().reset());
  afterEach(cleanup);

  it('marks an out-of-format instrument as not exportable', () => {
    useFormatStore.setState({ activeFormatId: 'mod' });
    mount(tb303);
    expect(screen.getByText('Own header')).toBeTruthy();
    expect(screen.getByText('Not exportable')).toBeTruthy();
  });

  it('shows no mark for an instrument the format can hold', () => {
    useFormatStore.setState({ activeFormatId: 'mod' });
    mount(sampler);
    expect(screen.queryByText('Not exportable')).toBeNull();
  });
});
