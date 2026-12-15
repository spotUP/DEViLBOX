/**
 * DB303 panel over the SID 303 voice: one panel per SID chip (one filter per chip). Cutoff and Resonance are a
 * live shift over every SID 303 set playing on that chip, so the song's baked sweeps keep playing and shift
 * together. The per-set controls (Env Mod, Decay, Accent, Waveform, Pulse Width, Filter FM, Slide, Soft Attack,
 * Accent Decay, LP/BP, Accent Sweep) show the chip's first SID 303 set and write every set on the chip.
 */
import React, { useCallback, useRef, useState } from 'react';
import { JC303StyledKnobPanel } from '@components/instruments/controls/JC303StyledKnobPanel';
import { Button } from '@components/ui/Button';
import { useGTUltraStore } from '@stores/useGTUltraStore';
import {
  SID303_VOICE_PANEL_PARAMS, SID303_VOICE_PARAM_KEYS, applySid303VoicePanelChange, foldSid303PanelUpdate, getSid303VoiceKnobs,
  getSid303VoiceSid, setSid303VoiceSid, sid303ChipSet, sid303VoicePanelConfig,
} from '@/lib/gtultra/sid303KnobAdapter';

export const Sid303VoicePanel: React.FC = () => {
  const sidCount = useGTUltraStore((s) => s.sidCount);
  const resets = useGTUltraStore((s) => s.sid303VoiceResets);
  // re-render when a set is reinstalled, so the per-set knobs show the set's stored values
  useGTUltraStore((s) => s.instrumentData);
  const [sid, setSid] = useState(() => Math.min(getSid303VoiceSid(), sidCount - 1));
  const sidRef = useRef(sid);
  sidRef.current = sid;
  const config = sid303VoicePanelConfig(getSid303VoiceKnobs(sid), sid303ChipSet(sid));
  const configRef = useRef(config);
  configRef.current = config;
  const onPanelChange = useCallback((updates: Parameters<typeof applySid303VoicePanelChange>[1]) => {
    applySid303VoicePanelChange(sidRef.current, updates);
    foldSid303PanelUpdate(configRef.current, updates); // the panel's next update spreads current values, not mount values
  }, []);
  const pick = (n: number) => { setSid303VoiceSid(n); setSid(n); };

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2 text-[10px] font-mono text-text-muted">
        <span>Voice knobs: Cutoff and Resonance shift every SID 303 on this SID chip live (center = the song as written; Cutoff = up to 3 octaves each way). Resonance above 70 %: band pass squelch, above 90 %: scream (quieter), live only. The other lit knobs change every SID 303 on this chip from the next note.</span>
        {sidCount > 1 && [0, 1].map((n) => (
          <Button key={n} size="sm" variant={n === sid ? 'primary' : 'default'} onClick={() => pick(n)}>{`SID ${n + 1}`}</Button>
        ))}
      </div>
      {/* key remounts the live-subscribed knobs per chip and after a song load re-centers them */}
      <JC303StyledKnobPanel key={`${sid}-${resets}`} config={config} onChange={onPanelChange}
        enabledParams={SID303_VOICE_PANEL_PARAMS} paramKeys={SID303_VOICE_PARAM_KEYS} waveformSwitch resonanceDefault={0.5} />
    </div>
  );
};
