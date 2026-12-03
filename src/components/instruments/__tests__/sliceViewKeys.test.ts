import { describe, it, expect } from 'vitest';
import { deleteKeyAction, sliceKeyIndex, sliceKeyLabel } from '../sliceViewKeys';

describe('deleteKeyAction: Delete / Backspace never deletes audio in the slice view', () => {
  it('slice view open, slice selected: removes the slice, even with a whole-sample selection', () => {
    expect(deleteKeyAction({ sliceViewOpen: true, selectedSliceExists: true, hasAudioSelection: true })).toBe('removeSlice');
  });
  it('slice view open, no slice selected, audio selected (double-click select-all): does nothing', () => {
    expect(deleteKeyAction({ sliceViewOpen: true, selectedSliceExists: false, hasAudioSelection: true })).toBe('none');
    expect(deleteKeyAction({ sliceViewOpen: true, selectedSliceExists: false, hasAudioSelection: false })).toBe('none');
  });
  it('slice view closed: deletes the audio selection only when there is one', () => {
    expect(deleteKeyAction({ sliceViewOpen: false, selectedSliceExists: false, hasAudioSelection: true })).toBe('deleteAudio');
    expect(deleteKeyAction({ sliceViewOpen: false, selectedSliceExists: true, hasAudioSelection: false })).toBe('none');
  });
});

describe('sliceKeyIndex / sliceKeyLabel: audition keys for 58 slices', () => {
  const key = (k: string, code: string, shiftKey = false) => sliceKeyIndex({ key: k, code, shiftKey });

  it('plain keys play slices 1-29 by character', () => {
    expect(key('1', 'Digit1')).toBe(0);
    expect(key('0', 'Digit0')).toBe(9);
    expect(key('q', 'KeyQ')).toBe(10);
    expect(key('L', 'KeyL')).toBe(28);
  });
  it('Shift + the same keys play slices 30-58 by position, whatever character Shift types', () => {
    expect(key('!', 'Digit1', true)).toBe(29);
    expect(key('=', 'Digit0', true)).toBe(38); // Shift+0 on a Swedish layout
    expect(key('Q', 'KeyQ', true)).toBe(39);
    expect(key('L', 'KeyL', true)).toBe(57);
  });
  it('other keys are not audition keys and fall through', () => {
    expect(key('b', 'KeyB')).toBe(-1);
    expect(key('Z', 'KeyZ', true)).toBe(-1);
    expect(key('<', 'Comma', true)).toBe(-1); // Shift+Comma stays the 1-sample nudge
    expect(key('Tab', 'Tab')).toBe(-1);
    expect(key('Backspace', 'Backspace')).toBe(-1);
  });
  it('labels show the key, Shift for the second bank, nothing past the last', () => {
    expect(sliceKeyLabel(0)).toBe('1');
    expect(sliceKeyLabel(28)).toBe('L');
    expect(sliceKeyLabel(29)).toBe('Shift+1');
    expect(sliceKeyLabel(57)).toBe('Shift+L');
    expect(sliceKeyLabel(58)).toBeUndefined();
    expect(sliceKeyLabel(-1)).toBeUndefined();
  });
});
