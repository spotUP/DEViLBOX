/**
 * Draft GF-3: mixer with group buses, 8 inserts and 6 sends per strip, delay compensation.
 * The tracker has no mixer view today, so this is a new panel made from the real controls.
 */
import React, { useState } from 'react';
import { Button } from '@components/ui/Button';
import { TabStrip } from '@components/ui/TabStrip';
import { Toggle } from '@components/controls/Toggle';
import { CustomSelect } from '@components/common/CustomSelect';
import { DemoFader, DemoKnob, DraftNotes, DraftSection, noise } from './draftParts';

type Output = 'master' | 'group1' | 'group2';
type Unit = 'ms' | 'samples';
interface Strip { name: string; kind: 'channel' | 'group' | 'master'; output: Output; inserts: string[]; sends: number[]; latency: number }

const EFFECTS = ['Equaliser', 'Compressor', 'Saturator', 'Chorus', 'Limiter', 'Gate', 'Phaser', 'Bit crusher'];
const OUTPUT_OPTIONS = [{ value: 'master', label: 'Master' }, { value: 'group1', label: 'Drums' }, { value: 'group2', label: 'Synths' }];
const OUTPUT_BAR: Record<Output, string> = { master: 'bg-dark-borderLight', group1: 'bg-accent-secondary', group2: 'bg-accent-success' };
const SEND_NAMES = ['A', 'B', 'C', 'D', 'E', 'F'];
const INSERT_SLOTS = 8;

const channel = (name: string, output: Output, i: number): Strip => ({
  name, kind: 'channel', output,
  inserts: EFFECTS.filter((_, k) => noise(i * 9 + k) > 0.55),
  sends: SEND_NAMES.map((_, k) => (noise(i * 5 + k + 40) > 0.6 ? Math.round(noise(i + k) * 100) : 0)),
  latency: [0, 64, 0, 128, 256, 0, 64, 512][i],
});
const CHANNELS: Strip[] = [
  channel('Kick', 'group1', 0), channel('Snare', 'group1', 1), channel('Hats', 'group1', 2), channel('Bass', 'master', 3),
  channel('Lead', 'group2', 4), channel('Pad', 'group2', 5), channel('Arp', 'group2', 6), channel('Voice', 'master', 7),
];
const BUSES: Strip[] = [
  { name: 'Drums', kind: 'group', output: 'master', inserts: ['Compressor', 'Equaliser'], sends: [0, 30, 0, 0, 0, 0], latency: 128 },
  { name: 'Synths', kind: 'group', output: 'master', inserts: ['Chorus'], sends: [45, 0, 0, 0, 0, 0], latency: 0 },
  { name: 'Master', kind: 'master', output: 'master', inserts: ['Equaliser', 'Limiter'], sends: [], latency: 256 },
];
const LONGEST = 768; // the longest path in this demo; every other strip is delayed up to it

const showDelay = (samples: number, unit: Unit) => (unit === 'ms' ? `${(samples / 48).toFixed(1)} ms` : `${samples}`);

const Slot: React.FC<{ label?: string }> = ({ label }) => (
  <div className={`h-4 px-1 flex items-center rounded-sm text-[10px] truncate ${label ? 'bg-dark-bgActive text-text-primary' : 'bg-dark-bgTertiary text-text-muted'}`}>{label ?? ''}</div>
);

interface StripViewProps { strip: Strip; slots: boolean; unit: Unit; compensate: boolean; selected?: boolean; onSelect?: () => void }

