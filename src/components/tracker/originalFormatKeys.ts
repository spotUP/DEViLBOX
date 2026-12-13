/**
 * Original tracker keys for the editors that draw on the shared format canvas (formatKeyboard.ts).
 *
 * When the editor's effective key scheme is its original tracker's (useEffectiveKeyScheme), the keys below act
 * the way the original program does and win over app shortcuts: attachFormatKeyboard registers
 * `handleOriginalFormatKey(e, null, true)` as an original-key claim, so the global handler and the tracker
 * window handler leave them alone. Keys not listed fall through to the shared canvas handler.
 *
 * Klystrack: third-party/klystrack-src/src/shortcutdefs.c (global shortcuts) and event.c (pattern editor).
 * HivelyTracker: third-party/hivelytracker-master/gui.c (raw key codes from sdl/sdl_wrapper.c).
 * GoatTracker: gtultra-wasm/src/gfkeys.c (F-keys) and gpattern.c (pattern editor). The GT keys act on the GT
 * store and its block operations, the same cursor and selection the GT pro-view handler (GTKeyboardHandler) uses.
 */
import { useEditorStore } from '@stores/useEditorStore';
import { useTransportStore } from '@stores/useTransportStore';
import { useTrackerStore } from '@stores/useTrackerStore';
import { getEffectiveKeyScheme } from '@hooks/useEffectiveKeyScheme';
import { playSong, playPattern, stopPlayback } from '@/engine/keyboard/commands/transport';
import { playFromCursor } from '@/engine/keyboard/commands/playFromCursor';
import { soloChannel, unmuteAll } from '@/engine/keyboard/commands/channel';
import { saveSong } from '@/engine/keyboard/commands/file';
import { insertKlysStep, deleteKlysStep } from '@/components/klystrack/klysEdit';
// The shared canvas undo stack (formatKeyboard.ts uses it for Ctrl+Z / Ctrl+Shift+Z in every canvas mode).
import { redoHively, insertHivelyRow, deleteHivelyRow, copyHivelyTrack, pasteHivelyTrack } from '@/components/hively/hivelyEdit';
import { useGTUltraStore } from '@/stores/useGTUltraStore';
import { gtCopy, gtPaste, gtDelete, gtTranspose, gtInsertRow, gtDeleteRow } from '@/components/gtultra/GTBlockOperations';
import type { FormatKeyHost } from './formatKeyboard';

/** klystron MUS_NOTE_RELEASE: the note-off a '1' in the note column writes (event.c). */
const KLYS_NOTE_RELEASE = 0xFE;

const ctrlOf = (e: KeyboardEvent) => e.ctrlKey || e.metaKey;

/** Space in klystrack and HivelyTracker: stop when playing, otherwise toggle edit mode. */
function spaceStopOrEdit(): void {
  if (useTransportStore.getState().isPlaying) stopPlayback();
  else useEditorStore.getState().toggleRecordMode();
}

function stepOctave(delta: number): void {
  const ed = useEditorStore.getState();
  ed.setCurrentOctave(ed.currentOctave + delta);
}

/** The klystrack pattern step under the cursor: channel trackIndex is the pattern, trackRowOffset its first step. */
function klysStepAtCursor(host: FormatKeyHost): { patternIdx: number; stepIdx: number } | null {
  const pos = host.getCursor();
  const ch = host.channels[pos.channelIndex];
  if (ch?.trackIndex == null) return null;
  return { patternIdx: ch.trackIndex, stepIdx: (ch.trackRowOffset ?? 0) + pos.rowIndex };
}

/**
 * Klystrack play (action.c play(from_cursor)): mus_set_song at song row 0 (F5) or at the cursor's song row (F6).
 * The song row becomes the tracker position, which the engine start seeks to (KlysEngine.seekToRow).
 */
function klysPlayFrom(songRow: number, start: () => boolean): void {
  const transport = useTransportStore.getState();
  if (transport.isPlaying) transport.stop();
  useTrackerStore.getState().setCurrentPosition(songRow);
  start();
}

/** The song row under the cursor: row r of the klystrack view is song row firstRowNumber + r (klysToFormatChannels). */
function klysSongRowAtCursor(host: FormatKeyHost): number {
  const pos = host.getCursor();
  return (host.channels[pos.channelIndex]?.firstRowNumber ?? 0) + pos.rowIndex;
}

/**
 * The klystrack keys. Returns true when the key is klystrack's; `dryRun` answers without acting (the claim check),
 * and then `host` may be null.
 */
