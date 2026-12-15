import { describe, expect, it, vi } from 'vitest';
import { useGTUltraStore } from '@/stores/useGTUltraStore';
import { DEFAULT_DEVILFISH } from '../sid303DevilFish';
import {
  applySid303VoicePanelChange, foldSid303PanelUpdate, toggleAccentSweep, getSid303VoiceKnobs, resetSid303VoiceKnobs, sid303VoiceKnobValue, sid303VoiceOffset, sid303VoicePanelConfig,
} from '../sid303KnobAdapter';

describe('SID 303 voice knobs on the DB303 panel', () => {
  it('maps knob 0.5 to no offset and the ends to the full register range', () => {
    expect(sid303VoiceOffset('cutoff', 0.5)).toBe(0);
    expect(sid303VoiceOffset('cutoff', 0)).toBe(-300);
    expect(sid303VoiceOffset('cutoff', 1)).toBe(300);
    expect(sid303VoiceOffset('cutoff', 0.75)).toBe(150);
    expect(sid303VoiceOffset('resonance', 0)).toBe(-15);
    expect(sid303VoiceOffset('resonance', 0.7 - 1e-9)).toBe(15);
    expect(sid303VoiceOffset('resonance', 0.8)).toBe(16);
    expect(sid303VoiceOffset('resonance', 0.95)).toBe(17);
    expect(sid303VoiceOffset('resonance', 1)).toBe(17);
    expect(sid303VoiceOffset('cutoff', 2)).toBe(300);
  });

  it('round-trips offset to knob and back', () => {
    for (const off of [-300, -100, 0, 37, 300]) expect(sid303VoiceOffset('cutoff', sid303VoiceKnobValue('cutoff', off))).toBe(off);
    for (const off of [-15, -3, 0, 8, 15, 16, 17]) expect(sid303VoiceOffset('resonance', sid303VoiceKnobValue('resonance', off))).toBe(off);
  });

  it('sends a panel cutoff move to the chip as a live offset, recording only in record mode while playing', () => {
    const setLiveFilterOffset = vi.fn();
    useGTUltraStore.setState({ engine: { setLiveFilterOffset, setLiveSelfOsc: vi.fn() } as never, recordMode: true, playing: true });
    applySid303VoicePanelChange(1, { filter: { ...sid303VoicePanelConfig(getSid303VoiceKnobs(1)).filter, cutoff: 0.75 } });
    expect(setLiveFilterOffset).toHaveBeenCalledWith(1, 150, 0, true, -1);
    expect(getSid303VoiceKnobs(1).cutoff).toBe(0.75);
    expect(sid303VoicePanelConfig(getSid303VoiceKnobs(1)).filter.cutoff).toBe(0.75);
    useGTUltraStore.setState({ recordMode: false });
    applySid303VoicePanelChange(1, { filter: { ...sid303VoicePanelConfig(getSid303VoiceKnobs(1)).filter, resonance: 1 } });
    expect(setLiveFilterOffset).toHaveBeenLastCalledWith(1, 150, 17, false, -1);
    useGTUltraStore.setState({ engine: null });
  });

  it('under SID3 a panel cutoff move drives the chosen voice only; under SID it drives the chip', () => {
    const setLiveFilterOffset = vi.fn();
    resetSid303VoiceKnobs();
    useGTUltraStore.setState({ engine: { setLiveFilterOffset, setLiveSelfOsc: vi.fn() } as never, recordMode: false, playing: false, chipEngine: 'sid3' });
    applySid303VoicePanelChange(0, { filter: { ...sid303VoicePanelConfig(getSid303VoiceKnobs(0, 2)).filter, cutoff: 0.75 } }, 2);
    expect(setLiveFilterOffset).toHaveBeenLastCalledWith(0, 150, 0, false, 2);
    expect(getSid303VoiceKnobs(0, 2).cutoff).toBe(0.75);
    expect(getSid303VoiceKnobs(0, 0).cutoff).toBe(0.5);
    useGTUltraStore.setState({ chipEngine: 'sid' });
    applySid303VoicePanelChange(0, { filter: { ...sid303VoicePanelConfig(getSid303VoiceKnobs(0, 1)).filter, cutoff: 0.25 } }, 1);
    expect(setLiveFilterOffset).toHaveBeenLastCalledWith(0, -150, 0, false, -1);
    for (const v of [0, 1, 2]) expect(getSid303VoiceKnobs(0, v).cutoff).toBe(0.25);
    resetSid303VoiceKnobs();
    useGTUltraStore.setState({ engine: null });
  });

  it('Cutoff and Resonance do not reset each other when the panel does not re-render between turns', () => {
    useGTUltraStore.setState({ engine: { setLiveFilterOffset: vi.fn(), setLiveSelfOsc: vi.fn() } as never, recordMode: false, playing: false });
    resetSid303VoiceKnobs();
    // The DB303 panel spreads the config it was given (JC303StyledKnobPanel.updateFilter) and is not re-rendered.
    const shown = sid303VoicePanelConfig(getSid303VoiceKnobs(0));
    const turn = (key: 'cutoff' | 'resonance', value: number) => {
      const updates = { filter: { ...shown.filter, [key]: value } };
      applySid303VoicePanelChange(0, updates);
      foldSid303PanelUpdate(shown, updates);
    };
    turn('resonance', 0.95);
    turn('cutoff', 0.8);
    expect(getSid303VoiceKnobs(0)).toEqual({ cutoff: 0.8, resonance: 0.95, tuning: 0.5 });
    turn('resonance', 0.6);
    expect(getSid303VoiceKnobs(0)).toEqual({ cutoff: 0.8, resonance: 0.6, tuning: 0.5 });
    useGTUltraStore.setState({ engine: null });
  });

  it('puts the knobs back to center on song load and bumps the panel remount counter', () => {
    useGTUltraStore.setState({ engine: { setLiveFilterOffset: vi.fn(), setLiveSelfOsc: vi.fn() } as never, recordMode: false, playing: false });
    applySid303VoicePanelChange(0, { filter: { ...sid303VoicePanelConfig(getSid303VoiceKnobs(0)).filter, cutoff: 0.9, resonance: 0.1 } });
    const before = useGTUltraStore.getState().sid303VoiceResets;
    resetSid303VoiceKnobs();
    expect(getSid303VoiceKnobs(0)).toEqual({ cutoff: 0.5, resonance: 0.5, tuning: 0.5 });
    expect(getSid303VoiceKnobs(1)).toEqual({ cutoff: 0.5, resonance: 0.5, tuning: 0.5 });
    expect(useGTUltraStore.getState().sid303VoiceResets).toBe(before + 1);
    useGTUltraStore.setState({ engine: null });
  });

  it('Tone sends +-50 cents to the chip as a whole-voice offset', () => {
    const setLiveTune = vi.fn();
    useGTUltraStore.setState({ engine: { setLiveTune, setLiveFilterOffset: vi.fn(), setLiveSelfOsc: vi.fn() } as never, recordMode: false, playing: false });
    resetSid303VoiceKnobs();
    applySid303VoicePanelChange(0, { tuning: 1 });
    expect(setLiveTune).toHaveBeenLastCalledWith(0, 50);
    applySid303VoicePanelChange(0, { tuning: 0 });
    expect(setLiveTune).toHaveBeenLastCalledWith(0, -50);
    expect(sid303VoicePanelConfig(getSid303VoiceKnobs(0)).tuning).toBe(0);
    expect(sid303VoiceKnobValue('tuning', 25)).toBe(0.75);
    useGTUltraStore.setState({ engine: null });
  });

  it('Accent Sweep off then on keeps the preset amount, not the default', () => {
    const preset = { ...DEFAULT_DEVILFISH, accentSweep: 0.8 };
    const off = { ...preset, ...toggleAccentSweep(preset, 5, false) };
    expect(off.accentSweep).toBe(0);
    expect(toggleAccentSweep(off, 5, true).accentSweep).toBe(0.8);
    expect(toggleAccentSweep({ ...DEFAULT_DEVILFISH, accentSweep: 0 }, 9, true).accentSweep).toBe(DEFAULT_DEVILFISH.accentSweep);
  });
});
