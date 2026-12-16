/**
 * DB303 panel over the SID 303 voice: one panel per SID chip (one filter per chip). Cutoff and Resonance are a
 * live shift over every SID 303 set playing on that chip, so the song's baked sweeps keep playing and shift
 * together. The per-set controls (Env Mod, Decay, Accent, Waveform, Pulse Width, Filter FM, Slide, Soft Attack,
 * Accent Decay, LP/BP, Accent Sweep) show the chip's first SID 303 set and write every set on the chip.
 * Under SID3 every voice has its own filter: the panel picks one voice of the chip, and Cutoff, Resonance and the
 * per-set controls address that voice only.
 */
import React, { useCallback, useRef, useState } from 'react';
import { JC303StyledKnobPanel } from '@components/instruments/controls/JC303StyledKnobPanel';
import { Button } from '@components/ui/Button';
import { CustomSelect } from '@components/common/CustomSelect';
import { useGTUltraStore, type GTChipEngine } from '@stores/useGTUltraStore';
import { notify } from '@stores/useNotificationStore';
import {
  SID303_VOICE_PARAM_KEYS, sid303EnabledParams, applySid303VoicePanelChange, foldSid303PanelUpdate, getSid303VoiceKnobs,
  getSid303VoiceSid, getSid303VoiceVoice, setSid303ChipEngine, setSid303FilterType, setSid303VoiceSid, setSid303VoiceVoice, sid303ChipSet, sid303VoicePanelConfig,
} from '@/lib/gtultra/sid303KnobAdapter';
import { DEVILSID_DEFAULT_FILTER_TYPE, type DevilsidFilterType } from '@/lib/gtultra/sid303';

const FILTER_TYPE_OPTIONS = [
  { value: '0', label: 'Standard SID3' }, { value: '1', label: 'Non-linear State Variable' },
  { value: '2', label: 'Transistor Ladder' }, { value: '3', label: 'Diode Ladder' },
];

const CHIP_ENGINE_OPTIONS: { value: GTChipEngine; label: string }[] = [{ value: 'sid', label: 'SID' }, { value: 'sid3', label: 'SID3' }, { value: 'devilsid', label: 'DevilSID' }];

export const Sid303VoicePanel: React.FC = () => {
  const sidCount = useGTUltraStore((s) => s.sidCount);
  const chipEngine = useGTUltraStore((s) => s.chipEngine);
  const resets = useGTUltraStore((s) => s.sid303VoiceResets);
  // re-render when a set is reinstalled, so the per-set knobs show the set's stored values
  useGTUltraStore((s) => s.instrumentData);
  const [sid, setSid] = useState(() => Math.min(getSid303VoiceSid(), sidCount - 1));
  const sidRef = useRef(sid);
  sidRef.current = sid;
  const [selectedVoice, setVoice] = useState(getSid303VoiceVoice);
  // A voice with no SID 303 set has nothing for the per-set knobs to write: show the first voice that has one.
  const hasSet = (v: number) => !!sid303ChipSet(sid, v);
  const voice = chipEngine === 'sid' ? 0 : hasSet(selectedVoice) ? selectedVoice : [0, 1, 2].find(hasSet) ?? selectedVoice; // SID: one filter per chip
  const voiceRef = useRef(voice);
  voiceRef.current = voice;
  const chipSet = sid303ChipSet(sid, voice);
  const config = sid303VoicePanelConfig(getSid303VoiceKnobs(sid, voice), chipSet);
  const configRef = useRef(config);
  configRef.current = config;
  const onPanelChange = useCallback((updates: Parameters<typeof applySid303VoicePanelChange>[1]) => {
    applySid303VoicePanelChange(sidRef.current, updates, voiceRef.current);
    foldSid303PanelUpdate(configRef.current, updates); // the panel's next update spreads current values, not mount values
  }, []);
  const pick = (n: number) => { setSid303VoiceSid(n); setSid(n); };
  const pickVoice = (n: number) => { setSid303VoiceVoice(n); setVoice(n); };

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2 text-[10px] font-mono text-text-muted">
        <span>{chipEngine !== 'sid' && 'SID3 and DevilSID: every voice has its own filter; the knobs move the chosen voice only. '}Voice knobs: Cutoff and Resonance shift every SID 303 on this SID chip live (center = the song as written; Cutoff = up to 3 octaves each way). Resonance above 70 %: band pass squelch, above 90 %: scream (quieter), live only. Above 95 %: fake self-oscillation, a triangle on a free voice of this chip that follows the cutoff, ring-modulated grit above 97.5 %; off when the song uses all three voices of the chip (no voice is taken from the song). The other lit knobs change every SID 303 on this chip from the next note.</span>
        <CustomSelect value={chipEngine} onChange={(v) => { void setSid303ChipEngine(v as GTChipEngine).catch((e: unknown) => notify.error(`Engine switch not saved: ${e instanceof Error ? e.message : String(e)}`)); }} title="Sound chip core for this song"
          options={CHIP_ENGINE_OPTIONS} />
        {chipEngine === 'devilsid' && chipSet && (
          <CustomSelect value={String(chipSet.filterType ?? DEVILSID_DEFAULT_FILTER_TYPE)} title="DevilSID filter of the SID 303 sets on this voice"
            onChange={(v) => setSid303FilterType(sid, voice, Number(v) as DevilsidFilterType)} options={FILTER_TYPE_OPTIONS} />
        )}
        {sidCount > 1 && [0, 1].map((n) => (
          <Button key={n} size="sm" variant={n === sid ? 'primary' : 'default'} onClick={() => pick(n)}>{`SID ${n + 1}`}</Button>
        ))}
        {chipEngine !== 'sid' && [0, 1, 2].map((n) => (
          <Button key={`v${n}`} size="sm" variant={n === voice ? 'primary' : 'default'} disabled={!hasSet(n)} title={hasSet(n) ? undefined : 'No SID 303 on this voice'} onClick={() => pickVoice(n)}>{`Voice ${n + 1}`}</Button>
        ))}
      </div>
      {/* key remounts the live-subscribed knobs per chip and after a song load re-centers them */}
      <JC303StyledKnobPanel key={`${sid}-${voice}-${resets}`} config={config} onChange={onPanelChange}
        enabledParams={sid303EnabledParams(chipEngine, chipSet)} paramKeys={SID303_VOICE_PARAM_KEYS} waveformSwitch resonanceDefault={0.5}
        title={`SID 303 (${CHIP_ENGINE_OPTIONS.find((o) => o.value === chipEngine)?.label ?? chipEngine})`} />
    </div>
  );
};
