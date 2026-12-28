/**
 * Mixer panel (GF-3, layout A): every insert and send in the strip, then the
 * groups, the send returns and the master. Docked under the pattern editor, a
 * sheet on a phone. Presentation only; useMixerStore does the work.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import * as Tone from 'tone';
import { Button } from '@components/ui/Button';
import { BottomPanelClose, BottomPanelTitle } from '@components/ui/BottomPanel';
import { HeightGlide } from '@components/ui/HeightGlide';
import { TabStrip } from '@components/ui/TabStrip';
import { Fader } from '@components/controls/Fader';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { CustomSelect } from '@components/common/CustomSelect';
import { ChannelInsertEffectsModal } from '@components/effects/ChannelInsertEffectsModal';
import { ResponsivePanel } from '@components/layout/responsive/ResponsivePanel';
import { useResponsiveSafe } from '@/contexts/ResponsiveContext';
import { useChannelIsolation, useFaderReachesSamples } from '@/hooks/useChannelIsolation';
import { useChannelColorOf } from '@/hooks/useChannelColorOf';
import { effectDisplayName } from '@constants/unifiedEffects';
import { getToneEngine } from '@engine/ToneEngine';
import { useMixerStore } from '@stores/useMixerStore';
import { useTrackerStore } from '@stores/useTrackerStore';
import { useAudioStore } from '@stores/useAudioStore';
import { useUIStore } from '@stores/useUIStore';
import { chainLatency } from '@/lib/mixer/effectLatency';
import { computeAlignment, MAX_INSERT_EFFECTS, MAX_MIXER_GROUPS, type MixerChainTarget } from '@/lib/mixer/mixerRouting';
import type { EffectConfig } from '@typedefs/instrument';

type DelayUnit = 'ms' | 'samples';
/** Which level a meter shows: a channel number, a group id or the master. */
type MeterSource = { kind: 'channel'; index: number } | { kind: 'group'; id: number } | { kind: 'master' };
type MeterRegistry = Map<HTMLDivElement, MeterSource>;

const DELAY_UNITS = [{ id: 'ms', label: 'Milliseconds' }, { id: 'samples', label: 'Samples' }] as const;
const SELECT_CLASS = 'w-full h-6 bg-dark-bgTertiary text-text-primary text-[11px] border border-dark-borderLight rounded hover:bg-dark-bgHover';
/**
 * One width for channel, group, send and master strips. 144px holds a 12 letter name in the Output box in the
 * bitmap looks (8px a letter, plus 46px of box inset, arrow and strip edge). Strips grow into free room up to
 * 208px and never shrink, so many channels scroll sideways.
 */
export const STRIP_WIDTH = 'basis-[144px] grow shrink-0 min-w-0 max-w-[208px]';
const percent = (v: number) => `${Math.round(v * 100)}%`;

function delayText(chain: readonly EffectConfig[], sampleRate: number, unit: DelayUnit): string {
  const { seconds, unknown } = chainLatency(chain, sampleRate);
  if (unknown) return 'Unknown';
  return unit === 'ms' ? `${(seconds * 1000).toFixed(1)} ms` : `${Math.round(seconds * sampleRate)}`;
}

const Heading: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <span className="px-1.5 text-[10px] text-text-secondary">{children}</span>
);

const EffectSlots: React.FC<{ heading: string; owner: string; effects: readonly EffectConfig[]; count: number; disabled?: boolean; onOpen: () => void }> = ({
  heading, owner, effects, count, disabled, onOpen,
}) => (
  <div className="flex flex-col gap-0.5">
    <Heading>{heading}</Heading>
    <div className="flex flex-col gap-px px-1.5">
      {Array.from({ length: count }, (_, i) => {
        const fx = effects[i];
        const name = fx ? effectDisplayName(fx) : 'Empty';
        return (
          <button
            key={fx?.id ?? i}
            type="button"
            disabled={disabled}
            onClick={onOpen}
            aria-label={`${owner}, ${heading.toLowerCase()} ${i + 1}: ${name}`}
            title={name}
            className={`h-4 px-1 flex items-center rounded-sm text-[10px] text-left disabled:opacity-40 disabled:cursor-not-allowed ${
              fx ? `bg-dark-bgActive ${fx.enabled ? 'text-text-primary' : 'text-text-muted line-through'}` : 'bg-dark-bgTertiary text-text-muted hover:bg-dark-bgHover'
            }`}
          >
            <span className="truncate">{fx ? name : ''}</span>
          </button>
        );
      })}
    </div>
  </div>
);

