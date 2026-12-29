/**
 * The mixer of a phone held sideways (owner 2026-12-29, "A: eight channels in sight"): one long fader per channel with
 * mute, solo and its effects. A swipe shows the next eight, then the groups; the master stays at the right. A tap on a
 * name opens pan, dub send, the sends and the output; a tap on Master opens the whole mixer.
 *
 * Held upright (`upright`, owner 2026-12-29, "A: five channels and the master") it is the same mixer with five channels
 * to a page over the tracker, above the tab bar: a row with the page chooser, "Whole mixer" and Close stands on top, and
 * mute and solo lie under each other, because half of a 65 px column is no target for a finger.
 */
import React, { useCallback, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { BottomSheet } from '@components/ui/BottomSheet';
import { Button } from '@components/ui/Button';
import { Fader } from '@components/controls/Fader';
import { Knob } from '@components/controls/Knob';
import { CustomSelect } from '@components/common/CustomSelect';
import { EffectsEditor } from '@components/effects/EffectsEditor';
import { useChannelIsolation } from '@/hooks/useChannelIsolation';
import { useChannelColorOf } from '@/hooks/useChannelColorOf';
import { useAudioStore } from '@stores/useAudioStore';
import { useMixerStore } from '@stores/useMixerStore';
import { useTrackerStore } from '@stores/useTrackerStore';
import { useUIStore } from '@stores/useUIStore';
import type { MixerChainTarget } from '@/lib/mixer/mixerRouting';
import { percent, SELECT_CLASS, useMeterLoop, type MeterRegistry, type MeterSource } from './mixerMeters';
import { Meter, SendList } from './mixerParts';

const CHANNELS_IN_SIGHT = 8;
const CHANNELS_IN_SIGHT_UPRIGHT = 5;
const MASTER: MeterSource = { kind: 'master' };
type Opened = { kind: 'channel'; index: number } | { kind: 'group'; id: number } | { kind: 'master' } | null;

interface ColumnProps {
  name: string;
  color?: string;
  volume: number;
  source: MeterSource;
  meters: MeterRegistry;
  effects: number;
  effectsDisabled?: boolean;
  muted: boolean;
  soloed: boolean;
  onVolume: (v: number) => void;
  onMute: () => void;
  onSolo: () => void;
  onName: () => void;
  onEffects: () => void;
  /** How many columns share the width of the strip. */
  inSight: number;
  /** Mute over solo: the column is too narrow for both side by side. */
  stacked: boolean;
}

const Column: React.FC<ColumnProps> = ({ name, color, volume, source, meters, effects, effectsDisabled, muted, soloed, onVolume, onMute, onSolo, onName, onEffects, inSight, stacked }) => (
  <section aria-label={name} className="flex h-full shrink-0 snap-start flex-col gap-1 border-r border-t-[3px] border-dark-border bg-dark-bgSecondary px-0.5 pb-1"
    style={{ width: `calc(100% / ${inSight})`, borderTopColor: color ?? 'var(--color-accent)' }}>
    <Button variant="ghost" size="sm" className="h-11 w-full shrink-0 !px-0.5 text-[11px]" aria-label={`${name}: pan, sends and output`} onClick={onName}>
      <span className="truncate">{name}</span>
    </Button>
    <div className="flex min-h-0 flex-1 items-stretch justify-center gap-1.5 py-3">
      <Fader size="touch" fillHeight value={volume} min={0} max={1} fillColor={color} title={`Volume of ${name}: ${percent(volume)}`} onChange={onVolume} />
      <Meter source={source} meters={meters} color={color} fill />
    </div>
    <div className={`flex shrink-0 ${stacked ? 'flex-col gap-1' : 'gap-0.5'}`}>
      <Button variant={muted ? 'danger' : 'default'} size="sm" className="h-11 min-w-0 flex-none basis-11 grow !px-0 text-xs" aria-pressed={muted} aria-label={`Mute ${name}`} onClick={onMute}>M</Button>
      <Button variant={soloed ? 'primary' : 'default'} size="sm" className="h-11 min-w-0 flex-none basis-11 grow !px-0 text-xs" aria-pressed={soloed} aria-label={`Solo ${name}`} onClick={onSolo}>S</Button>
    </div>
    <Button variant="default" size="sm" className="h-11 w-full shrink-0 !px-0 text-[11px]" disabled={effectsDisabled} aria-label={`Effects of ${name}: ${effects}`} onClick={onEffects}>
      FX <span className="font-mono">{effects}</span>
    </Button>
  </section>
);

interface StripProps { meters: MeterRegistry; onOpen: (o: Opened) => void; onChain: (t: MixerChainTarget) => void; inSight: number; stacked: boolean }

const ChannelColumn: React.FC<StripProps & { index: number; name: string; routable: boolean }> = ({ index, name, routable, meters, onOpen, onChain, inSight, stacked }) => {
  const channel = useMixerStore((s) => s.channels[index]);
  const source = useMemo<MeterSource>(() => ({ kind: 'channel', index }), [index]);
  const ownColor = useTrackerStore((s) => s.patterns[s.currentPatternIndex]?.channels[index]?.color);
  const color = useChannelColorOf().colorOf(index, ownColor);
  if (!channel) return null;
  const st = useMixerStore.getState();
  return (
    <Column inSight={inSight} stacked={stacked} name={name} color={color} volume={channel.volume} source={source} meters={meters} effects={channel.insertEffects.length} effectsDisabled={!routable}
      muted={channel.muted} soloed={channel.soloed} onVolume={(v) => st.setChannelVolume(index, v)}
      onMute={() => st.setChannelMute(index, !channel.muted)} onSolo={() => st.setChannelSolo(index, !channel.soloed)}
      onName={() => onOpen({ kind: 'channel', index })} onEffects={() => onChain({ kind: 'channel', channel: index })} />
  );
};

const GroupColumn: React.FC<StripProps & { id: number }> = ({ id, meters, onOpen, onChain, inSight, stacked }) => {
  const group = useMixerStore((s) => s.groups.find((g) => g.id === id));
  const source = useMemo<MeterSource>(() => ({ kind: 'group', id }), [id]);
  if (!group) return null;
  const st = useMixerStore.getState();
  return (
    <Column inSight={inSight} stacked={stacked} name={group.name} volume={group.volume} source={source} meters={meters} effects={group.insertEffects.length}
      muted={group.muted} soloed={group.soloed} onVolume={(v) => st.updateGroup(id, { volume: v })}
      onMute={() => st.updateGroup(id, { muted: !group.muted })} onSolo={() => st.updateGroup(id, { soloed: !group.soloed })}
      onName={() => onOpen({ kind: 'group', id })} onEffects={() => onChain({ kind: 'group', id })} />
  );
};

const PanKnob: React.FC<{ owner: string; pan: number; onPan: (v: number) => void }> = ({ owner, pan, onPan }) => (
  <Knob label="Pan" value={Math.round(pan * 100)} min={-100} max={100} bipolar defaultValue={0} size="lg" title={`Pan of ${owner}`} onChange={(v) => onPan(v / 100)} />
);

/** What does not fit in a column of a channel: pan, dub send, output, the six sends. */
const ChannelMore: React.FC<{ index: number; name: string; routable: boolean }> = ({ index, name, routable }) => {
  const channel = useMixerStore((s) => s.channels[index]);
  const groups = useMixerStore(useShallow((s) => s.groups.map((g) => `${g.id}:${g.name}`)));
  if (!channel) return null;
  const st = useMixerStore.getState();
  const options = [{ value: 'master', label: 'Master' }, ...groups.map((g) => ({ value: g.slice(0, g.indexOf(':')), label: g.slice(g.indexOf(':') + 1) }))];
  return (
    <div className="flex flex-wrap items-start justify-center gap-x-6 gap-y-3 p-3">
      <PanKnob owner={name} pan={channel.pan} onPan={(v) => st.setChannelPan(index, v)} />
      <Knob label="Dub send" value={Math.round(channel.dubSend * 100)} min={0} max={100} defaultValue={0} size="lg" title={`Dub send of ${name}`} onChange={(v) => st.setChannelDubSend(index, v / 100)} />
      <div className="flex min-w-[220px] max-w-[420px] flex-1 flex-col gap-3">
        <div className="flex items-center gap-2 text-[11px] text-text-secondary">
          <span className="shrink-0">Output</span>
          <CustomSelect value={channel.outputGroup == null ? 'master' : String(channel.outputGroup)} options={options} disabled={!routable}
            onChange={(v) => st.setChannelOutput(index, v === 'master' ? null : Number(v))} className={`${SELECT_CLASS} !h-11`} title={`Output of ${name}`} />
        </div>
        <SendList owner={name} levels={channel.sendLevels} disabled={!routable} touch onChange={(i, v) => st.setChannelSendLevel(index, i, v)} />
        {!routable && <p role="note" className="text-[11px] text-accent-warning">This song plays all its channels as one mix, so effects, sends and output do not work with it.</p>}
      </div>
    </div>
  );
};

const GroupMore: React.FC<{ id: number }> = ({ id }) => {
  const group = useMixerStore((s) => s.groups.find((g) => g.id === id));
  if (!group) return null;
  const st = useMixerStore.getState();
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-3 p-3">
      <PanKnob owner={group.name} pan={group.pan} onPan={(v) => st.updateGroup(id, { pan: v })} />
      <input value={group.name} maxLength={24} aria-label="Group name" onChange={(e) => st.updateGroup(id, { name: e.target.value })}
        className="h-11 min-w-[120px] max-w-[280px] flex-1 rounded border border-dark-borderLight bg-dark-bgTertiary px-2 text-base text-text-primary focus:outline-none focus:ring-1 focus:ring-accent-primary" />
      <Button variant="danger" className="h-11" title="Its channels go to the master" onClick={() => st.removeGroup(id)}>Remove group</Button>
    </div>
  );
};

