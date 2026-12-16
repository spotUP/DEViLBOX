import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('@engine/ToneEngine', () => import('@/test/mocks/silentToneEngine'));
import { useGTUltraStore, type GTInstrumentView } from '@/stores/useGTUltraStore';
import { TB303_PRESETS } from '@/constants/tb303Presets';
import type { TB303Config } from '@typedefs/instrument';
import { createSid303, getSid303, sid303LiveEnvelope, DEFAULT_SID303 } from '../sid303';
import { applySid303VoicePanelChange, getSid303VoiceKnobs, sid303ChipSet, sid303VoicePanelConfig } from '../sid303KnobAdapter';

const empty = (): GTInstrumentView => ({ ad: 0, sr: 0, vibdelay: 0, gatetimer: 0, firstwave: 0, name: '', wavePtr: 0, pulsePtr: 0, filterPtr: 0, speedPtr: 0 });
const table = () => ({ left: new Uint8Array(255), right: new Uint8Array(255) });
const order = () => { const o = new Uint8Array(256); o[1] = 0xff; return o; };
/** The DB303 panel's decay knob law (JC303StyledKnobPanel formatValue): 200 * 10^v ms. */
const panelMs = (v: number) => 200 * Math.pow(10, v);
const FPS = 50;

/** One flat SID 303 set on chip 0, as the panel creates it. */
function loadSong(): void {
  useGTUltraStore.setState({
    engine: null, sidModel: 1, sidCount: 1, instrumentData: Array.from({ length: 64 }, empty),
    tableData: { wave: table(), pulse: table(), filter: table(), speed: table() }, patternData: new Map(),
  });
  createSid303({ ...DEFAULT_SID303, flat: true }, 0);
  useGTUltraStore.setState({ orderData: [order(), order(), order()], patternData: new Map([[0, { length: 1, data: Uint8Array.from([0x60, 1, 0, 0]) }]]) });
}

const preset = (name: string) => TB303_PRESETS.find((p) => p.name === name)!.tb303 as TB303Config;

describe('DB303 presets on a SID 303 set keep their decay times', () => {
  beforeEach(loadSong);

  for (const name of ['DB303 Default', '303 Classic']) {
    it(`${name}: the filter envelope and accent last as long as the preset says`, () => {
      const p = preset(name);
      expect(sid303VoicePanelConfig(getSid303VoiceKnobs(0), sid303ChipSet(0))).toBeDefined();
      applySid303VoicePanelChange(0, p);
      const cfg = getSid303(1)!.cfg;
      const env = sid303LiveEnvelope(cfg, FPS)!;
      const want = (v: number) => Math.round(panelMs(v) / (1000 / FPS));
      // Before the fix the accent envelope was 1 frame (26 ms) and the normal one a third of its time.
      expect(env.decayFrames).toBeGreaterThanOrEqual(want(p.filterEnvelope.decay) - 1);
      expect(env.decayFrames).toBeLessThanOrEqual(want(p.filterEnvelope.decay) + 1);
      expect(env.accentDecayFrames).toBeGreaterThanOrEqual(want(p.devilFish!.accentDecay) - 1);
      expect(env.accentDecayFrames).toBeLessThanOrEqual(want(p.devilFish!.accentDecay) + 1);
      // The panel shows back what it sent.
      const shown = sid303VoicePanelConfig(getSid303VoiceKnobs(0), cfg);
      expect(shown.filterEnvelope.decay).toBeCloseTo(p.filterEnvelope.decay, 2);
      expect(shown.devilFish!.accentDecay).toBeCloseTo(p.devilFish!.accentDecay, 2);
    });
  }
});