const StripView: React.FC<StripViewProps> = ({ strip, slots, unit, compensate, selected, onSelect }) => {
  const [output, setOutput] = useState<string>(strip.output);
  const isMaster = strip.kind === 'master';
  const bar = strip.kind === 'group' ? OUTPUT_BAR[strip.name === 'Drums' ? 'group1' : 'group2'] : isMaster ? OUTPUT_BAR.master : OUTPUT_BAR[output as Output];
  const used = strip.sends.filter((v) => v > 0).length;
  return (
    <div className={`w-[92px] shrink-0 flex flex-col gap-1.5 pb-1.5 rounded border ${selected ? 'border-accent-primary' : 'border-dark-border'} ${strip.kind === 'channel' ? 'bg-dark-bgSecondary' : 'bg-dark-bgTertiary'}`}>
      <div className={`h-1 rounded-t-sm ${bar}`} />
      <div className="px-1.5 text-[11px] font-medium text-text-primary truncate">{strip.name}</div>
      {slots ? (
        <>
          <div className="px-1.5 flex flex-col gap-px">
            <span className="text-[10px] text-text-secondary">Inserts</span>
            {Array.from({ length: INSERT_SLOTS }, (_, i) => <Slot key={i} label={strip.inserts[i]} />)}
          </div>
          <div className="px-1.5 flex flex-col gap-px min-h-[117px]">
            {!isMaster && <span className="text-[10px] text-text-secondary">Sends</span>}
            {strip.sends.map((v, i) => (
              <div key={i} className="relative h-4 rounded-sm bg-dark-bgTertiary overflow-hidden" title={`Send ${SEND_NAMES[i]}`}>
                <div className="absolute inset-y-0 left-0 bg-dark-bgActive" style={{ width: `${v}%` }} />
                <div className="relative px-1 flex justify-between text-[10px] leading-4">
                  <span className={v ? 'text-text-primary' : 'text-text-muted'}>{SEND_NAMES[i]}</span>
                  {v > 0 && <span className="font-mono text-text-secondary">{v}</span>}
                </div>
              </div>
            ))}
          </div>
        </>
      ) : (
        <div className="px-1.5 flex flex-col gap-1">
          <Button size="sm" variant="default" fullWidth className="font-normal !justify-between !px-1.5 text-[10px]" onClick={onSelect}>
            Inserts <span className="font-mono">{strip.inserts.length}/{INSERT_SLOTS}</span>
          </Button>
          {!isMaster && (
            <Button size="sm" variant="default" fullWidth className="font-normal !justify-between !px-1.5 text-[10px]" onClick={onSelect}>
              Sends <span className="font-mono">{used}/{SEND_NAMES.length}</span>
            </Button>
          )}
        </div>
      )}
      <div className="px-1.5 flex flex-col gap-0.5 h-[42px]">
        {!isMaster && (
          <>
            <span className="text-[10px] text-text-secondary">Output</span>
            <CustomSelect value={output} onChange={setOutput} options={strip.kind === 'group' ? OUTPUT_OPTIONS.slice(0, 1) : OUTPUT_OPTIONS} className="w-full h-6 bg-dark-bgTertiary text-text-primary text-[11px] border border-dark-borderLight rounded hover:bg-dark-bgHover" />
          </>
        )}
      </div>
      <div className="flex justify-center h-[57px]">
        {!isMaster && <DemoKnob initial={(noise(strip.name.length * 3) - 0.5) * 60} min={-100} max={100} bipolar size="sm" label="Pan" hideValue />}
      </div>
      <div className="flex justify-center items-end gap-1.5">
        <DemoFader initial={0.55 + noise(strip.name.length) * 0.3} min={0} max={1} size="lg" label={`${strip.name} level`} />
        <div className="w-1.5 h-[120px] flex flex-col justify-end rounded-sm bg-dark-bg overflow-hidden" aria-hidden>
          <div className="bg-accent-success" style={{ height: `${35 + noise(strip.name.length * 7) * 50}%` }} />
        </div>
      </div>
      <div className="px-1.5 flex gap-1 min-h-[24px]">
        {!isMaster && (
          <>
            <Button size="sm" variant="default" className="flex-1 !px-0 font-normal text-[10px]">Mute</Button>
            <Button size="sm" variant="default" className="flex-1 !px-0 font-normal text-[10px]">Solo</Button>
          </>
        )}
      </div>
      <div className="mx-1.5 px-1 h-4 flex items-center justify-between rounded-sm bg-dark-bg text-[10px]" title="Delay of this strip's own effects">
        <span className="text-text-secondary">Delay</span>
        <span className={`font-mono ${compensate ? 'text-text-primary' : 'text-text-muted'}`}>{showDelay(strip.latency, unit)}</span>
      </div>
    </div>
  );
};