/** color: the channel's own colour for a channel strip; without one the meter keeps the theme colour. */
const Meter: React.FC<{ source: MeterSource; meters: MeterRegistry; color?: string }> = ({ source, meters, color }) => {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    meters.set(el, source);
    return () => { meters.delete(el); };
  }, [meters, source]);
  return (
    <div className="relative w-1.5 h-[120px] rounded-sm bg-dark-bg overflow-hidden" aria-hidden="true">
      <div ref={ref} data-testid="mixer-meter" className={`absolute inset-0 origin-bottom ${color ? '' : 'bg-accent-success'}`} style={{ transform: 'scaleY(0)', backgroundColor: color }} />
    </div>
  );
};

const MuteSolo: React.FC<{ owner: string; muted: boolean; soloed?: boolean; onMute: () => void; onSolo?: () => void }> = ({ owner, muted, soloed, onMute, onSolo }) => (
  <div className="flex gap-1 px-1.5">
    <Button size="sm" variant={muted ? 'danger' : 'default'} className="flex-1 !px-0 font-normal text-[10px]" aria-pressed={muted} aria-label={`Mute ${owner}`} onClick={onMute}>Mute</Button>
    {onSolo && (
      <Button size="sm" variant={soloed ? 'primary' : 'default'} className="flex-1 !px-0 font-normal text-[10px]" aria-pressed={soloed} aria-label={`Solo ${owner}`} onClick={onSolo}>Solo</Button>
    )}
  </div>
);

const DelayRow: React.FC<{ text: string }> = ({ text }) => (
  <div
    className="mx-1.5 px-1 h-4 flex items-center justify-between rounded-sm bg-dark-bg text-[10px] text-text-secondary"
    title={text === 'Unknown' ? 'An effect here has no measured delay, so it is not compensated' : 'Delay of the effects in this strip'}
  >
    <span>Delay</span>
    <span className={text === 'Unknown' ? 'text-accent-warning' : 'font-mono text-text-primary'}>{text}</span>
  </div>
);

const Strip: React.FC<{ label: string; bar: string; bus?: boolean; name: React.ReactNode; children: React.ReactNode }> = ({ label, bar, bus, name, children }) => (
  <section aria-label={label} className={`${STRIP_WIDTH} flex flex-col gap-1.5 pb-1.5 rounded border border-dark-border ${bus ? 'bg-dark-bgTertiary' : 'bg-dark-bgSecondary'}`}>
    <div className={`h-1 rounded-t-sm ${bar}`} />
    <div className="px-1.5 h-5 flex items-center gap-1 text-[11px] font-medium text-text-primary">{name}</div>
    {children}
  </section>
);

interface StripContext { meters: MeterRegistry; sampleRate: number; unit: DelayUnit; onOpenChain: (t: MixerChainTarget) => void }

