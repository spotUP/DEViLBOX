/**
 * USBSID-Player only gives out the whole mix and takes no RAM writes. As the default engine it must not
 * cost the user an effect on one voice, the 6581 filter curve or an edit: the tune goes on on WebSID.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const app = vi.hoisted(() => ({ active: null as unknown, isPlaying: true, stop: vi.fn(), play: vi.fn(async () => {}) }));
vi.mock('@stores/useNotificationStore', () => ({ notify: { error: vi.fn(), success: vi.fn(), warning: vi.fn() } }));
vi.mock('@engine/replayer/NativeEngineRouting', () => ({ getActiveC64SidEngine: () => app.active }));
vi.mock('@stores/useTransportStore', () => ({ useTransportStore: { getState: () => app } }));

import { C64SIDEngine } from '../../C64SIDEngine';
import { deepSIDManager } from '../DeepSIDEngineManager';
import { USPlayerEngine } from '../engines/USPlayerEngine';
import { ScriptNodePlayerEngine } from '../engines/ScriptNodePlayerEngine';
import { followVoiceEffects, voiceEffectsWanted } from '../../sidVoiceEffects';
import { resolveChannelIsolation, setPlayingIsolationEngine } from '../../tone/ChannelRoutedEffects';
import { useAudioStore } from '@stores/useAudioStore';
import { useSettingsStore } from '@stores/useSettingsStore';

const tune = () => { const t = new Uint8Array(0x100); t.set([0x50, 0x53, 0x49, 0x44, 0, 2, 0, 0x7c]); return t; };

function playing(data: Uint8Array, mode: 'off' | 'webusb' = 'off'): C64SIDEngine {
  const backend = new USPlayerEngine(data, { mode, chipModel: '6581', clockSpeed: 985248 });
  vi.spyOn(backend, 'getCurrentTime').mockReturnValue(42);
  vi.spyOn(backend, 'getSubsong').mockReturnValue(2);
  const engine = new C64SIDEngine(data);
  Object.assign(engine, { engine: backend, engineType: 'usplayer' });
  app.active = engine;
  return engine;
}

/** The engine the next play of this file loads. */
async function nextEngine(data: Uint8Array): Promise<string> {
  const load = vi.spyOn(deepSIDManager, 'loadEngine').mockRejectedValue(new Error('enough'));
  const node = () => ({ connect() {}, disconnect() {}, gain: { value: 1 }, delayTime: { value: 0 } });
  const context = { state: 'running', sampleRate: 48000, destination: {}, createGain: node, createChannelSplitter: node, createChannelMerger: node, createDelay: node };
  await new C64SIDEngine(data).init(context as unknown as AudioContext).catch(() => undefined);
  return load.mock.calls[0][0];
}

const effects = useAudioStore.getState().masterEffects;
beforeEach(() => { app.play.mockClear(); app.stop.mockClear(); app.isPlaying = true; useSettingsStore.setState({ sidEngine: 'usplayer', sidHardwareMode: 'off' }); });
afterEach(() => { setPlayingIsolationEngine(null); useAudioStore.setState({ masterEffects: effects }); vi.restoreAllMocks(); });

describe('a .sid on USBSID-Player that needs what only WebSID has', () => {
  it.each([
    ['an effect on one voice', (e: C64SIDEngine) => e.switchForIsolation()],
    ['a 6581 filter curve', (e: C64SIDEngine) => e.setFilterConfig6581(1, 2, 3, 4, 5, 6, 7, 8, 9)],
    ['a memory write', (e: C64SIDEngine) => e.writeRAM(0x1000, 1)],
  ])('starts again there once for %s', async (_name, use) => {
    const data = tune();
    expect(await nextEngine(data)).toBe('usplayer');
    vi.restoreAllMocks();
    const engine = playing(data);
    use(engine);
    use(engine);
    await vi.waitFor(() => expect(app.play).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(app.play).toHaveBeenCalledTimes(1);
    expect(app.stop).toHaveBeenCalledTimes(1);
    expect(await nextEngine(data)).toBe('websid');
    vi.restoreAllMocks();
    expect(await nextEngine(tune())).toBe('usplayer'); // another song keeps the chosen engine
  });

  it('goes on at the same subsong with the curve, and leaves the position to the rows', async () => {
    const data = tune();
    playing(data).setFilterConfig6581(1, 2, 3, 4, 5, 6, 7, 8, 9);
    await vi.waitFor(() => expect(app.play).toHaveBeenCalled());
    const calls: unknown[][] = [];
    const webSid = Object.create(ScriptNodePlayerEngine.prototype) as ScriptNodePlayerEngine;
    for (const name of ['setSubsong', 'play', 'seek', 'setFilterConfig6581', 'setSpeed']) {
      Object.assign(webSid, { [name]: (...args: unknown[]) => { calls.push([name, ...(name === 'play' ? [] : args)]); return name === 'seek'; } });
    }
    const next = new C64SIDEngine(data);
    Object.assign(next, { engine: webSid, engineType: 'websid', audioContext: {}, gainNode: {} });
    await next.play();
    expect(calls.filter(([n]) => n !== 'setSpeed')).toEqual([
      ['setSubsong', 2], ['play'], ['setFilterConfig6581', 1, 2, 3, 4, 5, 6, 7, 8, 9],
    ]);
  });

  it('keeps the board: an effect does not take a tune off the hardware', async () => {
    const engine = playing(tune(), 'webusb');
    expect(engine.switchForIsolation()).toBe(false);
    await new Promise((r) => setTimeout(r, 20));
    expect(app.play).not.toHaveBeenCalled();
  });

  it('lets the panel choose voices, and switches when the user has done it', async () => {
    const engine = playing(tune());
    setPlayingIsolationEngine(engine);
    expect(await resolveChannelIsolation()).toMatchObject({ engine: null, reason: null, switches: true });
    const stop = followVoiceEffects();
    const effect = { id: 'x', category: 'tonejs', type: 'Reverb', enabled: true, wet: 50, parameters: {} };
    useAudioStore.setState({ masterEffects: [effect] as typeof effects });
    expect(voiceEffectsWanted()).toBe(false); // on the whole mix
    useAudioStore.setState({ masterEffects: [{ ...effect, selectedChannels: [1] }] as typeof effects });
    expect(voiceEffectsWanted()).toBe(true);
    await vi.waitFor(() => expect(app.play).toHaveBeenCalledTimes(1));
    stop();
  });
});
