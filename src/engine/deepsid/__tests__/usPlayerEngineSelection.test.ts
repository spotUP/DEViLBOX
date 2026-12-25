import { describe, it, expect, vi } from 'vitest';

const selectedPort = vi.hoisted(() => ({ name: 'My ASID Out' as string | undefined }));
vi.mock('@lib/sid/ASIDDeviceManager', () => ({
  getASIDDeviceManager: () => ({
    init: async () => true,
    getSelectedPort: () => (selectedPort.name ? { name: selectedPort.name } : null),
  }),
}));
vi.mock('@/lib/sid/SIDHardwareManager', () => ({ getSIDHardwareManager: () => ({ deactivate: async () => {} }) }));

import { DEFAULT_ENGINE, SID_ENGINES, playbackSidEngine } from '../DeepSIDEngineManager';
import { useSettingsStore } from '@stores/useSettingsStore';
import { JSSIDEngine } from '../engines/JSSIDEngine';
import { usPlayerEmulatorFor, selectAsidOutput } from '../engines/USPlayerEngine';

describe('USBSID-Player engine', () => {
  it('is listed as a selectable SID player engine', () => {
    expect(SID_ENGINES.usplayer.id).toBe('usplayer');
    expect(SID_ENGINES.usplayer.name).toBe('USBSID-Player (usPlayer)');
  });

  it('is the engine of a new installation', () => {
    expect(DEFAULT_ENGINE).toBe('usplayer');
    expect(useSettingsStore.getInitialState().sidEngine).toBe(DEFAULT_ENGINE);
  });

  it('leaves a tune that is edited in memory to WebSID', () => {
    for (const mode of ['off', 'webusb', 'asid'] as const) expect(playbackSidEngine('usplayer', mode, true)).toBe('websid');
  });

  it('follows the SID Hardware Output transport', () => {
    expect(usPlayerEmulatorFor('webusb')).toBe('usplayer');
    expect(usPlayerEmulatorFor('webusb', 'webserial')).toBe('usplayer-serial');
    expect(usPlayerEmulatorFor('asid')).toBe('usplayer-asid');
    expect(usPlayerEmulatorFor('off')).toBe('usplayer-audio');
  });

  it('plays .sid on USBSID-Player, not jsSID, when hardware output is on', () => {
    for (const engine of ['jssid', 'websid', 'jsidplay2'] as const) {
      expect(playbackSidEngine(engine, 'webusb')).toBe('usplayer');
      expect(playbackSidEngine(engine, 'asid')).toBe('usplayer');
    }
    expect(SID_ENGINES.jssid.features.asidHardware).toBe(false);
  });

  it('keeps the chosen software engine with hardware off, and an editor host keeps its engine', () => {
    expect(playbackSidEngine('jssid', 'off')).toBe('jssid');
    expect(playbackSidEngine('websid', 'off')).toBe('websid');
    expect(playbackSidEngine('websid', 'webusb', true)).toBe('websid');
    // jsSID has no board output: an editor host that would run it plays the board through WebSID.
    expect(playbackSidEngine('jssid', 'webusb', true)).toBe('websid');
    // Nor ASID: the register bridge that sends it reads WebSID.
    expect(playbackSidEngine('jssid', 'asid', true)).toBe('websid');
  });

  it('jsSID never opens its own ASID output', async () => {
    const before = useSettingsStore.getState().sidHardwareMode;
    useSettingsStore.setState({ sidHardwareMode: 'asid' });
    const built: unknown[][] = [];
    class FakeJsSID {
      constructor(...args: unknown[]) {
        built.push(args);
        return new Proxy(this, { get: (_t, key) => (key === 'then' ? undefined : () => 0) });
      }
    }
    try {
      await new JSSIDEngine(new Uint8Array(0x100)).init({ jsSID: FakeJsSID }).catch(() => {});
    } finally {
      useSettingsStore.setState({ sidHardwareMode: before });
    }
    expect(built).toHaveLength(1);
    expect(built[0].slice(2, 4)).toEqual([false, false]);
  });

  it('sends ASID to the MIDI output chosen in Settings', async () => {
    const adapter = { connect: vi.fn(async () => true), selectMidiOutput: vi.fn(() => true) };
    expect(await selectAsidOutput(adapter)).toBe(true);
    expect(adapter.selectMidiOutput).toHaveBeenCalledWith('My ASID Out');
    selectedPort.name = undefined;
    adapter.selectMidiOutput.mockClear();
    expect(await selectAsidOutput(adapter)).toBe(false);
    expect(adapter.selectMidiOutput).not.toHaveBeenCalled();
  });
});
