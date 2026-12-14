/**
 * SF2KeyboardHandler — Keyboard input for SID Factory II pattern editor.
 *
 * Key bindings match the original SID Factory II editor (keyhook_setup.cpp):
 *
 * Transport:
 *   F1          = Play (toggle)
 *   Escape      = Stop
 *   Ctrl+P      = Toggle follow play
 *
 * Octave:
 *   F3          = Octave down
 *   F4          = Octave up
 *
 * Transpose:
 *   Shift+F3    = Transpose -1 semitone (marked or full seq)
 *   Shift+F4    = Transpose +1 semitone
 *   Ctrl+F3     = Transpose -12 (octave down)
 *   Ctrl+F4     = Transpose +12 (octave up)
 *
 * Channel mute:
 *   Ctrl+1/2/3  = Toggle mute channel 1/2/3
 *
 * Editing:
 *   Space       = Erase event under cursor (note+inst+cmd → empty)
 *   Ctrl+Space  = Erase entire event line
 *   Shift+Space = Toggle gate (note 0x00 ↔ 0x7E)
 *   Shift+Enter = Toggle tie note (instrument 0x80 ↔ 0x90)
 *   Delete      = Delete row, shift rows up, length kept (marked: erase marked rows)
 *   Ctrl+Delete = Delete row + shrink sequence
 *   Backspace   = Delete row above + move up, length kept (marked: erase marked rows)
 *   Ctrl+Bksp   = Delete row above + shrink + move up
 *   Insert      = Insert blank row, length kept (last row drops)
 *   Ctrl+Insert = Insert blank row + grow sequence
 *   Ctrl+Shift+Down = Fill gate until next note event
 *   Ctrl+Shift+Up   = Fill gate since previous note event
 *
 * Clipboard:
 *   Ctrl+C      = Copy (marked region or full sequence)
 *   Ctrl+V      = Paste at cursor
 *   Ctrl+Z      = Undo
 *   Ctrl+Shift+Z / Ctrl+Y / Ctrl+X = Redo
 *
 * Selection:
 *   Shift+Up    = Extend mark upward
 *   Shift+Down  = Extend mark downward
 *
 * Sequence management:
 *   Ctrl+D        = Duplicate & replace sequence
 *   Ctrl+Shift+D  = Duplicate & append sequence (keep original)
 *   Ctrl+B        = Split sequence at cursor
 *   Ctrl+F        = Insert first free sequence
 *   Ctrl+Shift+F  = Insert first empty sequence
 *   Ctrl+L        = Set order loop point (all tracks)
 *   Ctrl+Shift+L  = Set order loop point (current track)
 *
 * Navigation:
 *   Tab / Shift+Tab = Next/prev channel
 *   Ctrl+I      = Set instrument from cursor
 *   Ctrl+O      = Set command from cursor
 *
 * Display:
 *   Ctrl+U      = Toggle hex uppercase/lowercase
 *   Ctrl+N      = Toggle notation mode (Sharp/Flat)
 *   Ctrl+S      = Quick save (save song)
 *
 * Play markers:
 *   Alt+1-8     = Select play marker slot
 *   Ctrl+M      = Set marker at current position
 *   Ctrl+G      = Go to selected marker
 *
 * Hardware:
 *   F9          = Toggle SID model (6581/8580)
 *   Shift+F9    = Toggle region (PAL/NTSC)
 *
 * Sequence tools:
 *   F5          = Resize sequence (prompt for new length)
 *   Shift+F5    = Expand sequence (double length, insert rests)
 *   F6          = Utilities — remove unused sequences
 *   F7          = Songs dialog (switch/add/remove/rename songs)
 *
 * Note input applies transposition offset (transpose - 0xA0) so stored
 * values are absolute. Display shows transposed notes.
 *
 * Column order: 0=Instrument, 1=Command, 2=Note (matching original)
 */

