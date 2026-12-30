/**
 * Owner 2026-12-30: the ROM dialog opens only when the instrument is played or its editor is opened, and not
 * again after Skip. So the editor itself has to say that the ROM is missing, and has the button that loads it.
 * One line for every synth that needs a ROM, drawn by the shared editor.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RomMissingNotice } from '../RomMissingNotice';
import { showRomDialogForInstrument, useRomDialogStore } from '@stores/useRomDialogStore';

beforeEach(() => useRomDialogStore.setState({ pendingRomRequest: null, missingRoms: {}, skippedThisSession: {}, openInstrumentId: null }));
afterEach(cleanup);

describe('the ROM line of an editor', () => {
  it('is not there for an instrument whose ROM is not missing', () => {
    showRomDialogForInstrument(4, 'DX7', 'loaded');
    const { container } = render(<RomMissingNotice instrumentId={3} />);
    expect(container.firstChild).toBeNull();
  });

  it('says that the ROM is missing, and stays after Skip; its button opens the dialog all the same', () => {
    showRomDialogForInstrument(3, 'DX7', 'played');
    useRomDialogStore.getState().dismissRomDialog(true);
    render(<RomMissingNotice instrumentId={3} />);
    expect(screen.getByRole('status').textContent).toContain('DX7: the ROM is missing.');
    expect(useRomDialogStore.getState().pendingRomRequest).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Load ROM' }));
    expect(useRomDialogStore.getState().pendingRomRequest).toMatchObject({ instrumentId: 3, synthType: 'DX7' });
  });

  it('goes away when the ROM arrives', () => {
    showRomDialogForInstrument(3, 'MAMETMS5220', 'loaded');
    const { container } = render(<RomMissingNotice instrumentId={3} />);
    expect(container.querySelector('[data-rom-missing]')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Load ROM' }));
    useRomDialogStore.getState().romArrived(3);
    cleanup();
    expect(render(<RomMissingNotice instrumentId={3} />).container.firstChild).toBeNull();
  });

  it('the button is finger size on a touch screen', () => {
    showRomDialogForInstrument(3, 'DX7', 'loaded');
    render(<RomMissingNotice instrumentId={3} />);
    expect(screen.getByRole('button', { name: 'Load ROM' }).className).toContain('[@media(pointer:coarse)]:min-h-[44px]');
  });

  it('the shared editor draws it and tells the store which editor is on screen', () => {
    const editor = readFileSync(join(process.cwd(), 'src/components/instruments/editors/UnifiedInstrumentEditor.tsx'), 'utf-8');
    expect(editor).toMatch(/<RomMissingNotice instrumentId=\{instrumentId\} \/>/);
    expect(editor).toMatch(/useEffect\(\(\) => \{\s*romEditorOpened\(instrumentId\);\s*return \(\) => romEditorOpened\(null\);\s*\}, \[instrumentId\]\);/);
  });

  it('the dialog counts a close without a ROM as Skip, and a loaded ROM as arrived', () => {
    const dialog = readFileSync(join(process.cwd(), 'src/components/ui/RomUploadDialog.tsx'), 'utf-8');
    expect(dialog).toMatch(/dismissRomDialog\(!success\)/);
    expect(dialog).toMatch(/romArrived\(pendingRomRequest\.instrumentId\)/);
  });
});