const Inspector: React.FC<{ strip: Strip }> = ({ strip }) => (
  <div className="w-[230px] shrink-0 p-2 flex flex-col gap-2 rounded border border-dark-border bg-dark-bgSecondary">
    <span className="text-[11px] font-medium text-text-primary">{strip.name}: inserts and sends</span>
    <div className="flex flex-col gap-px">
      {Array.from({ length: INSERT_SLOTS }, (_, i) => (
        <div key={i} className="h-5 flex items-center gap-1.5 text-[11px]">
          <span className="w-3 font-mono text-text-muted">{i + 1}</span>
          <div className={`flex-1 h-5 px-1.5 flex items-center rounded-sm ${strip.inserts[i] ? 'bg-dark-bgActive text-text-primary' : 'bg-dark-bgTertiary text-text-muted'}`}>{strip.inserts[i] ?? 'Empty'}</div>
        </div>
      ))}
    </div>
    <div className="grid grid-cols-3 gap-y-1">
      {strip.sends.map((v, i) => <DemoKnob key={i} initial={v} min={0} max={100} size="sm" label={`Send ${SEND_NAMES[i]}`} />)}
    </div>
  </div>
);

const Mixer: React.FC<{ slots: boolean }> = ({ slots }) => {
  const [compensate, setCompensate] = useState(true);
  const [unit, setUnit] = useState<Unit>('ms');
  const [selected, setSelected] = useState(3);
  const strip = (s: Strip, i: number) => (
    <StripView key={s.name} strip={s} slots={slots} unit={unit} compensate={compensate} selected={!slots && i === selected} onSelect={() => setSelected(i)} />
  );
  return (
    <div className="inline-flex flex-col rounded border border-dark-border bg-dark-bg">
      <div className="h-8 px-2 flex items-center gap-2 bg-dark-bgSecondary border-b border-dark-border">
        <span className="text-[11px] font-medium text-text-secondary">Mixer</span>
        <span className="ml-auto text-[11px] text-text-secondary">Delay compensation</span>
        <Toggle label="Delay compensation" hideLabel size="sm" value={compensate} onChange={setCompensate} />
        <TabStrip tabs={[{ id: 'ms', label: 'Milliseconds' }, { id: 'samples', label: 'Samples' }]} active={unit} onChange={setUnit} ariaLabel="Delay unit" className="w-48" />
        <span className="text-[11px] text-text-secondary">Total</span>
        <span className="w-14 text-right font-mono text-[11px] text-text-primary">{compensate ? showDelay(LONGEST, unit) : 'Off'}</span>
      </div>
      <div className="p-2 flex gap-1 items-stretch">
        {CHANNELS.map(strip)}
        <div className="w-px mx-1 bg-dark-borderLight" />
        {BUSES.map((s) => <StripView key={s.name} strip={s} slots={slots} unit={unit} compensate={compensate} />)}
        {!slots && <Inspector strip={CHANNELS[selected]} />}
      </div>
    </div>
  );
};

const MixerDraft: React.FC = () => {
  const [variant, setVariant] = useState<'a' | 'b'>(() => (new URLSearchParams(window.location.search).get('variant') === 'b' ? 'b' : 'a'));
  return (
    <>
      <TabStrip
        tabs={[{ id: 'a', label: 'A. Every slot in the strip (recommended)' }, { id: 'b', label: 'B. Counts in the strip, slots in a side panel' }]}
        active={variant} onChange={setVariant} ariaLabel="Mixer alternative" className="w-[620px]"
      />
      {variant === 'a' ? (
        <DraftSection title="A. Every slot in the strip" recommended tradeOff="All routing readable at once, like Logic and Bitwig. Strips are tall: about 560 pixels.">
          <Mixer slots />
        </DraftSection>
      ) : (
        <DraftSection title="B. Counts in the strip, slots in a side panel" tradeOff="Short strips that fit under the pattern. One click to see what a channel holds.">
          <Mixer slots={false} />
        </DraftSection>
      )}
      <DraftNotes
        exists={[
          'No mixer view in the tracker. Level, pan, mute and solo live in the channel headers.',
          'Per channel: 4 inserts and Send A to D, edited in the channel insert effects dialog.',
          'No group bus and no delay compensation in the mixer store. The DJ view has its own mixer.',
        ]}
        questions={[
          'A or B?',
          'Where does the mixer open: a bottom panel under the pattern, or its own view?',
          'Routing by the Output select in each strip as drawn. Is the colour bar enough to show the group?',
          'Can a group feed another group, or only the master?',
          'Delay shown per strip and in total as drawn. Default unit: milliseconds or samples?',
        ]}
      />
    </>
  );
};

export default MixerDraft;
