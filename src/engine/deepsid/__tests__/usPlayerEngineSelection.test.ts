import { describe, it, expect } from 'vitest';
import { SID_ENGINES } from '../DeepSIDEngineManager';
import { usPlayerEmulatorFor } from '../engines/USPlayerEngine';

describe('USBSID-Player engine', () => {
  it('is listed as a selectable SID player engine', () => {
    expect(SID_ENGINES.usplayer.id).toBe('usplayer');
    expect(SID_ENGINES.usplayer.name).toBe('USBSID-Player');
  });

  it('follows the SID Hardware Output transport', () => {
    expect(usPlayerEmulatorFor('webusb')).toBe('usplayer');
    expect(usPlayerEmulatorFor('asid')).toBe('usplayer-asid');
    expect(usPlayerEmulatorFor('off')).toBe('usplayer-audio');
  });
});
