// A SID 303 slide typed in the app is retimed when its pattern echo comes back (receiveGTPatternData), not only on load,
// and re-editing the cell reuses / frees its speed row instead of growing the speed table.
import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('@engine/ToneEngine', () => import('@/test/mocks/silentToneEngine'));
import { useGTUltraStore, type GTInstrumentView } from '@/stores/useGTUltraStore';
import type { GTUltraEngine } from '@/engine/gtultra/GTUltraEngine';
import { createSid303, getSid303, receiveGTPatternData, DEFAULT_SID303 } from '../sid303';
import { sid303SlideFrames, sid303SlideSpeed } from '../sid303Slides';

const empty = (): GTInstrumentView => ({ ad: 0, sr: 0, vibdelay: 0, gatetimer: 0, firstwave: 0, name: '', wavePtr: 0, pulsePtr: 0, filterPtr: 0, speedPtr: 0 });
const table = () => ({ left: new Uint8Array(255), right: new Uint8Array(255) });
const engine = { requestPatternData: () => {}, setPatternCell: () => {}, setTableEntry: () => {} } as unknown as GTUltraEngine;

const speed = (row: number) => { const t = useGTUltraStore.getState().tableData.speed; return (t.left[row - 1] << 8) | t.right[row - 1]; };
const usedSpeedRows = () => { const t = useGTUltraStore.getState().tableData.speed; return t.left.filter((l, i) => l || t.right[i]).length; };
const cellData = (row: number) => useGTUltraStore.getState().patternData.get(0)!.data[row * 4 + 3];

/** Type row 1 of pattern 0 as `note` with a slide (command 3, data 01) after C-2 on the SID 303, then the engine echo. */
function typeSlide(note: number, edited = true): void {
  const data = new Uint8Array(4 * 4);
  data.set([0x60 + 24, 1, 0, 0, 0x60 + note, 0, 3, 1, 0xbd, 0, 0, 0, 0xbd, 0, 0, 0]);
  if (edited) useGTUltraStore.getState().refreshPatternData(0);
  receiveGTPatternData(0, 4, data);
}

describe('SID 303 slides retime on edit', () => {
  beforeEach(() => {
    useGTUltraStore.setState({ engine: null, sidModel: 1, instrumentData: Array.from({ length: 64 }, empty),
      tableData: { wave: table(), pulse: table(), filter: table(), speed: table() }, patternData: new Map(), orderData: [] });
    expect(createSid303(DEFAULT_SID303, 0)?.slot).toBe(1);
    useGTUltraStore.setState({ engine, orderData: [Uint8Array.from([0, 0xff]), Uint8Array.from([0xff]), Uint8Array.from([0xff])] });
  });

  it('a typed slide gets its own retimed speed row; editing it again does not grow the table', () => {
    const frames = sid303SlideFrames(getSid303(1)!.cfg.slideTime, 50);
    const base = usedSpeedRows();
    typeSlide(26);
    expect(cellData(1)).not.toBe(1);
    expect(speed(cellData(1))).toBe(sid303SlideSpeed(24, 26, frames));
    expect(usedSpeedRows()).toBe(base + 1);

    // Retype the slide to a wider interval: the old row is freed, the new interval takes one row.
    typeSlide(36);
    expect(speed(cellData(1))).toBe(sid303SlideSpeed(24, 36, frames));
    expect(usedSpeedRows()).toBe(base + 1);
    typeSlide(36);
    typeSlide(26);
    expect(speed(cellData(1))).toBe(sid303SlideSpeed(24, 26, frames));
    expect(usedSpeedRows()).toBe(base + 1);
  });

  it('a song load echo (no edit) leaves the cell as loaded', () => {
    typeSlide(26, false);
    expect(cellData(1)).toBe(1);
  });
});
