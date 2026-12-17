/**
 * VibeRearPanel.tsx - the jacks on the back of the VIBE FM Mk1, as the SDK emulator's rear panel has them
 * (tools/.cache/vibe/repos/Vibe-FM-SDK__vibe-fm-sdk/emulator/js/rear.js, HARDWARE.md "The connections at the back").
 * Pure hardware, like rear.js: it shows what the firmware set (input modes, stereo link, CV OUT, GATE OUT) from the
 * frame's `rear` floats, and turns what the user does (pedal, CV IN voltage, clock pulses) into SDK events.
 * The audio source for IN 1 / IN 2 is chosen once, in VibeHostIoBar; MIDI IN is the instrument's MIDI routing.
 */
import React, { useRef, useState } from 'react';
import { Knob } from '@components/controls/Knob';
import { CustomSelect } from '@components/common/CustomSelect';
import { Button } from '@components/ui/Button';
import { VIBE_EVENT } from '@/engine/vibe/VibeHostSynth';

/** vibe.h enum vibe_input_mode */
const INPUT_MODE = ['Line', 'Microphone', 'Instrument (Hi-Z)'];
/** vibe.h enum vibe_pedal */
const PEDAL = { switch: 0, expression: 1 } as const;
/** frame.rear layout (struct vibe_rear) */
const R = { cvOut: 0, gateOut: 1, cvIn: 2, mode1: 3, mode2: 4, link: 5 } as const;

export interface VibeRearPanelProps {
  /** the frame's rear floats; null = a firmware built before SDK 2 (no rear jacks) */
  rear: number[] | null;
  /** an SDK event to the firmware (VibeHostSynth.sendEvent) */
  send: (type: number, id: number, down: boolean, value: number) => void;
  /** the CV IN voltage (VibeHostSynth.setCvIn) */
  onCvIn: (volts: number) => void;
}

/** one drawn 3.5 / 6.3 mm socket with its printed name */
const Jack: React.FC<{ label: string; hint: string; lit?: boolean; children?: React.ReactNode }> = ({ label, hint, lit, children }) => (
  <div className="flex flex-col items-center gap-0.5 min-w-[56px]" title={hint} data-testid={`rear-jack-${label}`}>
    <div className="relative w-5 h-5 rounded-full bg-dark-bg border-2 border-dark-borderLight flex items-center justify-center">
      <div className="w-2 h-2 rounded-full bg-dark-bgActive" />
      {lit !== undefined && (
        <div className={`absolute -top-1 -right-2 w-1.5 h-1.5 rounded-full ${lit ? 'bg-accent-success' : 'bg-dark-bgActive'}`} />
      )}
    </div>
    <span className="text-[10px] text-text-secondary whitespace-nowrap">{label}</span>
    {children}
  </div>
);

const Group: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="flex items-start gap-2 px-2 py-1 rounded bg-dark-bgSecondary border border-dark-border">{children}</div>
);

