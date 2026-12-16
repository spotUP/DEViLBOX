/**
 * SID 303 — minimal knob panel over src/lib/gtultra/sid303.ts.
 * Follow-up: replace with the DB303 panel through its adapter once that refactor lands.
 */
import React, { useState } from 'react';
import { HelpCircle } from 'lucide-react';
import { Knob } from '@components/controls/Knob';
import { tb303KnobTone } from '@components/instruments/controls/TB303ClassicKnobs';
import { Button } from '@components/ui/Button';
import { Modal } from '@components/ui/Modal';
import { ModalHeader } from '@components/ui/ModalHeader';
import { useGTUltraStore } from '@stores/useGTUltraStore';
import { DEFAULT_SID303, createSid303, createSidDrumKit, findFreeSid303Slot, SID_DRUM_KIT_SIZE, getSid303, installSid303, setSid303Knob, sid303KnobsFromCommands, sid303Fps, type Sid303Config, type Sid303KnobKey } from '@/lib/gtultra/sid303';
import { CustomSelect } from '@components/common/CustomSelect';
import { Toggle } from '@components/controls/Toggle';
import { ACID_ENVELOPES, ACID_MODES, ACID_PASS_BANDS, DEFAULT_ACID, type AcidConfig, type AcidKnobKey } from '@/lib/gtultra/sid303AcidModes';
import { DEFAULT_DEVILFISH, DEVILFISH_PRESETS, DEVILFISH_SWEEP_SPEEDS, type DevilFishConfig, type DevilFishKnobKey } from '@/lib/gtultra/sid303DevilFish';

