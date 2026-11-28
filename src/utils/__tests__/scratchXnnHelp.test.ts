/**
 * SCR-TRACKER P11.3: effect X (effTyp 33) help. The cell hover names the scratch slot, and the
 * pc-tracker-composing help table lists every SCRATCH_PATTERNS name at its slot command.
 */
import { describe, it, expect } from 'vitest';
import { describeEffectCell } from '../effectCellDescription';
import { SCRATCH_PATTERNS } from '@/engine/dj/DJScratchEngine';
import { PC_TRACKER_COMPOSING_DOC } from '../../../server/src/ai/pcTrackerComposing';

const slotCommand = (i: number) => `X${(i < 15 ? i + 1 : 0x20 + i - 15).toString(16).toUpperCase().padStart(2, '0')}`;

describe('Xnn scratch command help', () => {
  it('describes X07 as Chirp, X00 as stop, X12 as extra fine portamento', () => {
    expect(describeEffectCell(0x21, 0x07)?.name).toBe('Scratch: Chirp');
    expect(describeEffectCell(0x21, 0x00)?.name).toBe('Scratch: Stop');
    expect(describeEffectCell(0x21, 0x12)?.name).toBe('Extra Fine Portamento');
  });

  it('the help table lists every scratch pattern at its slot command', () => {
    SCRATCH_PATTERNS.forEach((p, i) => {
      expect(PC_TRACKER_COMPOSING_DOC).toMatch(new RegExp(`\\| ${slotCommand(i)} \\| ${p.name.replace(/[-]/g, '\\-')} \\|`));
      expect(describeEffectCell(0x21, parseInt(slotCommand(i).slice(1), 16))?.name).toBe(`Scratch: ${p.name}`);
    });
  });
});
