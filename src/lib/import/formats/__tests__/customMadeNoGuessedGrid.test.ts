/**
 * A CustomMade module whose replayer tables are not found has no decoded grid. It must open in the scope view
 * (gridUnmatchedReason) over an empty pattern, never fall through to the UADE Paula-scan grid (guessed cells).
 */
import { describe, it, expect } from 'vitest';
import { parseCustomMadeFile } from '../CustomMadeParser';
import { countNotes, isStubGrid } from '@lib/import/parsers/withFallback';

/** A cm. file that passes detection (JMP, JMP, voice-clear signature) and holds no player tables. */
function tablelessModule(): ArrayBuffer {
  const b = new Uint8Array(4096);
  const dv = new DataView(b.buffer);
  dv.setUint16(0, 0x4ef9);
  dv.setUint16(6, 0x4ef9);
  dv.setUint32(16, 0x42280030);
  dv.setUint32(20, 0x42280031);
  dv.setUint32(24, 0x42280032);
  return b.buffer;
}

/** A Delitracker Custom file (hunk magic), whose pattern data is not decoded. */
function delitrackerModule(): ArrayBuffer {
  const b = new Uint8Array(4096);
  new DataView(b.buffer).setUint32(0, 0x000003f3);
  return b.buffer;
}

describe('CustomMade: no decoded grid -> scope view, never a heuristic grid', () => {
  for (const [label, name, buf] of [
    ['tables not found', 'cm.tableless', tablelessModule()],
    ['Delitracker Custom', 'cus.delitracker', delitrackerModule()],
  ] as const) {
    it(label, async () => {
      const song = await parseCustomMadeFile(buf, name);
      expect(countNotes(song)).toBe(0);
      expect(song.gridUnmatchedReason).toBeTruthy();
      expect(song.gridEstimated).toBeFalsy();
      // withNativeThenUADE only hands a stub grid to the UADE scan; this one is kept.
      expect(isStubGrid(song)).toBe(false);
      expect(song.uadeEditableFileData?.byteLength).toBe(buf.byteLength);
    });
  }
});
