/**
 * DB303 panel over the SID 303 voice: one panel per SID chip (one filter per chip). Cutoff and Resonance are a
 * live shift over every SID 303 set playing on that chip, so the song's baked sweeps keep playing and shift
 * together. The other DB303 controls render disabled; they are baked per set and edited in Sid303Panel below.
 */
import React, { useCallback, useRef, useState } from 'react';
import { JC303StyledKnobPanel } from '@components/instruments/controls/JC303StyledKnobPanel';
import { Button } from '@components/ui/Button';
import { useGTUltraStore } from '@stores/useGTUltraStore';
import {
  SID303_VOICE_PANEL_PARAMS, SID303_VOICE_PARAM_KEYS, applySid303VoicePanelChange, getSid303VoiceKnobs,
  getSid303VoiceSid, setSid303VoiceSid, sid303VoicePanelConfig,
} from '@/lib/gtultra/sid303KnobAdapter';

export const Sid303VoicePanel: React.FC = () => {
  const sidCount = useGTUltraStore((s) => s.sidCount);
  const resets = useGTUltraStore((s) => s.sid303VoiceResets);
  const [sid, setSid] = useState(() => Math.min(getSid303VoiceSid(), sidCount - 1));
  const sidRef = useRef(sid);
  sidRef.current = sid;
  const onPanelChange = useCallback((updates: Parameters<typeof applySid303VoicePanelChange>[1]) => {
    applySid303VoicePanelChange(sidRef.current, updates);
  }, []);
  const pick = (n: number) => { setSid303VoiceSid(n); setSid(n); };

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2 text-[10px] font-mono text-text-muted">
        <span>Voice knobs: Cutoff and Resonance shift every SID 303 on this SID chip live (center = the song as written; Cutoff = up to 3 octaves each way). Resonance above 70 %: band pass squelch, above 90 %: scream (quieter), live only. Other knobs are set per instrument below.</span>
        {sidCount > 1 && [0, 1].map((n) => (
          <Button key={n} size="sm" variant={n === sid ? 'primary' : 'default'} onClick={() => pick(n)}>{`SID ${n + 1}`}</Button>
        ))}
      </div>
      {/* key remounts the live-subscribed knobs per chip and after a song load re-centers them */}
      <JC303StyledKnobPanel key={`${sid}-${resets}`} config={sid303VoicePanelConfig(getSid303VoiceKnobs(sid))} onChange={onPanelChange}
        enabledParams={SID303_VOICE_PANEL_PARAMS} paramKeys={SID303_VOICE_PARAM_KEYS} />
    </div>
  );
};
