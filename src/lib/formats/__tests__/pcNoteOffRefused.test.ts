/**
 * Owner 2026-12-10 (PC-CAPSLOCK-NOTHING): "nothing happens when i press caps-lock in .669 and .mtm".
 * 669 / MTM / FAR files have no note-off byte, so CapsLock through the real key handler must warn
 * with the reason and leave the cell, like HVL (hvlNoteOffRefused.test.ts).
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { renderHook } from '@testing-library/react';
import { parseModuleToSong } from '@/lib/import/parseModuleToSong';
import { useFormatStore } from '@/stores/useFormatStore';
import { useTrackerStore } from '@/stores/useTrackerStore';
import { useEditorStore } from '@/stores/useEditorStore';
import { notify } from '@/stores/useNotificationStore';
import { useNoteInput } from '@/hooks/tracker/input/useNoteInput';

describe('CapsLock in a libopenmpt PC format without note-off warns and writes nothing', () => {
  for (const [file, name] of [
    ['composer-669/fonetag.669', 'Composer 669'],
    ['multi-tracker/anonymous in 4ce.mtm', 'MultiTracker'],
    ['farandole-composer/m31.far', 'Farandole Composer'],
  ]) {
    it(file, async () => {
      const buf = readFileSync(resolve(__dirname, '../../../../public/data/songs', file));
      const song = await parseModuleToSong(new File([buf], file.split('/')[1]));
      useFormatStore.getState().applyEditorMode(song);
      useTrackerStore.getState().loadPatterns(song.patterns);
      useEditorStore.setState({ recordMode: true });
      expect(useEditorStore.getState().activeBehavior.noteOff.noteOffKey).toBe('CapsLock');
      const warn = vi.spyOn(notify, 'warning');
      const cursorRef = { current: { channelIndex: 0, rowIndex: 0, noteColumnIndex: 0, columnType: 'note', digitIndex: 0 } };
      const { result } = renderHook(() => useNoteInput({ cursorRef, selectionRef: { current: null } } as never));
      const before = JSON.stringify(useTrackerStore.getState().patterns[0].channels[0].rows[0]);
      expect(result.current.handleKeyDown(new KeyboardEvent('keydown', { key: 'CapsLock', cancelable: true }))).toBe(true);
      expect(warn).toHaveBeenCalledWith(`${name} songs have no note-off`);
      expect(JSON.stringify(useTrackerStore.getState().patterns[0].channels[0].rows[0])).toBe(before);
      warn.mockRestore();
    });
  }
});
