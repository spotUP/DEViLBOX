import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('@engine/ToneEngine', () => import('@/test/mocks/silentToneEngine'));
import { useGTUltraStore, type GTInstrumentView } from '@/stores/useGTUltraStore';
import { createSid303, getSid303, sid303SetsOnChip, DEFAULT_SID303 } from '../sid303';
import { applySid303VoicePanelChange, getSid303VoiceKnobs, sid303ChipSet, sid303VoicePanelConfig } from '../sid303KnobAdapter';

const empty = (): GTInstrumentView => ({ ad: 0, sr: 0, vibdelay: 0, gatetimer: 0, firstwave: 0, name: '', wavePtr: 0, pulsePtr: 0, filterPtr: 0, speedPtr: 0 });
const table = () => ({ left: new Uint8Array(255), right: new Uint8Array(255) });
const order = (...pats: number[]) => { const o = new Uint8Array(256); pats.forEach((p, i) => { o[i] = p; }); o[pats.length] = 0xff; return o; };
const pattern = (inst: number) => ({ length: 1, data: Uint8Array.from([0x60, inst, 0, 0]) });

/** Two SIDs: sets at 1 and 5 play on chip 0 (channels 0, 1), the set at 9 on chip 1 (channel 3). */
function loadSong(): void {
  useGTUltraStore.setState({
    engine: null, sidModel: 1, sidCount: 2, instrumentData: Array.from({ length: 64 }, empty),
    tableData: { wave: table(), pulse: table(), filter: table(), speed: table() }, patternData: new Map(),
  });
  for (let i = 0; i < 3; i++) createSid303(DEFAULT_SID303, 0);
  useGTUltraStore.setState({
    orderData: [order(0), order(1), order(3), order(2), order(3), order(3)],
    patternData: new Map([[0, pattern(1)], [1, pattern(6)], [2, pattern(9)], [3, pattern(0)]]),
  });
}

describe('SID 303 per-set knobs on the voice panel', () => {
  beforeEach(loadSong);

  it('finds the sets each chip plays', () => {
    expect(sid303SetsOnChip(0)).toEqual([1, 5]);
    expect(sid303SetsOnChip(1)).toEqual([9]);
  });

  it('writes a per-set knob to every set on the chip and leaves the other chip alone', () => {
    const cur = sid303VoicePanelConfig(getSid303VoiceKnobs(0), sid303ChipSet(0));
    applySid303VoicePanelChange(0, { filterEnvelope: { ...cur.filterEnvelope, envMod: 0.9 } });
    applySid303VoicePanelChange(0, { devilFish: { ...cur.devilFish!, softAttack: 1 } });
    for (const slot of [1, 5]) {
      expect(getSid303(slot)!.cfg.envMod).toBeCloseTo(0.9, 2);
      expect(getSid303(slot)!.cfg.devilFish?.softAttack).toBeCloseTo(1, 1);
    }
    expect(getSid303(9)!.cfg.envMod).toBeCloseTo(DEFAULT_SID303.envMod, 3);
    expect(getSid303(9)!.cfg.devilFish).toBeUndefined();
    expect(sid303VoicePanelConfig(getSid303VoiceKnobs(0), sid303ChipSet(0)).filterEnvelope.envMod).toBeCloseTo(0.9, 2);
  });
});