const ChannelStrip: React.FC<StripContext & { index: number; name: string; routable: boolean }> = ({ index, name, routable, meters, sampleRate, unit, onOpenChain }) => {
  const channel = useMixerStore((s) => s.channels[index]);
  const groupOptions = useMixerStore(useShallow((s) => s.groups.map((g) => `${g.id}:${g.name}`)));
  const noSlot = useMixerStore((s) => s.channelsWithoutSlot.includes(index));
  const source = useMemo<MeterSource>(() => ({ kind: 'channel', index }), [index]);
  const ownColor = useTrackerStore((s) => s.patterns[s.currentPatternIndex]?.channels[index]?.color);
  // colorOf, not accentOf: a mixer channel meter always wears its channel colour (owner 2026-12-27).
  const meterColor = useChannelColorOf().colorOf(index, ownColor);
  const options = useMemo(() => [
    { value: 'master', label: 'Master' },
    ...groupOptions.map((o) => ({ value: o.slice(0, o.indexOf(':')), label: o.slice(o.indexOf(':') + 1) })),
  ], [groupOptions]);
  if (!channel) return null;
  const st = useMixerStore.getState();
  return (
    <Strip label={name} bar="bg-accent-primary" name={<span className="truncate" title={name}>{name}</span>}>
      <EffectSlots heading="Inserts" owner={name} effects={channel.insertEffects} count={Math.max(MAX_INSERT_EFFECTS, channel.insertEffects.length)} disabled={!routable} onOpen={() => onOpenChain({ kind: 'channel', channel: index })} />
      <div className="flex flex-col gap-0.5">
        <Heading>Sends</Heading>
        {channel.sendLevels.map((level, i) => {
          const letter = String.fromCharCode(65 + i);
          return (
            <div key={letter} className="flex items-center gap-1 px-1.5 text-[10px]">
              <span className="w-2 text-text-secondary">{letter}</span>
              <div className="flex-1 min-w-0">
                <Fader orientation="horizontal" fillWidth size="sm" value={level} min={0} max={1} disabled={!routable} title={`${name}, send ${letter}: ${percent(level)}`} onChange={(v) => st.setChannelSendLevel(index, i, v)} />
              </div>
              <span className="w-7 text-right font-mono text-text-primary">{Math.round(level * 100)}</span>
            </div>
          );
        })}
      </div>
      <div className="flex flex-col gap-0.5">
        <Heading>Output</Heading>
        <div className="px-1.5">
          <CustomSelect
            value={channel.outputGroup == null ? 'master' : String(channel.outputGroup)}
            options={options}
            onChange={(v) => st.setChannelOutput(index, v === 'master' ? null : Number(v))}
            disabled={!routable}
            className={SELECT_CLASS}
            title={`Output of ${name}`}
          />
        </div>
      </div>
      {noSlot && <p className="px-1.5 text-[10px] leading-tight text-accent-warning">No free path: inserts, sends and output have no effect</p>}
      <PanFader owner={name} pan={channel.pan} volume={channel.volume} onPan={(v) => st.setChannelPan(index, v)} onVolume={(v) => st.setChannelVolume(index, v)} source={source} meters={meters} meterColor={meterColor} />
      <MuteSolo owner={name} muted={channel.muted} soloed={channel.soloed} onMute={() => st.setChannelMute(index, !channel.muted)} onSolo={() => st.setChannelSolo(index, !channel.soloed)} />
      <DelayRow text={delayText(channel.insertEffects, sampleRate, unit)} />
    </Strip>
  );
};

const PanFader: React.FC<{ owner: string; pan: number; volume: number; onPan: (v: number) => void; onVolume: (v: number) => void; source: MeterSource; meters: MeterRegistry; meterColor?: string }> = ({ owner, pan, volume, onPan, onVolume, source, meters, meterColor }) => (
  <>
    <div className="flex justify-center">
      <Knob label="Pan" value={Math.round(pan * 100)} min={-100} max={100} bipolar defaultValue={0} size="sm" hideValue title={`Pan of ${owner}`} onChange={(v) => onPan(v / 100)} />
    </div>
    <div className="flex justify-center items-end gap-1.5">
      <Fader size="lg" value={volume} min={0} max={1} title={`Volume of ${owner}: ${percent(volume)}`} onChange={onVolume} />
      <Meter source={source} meters={meters} color={meterColor} />
    </div>
    <span className="text-center text-[10px] text-text-secondary">Volume <span className="font-mono text-text-primary">{percent(volume)}</span></span>
  </>
);

