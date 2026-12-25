/**
 * Project Types - Project Metadata & UI State
 */

/** Furnace module settings the song info editor sets and the .fur export writes (absent = Furnace defaults). */
export interface FurnaceSongSettings {
  album?: string;
  systemName?: string;
  /** A-4 tuning in Hz. */
  tuning?: number;
  /** Speed pattern, 1-16 entries; empty = the song's own speed. */
  speedPattern?: number[];
  arpSpeed?: number;
  virtualTempoN?: number;
  virtualTempoD?: number;
  /** Tick rate in Hz. */
  hz?: number;
  /** Groove patterns (up to 16 entries each). */
  grooves?: number[][];
}

/** A cover image stored inside the .dbx (downscaled in the browser before it gets here). */
export interface SongCover {
  /** 'image/jpeg' or 'image/png'. */
  mime: string;
  base64: string;
}

/**
 * Author-supplied song details, all optional. Saved in the .dbx under
 * metadata.info, written to exported audio tags (ID3v2.4, WAV) and shown to
 * the OS media controls. Title and artist stay ProjectMetadata.name / author.
 */
/** A font file the user picked for the cover, whole, so the song still has it on another computer. */
export interface SongCoverFont {
  /** The family name shown in the cover designer. */
  name: string;
  format: 'ttf' | 'otf' | 'woff' | 'woff2';
  base64: string;
}
export interface SongInfo {
  album?: string;
  albumArtist?: string;
  /** Release date, ISO-style: 2026, 2026-12 or 2026-12-09. */
  releaseDate?: string;
  genre?: string;
  tags?: string;
  composer?: string;
  arranger?: string;
  group?: string;
  label?: string;
  copyright?: string;
  license?: string;
  website?: string;
  contact?: string;
  lyrics?: string;
  greetings?: string;
  platform?: string;
  trackNumber?: string;
  bpm?: string;
  /** Play time, m:ss. */
  duration?: string;
  /** The tracker / module format the song was made in, e.g. MOD, XM, SID. */
  sourceFormat?: string;
  musicalKey?: string;
  /** ISO 639-2 code, e.g. 'eng', 'swe'. */
  language?: string;
  cover?: SongCover;
  /** The user's own font of the cover; only while the cover is set in it. */
  coverFont?: SongCoverFont;
}

export interface ProjectMetadata {
  id: string;
  name: string;
  author: string;
  description: string;
  createdAt: string;
  modifiedAt: string;
  version: string;
  furnace?: FurnaceSongSettings;
  /** Author-supplied details and cover; absent in older .dbx files. */
  info?: SongInfo;
}

export interface ProjectState {
  metadata: ProjectMetadata;
  isDirty: boolean; // Unsaved changes
  lastSavedAt: string | null;
}

export type ThemeType = 'ft2-blue' | 'dark' | 'custom';

export type PanelType =
  | 'tracker'
  | 'instrument-editor'
  | 'automation'
  | 'oscilloscope'
  | 'pattern-list'
  | 'sequence'
  | 'help';

export interface UIState {
  theme: ThemeType;
  visiblePanels: PanelType[];
  trackerZoom: number; // 80-200%
  activePanel: PanelType;
  modalOpen: string | null;
  sidebarCollapsed: boolean;
}

export interface KeyboardShortcut {
  key: string;
  ctrl?: boolean;
  alt?: boolean;
  shift?: boolean;
  description: string;
  action: string;
}

export const DEFAULT_PROJECT_METADATA: ProjectMetadata = {
  id: '',
  name: 'Untitled',
  author: 'Unknown',
  description: '',
  createdAt: new Date().toISOString(),
  modifiedAt: new Date().toISOString(),
  version: '1.0.0',
};

export const FT2_KEYBOARD_SHORTCUTS: KeyboardShortcut[] = [
  { key: 'Space', description: 'Play/Stop', action: 'playback.toggle' },
  { key: 'ArrowUp', description: 'Move cursor up', action: 'cursor.up' },
  { key: 'ArrowDown', description: 'Move cursor down', action: 'cursor.down' },
  { key: 'ArrowLeft', description: 'Move cursor left', action: 'cursor.left' },
  { key: 'ArrowRight', description: 'Move cursor right', action: 'cursor.right' },
  { key: 'Tab', description: 'Next channel', action: 'cursor.nextChannel' },
  { key: 'Tab', shift: true, description: 'Previous channel', action: 'cursor.prevChannel' },
  { key: 'Home', description: 'Jump to row 0', action: 'cursor.home' },
  { key: 'End', description: 'Jump to last row', action: 'cursor.end' },
  { key: 'PageUp', description: 'Jump up 16 rows', action: 'cursor.pageUp' },
  { key: 'PageDown', description: 'Jump down 16 rows', action: 'cursor.pageDown' },
  { key: 'Delete', description: 'Clear cell', action: 'cell.clear' },
  { key: 'Backspace', description: 'Clear and move up', action: 'cell.clearMoveUp' },
  { key: 'CapsLock', description: 'Toggle record mode', action: 'mode.toggleRecord' },
  { key: 'b', alt: true, description: 'Mark block start', action: 'block.markStart' },
  { key: 'e', alt: true, description: 'Mark block end', action: 'block.markEnd' },
  { key: 'c', alt: true, description: 'Copy block', action: 'block.copy' },
  { key: 'p', alt: true, description: 'Paste block', action: 'block.paste' },
  { key: 'x', alt: true, description: 'Cut block', action: 'block.cut' },
  { key: 'z', ctrl: true, description: 'Undo', action: 'history.undo' },
  { key: 'y', ctrl: true, description: 'Redo', action: 'history.redo' },
  { key: 's', ctrl: true, description: 'Save project', action: 'project.save' },
  { key: 'o', ctrl: true, description: 'Open project', action: 'project.open' },
  { key: 'F1', description: 'Show help', action: 'ui.showHelp' },
];
