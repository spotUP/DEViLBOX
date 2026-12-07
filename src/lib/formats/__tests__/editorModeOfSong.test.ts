import { describe, it, expect } from 'vitest';
import { editorModeOfSong } from '../editorModeOfSong';
import { songCapabilitiesOf } from '@/hooks/useSongCapabilities';

const buf = new ArrayBuffer(4);

describe('editorModeOfSong', () => {
  it('maps a song to the editor its format opens', () => {
    expect(editorModeOfSong({})).toBe('classic'); // MOD / XM / IT
    expect(editorModeOfSong({ furnaceNative: {} })).toBe('furnace');
    expect(editorModeOfSong({ hivelyNative: {} })).toBe('hively');
    expect(editorModeOfSong({ goatTrackerData: new Uint8Array(4) })).toBe('goattracker');
    expect(editorModeOfSong({ jamCrackerFileData: buf })).toBe('jamcracker');
    expect(editorModeOfSong({ channelTrackTables: [[0]] })).toBe('musicline');
  });

  it('opens player-program and unmatched-grid songs in the scope view', () => {
    expect(editorModeOfSong({ sc68FileData: buf })).toBe('sc68');
    expect(editorModeOfSong({ sndhFileData: buf })).toBe('sc68');
    expect(editorModeOfSong({ gridEstimated: true })).toBe('sc68');
    expect(editorModeOfSong({ gridUnmatchedReason: 'walk mismatch' })).toBe('sc68');
  });

  it('follows the applyEditorMode priority (native editor before scope view)', () => {
    expect(editorModeOfSong({ furnaceNative: {}, hivelyNative: {} })).toBe('furnace');
    expect(editorModeOfSong({ hivelyNative: {}, gridEstimated: true })).toBe('hively');
  });
});

describe('songCapabilitiesOf', () => {
  it('reads the song format and its editor mode', () => {
    expect(songCapabilitiesOf({ format: 'MOD' }).formatId).toBe('mod');
    expect(songCapabilitiesOf({ format: 'MOD' }).has('note-off')).toBe(false);
    expect(songCapabilitiesOf({ format: 'XM' }).has('note-off')).toBe(true);
    // A Hively song resolves through its editor mode even with no song format.
    expect(songCapabilitiesOf({ hivelyNative: {} }).formatId).toBe('hively');
  });
});