function klystrackKey(e: KeyboardEvent, host: FormatKeyHost | null, dryRun: boolean): boolean {
  const ctrl = ctrlOf(e);
  const act = (fn: () => void): true => {
    if (!dryRun) { e.preventDefault(); fn(); }
    return true;
  };
  const keypadPlus = e.code === 'NumpadAdd';
  const keypadMinus = e.code === 'NumpadSubtract';

  if (!e.altKey) {
    switch (e.key) {
      case 'F5': if (!ctrl && !e.shiftKey) return act(() => klysPlayFrom(0, playSong)); break;
      case 'F6':
        if (ctrl) break;
        if (e.shiftKey) return act(() => playPattern());
        return act(() => { if (host) klysPlayFrom(klysSongRowAtCursor(host), playFromCursor); });
      case 'F8': if (!ctrl && !e.shiftKey) return act(() => stopPlayback()); break;
      case 'F9': if (!ctrl && !e.shiftKey) return act(() => stepOctave(-1)); break;
      case 'F10': if (!ctrl && !e.shiftKey) return act(() => stepOctave(+1)); break;
      case ' ': if (!ctrl && !e.shiftKey) return act(spaceStopOrEdit); break;
    }
    if (ctrl) {
      const k = e.key.toLowerCase();
      if (k === 's' && !e.shiftKey) return act(() => saveSong());
      if (k === 'y' && !e.shiftKey) return act(() => redoHively());
      if (k === 'm') return act(() => (e.shiftKey ? soloChannel() : unmuteAll()));
      if (k === 'd' && !e.shiftKey) return act(() => host?.setSelection(null));
      if (e.key === 'Insert' && !e.shiftKey) return act(() => host?.copy());
      if (e.key === 'Delete' && !e.shiftKey) return act(() => { host?.clearSelection(); host?.setSelection(null); });
    }
    if (e.shiftKey && !ctrl && e.key === 'Insert') return act(() => host?.paste());
    // Shift+keypad +/- transpose the selection a semitone; Ctrl+Shift an octave.
    if (e.shiftKey && (keypadPlus || keypadMinus)) {
      const semis = (keypadPlus ? 1 : -1) * (ctrl ? 12 : 1);
      return act(() => host?.transpose(semis));
    }
  }

  // Pattern editing below works in edit mode only, like event.c.
  if (ctrl || e.altKey || e.shiftKey) return false;
  const editing = useEditorStore.getState().recordMode;
  if (e.key === 'Insert') {
    return act(() => {
      if (!editing || !host) return;
      const at = klysStepAtCursor(host);
      if (at) insertKlysStep(at.patternIdx, at.stepIdx);
    });
  }
  if ((e.key === 'Backspace' || e.key === 'Delete') && (!dryRun ? !host?.getSelection() : true)) {
    // Backspace moves up first and deletes that step (nothing at row 0); Delete removes the step at the cursor.
    // Both shift the rest of the pattern up. A selection keeps the shared handler's clear.
    if (dryRun) return editing;
    if (!editing || !host) return false;
    return act(() => {
      const back = e.key === 'Backspace';
      if (back && host.getCursor().rowIndex === 0) return;
      const at = klysStepAtCursor(host);
      if (!at) return;
      deleteKlysStep(at.patternIdx, back ? at.stepIdx - 1 : at.stepIdx);
      if (back) host.setCursor((p) => ({ ...p, rowIndex: p.rowIndex - 1 }));
    });
  }
  if (e.key === '1' && host && editing) {
    const pos = host.getCursor();
    const cols = host.channels[pos.channelIndex]?.columns ?? host.columns;
    if (cols[pos.columnIndex]?.type !== 'note' || !host.onCellChange) return false;
    return act(() => {
      host.onCellChange?.(pos.channelIndex, pos.rowIndex, cols[pos.columnIndex].key, KLYS_NOTE_RELEASE);
      host.setCursor((p) => ({ ...p, rowIndex: Math.min(p.rowIndex + 1, (host.channels[p.channelIndex]?.patternLength ?? 1) - 1) }));
    });
  }
  return false;
}

/**
 * Space in HivelyTracker (gui.c code 64): always stops; playing goes to edit mode, otherwise edit mode toggles
 * (at_doing D_PLAYING -> D_EDITING, D_EDITING <-> D_IDLE).
 */
function hivelySpace(): void {
  const ed = useEditorStore.getState();
  if (useTransportStore.getState().isPlaying) {
    stopPlayback();
    if (!ed.recordMode) ed.toggleRecordMode();
  } else ed.toggleRecordMode();
}

