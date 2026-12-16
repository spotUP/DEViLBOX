import { describe, it, expect } from 'vitest';
import { td3StepFlags, td3FlagToggle, td3FlagColumnAt, td3FlagBlockWidth } from '../td3Step';

describe('TD-3 four flag columns', () => {
  it('decodes accent, slide, hammer and mute from flag1..flag4 on one row', () => {
    expect(td3StepFlags(1, 2, 4, 3)).toEqual({ accent: true, slide: true, mute: true, hammer: true });
    expect(td3StepFlags(undefined, undefined, undefined, 4)).toEqual({ accent: false, slide: false, mute: false, hammer: true });
  });

  it('toggles a command in its own column and clears it from every column', () => {
    expect(td3FlagToggle({ flag1: 1 }, 3, 'flag3')).toEqual({ flag3: 3 });
    expect(td3FlagToggle({ flag1: 3, flag3: 3 }, 3, 'flag3')).toEqual({ flag1: 0, flag3: 0 });
  });

  it('maps x in the flag block to the four columns', () => {
    const cw = 10;
    expect(td3FlagBlockWidth(cw)).toBe(56);
    expect([0, 14, 28, 42, 55].map((x) => td3FlagColumnAt(x, cw))).toEqual(['flag1', 'flag2', 'flag3', 'flag4', 'flag4']);
  });
});