export const VibeRearPanel: React.FC<VibeRearPanelProps> = ({ rear, send, onCvIn }) => {
  const [pedalType, setPedalType] = useState<'switch' | 'expression'>('switch');
  const [pedalDown, setPedalDown] = useState(false);
  const [expression, setExpression] = useState(0);
  const [cvIn, setCvIn] = useState(0);
  const [clockLit, setClockLit] = useState(false);
  const lastClock = useRef(0);
  const clockTimer = useRef(0);

  if (!rear) {
    return (
      <div className="px-2 py-1.5 bg-dark-bgSecondary border border-dark-border rounded text-[11px] text-text-muted" data-testid="vibe-rear-panel">
        This firmware was built before the rear jacks (SDK 2): it does not use them.
      </div>
    );
  }

  const pedal = (down: boolean) => {
    if (down === pedalDown) return;
    setPedalDown(down);
    send(VIBE_EVENT.PEDAL, PEDAL.switch, down, down ? 1 : 0);
  };
  // VIBE_EV_CLOCK: one pulse, value = seconds since the previous one (0 = first, or after a long gap)
  const pulse = () => {
    const now = performance.now(), dt = lastClock.current ? (now - lastClock.current) / 1000 : 0;
    lastClock.current = now;
    send(VIBE_EVENT.CLOCK, 0, true, dt > 4 ? 0 : dt);
    setClockLit(true);
    window.clearTimeout(clockTimer.current);
    clockTimer.current = window.setTimeout(() => setClockLit(false), 60);
  };
  const volts = (v: number) => `${v.toFixed(2)} V`;

  return (
    <div className="flex flex-wrap items-start justify-center gap-2 px-2 py-1.5 bg-dark-bgTertiary border border-dark-border rounded" data-testid="vibe-rear-panel">
      <span className="self-center text-[11px] text-accent-primary">Rear panel</span>
      <Group>
        {[R.mode1, R.mode2].map((m, i) => (
          <Jack key={m} label={`IN ${i + 1}`} hint={`Audio input ${i + 1}: its source is the Audio input select (shown when the firmware asks for input); the firmware sets the mode`}>
            <span className="text-[9px] text-text-muted">{INPUT_MODE[rear[m]] ?? INPUT_MODE[0]}</span>
          </Jack>
        ))}
        <span className={`self-center text-[9px] ${rear[R.link] > 0.5 ? 'text-accent-success' : 'text-text-muted'}`} title="The firmware links IN 1 and IN 2 as one stereo input">
          Stereo
        </span>
      </Group>
      <Group>
        <Jack label="PEDAL" hint="Pedal jack: a footswitch (down / up) or an expression pedal (heel to toe)" />
        <div className="flex flex-col gap-1 items-center">
          <CustomSelect
            value={pedalType}
            options={[{ value: 'switch', label: 'Footswitch' }, { value: 'expression', label: 'Expression' }]}
            onChange={(v) => { if (pedalDown) pedal(false); setPedalType(v as 'switch' | 'expression'); }}
            className="min-w-[110px]"
          />
          {pedalType === 'switch' ? (
            <Button
              variant={pedalDown ? 'primary' : 'default'} size="sm" title="Hold to keep the footswitch down"
              onPointerDown={(e) => { e.preventDefault(); pedal(true); }} onPointerUp={() => pedal(false)} onPointerLeave={() => pedal(false)}
            >
              Press
            </Button>
          ) : (
            <Knob
              value={expression} min={0} max={1} size="sm" label="Expression" title="Expression pedal position, heel to toe"
              formatValue={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) => { setExpression(v); send(VIBE_EVENT.PEDAL, PEDAL.expression, false, v); }}
            />
          )}
        </div>
      </Group>
      <Group>
        <Jack label="CV OUT" hint="Control voltage the firmware sends, 0 to +5 V, 1 V per octave">
          <span className="text-[9px] font-mono text-text-muted">{volts(rear[R.cvOut])}</span>
        </Jack>
        <Jack label="GATE OUT" hint="Gate the firmware sends, 0 or +5 V" lit={rear[R.gateOut] > 2.5} />
        <Jack label="CV IN" hint="Control voltage into the firmware, -5 to +5 V">
          <span className="text-[9px] font-mono text-text-muted">{volts(cvIn)}</span>
        </Jack>
        <Knob
          value={cvIn} min={-5} max={5} bipolar size="sm" label="CV In" title="Voltage at CV IN" defaultValue={0}
          formatValue={volts} onChange={(v) => { setCvIn(v); onCvIn(v); }}
        />
        <Jack label="CLK IN" hint="Clock input: each pulse steps the firmware's clock" lit={clockLit} />
        <Button variant="default" size="sm" className="self-center" title="Send one clock pulse to CLK IN"
          onPointerDown={(e) => { e.preventDefault(); pulse(); }}>
          Pulse
        </Button>
      </Group>
    </div>
  );
};