import { useEffect } from 'react';
import { useSF2Store } from '@/stores/useSF2Store';
import { useTrackerStore } from '@/stores/useTrackerStore';
import type { SF2SeqEvent } from '@/stores/useSF2Store';
import { useTransportStore } from '@/stores/useTransportStore';
import { playSong, stopPlayback } from '@/engine/keyboard/commands/transport';
import { saveSong } from '@/engine/keyboard/commands/file';
import { queueSF2PlayFrom } from '@/engine/sf2/SF2Engine';
import { getEffectiveKeyScheme } from '@hooks/useEffectiveKeyScheme';
import { registerOriginalKeyOwner } from '@/lib/tracker/formatModeKeyOwnership';

// QWERTY → note offset (C-based, relative to current octave)
const PIANO_MAP: Record<string, number> = {
  'z': 0,  's': 1,  'x': 2,  'd': 3,  'c': 4,  'v': 5,
  'g': 6,  'b': 7,  'h': 8,  'n': 9,  'j': 10, 'm': 11,
  'q': 12, '2': 13, 'w': 14, '3': 15, 'e': 16, 'r': 17,
  '5': 18, 't': 19, '6': 20, 'y': 21, '7': 22, 'u': 23,
  'i': 24, '9': 25, 'o': 26, '0': 27, 'p': 28,
  // Original config.ini Key.Notes.Octave1 = "zsxdcvgbhnjm,l."
  ',': 12, 'l': 13, '.': 14,
};

function hexVal(char: string): number | null {
  const c = char.toLowerCase();
  if (c >= '0' && c <= '9') return c.charCodeAt(0) - 48;
  if (c >= 'a' && c <= 'f') return c.charCodeAt(0) - 87;
  return null;
}

/** Get the sequence index for the current track at the current order position */
function getCurrentSeqIdx(state: ReturnType<typeof useSF2Store.getState>, track: number): number | null {
  const ol = state.orderLists[track];
  if (!ol || state.orderCursor >= ol.entries.length) return null;
  return ol.entries[state.orderCursor].seqIdx;
}

/** Get the transposition offset for the current track at the current order position.
 *  Matches original: transpose = rawByte - 0xA0 (0xA0 = no transposition) */
function getCurrentTranspose(state: ReturnType<typeof useSF2Store.getState>, track: number): number {
  const ol = state.orderLists[track];
  if (!ol || state.orderCursor >= ol.entries.length) return 0;
  return state.orderLists[track].entries[state.orderCursor].transpose - 0xA0;
}

/** Absolute event position (row from song start) of an order index + row on a track; ComponentTrack event positions. */
function eventPosOf(state: ReturnType<typeof useSF2Store.getState>, track: number, orderPos: number, row: number): number {
  const entries = state.orderLists[track]?.entries ?? [];
  let pos = row;
  for (let i = 0; i < orderPos && i < entries.length; i++) pos += state.sequences.get(entries[i].seqIdx)?.length ?? 0;
  return pos;
}

