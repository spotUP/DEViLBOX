/**
 * GTKeyboardHandler — Keyboard input for GoatTracker Ultra pattern editor.
 *
 * Handles:
 * - QWERTY piano note entry (2 octaves)
 * - Hex value entry for instrument/command/data columns
 * - Navigation (arrows, pgup/pgdn, home/end)
 * - Transport (space, F1-F3)
 * - Edit operations (delete, insert)
 *
 * Attaches to window keydown; should only be active when GT editor is focused.
 */

import { useEffect, useCallback } from 'react';
import { useGTUltraStore } from '../../stores/useGTUltraStore';
import { useEditorStore } from '../../stores/useEditorStore';
import { useTrackerStore } from '../../stores/useTrackerStore';
import { notify } from '../../stores/useNotificationStore';
import { gtCopy, gtPaste, gtDelete, gtTranspose, gtInsertRow, gtDeleteRow, gtInterpolate } from './GTBlockOperations';
import { handleOriginalFormatKey } from '../tracker/originalFormatKeys';
import { registerOriginalKeyOwner } from '@/lib/tracker/formatModeKeyOwnership';
import { sid303LegatoCommand } from '@/lib/gtultra/sid303';

/**
 * SID 303 original mode: after an edit that may leave a note with no instrument, write the slide command on that row.
 * `edits` are the [column, value] writes just sent: the store copy of the pattern refreshes asynchronously.
 */
function writeSid303Legato(engine: { setPatternCell(p: number, r: number, c: number, v: number): void } | null | undefined, patIdx: number, row: number, edits: Array<[number, number]>): void {
  const stored = useGTUltraStore.getState().patternData.get(patIdx);
  if (!stored || row * 4 + 3 >= stored.data.length) return;
  const data = stored.data.slice();
  for (const [col, v] of edits) data[row * 4 + col] = v;
  const legato = sid303LegatoCommand({ length: stored.length, data }, row);
  if (!legato) return;
  engine?.setPatternCell(patIdx, row, 2, legato.command);
  engine?.setPatternCell(patIdx, row, 3, legato.data);
}

// QWERTY → note offset (C-based, relative to current octave)
const PIANO_MAP: Record<string, number> = {
  // Lower octave
  'z': 0,  's': 1,  'x': 2,  'd': 3,  'c': 4,  'v': 5,
  'g': 6,  'b': 7,  'h': 8,  'n': 9,  'j': 10, 'm': 11,
  // Upper octave
  'q': 12, '2': 13, 'w': 14, '3': 15, 'e': 16, 'r': 17,
  '5': 18, 't': 19, '6': 20, 'y': 21, '7': 22, 'u': 23,
  'i': 24, '9': 25, 'o': 26, '0': 27, 'p': 28,
};

// Hex char → value
function hexVal(char: string): number | null {
  const c = char.toLowerCase();
  if (c >= '0' && c <= '9') return c.charCodeAt(0) - 48;
  if (c >= 'a' && c <= 'f') return c.charCodeAt(0) - 87;
  return null;
}

let lastIgnoredAt = 0;
/** An edit key was pressed while Record is off: say why nothing changed (at most once per 2 s). */
const hex2 = (n: number): string => n.toString(16).toUpperCase().padStart(2, '0');
/** Digit1..Digit6 -> channel 0..5 for the mute / solo keys. */
const DIGIT_CODES = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6'];
export const AUTO_ADVANCE_LABEL = { note: 'cursor moves after a note', all: 'cursor moves after every entry', off: 'cursor stays' } as const;

/** Held jam keys: KeyboardEvent.code -> SID channel its note sounds on. A key that lost its channel to a newer key is dropped. */
const heldJamKeys = new Map<string, number>();

/** Key released: gate off the note it jammed, as GoatTracker's keyOff does (the jam is a held note, not a one-shot). */
function releaseJamKey(code: string): void {
  const channel = heldJamKeys.get(code);
  if (channel === undefined) return;
  heldJamKeys.delete(code);
  useGTUltraStore.getState().engine?.jamNoteOff(channel);
}

/** Focus lost (window blur, tab hidden, view unmounted): the key-ups never arrive, so gate off every held jam note. */
function releaseAllJamKeys(): void {
  for (const code of [...heldJamKeys.keys()]) releaseJamKey(code);
}

