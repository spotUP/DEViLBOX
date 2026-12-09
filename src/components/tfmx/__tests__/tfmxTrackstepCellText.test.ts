import { describe, it, expect } from 'vitest';
import { tfmxTrackstepCellText } from '../tfmxAdapter';
import type { TFMXTrackstepEntry, TFMXVoiceAssignment } from '@/types/tfmxNative';

const voice = (patternByte: number, transpose = 0): TFMXVoiceAssignment => ({
  patternNum: patternByte === 0x80 || patternByte >= 0xFE ? -1 : patternByte,
  transpose, isHold: patternByte === 0x80, isStop: patternByte >= 0xFE, patternByte,
});
const step = (voices: TFMXVoiceAssignment[]): TFMXTrackstepEntry => ({ stepIndex: 0, voices, isEFFE: false });
const effe = (effeCommand: number, effeParam: number, effeParam2: number, stepIndex = 9): TFMXTrackstepEntry =>
  ({ stepIndex, voices: [], isEFFE: true, effeCommand, effeParam, effeParam2 });

describe('TFMX trackstep matrix cells', () => {
  it('labels $80 continue, $FE clear voice N, $FF empty, and plain pattern + transpose', () => {
    const s = step([voice(0x80), voice(0xFE, 3), voice(0xFF), voice(0x12, -5)]);
    expect([0, 1, 2, 3].map((v) => tfmxTrackstepCellText(s, v))).toEqual([
      { pat: 'CO', trans: '...' }, { pat: 'CL', trans: ' 03' }, { pat: '--', trans: '...' }, { pat: '12', trans: '-05' },
    ]);
  });

  it('shows EFFE parameters inline and marks the LOOP target', () => {
    expect(tfmxTrackstepCellText(effe(1, 4, 2), 0)).toEqual({ pat: 'LP', trans: '>04' });
    expect(tfmxTrackstepCellText(effe(1, 4, 2), 1)).toEqual({ pat: '..', trans: ' 02' });
    expect(tfmxTrackstepCellText(effe(2, 6, 0x7D), 0)).toEqual({ pat: 'SP', trans: ' 06' });
    expect(tfmxTrackstepCellText(effe(4, 0x0005, 0x0040), 0)).toEqual({ pat: 'FD', trans: ' 40' });
    expect(tfmxTrackstepCellText(effe(4, 0x0005, 0x0040), 1)).toEqual({ pat: '..', trans: ' 05' });
    expect(tfmxTrackstepCellText(effe(7, 0, 0), 0)).toEqual({ pat: 'ST', trans: '...' });
  });
});

describe('TFMX trackstep matrix selected-pattern highlight', () => {
  it('marks the cells whose voice starts the selected pattern, and the snapshot carries the mark', async () => {
    const { tfmxPatternHighlightRows } = await import('../tfmxAdapter');
    const { formatChannelsToSnapshot } = await import('@/components/shared/format-editor-types');
    const steps = [step([voice(0x05), voice(0x07)]), effe(1, 0, 0), step([voice(0x80), voice(0x05)]), step([voice(0x05), voice(0xFF)])];
    expect(tfmxPatternHighlightRows(steps, 0, 5)).toEqual([true, false, false, true]);
    expect(tfmxPatternHighlightRows(steps, 1, 5)).toEqual([false, false, true, false]);
    const snap = formatChannelsToSnapshot([{ label: 'T1', patternLength: 4, rows: [{}, {}, {}, {}], highlightRows: tfmxPatternHighlightRows(steps, 0, 5) }], []);
    expect(snap.channels[0].rows.map(r => !!r.highlight)).toEqual([true, false, false, true]);
  });
});