/** Keydown handler for the SF2 pattern editor. Exported so tests can drive it without React. */
export function handleSF2KeyDown(e: KeyboardEvent, original = true, dryRun = false): boolean {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return false;

    const state = useSF2Store.getState();
    const { cursor, editStep, currentOctave, currentInstrument } = state;
    const mod = e.ctrlKey || e.metaKey;
    // Under the global scheme the transport, octave, file and follow keys belong to that scheme;
    // the SF2 editing keys stay here (CheeseCutter does the same).
    if (!original && (/^F\d+$/.test(e.key) || e.key === 'Escape'
      || (e.key === ' ' && !mod && !e.shiftKey) || (mod && (e.key === 's' || e.key === 'p')))) return false;

    // ── Undo/Redo (Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y) ──
    if (mod && e.key === 'z' && !e.shiftKey) { if (dryRun) return true; e.preventDefault(); state.undo(); return true; }
    if (mod && e.key === 'z' && e.shiftKey) { if (dryRun) return true; e.preventDefault(); state.redo(); return true; }
    if (mod && e.key === 'y') { if (dryRun) return true; e.preventDefault(); state.redo(); return true; }
    // Original config.ini binds Redo to Ctrl+X as well as Ctrl+Y (Windows/Linux section; macOS uses Cmd+Shift+Z)
    if (e.ctrlKey && !e.metaKey && e.key === 'x' && !e.shiftKey) { if (dryRun) return true; e.preventDefault(); state.redo(); return true; }

    // ── Transport: F1 = play from start (stop if playing), Escape = stop ──
    // Goes through the global transport; store.playing is only a mirror flag set by SF2Engine.
    if (e.key === 'F1' && !mod && !e.shiftKey) {
      if (dryRun) return true; e.preventDefault();
      if (useTransportStore.getState().isPlaying) stopPlayback();
      else playSong();
      return true;
    }
    // F2 = from selected play marker, Shift+F2 = top of current sequence, Ctrl/Cmd+F2 = from cursor; all stop when playing
    // (screen_edit.cpp Key.ScreenEdit.PlayFromMarker / PlayFromLast / PlayFromCursor).
    if (e.key === 'F2' && !e.altKey && !(mod && e.shiftKey)) {
      if (dryRun) return true; e.preventDefault();
      if (useTransportStore.getState().isPlaying) { stopPlayback(); return true; }
      const track = state.cursor.channel;
      const marker = state.playMarkers[state.selectedMarker];
      queueSF2PlayFrom(
        mod ? eventPosOf(state, track, state.orderCursor, state.cursor.row)
          : e.shiftKey ? eventPosOf(state, track, state.orderCursor, 0)
            : marker?.isSet ? eventPosOf(state, track, marker.orderPos, marker.eventPos) : 0,
      );
      playSong();
      return true;
    }
    if (e.key === 'Escape') {
      if (dryRun) return true; e.preventDefault();
      stopPlayback();
      return true;
    }

    // ── Follow play: Ctrl+P ──
    if (mod && e.key === 'p') { if (dryRun) return true; e.preventDefault(); state.setFollowPlay(!state.followPlay); return true; }

    // ── Octave: F3/F4 (no modifiers) ──
    if (e.key === 'F3' && !e.shiftKey && !mod) { if (dryRun) return true; e.preventDefault(); state.setCurrentOctave(currentOctave - 1); return true; }
    if (e.key === 'F4' && !e.shiftKey && !mod) { if (dryRun) return true; e.preventDefault(); state.setCurrentOctave(currentOctave + 1); return true; }

    // ── Channel mute: Ctrl+1/2/3 ──
    if (mod && !e.altKey && (e.key === '1' || e.key === '2' || e.key === '3')) {
      if (dryRun) return true; e.preventDefault();
      const ch = parseInt(e.key) - 1;
      if (ch < state.trackCount) useTrackerStore.getState().toggleChannelMute(ch);
      return true;
    }

    // ── Play markers: Alt+1-8 to select slot ──
    if (e.altKey && !mod && !e.shiftKey && e.key >= '1' && e.key <= '8') {
      if (dryRun) return true; e.preventDefault();
      state.selectMarker(parseInt(e.key) - 1);
      return true;
    }

    // ── Set marker: Ctrl+M ──
    if (mod && e.key === 'm' && !e.shiftKey) {
      if (dryRun) return true; e.preventDefault();
      state.setPlayMarker();
      return true;
    }

    // ── Goto marker: Ctrl+G ──
    if (mod && e.key === 'g' && !e.shiftKey) {
      if (dryRun) return true; e.preventDefault();
      state.gotoPlayMarker();
      return true;
    }

    // ── Toggle notation mode: Ctrl+N ──
    if (mod && e.key === 'n' && !e.shiftKey) {
      if (dryRun) return true; e.preventDefault();
      state.toggleNotationMode();
      return true;
    }

    // ── SID model toggle: F9 (no mod) ──
    if (e.key === 'F9' && !mod && !e.shiftKey) {
      if (dryRun) return true; e.preventDefault();
      state.toggleSIDModel();
      return true;
    }

    // ── Region toggle: Shift+F9 ──
    if (e.key === 'F9' && e.shiftKey && !mod) {
      if (dryRun) return true; e.preventDefault();
      state.toggleRegion();
      return true;
    }

    // ── F5 = Resize sequence (prompt for new length) ──
    if (e.key === 'F5' && !mod && !e.shiftKey) {
      if (dryRun) return true; e.preventDefault();
      const seqIdx = getCurrentSeqIdx(state, cursor.channel);
      if (seqIdx === null) return true;
      const seq = state.sequences.get(seqIdx);
      const currentLen = seq?.length ?? 32;
      const input = window.prompt(`Resize sequence ${seqIdx} (current: ${currentLen} rows)\nNew length (1-1024):`, String(currentLen));
      if (input !== null) {
        const newLen = parseInt(input, 10);
        if (!isNaN(newLen) && newLen >= 1 && newLen <= 1024) {
          state.resizeSequence(seqIdx, newLen);
        }
      }
      return true;
    }

    // ── Shift+F5 = Expand sequence (double length, insert rests) ──
    if (e.key === 'F5' && e.shiftKey && !mod) {
      if (dryRun) return true; e.preventDefault();
      const seqIdx = getCurrentSeqIdx(state, cursor.channel);
      if (seqIdx !== null) state.expandSequence(seqIdx);
      return true;
    }

    // ── F6 = Utilities (remove unused sequences) ──
    if (e.key === 'F6' && !mod && !e.shiftKey) {
      if (dryRun) return true; e.preventDefault();
      // Count used vs total sequences
      const usedSet = new Set<number>();
      for (const ol of state.orderLists) {
        for (const entry of ol.entries) usedSet.add(entry.seqIdx);
      }
      const total = state.sequences.size;
      const unused = total - usedSet.size;
      if (unused === 0) {
        window.alert(`All ${total} sequences are in use.`);
      } else {
        const ok = window.confirm(`Found ${unused} unused sequence(s) out of ${total}.\nRemove unused sequences?`);
        if (ok) state.removeUnusedSequences();
      }
      return true;
    }

    // ── F7 = Songs dialog (multi-song management) ──
    if (e.key === 'F7' && !mod && !e.shiftKey) {
      if (dryRun) return true; e.preventDefault();
      const lines = state.songNames.map((n, i) =>
        `${i === state.currentSong ? '>' : ' '} ${i + 1}: ${n}`
      ).join('\n');
      const input = window.prompt(
        `Songs (${state.songCount}/16):\n${lines}\n\n` +
        `Enter song number (1-${state.songCount}) to switch,\n` +
        `"+" to add a new song,\n` +
        `"-N" to remove song N,\n` +
        `"=N name" to rename song N:`,
        String(state.currentSong + 1)
      );
      if (input === null) return true;
      const trimmed = input.trim();
      if (trimmed === '+') {
        state.addSong();
      } else if (trimmed.startsWith('-')) {
        const idx = parseInt(trimmed.slice(1), 10) - 1;
        if (!isNaN(idx) && idx >= 0 && idx < state.songCount) {
          if (window.confirm(`Remove song ${idx + 1} "${state.songNames[idx]}"?`)) {
            state.removeSong(idx);
          }
        }
      } else if (trimmed.startsWith('=')) {
        const match = trimmed.match(/^=(\d+)\s+(.+)$/);
        if (match) {
          const idx = parseInt(match[1], 10) - 1;
          const name = match[2].trim();
          if (idx >= 0 && idx < state.songCount && name) {
            state.renameSong(idx, name);
          }
        }
      } else {
        const idx = parseInt(trimmed, 10) - 1;
        if (!isNaN(idx) && idx >= 0 && idx < state.songCount) {
          state.selectSong(idx);
        }
      }
      return true;
    }

    // ── Set instrument from cursor: Ctrl+I ──
    if (mod && e.key === 'i') {
      if (dryRun) return true; e.preventDefault();
      const seqIdx = getCurrentSeqIdx(state, cursor.channel);
      const seq = seqIdx !== null ? state.sequences.get(seqIdx) : null;
      if (seq && cursor.row < seq.length) {
        const inst = seq[cursor.row].instrument;
        if (inst > 0 && inst < 0x80) state.setCurrentInstrument(inst);
      }
      return true;
    }

    // ── Set command from cursor: Ctrl+O ──
    if (mod && e.key === 'o') {
      if (dryRun) return true; e.preventDefault();
      const seqIdx = getCurrentSeqIdx(state, cursor.channel);
      const seq = seqIdx !== null ? state.sequences.get(seqIdx) : null;
      if (seq && cursor.row < seq.length) {
        const cmd = seq[cursor.row].command;
        if (cmd > 0 && cmd < 0x80) state.setCurrentCommand(cmd);
      }
      return true;
    }

    // ── Sequence management ──
    // Ctrl+D = Duplicate & replace sequence
    if (mod && e.key === 'd' && !e.shiftKey) {
      if (dryRun) return true; e.preventDefault();
      state.duplicateSequence(cursor.channel, state.orderCursor);
      return true;
    }
    // Ctrl+Shift+D = Duplicate & append sequence (keep original, insert copy after)
    if (mod && e.key === 'D' && e.shiftKey) {
      if (dryRun) return true; e.preventDefault();
      state.duplicateSequenceAppend(cursor.channel, state.orderCursor);
      return true;
    }
    // Ctrl+B = Split sequence at cursor
    if (mod && e.key === 'b') {
      if (dryRun) return true; e.preventDefault();
      state.splitSequenceAtRow(cursor.channel, state.orderCursor, cursor.row);
      return true;
    }
    // Ctrl+F = Insert first free sequence
    if (mod && e.key === 'f' && !e.shiftKey) {
      if (dryRun) return true; e.preventDefault();
      state.insertFirstFreeSequence(cursor.channel, state.orderCursor);
      return true;
    }
    // Ctrl+Shift+F = Insert first empty sequence
    if (mod && e.key === 'F' && e.shiftKey) {
      if (dryRun) return true; e.preventDefault();
      state.insertFirstEmptySequence(cursor.channel, state.orderCursor);
      return true;
    }
    // Ctrl+U = Toggle hex uppercase
    if (mod && e.key === 'u') {
      if (dryRun) return true; e.preventDefault();
      state.toggleHexUppercase();
      return true;
    }
    // Ctrl+L = Set order loop point (all tracks)
    if (mod && e.key === 'l' && !e.shiftKey) {
      if (dryRun) return true; e.preventDefault();
      state.setAllOrderLoopPoints(state.orderCursor);
      return true;
    }
    // Ctrl+Shift+L = Set order loop point (current track only)
    if (mod && e.key === 'l' && e.shiftKey) {
      if (dryRun) return true; e.preventDefault();
      state.setOrderLoopPoint(cursor.channel, state.orderCursor);
      return true;
    }
    // Ctrl+S = Quick save (original Key.ScreenEdit.QuickSave): save the song
    if (mod && e.key === 's' && !e.shiftKey) {
      if (dryRun) return true; e.preventDefault();
      saveSong();
      return true;
    }

    // ── Navigation: Tab/Shift+Tab ──
    if (e.key === 'Tab') {
      if (dryRun) return true; e.preventDefault();
      if (e.shiftKey) {
        state.setCursor({ channel: Math.max(0, cursor.channel - 1), column: 0, digit: 0 });
      } else {
        state.setCursor({ channel: Math.min(state.trackCount - 1, cursor.channel + 1), column: 0, digit: 0 });
      }
      state.clearMark();
      return true;
    }

    // ── Data editing needs sequence context ──
    const seqIdx = getCurrentSeqIdx(state, cursor.channel);
    const seq = seqIdx !== null ? state.sequences.get(seqIdx) : null;
    const maxRow = seq ? seq.length - 1 : 63;

    // ── Transpose: Shift+F3/F4 = ±1, Ctrl+F3/F4 = ±12 ──
    if (e.key === 'F3' && e.shiftKey && !mod) {
      if (dryRun) return true; e.preventDefault();
      if (seqIdx !== null) {
        const from = state.markStart ?? 0;
        const to = state.markEnd ?? maxRow;
        state.transposeBlock(seqIdx, from, to, -1);
      }
      return true;
    }
    if (e.key === 'F4' && e.shiftKey && !mod) {
      if (dryRun) return true; e.preventDefault();
      if (seqIdx !== null) {
        const from = state.markStart ?? 0;
        const to = state.markEnd ?? maxRow;
        state.transposeBlock(seqIdx, from, to, 1);
      }
      return true;
    }
    if (e.key === 'F3' && mod) {
      if (dryRun) return true; e.preventDefault();
      if (seqIdx !== null) {
        const from = state.markStart ?? 0;
        const to = state.markEnd ?? maxRow;
        state.transposeBlock(seqIdx, from, to, -12);
      }
      return true;
    }
    if (e.key === 'F4' && mod) {
      if (dryRun) return true; e.preventDefault();
      if (seqIdx !== null) {
        const from = state.markStart ?? 0;
        const to = state.markEnd ?? maxRow;
        state.transposeBlock(seqIdx, from, to, 12);
      }
      return true;
    }

    // ── Mark block: Shift+Up/Down ──
    if (e.shiftKey && !mod && e.key === 'ArrowUp') {
      if (dryRun) return true; e.preventDefault();
      const newRow = Math.max(0, cursor.row - 1);
      if (state.markStart === null) {
        // Start marking from current row
        state.setMark(newRow, cursor.row);
      } else {
        state.setMark(Math.min(state.markStart, newRow), Math.max(state.markEnd ?? cursor.row, cursor.row));
        // Adjust mark bounds to follow cursor
        const ms = state.markStart!;
        const me = state.markEnd!;
        if (cursor.row === ms) state.setMark(newRow, me);
        else state.setMark(ms, newRow);
      }
      state.setCursor({ row: newRow });
      return true;
    }
    if (e.shiftKey && !mod && e.key === 'ArrowDown') {
      if (dryRun) return true; e.preventDefault();
      const newRow = Math.min(maxRow, cursor.row + 1);
      if (state.markStart === null) {
        state.setMark(cursor.row, newRow);
      } else {
        const ms = state.markStart!;
        const me = state.markEnd!;
        if (cursor.row === me) state.setMark(ms, newRow);
        else state.setMark(newRow, me);
      }
      state.setCursor({ row: newRow });
      return true;
    }

    // ── Ctrl+Shift+Down = Toggle gate until next event ──
    if (mod && e.shiftKey && e.key === 'ArrowDown') {
      if (dryRun) return true; e.preventDefault();
      if (seqIdx !== null && seq) {
        // Fill gate-on (0x7E) from cursor down until next note event
        for (let r = cursor.row; r <= maxRow; r++) {
          const ev = seq[r];
          if (r > cursor.row && ev.note > 0 && ev.note !== 0x7E) break;
          if (ev.note === 0) {
            state.setSequenceCell(seqIdx, r, 'note', 0x7E);
          }
        }
      }
      return true;
    }
    // ── Ctrl+Shift+Up = Toggle gate since previous event ──
    if (mod && e.shiftKey && e.key === 'ArrowUp') {
      if (dryRun) return true; e.preventDefault();
      if (seqIdx !== null && seq) {
        for (let r = cursor.row; r >= 0; r--) {
          const ev = seq[r];
          if (r < cursor.row && ev.note > 0 && ev.note !== 0x7E) break;
          if (ev.note === 0) {
            state.setSequenceCell(seqIdx, r, 'note', 0x7E);
          }
        }
      }
      return true;
    }

    // ── Space = Erase event under cursor ──
    if (e.key === ' ' && !mod && !e.shiftKey) {
      if (dryRun) return true; e.preventDefault();
      if (seqIdx !== null) {
        state.eraseEvent(seqIdx, cursor.row);
        state.setCursor({ row: Math.min(maxRow, cursor.row + editStep) });
      }
      return true;
    }

    // ── Ctrl+Space = Erase event line ──
    if (e.key === ' ' && mod && !e.shiftKey) {
      if (dryRun) return true; e.preventDefault();
      if (seqIdx !== null) {
        state.eraseEventLine(seqIdx, cursor.row);
        state.setCursor({ row: Math.min(maxRow, cursor.row + editStep) });
      }
      return true;
    }

    // ── Shift+Space = Toggle gate (note 0x00 ↔ 0x7E) ──
    if (e.key === ' ' && e.shiftKey && !mod) {
      if (dryRun) return true; e.preventDefault();
      if (seqIdx !== null && seq && cursor.row < seq.length) {
        const curNote = seq[cursor.row].note;
        const newNote = (curNote === 0) ? 0x7E : (curNote === 0x7E) ? 0 : curNote;
        state.setSequenceCell(seqIdx, cursor.row, 'note', newNote);
        state.setCursor({ row: Math.min(maxRow, cursor.row + editStep) });
      }
      return true;
    }

    // ── Shift+Enter = Toggle tie note (instrument 0x80 ↔ 0x90) ──
    if (e.key === 'Enter' && e.shiftKey && !mod) {
      if (dryRun) return true; e.preventDefault();
      if (seqIdx !== null && seq && cursor.row < seq.length) {
        const curInst = seq[cursor.row].instrument;
        const newInst = (curInst === 0x80) ? 0x90 : (curInst === 0x90) ? 0x80 : curInst;
        state.setSequenceCell(seqIdx, cursor.row, 'instrument', newInst);
        state.setCursor({ row: Math.min(maxRow, cursor.row + editStep) });
      }
      return true;
    }

    // ── Clipboard: Ctrl+C/V (uses mark region if active, else full seq) ──
    if (mod && e.key === 'c' && !e.shiftKey) {
      if (dryRun) return true; e.preventDefault();
      if (seqIdx !== null) {
        const from = state.markStart ?? 0;
        const to = state.markEnd ?? maxRow;
        state.copyBlock(seqIdx, from, to);
      }
      return true;
    }
    if (mod && e.key === 'v' && !e.shiftKey) {
      if (dryRun) return true; e.preventDefault();
      if (seqIdx !== null) state.pasteBlock(seqIdx, cursor.row);
      return true;
    }

    // ── Insert / Delete / Backspace (original ComponentTrack::DoInsert/DoDelete/DoBackspace) ──
    const marking = state.markStart !== null;
    // Insert = insert empty row, sequence length kept; Ctrl+Insert = insert and grow
    if (e.key === 'Insert') {
      if (dryRun) return true; e.preventDefault();
      state.clearMark();
      if (seqIdx !== null) state.insertRow(seqIdx, cursor.row, mod);
      return true;
    }
    // Delete = delete row, shift up, length kept; Ctrl+Delete = delete and shrink.
    // With a mark: Delete erases the marked rows; Ctrl+Delete drops the mark first.
    if (e.key === 'Delete') {
      if (dryRun) return true; e.preventDefault();
      if (seqIdx === null) return true;
      if (marking) {
        state.clearMark();
        if (!mod) { state.eraseBlock(seqIdx, state.markStart!, state.markEnd ?? state.markStart!); return true; }
      }
      state.deleteRow(seqIdx, cursor.row, mod);
      const newMax = (useSF2Store.getState().sequences.get(seqIdx)?.length ?? 1) - 1;
      if (cursor.row > newMax) state.setCursor({ row: Math.max(0, newMax) });
      return true;
    }
    // Backspace = delete the row above and move up (Ctrl = shrink). Row 0 does nothing.
    // With a mark: erase the marked rows instead.
    if (e.key === 'Backspace') {
      if (dryRun) return true; e.preventDefault();
      if (seqIdx === null || cursor.row === 0) return true;
      if (marking) {
        state.clearMark();
        state.eraseBlock(seqIdx, state.markStart!, state.markEnd ?? state.markStart!);
        return true;
      }
      state.setCursor({ row: cursor.row - 1 });
      state.deleteRow(seqIdx, cursor.row - 1, mod);
      return true;
    }

    // ── Note entry (column 2 = note) ──
    if (cursor.column === 2 && !mod) {
      const noteOffset = PIANO_MAP[e.key.toLowerCase()];
      if (noteOffset !== undefined) {
        if (dryRun) return true; e.preventDefault();
        if (seqIdx === null) return true;
        // Subtract transposition so stored value is absolute (matches original)
        const transpose = getCurrentTranspose(state, cursor.channel);
        const noteVal = 1 + currentOctave * 12 + noteOffset - transpose;
        if (noteVal < 1 || noteVal >= 0x60) return true; // out of range after transpose
        state.setSequenceCell(seqIdx, cursor.row, 'note', noteVal);
        if (currentInstrument > 0) {
          state.setSequenceCell(seqIdx, cursor.row, 'instrument', currentInstrument);
        }
        state.setCursor({ row: Math.min(maxRow, cursor.row + editStep) });
        return true;
      }
    }

    // ── Hex entry (columns 0-1: instrument, command) ──
    if (cursor.column < 2 && !mod) {
      const h = hexVal(e.key);
      if (h !== null) {
        if (dryRun) return true; e.preventDefault();
        if (seqIdx === null) return true;

        // Validate: instrument first digit must be 0-1 (max 0x1F=31)
        // Command first digit must be 0-3 (max 0x3F=63)
        if (cursor.digit === 0) {
          if (cursor.column === 0 && h > 1) return true; // instrument: reject >1
          if (cursor.column === 1 && h > 3) return true; // command: reject >3
        }

        const field: keyof SF2SeqEvent = cursor.column === 0 ? 'instrument' : 'command';
        const current = seq && cursor.row < seq.length ? seq[cursor.row][field] : 0;

        let newVal: number;
        if (cursor.digit === 0) {
          newVal = (h << 4) | (current & 0x0F);
          state.setCursor({ digit: 1 });
        } else {
          newVal = (current & 0xF0) | h;
          // Validate combined value: instrument max 0x1F, command max 0x3F
          if (cursor.column === 0 && newVal > 0x1F) return true;
          if (cursor.column === 1 && newVal > 0x3F) return true;
          state.setCursor({ digit: 0, row: Math.min(maxRow, cursor.row + editStep) });
        }
        state.setSequenceCell(seqIdx, cursor.row, field, newVal);
        return true;
      }
    }
    return false;
}

/** SF2 is on its original keys unless the editor's "Use global keyboard scheme" override is on. */
export const isSF2Original = (): boolean => getEffectiveKeyScheme() === 'sidfactory2';

export function useSF2KeyboardHandler(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => { handleSF2KeyDown(e, isSF2Original()); };
    window.addEventListener('keydown', onKey);
    // One owner per key: the canvas and the global handler skip every key this listener acts on.
    const release = registerOriginalKeyOwner((e) => handleSF2KeyDown(e, isSF2Original(), true));
    return () => {
      window.removeEventListener('keydown', onKey);
      release();
    };
  }, [active]);
}
