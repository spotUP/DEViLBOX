import { describe, it, expect, vi } from 'vitest';
import { applySettingsChange, type LiveApplyDeps, type SeparationTarget } from '../settingsLiveApply';

vi.mock('@engine/TrackerReplayer', () => ({ getTrackerReplayer: vi.fn() }));
vi.mock('@engine/dj/DJEngine', () => ({ getDJEngineIfActive: vi.fn() }));
vi.mock('@engine/replayer/NativeEngineRouting', () => ({ getActiveC64SidEngine: vi.fn() }));
vi.mock('@engine/libopenmpt/LibopenmptEngine', () => ({
  LibopenmptEngine: { hasInstance: () => false },
  interpolationFilterFor: (smooth: boolean) => (smooth ? 0 : 1),
}));

const base = {
  stereoSeparationMode: 'modplug' as const, stereoSeparation: 25, modplugSeparation: 50, headphonesMode: false,
  linearInterpolation: true, sidEngine: 'websid' as const, sidClockSpeed: 'auto' as const, sidBufferSize: 'auto' as const,
  sidHardwareMode: 'off' as const,
};

function makeDeps(sidPlaying = false) {
  const target = (): SeparationTarget => ({ setStereoSeparationMode: vi.fn(), setStereoSeparation: vi.fn(), setModplugSeparation: vi.fn() });
  const replayers = [target(), target()];
  const deps: LiveApplyDeps = {
    replayers: () => replayers,
    sidHeadphones: vi.fn(),
    interpolationFilter: vi.fn(),
    sidHardware: vi.fn(),
    sidPlaying: () => sidPlaying,
    restart: vi.fn(async () => {}),
  };
  return { deps, replayers };
}

describe('applySettingsChange', () => {
  it('pushes the headphones snap (mode + both separations) to every replayer and the SID engine', () => {
    const { deps, replayers } = makeDeps();
    applySettingsChange({ ...base, headphonesMode: true, stereoSeparation: 35, modplugSeparation: 35 }, base, deps);
    for (const r of replayers) {
      expect(r.setStereoSeparation).toHaveBeenCalledWith(35);
      expect(r.setModplugSeparation).toHaveBeenCalledWith(35);
      expect(r.setStereoSeparationMode).not.toHaveBeenCalled();
    }
    expect(deps.sidHeadphones).toHaveBeenCalledWith(true);
  });

  it('sends the interpolation filter: on = libopenmpt default (0), off = none (1)', () => {
    const { deps } = makeDeps();
    applySettingsChange({ ...base, linearInterpolation: false }, base, deps);
    expect(deps.interpolationFilter).toHaveBeenCalledWith(1);
    applySettingsChange(base, { ...base, linearInterpolation: false }, deps);
    expect(deps.interpolationFilter).toHaveBeenLastCalledWith(0);
  });

  it('restarts a playing SID tune when the emulator, clock or buffer changes, and only then', () => {
    const playing = makeDeps(true);
    applySettingsChange({ ...base, sidEngine: 'jssid' }, base, playing.deps);
    applySettingsChange({ ...base, sidClockSpeed: 'PAL' }, base, playing.deps);
    applySettingsChange({ ...base, sidBufferSize: 4096 }, base, playing.deps);
    applySettingsChange({ ...base, stereoSeparation: 10 }, base, playing.deps);
    expect(playing.deps.restart).toHaveBeenCalledTimes(3);

    const idle = makeDeps(false);
    applySettingsChange({ ...base, sidEngine: 'jssid' }, base, idle.deps);
    expect(idle.deps.restart).not.toHaveBeenCalled();
  });

  it('a tune playing on jsSID starts again when ASID is chosen, so USBSID-Player takes it over', () => {
    const { deps } = makeDeps(true);
    applySettingsChange({ ...base, sidEngine: 'jssid', sidHardwareMode: 'asid' }, { ...base, sidEngine: 'jssid' }, deps);
    expect(deps.sidHardware).toHaveBeenCalledWith('asid');
    expect(deps.restart).toHaveBeenCalledTimes(1);
  });

  it('moves a playing SID tune to the board when hardware output is turned on, and back when it is turned off', () => {
    const { deps } = makeDeps(true);
    applySettingsChange({ ...base, sidHardwareMode: 'webusb' }, base, deps);
    expect(deps.sidHardware).toHaveBeenLastCalledWith('webusb');
    expect(deps.restart).toHaveBeenCalledTimes(1);
    applySettingsChange(base, { ...base, sidHardwareMode: 'webusb' }, deps);
    expect(deps.sidHardware).toHaveBeenLastCalledWith('off');
    expect(deps.restart).toHaveBeenCalledTimes(2);
  });
});
