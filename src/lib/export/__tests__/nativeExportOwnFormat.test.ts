/**
 * GoatTracker Ultra and V2M songs resolve to format 'XM' (no pattern sourceFormat tag),
 * so they fell through to the OpenMPT route and exported as .xm. Their own source-byte
 * fields must pick their own route first.
 */
import { describe, it, expect } from 'vitest';
import { selectNativeExporter } from '../nativeExportRouter';
import type { TrackerSong } from '@engine/TrackerReplayer';

const base = { format: 'XM', patterns: [], songPositions: [0], instruments: [], initialBPM: 125, initialSpeed: 6 } as unknown as TrackerSong;

describe('native export picks the song\'s own format', () => {
  it('routes a GoatTracker Ultra song to the .sng writer, not .xm', () => {
    expect(selectNativeExporter({ ...base, goatTrackerData: new Uint8Array([1, 2, 3]) })?.id).toBe('goatTracker');
  });
  it('routes a V2M song to the .v2m writer, not .xm', () => {
    expect(selectNativeExporter({ ...base, v2mFileData: new ArrayBuffer(4) })?.id).toBe('v2m');
  });
  it('still routes a plain XM song to OpenMPT', () => {
    expect(selectNativeExporter(base)?.id).toBe('openMpt');
  });
});