export const SidewaysMixer: React.FC<{ fullMixer: React.ReactNode; upright?: boolean }> = ({ fullMixer, upright = false }) => {
  const names = useTrackerStore(useShallow((s) => (s.patterns[s.currentPatternIndex]?.channels ?? []).map((c, i) => c.name || `Channel ${i + 1}`)));
  const groups = useMixerStore(useShallow((s) => s.groups.map((g) => g.id)));
  const masterEffects = useAudioStore((s) => s.masterEffects.length);
  const masterVolume = useAudioStore((s) => s.masterVolume);
  const { usable } = useChannelIsolation();
  const [meters] = useState<MeterRegistry>(() => new Map());
  const [opened, setOpened] = useState<Opened>(null);
  const [chain, setChain] = useState<MixerChainTarget | null>(null);
  useMeterLoop(meters, names.length);
  const groupName = useMixerStore((s) => (opened?.kind === 'group' ? s.groups.find((g) => g.id === opened.id)?.name : undefined));
  const title = opened?.kind === 'channel' ? names[opened.index] : opened?.kind === 'group' ? groupName : 'Mixer';
  const inSight = upright ? CHANNELS_IN_SIGHT_UPRIGHT : CHANNELS_IN_SIGHT;
  const strip = { meters, onOpen: setOpened, onChain: setChain, inSight, stacked: upright };
  const close = () => useUIStore.getState().setBottomPanelOpen('mixer', false);

  // Upright: the chooser names the page in sight and goes to another one.
  const stripRef = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState('0');
  const pages = useMemo(() => {
    const list = Array.from({ length: Math.ceil(names.length / inSight) }, (_, p) => {
      const first = p * inSight + 1, last = Math.min(names.length, first + inSight - 1);
      return { value: String(p), label: first === last ? `Channel ${first}` : `Channels ${first} to ${last}` };
    });
    return groups.length > 0 ? [...list, { value: 'groups', label: 'Groups' }] : list;
  }, [names.length, groups.length, inSight]);
  const onScroll = useCallback(() => {
    const el = stripRef.current;
    if (!el || el.clientWidth === 0) return;
    const first = Math.round(el.scrollLeft / (el.clientWidth / inSight));
    const atEnd = el.scrollLeft + el.clientWidth >= el.scrollWidth - 2;
    setPage(groups.length > 0 && (first >= names.length || atEnd) ? 'groups' : String(atEnd ? Math.ceil(names.length / inSight) - 1 : Math.floor(first / inSight)));
  }, [inSight, names.length, groups.length]);
  const goTo = (value: string) => {
    const el = stripRef.current;
    setPage(value);
    if (!el) return;
    const column = el.clientWidth / inSight;
    el.scrollTo({ left: (value === 'groups' ? names.length : Number(value) * inSight) * column, behavior: 'smooth' });
  };

  const channels = (
    <div ref={stripRef} onScroll={upright ? onScroll : undefined} data-testid="sideways-channels" className="flex min-w-0 flex-1 snap-x overflow-x-auto overflow-y-hidden overscroll-x-contain">
      {names.map((name, i) => <ChannelColumn key={i} index={i} name={name} routable={usable} {...strip} />)}
      {groups.map((id) => <GroupColumn key={id} id={id} {...strip} />)}
    </div>
  );
  const masterFader = (
    <div className="flex min-h-0 flex-1 items-stretch justify-center gap-1.5 py-3">
      <Fader size="touch" fillHeight value={masterVolume} min={-60} max={0} title={`Master volume: ${masterVolume.toFixed(1)} dB`} onChange={(v) => useAudioStore.getState().setMasterVolume(v)} />
      <Meter source={MASTER} meters={meters} fill />
    </div>
  );
  const masterEffectsButton = (
    <Button variant="default" size="sm" className="h-11 w-full shrink-0 !px-0 text-[11px]" aria-label={`Effects of the master: ${masterEffects}`} onClick={() => useUIStore.getState().openModal('masterFx')}>
      FX <span className="font-mono">{masterEffects}</span>
    </Button>
  );
  const sheets = (
    <>
      <BottomSheet isOpen={opened !== null && (opened.kind !== 'group' || groupName !== undefined)} onClose={() => setOpened(null)} title={title}
        snapPoints={[0.96]} fitContent={upright && opened?.kind !== 'master'}>
        {opened?.kind === 'channel' && <ChannelMore index={opened.index} name={names[opened.index] ?? ''} routable={usable} />}
        {opened?.kind === 'group' && <GroupMore id={opened.id} />}
        {opened?.kind === 'master' && fullMixer}
      </BottomSheet>
      {chain && <EffectsEditor isOpen onClose={() => setChain(null)} target={chain} />}
    </>
  );

  if (upright) {
    // Over the tracker and above the tab bar, so the other views stay one tap away.
    return createPortal(
      <div data-upright-mixer-view className="safe-area-top fixed inset-x-0 top-0 bottom-[calc(var(--mobile-tab-bar-height)+env(safe-area-inset-bottom,0px))] z-40 flex flex-col bg-dark-bg">
        <div className="flex shrink-0 items-center gap-1 border-b border-dark-border bg-dark-bgSecondary px-1 py-1">
          <h2 className="min-w-0 flex-1 truncate pl-2 text-xs font-medium text-text-primary">Mixer</h2>
          {pages.length > 1 && (
            <CustomSelect value={page} options={pages} onChange={goTo} title="Channels in sight"
              className="h-11 shrink-0 rounded border border-dark-borderLight bg-dark-bgTertiary px-2 text-[11px] text-text-primary" />
          )}
          <Button variant="default" size="sm" className="h-11 shrink-0 !px-2 text-[11px]" onClick={() => setOpened({ kind: 'master' })}>Whole mixer</Button>
          <Button variant="default" size="sm" className="h-11 w-11 shrink-0 !p-0" aria-label="Close the mixer" onClick={close}><X size={18} /></Button>
        </div>
        <div className="flex min-h-0 flex-1">
          {channels}
          {/* As wide as a channel: six columns share the screen. */}
          <section aria-label="Master" className="flex shrink-0 flex-col gap-1 border-l border-t-[3px] border-dark-borderLight bg-dark-bgTertiary px-0.5 pb-1" style={{ width: `calc(100% / ${inSight + 1})` }}>
            <span className="flex h-11 shrink-0 items-center justify-center text-[11px] text-text-primary">Master</span>
            {masterFader}
            {/* Where a channel has mute and solo: the level in decibels. */}
            <span className="flex h-[92px] shrink-0 flex-col items-center justify-center text-[10px] text-text-muted">
              <span className="font-mono text-[11px] text-text-primary">{masterVolume.toFixed(1)}</span>dB
            </span>
            {masterEffectsButton}
          </section>
        </div>
        {sheets}
      </div>,
      document.body,
    );
  }

  // On the body: the bar and the keys of the tracker have layers of their own and would lie over it.
  return createPortal(
    <div data-sideways-mixer-view className="safe-area-bottom fixed inset-y-0 right-0 z-40 flex bg-dark-bg pr-[env(safe-area-inset-right)]" style={{ left: 'calc(48px + env(safe-area-inset-left))' }}>
      {channels}
      <section aria-label="Master" className="flex w-[72px] shrink-0 flex-col gap-1 border-l border-dark-borderLight bg-dark-bgTertiary px-1 pb-1">
        <Button variant="ghost" size="sm" className="mt-[3px] h-11 w-full shrink-0 !px-0 text-[11px]" aria-label="Close the mixer" onClick={close}><X size={18} /></Button>
        {masterFader}
        <Button variant="default" size="sm" className="h-11 w-full shrink-0 !px-0 text-[11px]" aria-label="Master: the whole mixer" onClick={() => setOpened({ kind: 'master' })}>Master</Button>
        {masterEffectsButton}
      </section>
      {sheets}
    </div>,
    document.body,
  );
};
