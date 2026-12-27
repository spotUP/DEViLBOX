/**
 * The help of a synth opens from its header even when the editor around it
 * keeps no help state (every header of SynthTypeDispatcher; found on the VFX).
 */
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import '@lib/formats/EditableFormatRegistry.builtins';
import { EditorHeader } from '../EditorHeader';
import { getSynthHelp } from '@constants/synthHelp';
import type { InstrumentConfig } from '@typedefs/instrument';

const mount = (synthType: string) => render(
  <EditorHeader instrument={{ id: 1, name: 'x', synthType } as unknown as InstrumentConfig} onChange={() => {}}
    vizMode={'oscilloscope' as never} onVizModeChange={() => {}} hideVisualization />,
);

describe('EditorHeader help', () => {
  afterEach(cleanup);

  it('opens and closes the VFX help with no help state from the editor', () => {
    // The start of the text: the whole of it holds line breaks.
    const overview = getSynthHelp('MAMEVFX')!.overview.slice(0, 30);
    mount('MAMEVFX');
    expect(screen.queryByText(overview, { exact: false })).toBeNull();
    fireEvent.click(screen.getByTitle('Show help'));
    expect(screen.getByText(overview, { exact: false })).toBeTruthy();
    fireEvent.click(screen.getByTitle('Show help'));
    expect(screen.queryByText(overview, { exact: false })).toBeNull();
  });

  it('shows no help button for a synth without help text', () => {
    mount('NoSuchSynth');
    expect(screen.queryByTitle('Show help')).toBeNull();
  });
});
