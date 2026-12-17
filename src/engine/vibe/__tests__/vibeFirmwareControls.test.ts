import { describe, it, expect, vi } from 'vitest';

vi.mock('../vibeFirmwareFlags.json', () => ({ default: { small: { buttons: [0, 23], pads: [8] }, keysOnly: { noteInput: 'keys' } } }));

const { vibeButtonShown, vibePadShown } = await import('../vibeFirmwareControls');

describe('vibeFirmwareControls', () => {
  it('shows every control of a firmware with no measurement', () => {
    expect(vibeButtonShown('unknown', 5)).toBe(true);
    expect(vibePadShown('unknown', 3)).toBe(true);
    expect(vibeButtonShown('keysOnly', 5)).toBe(true);
    expect(vibePadShown('keysOnly', 3)).toBe(true);
  });

  it('shows only the measured buttons and pads', () => {
    expect(vibeButtonShown('small', 0)).toBe(true);
    expect(vibeButtonShown('small', 23)).toBe(true);
    expect(vibeButtonShown('small', 1)).toBe(false);
    expect(vibePadShown('small', 8)).toBe(true);
    expect(vibePadShown('small', 0)).toBe(false);
  });

  it('always shows SHIFT, and any key the firmware labels now', () => {
    expect(vibeButtonShown('small', 6)).toBe(true);
    expect(vibeButtonShown('small', 2, 'CUTOFF  ')).toBe(true);
    expect(vibeButtonShown('small', 2, '        ')).toBe(false);
  });
});
