import { describe, it, expect } from 'vitest';
import { TFMX_PATTERN_COMMAND_NAMES, tfmxTrackstepCommandName, effeCommandToString } from '../tfmxAdapter';

describe('TFMX source command names', () => {
  it('names pattern commands $F0-$FF as the TFMX editor does (F2 is CONT)', () => {
    expect(TFMX_PATTERN_COMMAND_NAMES).toEqual([
      'END', 'LOOP', 'CONT', 'WAIT', 'STOP', 'KUP^', 'VIBR', 'ENVE',
      'GSPT', 'ROPT', 'FADE', 'PPAT', 'FXPR', 'FLAG', 'STOP', 'NOP!',
    ]);
  });

  it('names trackstep commands; 3 depends on the player, above 4 plays as STOP', () => {
    expect([0, 1, 2, 4].map((c) => tfmxTrackstepCommandName(c, false))).toEqual(['STOP', 'LOOP', 'SPEED', 'FADE']);
    expect(tfmxTrackstepCommandName(3, false)).toBe('TIMESHARE');
    expect(tfmxTrackstepCommandName(3, true)).toBe('7-VOICE');
    expect(tfmxTrackstepCommandName(9, true)).toBe('STOP');
  });

  it('shows trackstep parameters in words', () => {
    expect(effeCommandToString(1, 4, 0)).toBe('LOOP to step 4 forever');
    expect(effeCommandToString(1, 4, 3)).toBe('LOOP to step 4 3 times');
    expect(effeCommandToString(2, 6, 0)).toBe('SPEED 6 rate 0');
    expect(effeCommandToString(4, 0x0005, 0x0040)).toBe('FADE to 64 speed 5');
    expect(effeCommandToString(3, 0, 0x00F6, true)).toBe('7-VOICE fine -10');
  });
});
