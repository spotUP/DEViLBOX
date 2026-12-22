/** The SID 303 preset menu listed DB303 presets, which a SID 303 cannot play: choosing one changed little or nothing. */
import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('@engine/ToneEngine', () => import('@/test/mocks/silentToneEngine'));
vi.mock('@stores/useNotificationStore', () => ({ notify: { warning: vi.fn(), error: vi.fn(), success: vi.fn(), info: vi.fn() } }));
import { notify } from '@stores/useNotificationStore';
import { useGTUltraStore, type GTInstrumentView } from '@/stores/useGTUltraStore';
import { createSid303, getSid303, DEFAULT_SID303 } from '../sid303';
import { applySid303VoicePanelChange, getSid303VoiceKnobs, sid303VoicePanelConfig, sid303ChipSet } from '../sid303KnobAdapter';
import { SID303_PRESETS, SID303_PRESET_OPTIONS, loadSid303Preset, matchSid303Preset, shownSid303Preset } from '../sid303Presets';

const empty = (): GTInstrumentView => ({ ad: 0, sr: 0, vibdelay: 0, gatetimer: 0, firstwave: 0, name: '', wavePtr: 0, pulsePtr: 0, filterPtr: 0, speedPtr: 0 });
const table = () => ({ left: new Uint8Array(255), right: new Uint8Array(255) });
const acid = SID303_PRESETS.find((p) => p.cfg.acid)!;
const fish = SID303_PRESETS.find((p) => p.cfg.devilFish)!;

describe('SID 303 presets', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useGTUltraStore.setState({
      engine: null, chipEngine: 'sid', sidModel: 1, sidCount: 1, currentInstrument: 1, instrumentData: Array.from({ length: 64 }, empty),
      tableData: { wave: table(), pulse: table(), filter: table(), speed: table() }, patternData: new Map(),
    });
  });

  it('gives every preset its own menu value', () => {
    const values = SID303_PRESET_OPTIONS.flatMap((g) => g.options.map((o) => o.value));
    expect(values).toHaveLength(SID303_PRESETS.length);
    expect(new Set(values).size).toBe(values.length);
  });

  it('every preset changes the set, reads back as itself, and leaves nothing of the preset before it', () => {
    createSid303(DEFAULT_SID303, 0);
    for (const p of [...SID303_PRESETS, SID303_PRESETS[0]]) {
      expect(loadSid303Preset(p.name, 0, 0), p.name).toBe(true);
      const cfg = getSid303(1)!.cfg;
      expect(matchSid303Preset(cfg), p.name).toBe(p.name);
      expect(shownSid303Preset(0, 0)).toBe(p.name);
      expect(!!cfg.acid, p.name).toBe(!!p.cfg.acid);
      expect(!!cfg.devilFish, p.name).toBe(!!p.cfg.devilFish);
    }
  });

  it('writes the set of the current instrument, on its own voice, and no other set', () => {
    createSid303(DEFAULT_SID303, 0);
    const second = createSid303(DEFAULT_SID303, 2)!;
    const before = JSON.stringify(getSid303(1));
    useGTUltraStore.getState().setCurrentInstrument(second.slot + 1);
    loadSid303Preset(fish.name, 0, 0);
    expect(getSid303(second.slot)!.voice).toBe(2);
    expect(matchSid303Preset(getSid303(second.slot)!.cfg)).toBe(fish.name);
    expect(JSON.stringify(getSid303(1))).toBe(before);
  });

  it('centres a moved Cutoff knob, so the preset sounds as made', () => {
    createSid303(DEFAULT_SID303, 0);
    const centre = JSON.stringify(getSid303VoiceKnobs(0));
    const cur = sid303VoicePanelConfig(getSid303VoiceKnobs(0), sid303ChipSet(0));
    applySid303VoicePanelChange(0, { filter: { ...cur.filter, cutoff: 0.9 } });
    expect(JSON.stringify(getSid303VoiceKnobs(0))).not.toBe(centre);
    loadSid303Preset(acid.name, 0, 0);
    expect(JSON.stringify(getSid303VoiceKnobs(0))).toBe(centre);
  });

  it('makes a SID 303 when the song has none, and says so when there is no room', () => {
    expect(loadSid303Preset(acid.name, 0, 0)).toBe(true);
    expect(matchSid303Preset(getSid303(useGTUltraStore.getState().currentInstrument)!.cfg)).toBe(acid.name);

    useGTUltraStore.setState({ instrumentData: Array.from({ length: 64 }, () => ({ ...empty(), ad: 9, name: 'Used' })) });
    expect(loadSid303Preset(acid.name, 0, 0)).toBe(false);
    expect(notify.warning).toHaveBeenCalledTimes(1);
  });
});