/** The HivelyTracker keys (gui.c). Same contract as klystrackKey. */
function hivelyKey(e: KeyboardEvent, host: FormatKeyHost | null, dryRun: boolean): boolean {
  const act = (fn: () => void): true => {
    if (!dryRun) { e.preventDefault(); fn(); }
    return true;
  };
  const trackAtCursor = () => (host ? host.channels[host.getCursor().channelIndex]?.trackIndex : undefined);

  // Right Alt plays the song, Right Amiga plays the current position (codes 101 / 103).
  if (e.code === 'AltRight') return act(() => playSong());
  if (e.code === 'MetaRight' || e.code === 'ContextMenu') return act(() => playPattern());
  if (e.altKey) return false;
  if (ctrlOf(e)) return e.key.toLowerCase() === 's' && !e.shiftKey ? act(() => saveSong()) : false;

  const fkey = /^F([1-5])$/.exec(e.key);
  if (fkey) {
    const n = Number(fkey[1]);
    // F1-F5 set basekey = (F-1) * 12 (gui.c:6842): typing octave F-1, Z = note (F-1)*12 + 1. Never cut/copy/paste here.
    if (!e.shiftKey) return act(() => useEditorStore.getState().setCurrentOctave(n - 1));
    // Shift+F3 cut, Shift+F4 copy, Shift+F5 paste the whole track under the cursor (the track buffer).
    if (n < 3) return false;
    return act(() => {
      const t = trackAtCursor();
      if (t == null) return;
      if (n === 5) pasteHivelyTrack(t);
      else copyHivelyTrack(t, n === 3);
    });
  }
  if (e.shiftKey) {
    // Shift+Enter inserts a row at the cursor; Shift+Backspace deletes the row above and moves up. Edit mode only.
    if (e.key !== 'Enter' && e.key !== 'Backspace') return false;
    return act(() => {
      const t = trackAtCursor();
      if (t == null || !host || !useEditorStore.getState().recordMode) return;
      const row = host.getCursor().rowIndex;
      if (e.key === 'Enter') { insertHivelyRow(t, row); return; }
      if (row === 0) return;
      deleteHivelyRow(t, row - 1);
      host.setCursor((p) => ({ ...p, rowIndex: p.rowIndex - 1 }));
    });
  }
  if (e.key === ' ') return act(hivelySpace);
  return false;
}

/** GoatTracker F1/F2 (gfkeys.c): play from song start or pattern start; Shift/Ctrl turns follow on. */
function gtPlay(fromPos: number, follow: boolean): void {
  const gt = useGTUltraStore.getState();
  if (!gt.engine) return;
  gt.setFollowPlay(follow);
  gt.engine.play(gt.currentSong, fromPos, 0);
  gt.setPlaying(true);
}

/** The GoatTracker 2 keys (gfkeys.c, gpattern.c). Same contract as klystrackKey; acts on the GT store. */
function goattrackerKey(e: KeyboardEvent, _host: FormatKeyHost | null, dryRun: boolean): boolean {
  const act = (fn: () => void): true => {
    if (!dryRun) { e.preventDefault(); fn(); }
    return true;
  };
  if (e.altKey) return false;
  const ctrl = ctrlOf(e);
  const shiftOrCtrl = e.shiftKey || ctrl;
  const gt = () => useGTUltraStore.getState();

  switch (e.key) {
    case 'F1': return act(() => gtPlay(0, shiftOrCtrl));
    case 'F2': return act(() => gtPlay(gt().playbackPos.position, shiftOrCtrl));
    case 'F4': return act(() => {
      const s = gt();
      if (shiftOrCtrl) { s.toggleChannelMute(s.cursor.channel); return; }
      s.engine?.stop();
      s.setPlaying(false);
    });
    case ' ':
      // Plain Space toggles record mode (gpattern.c); Shift/Ctrl+Space (play from position) is not mapped.
      return shiftOrCtrl ? false : act(() => gt().setRecordMode(!gt().recordMode));
    case 'Insert': return shiftOrCtrl ? false : act(() => gtInsertRow());
    case 'Delete': return shiftOrCtrl ? false : act(() => gtDeleteRow());
  }
  if (!shiftOrCtrl) return false;
  // Letter commands by physical key: Shift or Ctrl unless noted (Ctrl+A select all, Ctrl+S save stay app keys).
  switch (e.code) {
    case 'KeyQ': return act(() => gtTranspose(1));
    case 'KeyW': return act(() => gtTranspose(12));
    case 'KeyA': return e.shiftKey && !ctrl ? act(() => gtTranspose(-1)) : false;
    case 'KeyS': return e.shiftKey && !ctrl ? act(() => gtTranspose(-12)) : false;
    case 'KeyX': return act(() => { gtCopy(); gtDelete(); });
    case 'KeyC': return act(() => gtCopy());
    case 'KeyV': return act(() => gtPaste());
    default: return false;
  }
}

/**
 * Act on `e` with the original tracker's keys when the active editor uses them. Returns true when the key
 * belongs to the original scheme (and, unless `dryRun`, was handled).
 */
export function handleOriginalFormatKey(e: KeyboardEvent, host: FormatKeyHost | null, dryRun = false): boolean {
  switch (getEffectiveKeyScheme()) {
    case 'klystrack': return klystrackKey(e, host, dryRun);
    case 'hively': return hivelyKey(e, host, dryRun);
    case 'goattracker': return goattrackerKey(e, host, dryRun);
    default: return false;
  }
}