/** A piano key on the note column jams through this handler, so the app-wide note input must not jam it a second time. */
function claimsJamKey(e: KeyboardEvent): boolean {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return false;
  if (e.ctrlKey || e.metaKey) return false;
  return useGTUltraStore.getState().cursor.column === 0 && PIANO_MAP[e.key.toLowerCase()] !== undefined;
}

function notifyEditIgnored(): void {
  const now = Date.now();
  if (now - lastIgnoredAt < 2000) return;
  lastIgnoredAt = now;
  notify.warning('Not recording: press Esc or click Record to edit the pattern', 2500);
}

export function useGTKeyboardHandler(active: boolean) {
  const handleKeyDown = useCallback((e: KeyboardEvent) => {
    if (!active) return;
    // Don't intercept when in text inputs
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    // Original GoatTracker keys (scheme 'goattracker') are acted on by the canvas handler (originalFormatKeys.ts).
    if (handleOriginalFormatKey(e, null, true)) return;

    const state = useGTUltraStore.getState();
    const { cursor, currentInstrument, recordMode, engine } = state;
    // Octave and edit step are the shared editor settings the FT2 panel and the footer show.
    const ed = useEditorStore.getState();
    const { editStep, currentOctave } = ed;

    // --- Transport ---
    if (e.key === ' ') {
      e.preventDefault();
      if (state.playing) {
        engine?.stop();
        state.setPlaying(false);
      } else {
        engine?.play();
        state.setPlaying(true);
      }
      return;
    }

    if (e.key === '?') {
      e.preventDefault();
      state.setKeyHelpOpen(!state.keyHelpOpen);
      return;
    }

    // F1 = play from start, F2 = play from cursor, F3 = stop
    if (e.key === 'F1') {
      e.preventDefault();
      engine?.play(engine.song, 0, 0);
      state.setPlaying(true);
      return;
    }
    if (e.key === 'F2') {
      e.preventDefault();
      engine?.play(engine.song, state.playbackPos.position, cursor.row);
      state.setPlaying(true);
      return;
    }
    if (e.key === 'F3') {
      e.preventDefault();
      engine?.stop();
      state.setPlaying(false);
      return;
    }

    // Octave up/down: F9/F10
    if (e.key === 'F9') {
      e.preventDefault();
      ed.setCurrentOctave(currentOctave - 1);
      return;
    }
    if (e.key === 'F10') {
      e.preventDefault();
      ed.setCurrentOctave(currentOctave + 1);
      return;
    }

    // --- Note column: piano keys ---
    if (cursor.column === 0 && !e.ctrlKey && !e.metaKey) {
      const noteOffset = PIANO_MAP[e.key.toLowerCase()];
      if (noteOffset !== undefined) {
        e.preventDefault();
        const FIRSTNOTE = 0x60; // GT note base offset (96)
        const noteVal = FIRSTNOTE + currentOctave * 12 + noteOffset;
        if (noteVal >= FIRSTNOTE && noteVal <= 0xBC) {
          // Jam: play the note through the SID engine. OS key repeat must not retrigger a held key: one key, one note-on.
          if (!e.repeat) {
            engine?.jamNoteOn(cursor.channel, noteVal, currentInstrument);
            for (const [code, ch] of heldJamKeys) if (ch === cursor.channel) heldJamKeys.delete(code);
            heldJamKeys.set(e.code, cursor.channel);
          }

          // Record: write to pattern via WASM
          if (recordMode) {
            const orderData = state.orderData[cursor.channel];
            const patIdx = orderData ? orderData[state.playbackPos.position] : 0;
            engine?.setPatternCell(patIdx, cursor.row, 0, noteVal);
            engine?.setPatternCell(patIdx, cursor.row, 1, currentInstrument);
            writeSid303Legato(engine, patIdx, cursor.row, [[0, noteVal], [1, currentInstrument]]);
            engine?.checkpointUndo(); // Finalize undo step
            // Refresh pattern data after edit
            state.refreshPatternData(patIdx);
            state.setCursor({ row: Math.min(cursor.row + editStep, state.patternLength) });
          }
        }
        return;
      }

      // Key-off (1 key or Delete in note column)
      if (e.key === '1' || e.key === 'Delete') {
        e.preventDefault();
        if (recordMode) {
          const orderData = state.orderData[cursor.channel];
          const patIdx = orderData ? orderData[state.playbackPos.position] : 0;
          engine?.setPatternCell(patIdx, cursor.row, 0, 0xBE);
          state.refreshPatternData(patIdx);
          state.setCursor({ row: Math.min(cursor.row + editStep, state.patternLength) });
        } else notifyEditIgnored();
        return;
      }
    }

    // --- Hex columns: instrument, command, data ---
    if (cursor.column >= 1 && cursor.column <= 3 && !e.ctrlKey && !e.metaKey) {
      const hv = hexVal(e.key);
      if (hv !== null) {
        e.preventDefault();
        if (recordMode) {
          // Read current cell value, modify the appropriate nibble, write back
          const orderData = state.orderData[cursor.channel];
          const patIdx = orderData ? orderData[state.playbackPos.position] : 0;
          const pat = state.patternData.get(patIdx);
          const col = cursor.column; // 1=instrument, 2=command, 3=data
          let currentVal = 0;
          if (pat && cursor.row < pat.length) {
            currentVal = pat.data[cursor.row * 4 + col];
          }
          // Apply hex digit
          const newVal = cursor.digit === 0
            ? (hv << 4) | (currentVal & 0x0F)
            : (currentVal & 0xF0) | hv;
          engine?.setPatternCell(patIdx, cursor.row, col, newVal);
          state.refreshPatternData(patIdx);

          if (cursor.digit === 1) {
            state.setCursor({
              digit: 0,
              row: Math.min(cursor.row + editStep, state.patternLength),
            });
          } else {
            state.setCursor({ digit: 1 });
          }
        } else notifyEditIgnored();
        return;
      }
    }

    // --- Block operations (Ctrl/Cmd) ---
    if (e.ctrlKey || e.metaKey) {
      // Ctrl+1-6 = mute channel, Ctrl+Shift+1-6 = solo (e.code: Shift changes e.key on digits)
      const digitCh = DIGIT_CODES.indexOf(e.code);
      if (digitCh >= 0) {
        e.preventDefault();
        if (digitCh < state.sidCount * 3) {
          // The mixer owns mute/solo (it forwards to this store); a store-local write would diverge from it.
          if (e.shiftKey) useTrackerStore.getState().toggleChannelSolo(digitCh); else useTrackerStore.getState().toggleChannelMute(digitCh);
        }
        return;
      }
      switch (e.key.toLowerCase()) {
        case 'c':
          e.preventDefault();
          gtCopy();
          return;
        case 'v':
          e.preventDefault();
          gtPaste();
          return;
        case 'x':
          e.preventDefault();
          gtCopy();
          gtDelete();
          return;
        case 'z':
          e.preventDefault();
          useGTUltraStore.getState().engine?.undo();
          return;
        case 'y':
          e.preventDefault();
          useGTUltraStore.getState().engine?.redo();
          return;
        case 'i':
          e.preventDefault();
          gtInterpolate();
          return;
      }

      // Ctrl+Shift+Up/Down = transpose
      if (e.shiftKey && e.key === 'ArrowUp') {
        e.preventDefault();
        gtTranspose(1);
        return;
      }
      if (e.shiftKey && e.key === 'ArrowDown') {
        e.preventDefault();
        gtTranspose(-1);
        return;
      }
      // Ctrl+Up/Down = transpose by octave
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        gtTranspose(12);
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        gtTranspose(-12);
        return;
      }
      return;
    }

    // --- Navigation + Block Selection ---
    if (!e.ctrlKey && !e.metaKey) {
      // Shift+arrows: extend block selection
      if (e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        e.preventDefault();
        const sel = state.selection;
        if (!sel.active) {
          // Start new selection from cursor
          state.setSelection({
            active: true,
            startChannel: cursor.channel,
            startRow: cursor.row,
            endChannel: cursor.channel,
            endRow: cursor.row,
          });
        }
        // Extend selection by moving the end point
        const s = state.selection.active ? state.selection : { ...state.selection, startChannel: cursor.channel, startRow: cursor.row, endChannel: cursor.channel, endRow: cursor.row };
        switch (e.key) {
          case 'ArrowUp':
            state.setSelection({ endRow: Math.max(0, s.endRow - 1) });
            state.setCursor({ row: Math.max(0, cursor.row - 1) });
            break;
          case 'ArrowDown':
            state.setSelection({ endRow: Math.min(state.patternLength, s.endRow + 1) });
            state.setCursor({ row: Math.min(state.patternLength, cursor.row + 1) });
            break;
          case 'ArrowLeft':
            state.setSelection({ endChannel: Math.max(0, s.endChannel - 1) });
            state.setCursor({ channel: Math.max(0, cursor.channel - 1), column: 0, digit: 0 });
            break;
          case 'ArrowRight': {
            const maxCh = state.sidCount * 3 - 1;
            state.setSelection({ endChannel: Math.min(maxCh, s.endChannel + 1) });
            state.setCursor({ channel: Math.min(maxCh, cursor.channel + 1), column: 0, digit: 0 });
            break;
          }
        }
        return;
      }

      // Normal arrows (no shift): navigate and clear selection
      switch (e.key) {
        case 'ArrowUp':
          e.preventDefault();
          if (state.selection.active) state.clearSelection();
          state.moveCursor('up');
          return;
        case 'ArrowDown':
          e.preventDefault();
          if (state.selection.active) state.clearSelection();
          state.moveCursor('down');
          return;
        case 'ArrowLeft':
          e.preventDefault();
          if (state.selection.active) state.clearSelection();
          state.moveCursor('left');
          return;
        case 'ArrowRight':
          e.preventDefault();
          if (state.selection.active) state.clearSelection();
          state.moveCursor('right');
          return;
        case 'PageUp':
          e.preventDefault();
          state.setCursor({ row: Math.max(0, cursor.row - 16) });
          return;
        case 'PageDown':
          e.preventDefault();
          state.setCursor({ row: Math.min(state.patternLength, cursor.row + 16) });
          return;
        case 'Home':
          e.preventDefault();
          state.setCursor({ row: 0 });
          return;
        case 'End':
          e.preventDefault();
          state.setCursor({ row: state.patternLength });
          return;
        case 'Tab':
          e.preventDefault();
          if (e.shiftKey) {
            state.setCursor({ channel: Math.max(0, cursor.channel - 1), column: 0, digit: 0 });
          } else {
            const maxCh = state.sidCount * 3 - 1;
            state.setCursor({ channel: Math.min(maxCh, cursor.channel + 1), column: 0, digit: 0 });
          }
          return;
      }
    }

    // --- Edit operations ---
    if (e.key === 'Insert') {
      e.preventDefault();
      gtInsertRow();
      return;
    }
    if (e.key === 'Backspace') {
      e.preventDefault();
      gtDeleteRow();
      return;
    }

    // Delete key in non-note columns: clear the cell value
    if (e.key === 'Delete' && cursor.column >= 1) {
      e.preventDefault();
      if (recordMode) {
        const orderData = state.orderData[cursor.channel];
        const patIdx = orderData ? orderData[state.playbackPos.position] : 0;
        engine?.setPatternCell(patIdx, cursor.row, cursor.column, 0);
        writeSid303Legato(engine, patIdx, cursor.row, [[cursor.column, 0]]);
        engine?.checkpointUndo();
        state.refreshPatternData(patIdx);
        state.setCursor({ row: Math.min(cursor.row + editStep, state.patternLength) });
      } else notifyEditIgnored();
      return;
    }

    // Escape: toggle record mode
    if (e.key === 'Escape') {
      e.preventDefault();
      state.setRecordMode(!recordMode);
      return;
    }

    // +/- keys: change current instrument number
    if (e.key === '+' || e.key === '=') {
      e.preventDefault();
      state.setCurrentInstrument(Math.min(63, currentInstrument + 1));
      return;
    }
    if (e.key === '-' || e.key === '_') {
      e.preventDefault();
      state.setCurrentInstrument(Math.max(1, currentInstrument - 1));
      return;
    }

    // F5-F8: set edit step (0, 1, 2, 4)
    if (e.key === 'F5') { e.preventDefault(); ed.setEditStep(0); return; }
    if (e.key === 'F6') { e.preventDefault(); ed.setEditStep(1); return; }
    if (e.key === 'F7') { e.preventDefault(); ed.setEditStep(2); return; }
    if (e.key === 'F8') { e.preventDefault(); ed.setEditStep(4); return; }

    // Shift+Z: cycle auto-advance mode (note → all → off)
    if (e.shiftKey && e.key === 'Z') {
      e.preventDefault();
      state.cycleAutoAdvanceMode();
      notify.info(`After entry: ${AUTO_ADVANCE_LABEL[useGTUltraStore.getState().autoAdvanceMode]}`, 1500);
      return;
    }

    // Shift+O/P: expand/shrink current pattern
    if (e.shiftKey && e.key === 'O') {
      e.preventDefault();
      const orderData = state.orderData[cursor.channel];
      const patIdx = orderData ? orderData[state.playbackPos.position] : 0;
      engine?.shrinkPattern(patIdx);
      engine?.checkpointUndo();
      state.refreshPatternData(patIdx);
      return;
    }
    if (e.shiftKey && e.key === 'P') {
      e.preventDefault();
      const orderData = state.orderData[cursor.channel];
      const patIdx = orderData ? orderData[state.playbackPos.position] : 0;
      engine?.expandPattern(patIdx);
      engine?.checkpointUndo();
      state.refreshPatternData(patIdx);
      return;
    }

    // Shift+C/V: copy/paste instrument
    if (e.shiftKey && e.key === 'C') {
      e.preventDefault();
      state.setClipboardInstrument(currentInstrument);
      notify.info(`Copied instrument ${hex2(currentInstrument)}`, 1500);
      return;
    }
    if (e.shiftKey && e.key === 'V') {
      e.preventDefault();
      const clipInst = state.clipboardInstrument;
      if (clipInst > 0 && clipInst !== currentInstrument) {
        engine?.copyInstrument(clipInst, currentInstrument);
        engine?.checkpointUndo();
        notify.info(`Pasted instrument ${hex2(clipInst)} into ${hex2(currentInstrument)}`, 1500);
      } else notify.warning(clipInst > 0 ? 'Nothing to paste: the copied instrument is the current one' : 'Nothing to paste: copy an instrument first (Shift+C)', 2000);
      return;
    }

    // Shift+S: swap current instrument with clipboard
    if (e.shiftKey && e.key === 'S') {
      e.preventDefault();
      const clipInst = state.clipboardInstrument;
      if (clipInst > 0 && clipInst !== currentInstrument) {
        engine?.swapInstruments(clipInst, currentInstrument);
        engine?.checkpointUndo();
        notify.info(`Swapped instruments ${hex2(clipInst)} and ${hex2(currentInstrument)}`, 1500);
      } else notify.warning(clipInst > 0 ? 'Nothing to swap: the copied instrument is the current one' : 'Nothing to swap: copy an instrument first (Shift+C)', 2000);
      return;
    }

    // Shift+F5/F6: order list track copy/paste (copy current channel's order, paste to current channel)
    if (e.shiftKey && e.key === 'F5') {
      e.preventDefault();
      const orderData = state.orderData[cursor.channel];
      if (orderData) {
        state.setOrderClipboard(new Uint8Array(orderData));
        notify.info(`Copied order list of channel ${cursor.channel + 1}`, 1500);
      }
      return;
    }
    if (e.shiftKey && e.key === 'F6') {
      e.preventDefault();
      const clip = state.orderClipboard;
      if (clip && engine) {
        for (let i = 0; i < clip.length; i++) {
          engine.setOrderEntry(cursor.channel, i, clip[i]);
        }
        engine.checkpointUndo();
        notify.info(`Pasted order list into channel ${cursor.channel + 1}`, 1500);
      } else notify.warning('Nothing to paste: copy an order list first (Shift+F5)', 2000);
      return;
    }

    // Channel mute: Shift+1-6
    if (e.shiftKey && DIGIT_CODES.includes(e.code)) {
      e.preventDefault();
      const ch = DIGIT_CODES.indexOf(e.code);
      if (ch < state.sidCount * 3) {
        useTrackerStore.getState().toggleChannelMute(ch);
      }
      return;
    }
  }, [active]);

  useEffect(() => {
    if (!active) return;
    const handleKeyUp = (e: KeyboardEvent) => releaseJamKey(e.code);
    const handleHidden = () => { if (document.visibilityState === 'hidden') releaseAllJamKeys(); };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', releaseAllJamKeys);
    document.addEventListener('visibilitychange', handleHidden);
    // One owner per key: without the claim useNoteInput also jammed it through ToneEngine on another SID voice.
    const release = registerOriginalKeyOwner(claimsJamKey);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', releaseAllJamKeys);
      document.removeEventListener('visibilitychange', handleHidden);
      releaseAllJamKeys();
      release();
    };
  }, [active, handleKeyDown]);
}
