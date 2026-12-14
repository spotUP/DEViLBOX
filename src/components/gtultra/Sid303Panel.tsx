/**
 * SID 303 — minimal knob panel over src/lib/gtultra/sid303.ts.
 * Follow-up: replace with the DB303 panel through its adapter once that refactor lands.
 */
import React from 'react';
import { Knob } from '@components/controls/Knob';
import { Button } from '@components/ui/Button';
import { useGTUltraStore } from '@stores/useGTUltraStore';
import { DEFAULT_SID303, createSid303, createSidDrumKit, findFreeSid303Slot, SID_DRUM_KIT_SIZE, getSid303, installSid303, setSid303Knob, type Sid303Config, type Sid303KnobKey } from '@/lib/gtultra/sid303';

const KNOBS: Array<[Sid303KnobKey, string]> = [
  ['cutoff', 'Cutoff'], ['resonance', 'Resonance'], ['envMod', 'Envelope Modulation'], ['decay', 'Decay'],
  ['accent', 'Accent'], ['slideTime', 'Slide Time'], ['gateLength', 'Gate Length'],
];
export const Sid303Panel: React.FC<{ slot: number }> = ({ slot }) => {
  // The knob values live in the GT instrument names (store), so MIDI writes show here too.
  const instrumentData = useGTUltraStore((s) => s.instrumentData);
  const known = getSid303(slot);
  const cfg = known?.cfg ?? DEFAULT_SID303, voice = known?.voice ?? 0;
  const speedPtr = known ? instrumentData[slot]?.speedPtr ?? 0 : -1;
  const write = (next: { cfg: Sid303Config; voice: number }) => { installSid303(slot, next.cfg, next.voice); };
  const hex = (n: number) => n.toString(16).toUpperCase().padStart(2, '0');
  // re-render when patterns change so the free-slot search stays current
  useGTUltraStore((s) => s.patternData);

  if (speedPtr < 0) {
    const free = findFreeSid303Slot();
    const freeKit = findFreeSid303Slot(SID_DRUM_KIT_SIZE);
    const create = () => {
      const made = createSid303(DEFAULT_SID303, 0);
      if (!made) return;
      if (made.slot !== slot) useGTUltraStore.getState().setCurrentInstrument(made.slot);
    };
    const createKit = () => {
      const made = createSidDrumKit();
      if (made && made.slot !== slot) useGTUltraStore.getState().setCurrentInstrument(made.slot);
    };
    return (
      <div className="p-4 flex flex-col gap-3 items-start">
        <div className="text-[10px] font-mono text-text-secondary">
          {free
            ? `The SID 303 uses four empty instruments, ${hex(free)} to ${hex(free + 3)}, and free wave, pulse, filter and speed table rows. Nothing in the song is overwritten.`
            : 'No room for a SID 303: it needs four empty instruments in a row (no name, no tables, no envelope, not used in any pattern). Clear four instruments to make room.'}
        </div>
        <Button variant="primary" size="sm" disabled={!free} onClick={create}>
          {free ? `Create SID 303 in instruments ${hex(free)} to ${hex(free + 3)}` : 'Create SID 303'}
        </Button>
        <Button variant="default" size="sm" disabled={!freeKit} onClick={createKit}>
          {freeKit
            ? `Create SID drum kit (kick, hats, snare, clap, cowbell, toms) in instruments ${hex(freeKit)} to ${hex(freeKit + SID_DRUM_KIT_SIZE - 1)}`
            : `Create SID drum kit (needs ${SID_DRUM_KIT_SIZE} empty instruments in a row)`}
        </Button>
      </div>
    );
  }
  return (
    <div className="p-4 flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-4">
        {KNOBS.map(([key, label]) => (
          <Knob key={key} label={label} size="md" min={0} max={1} value={cfg[key]}
            paramKey={`sid303.${key}`} onChange={(v) => setSid303Knob(slot, key, v)} />
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono text-text-secondary">
        <span>Waveform</span>
        {(['saw', 'square'] as const).map((w) => (
          <Button key={w} size="sm" variant={cfg.waveform === w ? 'primary' : 'default'}
            onClick={() => write({ cfg: { ...cfg, waveform: w }, voice })}>{w === 'saw' ? 'Sawtooth' : 'Square'}</Button>
        ))}
        <span className="ml-4">Filter follows channel</span>
        {[0, 1, 2].map((v) => (
          <Button key={v} size="sm" variant={voice === v ? 'primary' : 'default'} onClick={() => write({ cfg, voice: v })}>{v + 1}</Button>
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
