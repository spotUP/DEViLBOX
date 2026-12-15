import { describe, expect, it, vi } from 'vitest';
import { useGTUltraStore } from '@/stores/useGTUltraStore';
import {
  applySid303VoicePanelChange, getSid303VoiceKnobs, sid303VoiceKnobValue, sid303VoiceOffset, sid303VoicePanelConfig,
} from '../sid303KnobAdapter';

describe('SID 303 voice knobs on the DB303 panel', () => {
  it('maps knob 0.5 to no offset and the ends to the full register range', () => {
    expect(sid303VoiceOffset('cutoff', 0.5)).toBe(0);
    expect(sid303VoiceOffset('cutoff', 0)).toBe(-255);
    expect(sid303VoiceOffset('cutoff', 1)).toBe(255);
    expect(sid303VoiceOffset('resonance', 0)).toBe(-15);
    expect(sid303VoiceOffset('resonance', 1)).toBe(15);
    expect(sid303VoiceOffset('cutoff', 2)).toBe(255);
  });

  it('round-trips offset to knob and back', () => {
    for (const off of [-255, -100, 0, 37, 255]) expect(sid303VoiceOffset('cutoff', sid303VoiceKnobValue('cutoff', off))).toBe(off);
    for (const off of [-15, -3, 0, 8, 15]) expect(sid303VoiceOffset('resonance', sid303VoiceKnobValue('resonance', off))).toBe(off);
  });

  it('sends a panel cutoff move to the chip as a live offset, recording only in record mode while playing', () => {
    const setLiveFilterOffset = vi.fn();
    useGTUltraStore.setState({ engine: { setLiveFilterOffset } as never, recordMode: true, playing: true });
    applySid303VoicePanelChange(1, { filter: { ...sid303VoicePanelConfig(getSid303VoiceKnobs(1)).filter, cutoff: 0.75 } });
    expect(setLiveFilterOffset).toHaveBeenCalledWith(1, 128, 0, true);
    expect(getSid303VoiceKnobs(1).cutoff).toBe(0.75);
    expect(sid303VoicePanelConfig(getSid303VoiceKnobs(1)).filter.cutoff).toBe(0.75);
    useGTUltraStore.setState({ recordMode: false });
    applySid303VoicePanelChange(1, { filter: { ...sid303VoicePanelConfig(getSid303VoiceKnobs(1)).filter, resonance: 1 } });
    expect(setLiveFilterOffset).toHaveBeenLastCalledWith(1, 128, 15, false);
    useGTUltraStore.setState({ engine: null });
  });
});
