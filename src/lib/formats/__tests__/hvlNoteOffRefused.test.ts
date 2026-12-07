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
