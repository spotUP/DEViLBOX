/**
 * editorModeOfSong — which editor a song opens in. Pure; the one mapping
 * useFormatStore.applyEditorMode (state writes) and songCapabilitiesOf
 * (a song that is not the loaded one) both read.
 */
import type { EditorMode } from '@/types/tracker';
import { gridOpensInScopeView, type GridMatchFields } from '@/lib/tracker/gridOpensInScopeView';
import { storedChipGrid } from '@/lib/tracker/storedChipGrid';

/** Song fields that decide the editor mode (presence only). */
export interface EditorModeSongFields extends GridMatchFields {
  furnaceNative?: unknown; hivelyNative?: unknown; sunTronicNative?: unknown; klysNative?: unknown; tfmxNative?: unknown;
  channelTrackTables?: unknown; jamCrackerFileData?: unknown; sf2StoreData?: unknown; goatTrackerData?: unknown;
  cheeseCutterStoreData?: unknown; sc68FileData?: unknown; sndhFileData?: unknown; gmeFileData?: unknown;
  s98FileData?: unknown; asapFileData?: unknown; ayFileData?: unknown; qsfFileData?: unknown; gsfFileData?: unknown; zxtuneFileData?: unknown;
  pt3NoteOffsets?: unknown;
  maxTraxData?: unknown;
}

export function editorModeOfSong(song: EditorModeSongFields): EditorMode {
  if (song.furnaceNative) return 'furnace';
  if (song.hivelyNative) return 'hively';
  // sunTronicNative is built only by parseSunTronicV13File, so a raw rip opens in the tracker grid.
  if (song.sunTronicNative) return 'suntronic';
  if (song.klysNative) return 'klystrack';
  if (song.tfmxNative) return 'tfmx';
  if (song.channelTrackTables) return 'musicline';
  if (song.jamCrackerFileData) return 'jamcracker';
  if (song.sf2StoreData) return 'sidfactory2';
  if (song.goatTrackerData) return 'goattracker';
  if (song.cheeseCutterStoreData) return 'cheesecutter';
  // PT3 and STRC: the grid is the song's stored patterns, proven against the replayer.
  if (storedChipGrid(song) && !gridOpensInScopeView(song)) return 'classic';
  // The engine runs the tune's own player program (SC68, SNDH, game music, S98, ASAP, AY, QSF, GSF,
  // ZXTune) or the grid is not the replayer's own: nothing to edit, so the scope view (owner, 2026-10-05).
  if (song.sc68FileData || song.sndhFileData || song.gmeFileData || song.s98FileData || song.asapFileData
    || song.ayFileData || song.qsfFileData || song.gsfFileData || song.zxtuneFileData || gridOpensInScopeView(song)) return 'sc68';
  if (song.maxTraxData) return 'maxtrax';
  return 'classic';
}
