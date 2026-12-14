/**
 * SID 303 — minimal knob panel over src/lib/gtultra/sid303.ts.
 * Follow-up: replace with the DB303 panel through its adapter once that refactor lands.
 */
import React, { useRef, useState } from 'react';
import { Knob } from '@components/controls/Knob';
import { Button } from '@components/ui/Button';
import { useGTUltraStore } from '@stores/useGTUltraStore';
import { DEFAULT_SID303, getSid303, installSid303, type Sid303Config } from '@/lib/gtultra/sid303';

type KnobKey = Exclude<keyof Sid303Config, 'waveform'>;
const KNOBS: Array<[KnobKey, string]> = [
  ['cutoff', 'Cutoff'], ['resonance', 'Resonance'], ['envMod', 'Envelope Modulation'], ['decay', 'Decay'],
  ['accent', 'Accent'], ['slideTime', 'Slide Time'], ['gateLength', 'Gate Length'],
];
const LAST_FIRST_SLOT = 60; // four slots, GoatTracker has instruments 1..63

export const Sid303Panel: React.FC<{ slot: number }> = ({ slot }) => {
  const known = getSid303(slot);
  const [cfg, setCfg] = useState<Sid303Config>(known?.cfg ?? DEFAULT_SID303);
  const [voice, setVoice] = useState(known?.voice ?? 0);
  const [speedPtr, setSpeedPtr] = useState(() => (known ? useGTUltraStore.getState().instrumentData[slot]?.speedPtr ?? 0 : -1));
  const state = useRef({ cfg, voice });
  const write = (next: { cfg: Sid303Config; voice: number }) => {
    state.current = next; setCfg(next.cfg); setVoice(next.voice);
    setSpeedPtr(installSid303(slot, next.cfg, next.voice));
  };
  const hex = (n: number) => n.toString(16).toUpperCase().padStart(2, '0');

  if (slot < 1 || slot > LAST_FIRST_SLOT) {
    return <div className="p-4 text-[10px] font-mono text-text-muted">Select an instrument from 01 to {hex(LAST_FIRST_SLOT)}: the SID 303 needs four instrument slots.</div>;
  }
  if (speedPtr < 0) {
    return (
      <div className="p-4 flex flex-col gap-3 items-start">
        <div className="text-[10px] font-mono text-text-secondary">
          The SID 303 writes instruments {hex(slot)} to {hex(slot + 3)} and their wave, pulse, filter and speed table rows. Existing data in those four instruments is replaced.
        </div>
        <Button variant="primary" size="sm" onClick={() => write(state.current)}>Create SID 303 in instruments {hex(slot)} to {hex(slot + 3)}</Button>
      </div>
    );
  }
  return (
    <div className="p-4 flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-4">
        {KNOBS.map(([key, label]) => (
          <Knob key={key} label={label} size="md" min={0} max={1} value={cfg[key]}
            onChange={(v) => write({ ...state.current, cfg: { ...state.current.cfg, [key]: v } })} />
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono text-text-secondary">
        <span>Waveform</span>
        {(['saw', 'square'] as const).map((w) => (
          <Button key={w} size="sm" variant={cfg.waveform === w ? 'primary' : 'default'}
            onClick={() => write({ ...state.current, cfg: { ...state.current.cfg, waveform: w } })}>{w === 'saw' ? 'Sawtooth' : 'Square'}</Button>
        ))}
        <span className="ml-4">Filter follows channel</span>
        {[0, 1, 2].map((v) => (
          <Button key={v} size="sm" variant={voice === v ? 'primary' : 'default'} onClick={() => write({ ...state.current, voice: v })}>{v + 1}</Button>
        ))}
      </div>
      <div className="text-[10px] font-mono text-text-muted leading-relaxed">
        <div>Instrument {hex(slot)}: normal note. {hex(slot + 1)}: accent. {hex(slot + 2)} and {hex(slot + 3)}: the same two, held for a slide into the next note.</div>
        <div>{speedPtr > 0
          ? `Slide: put command 3${hex(speedPtr)} on the note the slide lands on.`
          : 'Slide is off: the speed table is full.'}</div>
        <div>The SID has one filter per chip: play the SID 303 on channel {voice + 1} only.</div>
      </div>
    </div>
  );
};
