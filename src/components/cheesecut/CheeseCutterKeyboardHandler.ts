/**
 * CheeseCutterKeyboardHandler: the original CheeseCutter keys (third-party/cheesecutter-src,
 * input.d / seq/sequencer.d / help.d). Table: thoughts/spot/editor-key-tables-2026-12-13.md.
 *
 * While the effective key scheme is 'cheesecutter' (formatModeKeyOwnership SCHEME_OWNER,
 * per-editor "Use global keyboard scheme" off) this handler claims its keys, so the global
 * handler leaves them alone. With the global scheme on, only editing keys stay here and
 * transport / octave come from the global scheme.
 *
 * Transport:  F1 play from mark, F2 play from start, F3 play from cursor, F4 stop
 * Octave:     '-' / '+', keypad / and *, '<' / '>' (range 0..6)
 * Mark:       Backspace sets the playback mark at the order cursor
 * Note col:   piano keys (z..m octave, q..p octave+1), '1' gate off, 'a' / '!' gate on,
 *             Space / '.' clear the whole row, Enter grabs the row's instrument
 * Instr/cmd:  hex digits; Space inserts the last typed value (else clears), '.' clears
 * Rows:       ',' tie toggle, ';' instrument autoinsert toggle, Insert / Delete row
 * Other:      Tab / Shift+Tab voice, keypad -/+ instrument, keypad 1-9 edit step,
 *             Ctrl+1/2/3 mute (Shift = solo), Ctrl+Z undo, Ctrl+R redo, Ctrl+S save song,
 *             Alt+C copy sequence, Alt+A insert (paste) sequence
 */

import { useEffect } from 'react';
import { useCheeseCutterStore } from '@/stores/useCheeseCutterStore';
import { useTrackerStore } from '@/stores/useTrackerStore';
import type { CCSequenceRow } from '@/stores/useCheeseCutterStore';
import { registerOriginalKeyOwner } from '@/lib/tracker/formatModeKeyOwnership';
import { getEffectiveKeyScheme } from '@hooks/useEffectiveKeyScheme';
import { ccPlayFrom, ccStartFromBeginning, ccStartFromCursor, ccStartFromMark } from '@/engine/cheesecut/ccTransport';
import { stopPlayback } from '@/engine/keyboard/commands/transport';
import { saveSong } from '@/engine/keyboard/commands/file';

/** Original keymap (input.d): index = key value. 0 '1' gate off, 1 '!' / 2 'a' gate on, 3.. notes. */
const CC_KEYMAP = '1!azsxdcvgbhnjmq2w3er5t6y7ui9o0p';
const NOTE_KEYOFF = 1;
const NOTE_KEYON = 2;
const MAX_NOTE = 0x5e;

function hexVal(char: string): number | null {
  const c = char.toLowerCase();
  if (c.length !== 1) return null;
  if (c >= '0' && c <= '9') return c.charCodeAt(0) - 48;
  if (c >= 'a' && c <= 'f') return c.charCodeAt(0) - 87;
  return null;
}

type CCState = ReturnType<typeof useCheeseCutterStore.getState>;

/** Sequence index for a voice at the order cursor. */
function getCurrentSeqIdx(state: CCState, voice: number): number | null {
  const entry = state.trackLists[voice]?.[state.orderCursor];
  return entry && !entry.isEnd ? entry.sequence : null;
}

const isOriginal = (): boolean => getEffectiveKeyScheme() === 'cheesecutter';

/**
 * Handle one key in the CheeseCutter editor. Returns true when the key is a CheeseCutter key.
 * dryRun: only answer whether it is one (used as the claim for the global handler).
 */
