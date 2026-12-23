/**
 * Regression 2026-12-23: a file dropped on a DJ deck left "Drop a file or folder here" on screen for good. The deck
 * stops propagation, so the window's bubble listener that hid the overlay never ran.
 */
import type React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, cleanup, createEvent, fireEvent, screen, waitFor } from '@testing-library/react';
import { GlobalDragDropHandler } from '../GlobalDragDropHandler';

const song = vi.fn(async (_file: File) => {});
const folder = vi.fn(async (_main: File, _companions: File[]) => {});
const stop = (e: React.DragEvent): void => { e.preventDefault(); e.stopPropagation(); };
const overlay = (): HTMLElement | null => screen.queryByText('Drop a file or folder here');
const transfer = (...files: File[]) => ({
  dataTransfer: {
    files,
    items: files.map((f) => ({ kind: 'file', webkitGetAsEntry: () => ({ isFile: true, isDirectory: false, file: (cb: (f: File) => void) => cb(f) }) })),
  },
});
/** jsdom drops relatedTarget from a drag event, so it is set here. */
function leaveTo(relatedTarget: Element | null): void {
  const deck = screen.getByTestId('deck');
  const event = createEvent.dragLeave(deck);
  Object.defineProperty(event, 'relatedTarget', { value: relatedTarget });
  fireEvent(deck, event);
}

describe('the drop overlay', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    render(
      <GlobalDragDropHandler onFileLoaded={song} onFolderLoaded={folder}>
        <div data-testid="deck" data-dj-deck-drop onDragLeave={stop} onDrop={stop} />
      </GlobalDragDropHandler>,
    );
    fireEvent.dragEnter(document.body, transfer(new File([''], 'a.dbx')));
    expect(overlay(), 'sentinel: the drag shows the overlay').not.toBeNull();
  });
  afterEach(cleanup);

  it('closes after a drop on a target that keeps the event to itself', () => {
    fireEvent.drop(screen.getByTestId('deck'), transfer(new File([''], 'a.dbx')));
    expect(overlay()).toBeNull();
    expect(song).not.toHaveBeenCalled();
  });

  it('closes when the drag leaves the window over such a target', () => {
    leaveTo(null);
    expect(overlay()).toBeNull();
  });

  it('stays while the drag moves between elements', () => {
    leaveTo(document.body);
    expect(overlay()).not.toBeNull();
  });

  it('takes mdat as the song and smpl as its partner, in either order, with a space in the name', async () => {
    const mdat = new File(['TFMX-SONG '], 'mdat.monkey island');
    const smpl = new File([''], 'smpl.monkey island');
    fireEvent.drop(document.body, transfer(mdat, smpl));
    await waitFor(() => expect(folder).toHaveBeenLastCalledWith(mdat, [smpl]));
    folder.mockClear();
    fireEvent.drop(document.body, transfer(smpl, mdat));
    await waitFor(() => expect(folder).toHaveBeenLastCalledWith(mdat, [smpl]));
  });
});