const KNOBS: Array<[Sid303KnobKey, string]> = [
  ['cutoff', 'Cutoff'], ['resonance', 'Resonance'], ['envMod', 'Envelope Modulation'], ['decay', 'Decay'],
  ['accent', 'Accent'], ['slideTime', 'Slide Time'], ['gateLength', 'Gate Length'], ['accentVolume', 'Accent Volume'],
];
const DEVILFISH_KNOBS: Array<[DevilFishKnobKey, string]> = [
  ['accentDecay', 'Accent Decay'], ['accentSweep', 'Accent Sweep'], ['softAttack', 'Soft Attack'], ['filterFm', 'Filter Modulation'],
];
const ACID_KNOBS: Array<[AcidKnobKey, string]> = [
  ['rise', 'Rise Time'], ['pulseWidth', 'Pulse Width'], ['tailResonance', 'Tail Resonance'], ['accentResonance', 'Accent Resonance'],
];
const PASS_BAND_LABELS = { low: 'Low Pass', lowBand: 'Low Pass + Band Pass', band: 'Band Pass' } as const;
const ENVELOPE_LABELS = { fall: 'Fall', rise: 'Rise', riseFall: 'Rise Then Fall', wah: 'Wah Loop' } as const;
const ACID_MODE_OPTIONS = (['Sound', 'Squelch', 'Scream'] as const).map((group) => ({
  label: group === 'Sound' ? 'Sound Modes' : group === 'Squelch' ? 'Squelches' : 'Screams',
  options: ACID_MODES.filter((m) => m.group === group).map((m) => ({ value: m.name, label: m.name })),
}));
const SWEEP_SPEED_LABELS = { fast: 'Fast', normal: 'Normal', slow: 'Slow' } as const;
export const Sid303Panel: React.FC<{ slot: number }> = ({ slot }) => {
  // The knob values live in the GT instrument names (store), so MIDI writes show here too.
  const instrumentData = useGTUltraStore((s) => s.instrumentData);
  const known = getSid303(slot);
  // During playback the knobs follow command B: the knob values it holds on the chip this set plays on (instruments slot..slot+3).
  const knobCommands = useGTUltraStore((s) => s.sid303KnobCommands);
  const multiplier = useGTUltraStore((s) => s.multiplier);
  const chip = knobCommands ? [0, 1, 2, 3].find((c) => knobCommands[c * 10] >= slot && knobCommands[c * 10] <= slot + 3) : undefined;
  const ownCfg = known?.cfg ?? DEFAULT_SID303, voice = known?.voice ?? 0;
  const cfg = knobCommands && chip !== undefined ? sid303KnobsFromCommands(ownCfg, knobCommands.subarray(chip * 10 + 1, chip * 10 + 10), sid303Fps(multiplier)) : ownCfg;
  const speedPtr = known ? instrumentData[slot]?.speedPtr ?? 0 : -1;
  const accentPtr = known ? instrumentData[slot + 1]?.filterPtr ?? 0 : 0;
  const accentWavePtr = known ? instrumentData[slot + 1]?.wavePtr ?? 0 : 0;
  const write = (next: { cfg: Sid303Config; voice: number }) => { installSid303(slot, next.cfg, next.voice); };
  // Reads the set fresh from the store on every change: a knob drag must not write back a stale copy of the other knobs.
  const setDevilFish = (change: Partial<DevilFishConfig> | null) => {
    const now = getSid303(slot);
    if (now) installSid303(slot, { ...now.cfg, devilFish: change ? { ...(now.cfg.devilFish ?? DEFAULT_DEVILFISH), ...change } : undefined }, now.voice);
  };
  const fish = cfg.devilFish;
  const setAcid = (change: Partial<AcidConfig> | null) => {
    const now = getSid303(slot);
    if (now) installSid303(slot, { ...now.cfg, acid: change ? { ...(now.cfg.acid ?? DEFAULT_ACID), ...change } : undefined }, now.voice);
  };
  const acid = cfg.acid;
  // A mode is a starting point: it sets the 303 knobs and the acid shaping; the selector shows it while both still match.
  const acidMode = ACID_MODES.find((m) => acid && JSON.stringify(m.acid) === JSON.stringify(acid))?.name ?? '';
  const [helpOpen, setHelpOpen] = useState(false);
  const hex = (n: number) => n.toString(16).toUpperCase().padStart(2, '0');
  // re-render when patterns change so the free-slot search stays current
  useGTUltraStore((s) => s.patternData);

  if (speedPtr < 0) {
    const free = findFreeSid303Slot();
    const freeKit = findFreeSid303Slot(SID_DRUM_KIT_SIZE);
    const create = () => {
      const made = createSid303({ ...DEFAULT_SID303, flat: true }, 0);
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
      <div className="flex justify-end">
        <Button variant="ghost" size="sm" icon={<HelpCircle size={12} />} onClick={() => setHelpOpen(true)}>Help</Button>
      </div>
      <Modal isOpen={helpOpen} onClose={() => setHelpOpen(false)} size="lg">
        <ModalHeader title="SID 303 Help" onClose={() => setHelpOpen(false)} />
        <div className="p-4 flex flex-col gap-3 text-[10px] font-mono text-text-secondary leading-relaxed">
          <div>{cfg.original
          ? 'The gate drops half a step before each note (tempo 3 or more) and stays up into a slid note. A note typed with no instrument slides from the note before it. Gate Length is not used.'
          : 'Off: the gate follows the Gate Length knob, and slides use the held instruments.'}</div>
          {fish && <div className="flex flex-col gap-1">
            <div>Devil Fish on the SID: accents get their own decay and a cutoff sweep that rises before it falls; Soft Attack slows normal notes only.</div>
            <div>Filter Modulation moves the cutoff once per player frame (25 Hz), not at audio rate. Overdrive, Filter Tracking and Muffler are not possible on one SID voice and are left out.</div>
          </div>}
          {acid && <div className="flex flex-col gap-1">
            <div>Scream on the SID: Band Pass output, a narrow pulse and a rising cutoff. Band Pass is 6 to 12 dB quieter than Low Pass; Low Pass + Band Pass keeps the bass.</div>
            <div>A scream needs a long note: tie steps with the slide instruments. The emulated 8580 filter does not self-oscillate or overdrive, so resonance alone cannot scream.</div>
          </div>}
          <div className="flex flex-col gap-1">
        <div>Instrument {hex(slot)}: normal note. {hex(slot + 1)}: accent. {hex(slot + 2)} and {hex(slot + 3)}: the same two, held for a slide into the next note.</div>
        <div>{speedPtr > 0
          ? `Slide: put command 3${hex(speedPtr)} on the note the slide lands on.`
          : 'Slide is off: the speed table is full.'}</div>
        {(cfg.accentVolume ?? 0) > 0
          ? accentWavePtr > 0 && <div>Accent as an effect: put command 8{hex(accentWavePtr)} on a note of instrument {hex(slot)}. Accent Volume needs command 8, not A: command A only moves the filter, and a row holds one command. Command 8 runs the accent wave program, which sets the accent filter and the full sustain. Normal notes sustain lower by the knob amount. On a slide row the 3 command stays, and the accent is not heard there.</div>
          : accentPtr > 0 && <div>Accent as an effect: put command A{hex(accentPtr)} on a note of instrument {hex(slot)}. A row holds one command: on a slide row the 3 command stays, and the accent is not heard there.</div>}
        <div>The SID has one filter per chip: play the SID 303 on channel {voice + 1} only.</div>
      </div>
        </div>
      </Modal>
      <div className="flex flex-wrap items-end gap-4">
        {KNOBS.map(([key, label]) => (
          <Knob key={key} label={fish && key === 'decay' ? 'Normal Decay' : label} size="md" min={0} max={1} value={cfg[key] ?? 0}
            tone={tb303KnobTone(key)} paramKey={`sid303.${key}`} onChange={(v) => setSid303Knob(slot, key, v)} />
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono text-text-secondary">
        <span>Waveform</span>
        {(['saw', 'square'] as const).map((w) => (
          <Button key={w} size="sm" variant={cfg.waveform === w ? 'primary' : 'default'}
            onClick={() => write({ cfg: { ...ownCfg, waveform: w }, voice })}>{w === 'saw' ? 'Sawtooth' : 'Square'}</Button>
        ))}
        <span className="ml-4">Filter follows channel</span>
        {[0, 1, 2].map((v) => (
          <Button key={v} size="sm" variant={voice === v ? 'primary' : 'default'} onClick={() => write({ cfg: ownCfg, voice: v })}>{v + 1}</Button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono text-text-secondary">
        <Toggle label="Original 303 Gate and Slide" size="sm" value={!!cfg.original}
          onChange={(on) => { const now = getSid303(slot); if (now) installSid303(slot, { ...now.cfg, original: on || undefined }, now.voice); }} />
      </div>
      <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono text-text-secondary">
        <span>Mode</span>
        <Button size="sm" variant={fish ? 'default' : 'primary'} onClick={() => setDevilFish(null)}>Standard 303</Button>
        <Button size="sm" variant={fish ? 'primary' : 'default'} onClick={() => setDevilFish({})}>Devil Fish</Button>
      </div>
      {fish && (
        <>
          <div className="flex flex-wrap items-end gap-4">
            {DEVILFISH_KNOBS.map(([key, label]) => (
              <Knob key={key} label={label} size="md" min={0} max={1} value={fish[key]} tone={tb303KnobTone(key)} onChange={(v) => setDevilFish({ [key]: v })} />
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono text-text-secondary">
            <span>Sweep Speed</span>
            {DEVILFISH_SWEEP_SPEEDS.map((speed) => (
              <Button key={speed} size="sm" variant={fish.sweepSpeed === speed ? 'primary' : 'default'}
                onClick={() => setDevilFish({ sweepSpeed: speed })}>{SWEEP_SPEED_LABELS[speed]}</Button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono text-text-secondary">
            <span>Starting points</span>
            {DEVILFISH_PRESETS.map((preset) => (
              <Button key={preset.name} size="sm" variant="default"
                onClick={() => write({ cfg: { ...ownCfg, ...preset.knobs, devilFish: preset.devilFish }, voice })}>{preset.name}</Button>
            ))}
          </div>
        </>
      )}
      <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono text-text-secondary">
        <span>Acid Mode</span>
        <CustomSelect value={acidMode} placeholder={acid ? 'Custom' : 'Off'} options={ACID_MODE_OPTIONS}
          onChange={(name) => {
            const mode = ACID_MODES.find((m) => m.name === name);
            if (mode) write({ cfg: { ...ownCfg, ...mode.knobs, acid: mode.acid }, voice });
          }} />
        <Button size="sm" variant={acid ? 'default' : 'primary'} onClick={() => setAcid(null)}>Off</Button>
        <Button size="sm" variant={acid ? 'primary' : 'default'} onClick={() => setAcid({})}>On</Button>
      </div>
      {acid && (
        <>
          <div className="flex flex-wrap items-end gap-4">
            {ACID_KNOBS.map(([key, label]) => (
              <Knob key={key} label={label} size="md" min={0} max={1} value={acid[key]} onChange={(v) => setAcid({ [key]: v })} />
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono text-text-secondary">
            <span>Filter Output</span>
            {ACID_PASS_BANDS.map((band) => (
              <Button key={band} size="sm" variant={acid.passBand === band ? 'primary' : 'default'} onClick={() => setAcid({ passBand: band })}>{PASS_BAND_LABELS[band]}</Button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono text-text-secondary">
            <span>Cutoff Envelope</span>
            {ACID_ENVELOPES.map((envelope) => (
              <Button key={envelope} size="sm" variant={acid.envelope === envelope ? 'primary' : 'default'} onClick={() => setAcid({ envelope })}>{ENVELOPE_LABELS[envelope]}</Button>
            ))}
            <Button size="sm" variant={acid.accentOnly ? 'primary' : 'default'} onClick={() => setAcid({ accentOnly: !acid.accentOnly })}>Rise On Accents Only</Button>
            <Button size="sm" variant={acid.sawPulse ? 'primary' : 'default'} onClick={() => setAcid({ sawPulse: !acid.sawPulse })}>Sawtooth + Pulse</Button>
          </div>
        </>
      )}
    </div>
  );
};
