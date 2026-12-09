import { describe, it, expect } from 'vitest';
import { tfmxPatternPool, tfmxPatternCommandText } from '../tfmxAdapter';
import type { TFMXNativeData, TFMXPatternCommand, TFMXVoiceAssignment } from '@/types/tfmxNative';

const cmd = (b0: number, b1: number, b2: number, b3: number, extra: Partial<TFMXPatternCommand>): TFMXPatternCommand => ({
  raw: ((b0 << 24) | (b1 << 16) | (b2 << 8) | b3) >>> 0, fileOffset: 0, byte0: b0, byte1: b1, byte2: b2, byte3: b3, type: 'command', ...extra,
});
const voice = (patternNum: number, patternByte = patternNum): TFMXVoiceAssignment => ({
  patternNum, transpose: 0, isHold: patternByte === 0x80, isStop: patternByte >= 0xFE, patternByte,
});

describe('tfmxPatternPool', () => {
  const native = {
    patterns: [
      [cmd(0x9E, 0x03, 0x00, 0x05, { type: 'noteWait', note: 30, macro: 3, wait: 6 }), cmd(0xF3, 0x0B, 0, 0, { type: 'wait', wait: 12 }), cmd(0xF0, 0, 0, 0, { type: 'end' })],
      [cmd(0xF0, 0, 0, 0, { type: 'end' })],
      [],
    ],
    tracksteps: [
      { stepIndex: 0, isEFFE: false, voices: [voice(0), voice(1), voice(-1, 0xFF), voice(-1, 0x80)] },
      { stepIndex: 1, isEFFE: true, voices: [voice(0), voice(0), voice(0), voice(0)] },
      { stepIndex: 2, isEFFE: false, voices: [voice(0), voice(0), voice(-1, 0xFE), voice(-1, 0x80)] },
    ],
  } as unknown as TFMXNativeData;

  it('counts commands, one-pass ticks, uses and first step; EFFE, hold and stop voices count no use', () => {
    expect(tfmxPatternPool(native)).toEqual([
      { index: 0, commands: 3, ticks: 18, uses: 3, firstStep: 0 },
      { index: 1, commands: 1, ticks: 0, uses: 1, firstStep: 0 },
      { index: 2, commands: 0, ticks: 0, uses: 0, firstStep: -1 },
    ]);
  });

  it('writes notes with macro and wait, F-commands by TFMX editor name', () => {
    const [noteWait, wait, end] = native.patterns[0];
    expect(tfmxPatternCommandText(noteWait)).toBe('F#2 03 Wait 6');
    expect(tfmxPatternCommandText(wait)).toBe('WAIT 11');
    expect(tfmxPatternCommandText(end)).toBe('END');
  });
});