export function handleCheeseCutterKey(e: KeyboardEvent, original: boolean, dryRun = false): boolean {
  const state = useCheeseCutterStore.getState();
  const { cursor, editStep, currentOctave } = state;
  const ctrl = e.ctrlKey || e.metaKey;
  const plain = !ctrl && !e.altKey;
  const seqIdx = getCurrentSeqIdx(state, cursor.channel);
  const seq = seqIdx !== null ? state.sequences[seqIdx] ?? null : null;
  const maxRow = seq ? seq.rows.length - 1 : 63;
  const row = seq?.rows[cursor.row];
  const down = () => state.setCursor({ row: Math.min(maxRow, cursor.row + editStep) });
  let act: (() => void) | null = null;

  if (original && plain) {
    switch (e.key) {
      case 'F1': act = () => ccPlayFrom(ccStartFromMark()); break;
      case 'F2': act = () => ccPlayFrom(ccStartFromBeginning()); break;
      case 'F3': act = () => ccPlayFrom(ccStartFromCursor()); break;
      case 'F4': act = () => { stopPlayback(); }; break;
      // sequencer.d:853-890: F5/F7 track list views, F6 sequence view
      case 'F5': case 'F7': act = () => state.setSeqView('tracklist'); break;
      case 'F6': act = () => state.setSeqView('sequence'); break;
      case 'Backspace': act = () => state.setPlaybackMark(state.orderCursor); break;
    }
    if (!act && (e.key === '-' || e.key === '<' || e.code === 'NumpadDivide') && e.code !== 'NumpadSubtract') {
      act = () => state.setCurrentOctave(currentOctave - 1);
    } else if (!act && (e.key === '+' || e.key === '>' || e.code === 'NumpadMultiply') && e.code !== 'NumpadAdd') {
      act = () => state.setCurrentOctave(currentOctave + 1);
    }
  }
  if (!act && ctrl && !e.altKey) {
    const k = e.key.toLowerCase();
    const voice = ['Digit1', 'Digit2', 'Digit3'].indexOf(e.code);
    if (k === 'z' && !e.shiftKey) act = () => state.undo();
    else if (k === 'r' && !e.shiftKey) act = () => state.redo();
    else if (k === 's' && !e.shiftKey && original) act = () => { saveSong(); };
    else if (voice >= 0) act = () => (e.shiftKey ? useTrackerStore.getState().toggleChannelSolo(voice) : useTrackerStore.getState().toggleChannelMute(voice)); // mixer owns mute/solo
  }
  if (!act && e.altKey && !ctrl && seqIdx !== null) {
    if (e.code === 'KeyC' && seq) act = () => state.copyBlock(seqIdx, 0, seq.rows.length - 1);
    else if (e.code === 'KeyA') act = () => state.pasteBlock(seqIdx, cursor.row);
  }
  if (!act && plain) {
    switch (e.code) {
      case 'NumpadSubtract': act = () => state.setCurrentInstrument(state.currentInstrument - 1); break;
      case 'NumpadAdd': act = () => state.setCurrentInstrument(state.currentInstrument + 1); break;
    }
    const kp = /^Numpad([1-9])$/.exec(e.code);
    if (!act && kp) act = () => state.setEditStep(Number(kp[1]));
  }
  if (!act && !ctrl && !e.altKey) {
    switch (e.key) {
      case 'Tab':
        act = () => state.setCursor({ channel: e.shiftKey ? Math.max(0, cursor.channel - 1) : Math.min(2, cursor.channel + 1), column: 0, digit: 0 });
        break;
      case 'ArrowUp': act = () => state.setCursor({ row: Math.max(0, cursor.row - 1) }); break;
      case 'ArrowDown': act = () => state.setCursor({ row: Math.min(maxRow, cursor.row + 1) }); break;
      case 'ArrowLeft':
        act = () => {
          if (cursor.column > 0) state.setCursor({ column: cursor.column - 1, digit: 0 });
          else if (cursor.channel > 0) state.setCursor({ channel: cursor.channel - 1, column: 2, digit: 0 });
        };
        break;
      case 'ArrowRight':
        act = () => {
          if (cursor.column < 2) state.setCursor({ column: cursor.column + 1, digit: 0 });
          else if (cursor.channel < 2) state.setCursor({ channel: cursor.channel + 1, column: 0, digit: 0 });
        };
        break;
    }
  }
  if (!act && plain && seqIdx !== null) {
    const field: keyof CCSequenceRow = cursor.column === 1 ? 'instrument' : 'command';
    const key = e.key;
    if (key === 'Insert') act = () => state.insertRow(seqIdx, cursor.row);
    else if (key === 'Delete') act = () => {
      state.deleteRow(seqIdx, cursor.row);
      if (cursor.row > maxRow - 1) state.setCursor({ row: Math.max(0, maxRow - 1) });
    };
    else if (key === ',') act = () => { state.toggleTie(seqIdx, cursor.row); down(); };
    else if (key === ';') act = () => state.toggleAutoInsertInstrument();
    else if (cursor.column === 0) {
      const value = CC_KEYMAP.indexOf(key.toLowerCase());
      if (key === ' ' || key === '.') act = () => { state.eraseEvent(seqIdx, cursor.row); down(); };
      else if (key === 'Enter') act = () => { if (row && row.instrument >= 0) state.setCurrentInstrument(row.instrument); };
      else if (key.length === 1 && value >= 0 && !(e.shiftKey && key !== '!')) {
        act = () => {
          const write = (note: number, instrument: number) => {
            state.setSequenceCell(seqIdx, cursor.row, 'note', note);
            state.setSequenceCell(seqIdx, cursor.row, 'tied', false);
            state.setSequenceCell(seqIdx, cursor.row, 'instrument', instrument);
          };
          if (value === 0) write(NOTE_KEYOFF, -1);
          else if (value <= 2) write(NOTE_KEYON, -1);
          else {
            // Store note byte = original note + 3 (3 = C-0), see ccTrackerProjection.
            const note = value + 12 * currentOctave;
            if (note - 3 > MAX_NOTE) return;
            write(note, state.autoInsertInstrument ? state.currentInstrument : -1);
          }
          state.setMemValue(-1);
          down();
        };
      }
    } else {
      const h = hexVal(key);
      if (key === ' ') act = () => {
        if (state.memValue >= 0) state.setSequenceCell(seqIdx, cursor.row, field, state.memValue);
        else state.setSequenceCell(seqIdx, cursor.row, field, field === 'instrument' ? -1 : 0);
        state.setCursor({ digit: 0 });
        down();
      };
      else if (key === '.') act = () => {
        state.setSequenceCell(seqIdx, cursor.row, field, field === 'instrument' ? -1 : 0);
        state.setCursor({ digit: 0 });
        down();
      };
      else if (h !== null && !e.shiftKey) act = () => {
        const raw = row ? (row[field] as number) : 0;
        const current = raw < 0 ? 0 : raw;
        if (cursor.digit === 0) {
          state.setSequenceCell(seqIdx, cursor.row, field, (h << 4) | (current & 0x0f));
          state.setCursor({ digit: 1 });
        } else {
          const v = (current & 0xf0) | h;
          state.setSequenceCell(seqIdx, cursor.row, field, v);
          state.setMemValue(v);
          state.setCursor({ digit: 0 });
          down();
        }
      };
    }
  }
  if (!act) return false;
  if (!dryRun) {
    e.preventDefault();
    act();
  }
  return true;
}

export function useCheeseCutterKeyboardHandler(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      handleCheeseCutterKey(e, isOriginal());
    };
    window.addEventListener('keydown', onKeyDown);
    // One owner per key: the canvas and the global handler skip every key this listener acts on.
    const release = registerOriginalKeyOwner((e) =>
      !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) && handleCheeseCutterKey(e, isOriginal(), true));
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      release();
    };
  }, [active]);
}