const GroupStrip: React.FC<StripContext & { id: number }> = ({ id, meters, sampleRate, unit, onOpenChain }) => {
  const group = useMixerStore((s) => s.groups.find((g) => g.id === id));
  const source = useMemo<MeterSource>(() => ({ kind: 'group', id }), [id]);
  if (!group) return null;
  const st = useMixerStore.getState();
  return (
    <Strip
      label={group.name}
      bar="bg-accent-secondary"
      bus
      name={<>
        <input
          value={group.name}
          onChange={(e) => st.updateGroup(id, { name: e.target.value })}
          aria-label="Group name"
          maxLength={24}
          className="flex-1 min-w-0 h-5 px-1 bg-dark-bg border border-dark-borderLight rounded text-[11px] text-text-primary focus:outline-none focus:ring-1 focus:ring-accent-primary"
        />
        <button type="button" onClick={() => st.removeGroup(id)} title="Remove the group; its channels go to the master" aria-label={`Remove ${group.name}`} className="text-text-muted hover:text-accent-error"><X size={12} /></button>
      </>}
    >
      <EffectSlots heading="Inserts" owner={group.name} effects={group.insertEffects} count={Math.max(MAX_INSERT_EFFECTS, group.insertEffects.length)} onOpen={() => onOpenChain({ kind: 'group', id })} />
      <div className="flex-1" />
      <PanFader owner={group.name} pan={group.pan} volume={group.volume} onPan={(v) => st.updateGroup(id, { pan: v })} onVolume={(v) => st.updateGroup(id, { volume: v })} source={source} meters={meters} />
      <MuteSolo owner={group.name} muted={group.muted} soloed={group.soloed} onMute={() => st.updateGroup(id, { muted: !group.muted })} onSolo={() => st.updateGroup(id, { soloed: !group.soloed })} />
      <DelayRow text={delayText(group.insertEffects, sampleRate, unit)} />
    </Strip>
  );
};

const SendStrip: React.FC<StripContext & { index: number }> = ({ index, sampleRate, unit, onOpenChain }) => {
  const bus = useMixerStore((s) => s.sendBuses[index]);
  if (!bus) return null;
  const st = useMixerStore.getState();
  return (
    <Strip label={bus.name} bar="bg-accent-highlight" bus name={<span className="truncate">{bus.name}</span>}>
      <EffectSlots heading="Effects" owner={bus.name} effects={bus.effects} count={Math.max(MAX_INSERT_EFFECTS, bus.effects.length)} onOpen={() => onOpenChain({ kind: 'send', bus: index })} />
      <div className="flex-1" />
      <div className="flex justify-center">
        <Fader size="lg" value={bus.volume} min={0} max={1} title={`Return volume of ${bus.name}: ${percent(bus.volume)}`} onChange={(v) => st.setSendBusVolume(index, v)} />
      </div>
      <span className="text-center text-[10px] text-text-secondary">Return <span className="font-mono text-text-primary">{percent(bus.volume)}</span></span>
      <MuteSolo owner={bus.name} muted={bus.muted} onMute={() => st.setSendBusMute(index, !bus.muted)} />
      <DelayRow text={delayText(bus.effects, sampleRate, unit)} />
    </Strip>
  );
};

const MASTER_SOURCE: MeterSource = { kind: 'master' };

const MasterStrip: React.FC<Pick<StripContext, 'meters'>> = ({ meters }) => {
  const effects = useAudioStore((s) => s.masterEffects);
  const volume = useAudioStore((s) => s.masterVolume);
  return (
    <Strip label="Master" bar="bg-dark-borderLight" bus name="Master">
      <EffectSlots heading="Effects" owner="Master" effects={effects} count={Math.max(MAX_INSERT_EFFECTS, effects.length)} onOpen={() => useUIStore.getState().openModal('masterFx')} />
      <div className="flex-1" />
      <div className="flex justify-center items-end gap-1.5">
        <Fader size="lg" value={volume} min={-60} max={0} title={`Master volume: ${volume.toFixed(1)} dB`} onChange={(v) => useAudioStore.getState().setMasterVolume(v)} />
        <Meter source={MASTER_SOURCE} meters={meters} />
      </div>
      <span className="text-center text-[10px] text-text-secondary">Volume <span className="font-mono text-text-primary">{volume.toFixed(1)} dB</span></span>
    </Strip>
  );
};

/** One frame loop for every meter; writes the DOM, never React state. */
function useMeterLoop(meters: MeterRegistry, channelCount: number): void {
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      try {
        const engine = getToneEngine();
        const levels = engine.getChannelLevels(channelCount);
        for (const [el, src] of meters) {
          const level = src.kind === 'channel' ? levels[src.index] : src.kind === 'group' ? engine.mixerGroupLevel(src.id) : engine.getMasterLevel();
          el.style.transform = `scaleY(${Math.min(1, Math.max(0, level || 0))})`;
        }
      } catch { /* the engine is not started yet */ }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [meters, channelCount]);
}

