/**
 * Owner LOCAL test of gating 5 (2026-12-08): MOD refused CapsLock note-off, a loaded .hvl still wrote one.
 * Load a real .hvl through the import path and the format store, then write a note-off the way the
 * CapsLock key does (useTrackerStore.setCell, note 97): the HVL cell must stay as it was.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { parseModuleToSong } from '@/lib/import/parseModuleToSong';
import { useFormatStore } from '@/stores/useFormatStore';
import { useTrackerStore } from '@/stores/useTrackerStore';
import { activeSongCapabilities } from '@/hooks/useSongCapabilities';

const XM_NOTE_OFF = 97;

describe('a loaded .hvl refuses note-off entry', () => {
  it('hexplosion.hvl: no note-off capability, setCell(note 97) leaves the cell', async () => {
    const buf = readFileSync(resolve(__dirname, '../../../../public/data/songs/hivelytracker/hexplosion.hvl'));
    const song = await parseModuleToSong(new File([buf], 'hexplosion.hvl'));
    useFormatStore.getState().applyEditorMode(song);
    useTrackerStore.getState().loadPatterns(song.patterns);
    const fmt = useFormatStore.getState();
    const caps = activeSongCapabilities();
    expect({ formatId: caps.formatId, limits: caps.limits?.name }, JSON.stringify({ activeFormatId: fmt.activeFormatId, songFormat: fmt.songFormat, editorMode: fmt.editorMode }))
      .toEqual({ formatId: 'hively', limits: 'HVL' });
    expect(caps.has('note-off')).toBe(false);

    const before = useTrackerStore.getState().patterns[0].channels[0].rows[0].note;
    useTrackerStore.getState().setCell(0, 0, { note: XM_NOTE_OFF }, 0);
    expect(useTrackerStore.getState().patterns[0].channels[0].rows[0].note).toBe(before);
  });
});

/**
 * Owner retest 2026-12-08 ("capslock still dont work for hively ... hively plays ahx and hively, wrong path?"):
 * in the hively editor mode the canvas owns cell entry, so the live CapsLock went through useNoteInput, which
 * swallowed it (windowMayWrite false) with no write and no reason. The real key handler must refuse with the reason.
 */
describe('CapsLock through the real key handler (useNoteInput) refuses in a hively song', () => {
  for (const file of ['hivelytracker/hexplosion.hvl', 'ahx/amanda.ahx']) {
    it(file, async () => {
      const { renderHook } = await import('@testing-library/react');
      const { useNoteInput } = await import('@/hooks/tracker/input/useNoteInput');
      const { useEditorStore } = await import('@/stores/useEditorStore');
      const { notify } = await import('@/stores/useNotificationStore');
      const { vi } = await import('vitest');
      const buf = readFileSync(resolve(__dirname, '../../../../public/data/songs', file));
      const song = await parseModuleToSong(new File([buf], file.split('/')[1]));
      useFormatStore.getState().applyEditorMode(song);
      useTrackerStore.getState().loadPatterns(song.patterns);
      expect(useFormatStore.getState().editorMode).toBe('hively');
      useEditorStore.setState({ recordMode: true });
      expect(useEditorStore.getState().activeBehavior.noteOff.noteOffKey).toBe('CapsLock');
      const warn = vi.spyOn(notify, 'warning');
      const cursorRef = { current: { channelIndex: 0, rowIndex: 0, noteColumnIndex: 0, columnType: 'note', digitIndex: 0 } };
      const { result } = renderHook(() => useNoteInput({ cursorRef, selectionRef: { current: null } } as never));
      const before = JSON.stringify(useTrackerStore.getState().patterns[0].channels[0].rows[0]);
      const nativeBefore = JSON.stringify(useFormatStore.getState().hivelyNative?.tracks);
      expect(result.current.handleKeyDown(new KeyboardEvent('keydown', { key: 'CapsLock', cancelable: true }))).toBe(true);
      expect(warn).toHaveBeenCalledWith('HivelyTracker songs have no note-off');
      expect(JSON.stringify(useTrackerStore.getState().patterns[0].channels[0].rows[0])).toBe(before);
      expect(JSON.stringify(useFormatStore.getState().hivelyNative?.tracks)).toBe(nativeBefore);
      warn.mockRestore();
    });
  }
});