export const MixerPanel: React.FC = () => {
  const channelNames = useTrackerStore(useShallow((s) => (s.patterns[s.currentPatternIndex]?.channels ?? []).map((c, i) => c.name || `Channel ${i + 1}`)));
  const groupIds = useMixerStore(useShallow((s) => s.groups.map((g) => g.id)));
  const sendCount = useMixerStore((s) => s.sendBuses.length);
  const compensation = useMixerStore((s) => s.delayCompensation);
  const isolation = useChannelIsolation();
  const samplesIgnoreFader = !useFaderReachesSamples();
  const [unit, setUnit] = useState<DelayUnit>('ms');
  const [chain, setChain] = useState<MixerChainTarget | null>(null);
  const [meters] = useState<MeterRegistry>(() => new Map());
  const sampleRate = Tone.getContext().sampleRate;
  const total = useMixerStore((s) => (s.delayCompensation ? computeAlignment(s, sampleRate).mix : 0));
  useMeterLoop(meters, channelNames.length);
  const strip = { meters, sampleRate, unit, onOpenChain: setChain };

  return (
    <div className="flex flex-col bg-dark-bg border-t border-dark-border max-h-[45vh] max-sm:max-h-none">
      <div className="shrink-0 min-h-8 px-2 py-1 flex flex-wrap items-center gap-2 bg-dark-bgSecondary border-b border-dark-border text-[11px] text-text-secondary">
        <BottomPanelTitle>Mixer</BottomPanelTitle>
        <span className="font-medium text-text-primary">Mixer</span>
        <Button size="sm" className="font-normal" disabled={groupIds.length >= MAX_MIXER_GROUPS} onClick={() => useMixerStore.getState().addGroup()}>
          <Plus size={12} /> Add Group
        </Button>
        <span className="ml-2">Delay compensation</span>
        <Toggle label="Delay compensation" hideLabel size="sm" value={compensation} onChange={(v) => useMixerStore.getState().setDelayCompensation(v)} />
        <span title="How much later the whole song plays, so that every path lines up">
          Total <span className="font-mono text-text-primary">{!compensation ? 'Off' : unit === 'ms' ? `${(total * 1000).toFixed(1)} ms` : Math.round(total * sampleRate)}</span>
        </span>
        <TabStrip tabs={DELAY_UNITS} active={unit} onChange={setUnit} ariaLabel="Delay unit" dense />
        <BottomPanelClose panel="mixer" title="the mixer" className="max-sm:hidden" />
      </div>
      {!isolation.usable && (
        <p role="note" className="shrink-0 px-2 py-1 text-[11px] text-accent-warning">
          This song plays all its channels as one mix, so channel inserts, sends and output do not work with it.
        </p>
      )}
      {samplesIgnoreFader && (
        <p role="note" className="shrink-0 px-2 py-1 text-[11px] text-text-secondary">
          With this song, a channel's {isolation.usable ? 'volume reaches' : 'volume and pan reach'} its synths only. Samples follow mute and solo.
        </p>
      )}
      <div className="flex-1 min-h-0 overflow-auto p-2">
        <div className="flex gap-1 w-max min-w-full">
          {channelNames.map((name, i) => <ChannelStrip key={i} index={i} name={name} routable={isolation.usable} {...strip} />)}
          <div className="w-px mx-1 bg-dark-borderLight" />
          {groupIds.map((id) => <GroupStrip key={id} id={id} {...strip} />)}
          {Array.from({ length: sendCount }, (_, i) => <SendStrip key={i} index={i} {...strip} />)}
          <MasterStrip meters={meters} />
        </div>
      </div>
      {chain && <ChannelInsertEffectsModal isOpen onClose={() => setChain(null)} target={chain} />}
    </div>
  );
};

export const MixerDock: React.FC = () => {
  const { isPhone } = useResponsiveSafe();
  const open = useUIStore((s) => s.bottomPanel === 'mixer');
  const panel = (
    <ResponsivePanel id="mixer" title="Mixer" phone="sheet" order={80}>
      <MixerPanel />
    </ResponsivePanel>
  );
  if (isPhone) return panel;
  // The same glide as the Dub Deck: the panel slides up from the bottom edge.
  return <HeightGlide className="shrink-0">{open && panel}</HeightGlide>;
};
