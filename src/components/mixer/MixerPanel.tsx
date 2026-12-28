/**
 * Mixer panel (GF-3, layout A): every insert and send in the strip, then the
 * groups, the send returns and the master. Docked under the pattern editor, a
 * sheet on a phone. Presentation only; useMixerStore does the work.
 *
 * Fit (owner 2026-12-28, 16 channels: "neither dub deck nor mixer fit on the screen"; measured with the AI and
 * instrument panels open: editor column 1116 x 716, panel cap 380, strip row 332, strip content 413; the cap is 444 since the page measure of the same day):
 * - Height: the panel takes at most BOTTOM_PANEL_MAX_HEIGHT and the strips are as high as the panel. The six
 *   sends stand beside the fader, with Mute and Solo under them and Pan over the fader, so the tallest block of
 *   the strip is used twice. A channel strip needs about 299px with no insert (bar 4, name 20, heading 15, one
 *   insert row 16, Output 41, fader block 136, volume 15, delay 16, eight gaps of 4, edge 4; calculated from
 *   the class sizes of the standard theme) against 340px in the 380px panel (header 32, padding 8). Spare
 *   height goes to the fader; when the panel is lower only the insert list gives way and scrolls inside.
 * - Width: the channels and groups scroll sideways; the six send returns are rows of one block and stay in view
 *   at the right with the master. In a 1116px column that leaves five channels of 144px, in 1768px nine. In a
 *   column under 700px the two pinned blocks would take most of it, so everything scrolls together.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import * as Tone from 'tone';
import { Button } from '@components/ui/Button';
import { BOTTOM_PANEL_BAR, BOTTOM_PANEL_MAX_HEIGHT, BottomPanelClose, BottomPanelMoreBelow, BottomPanelTitle } from '@components/ui/BottomPanel';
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
/**
 * The least height of a strip: a channel strip with one insert row and its fader block at 136px (bar 4, name 20,
 * heading 15, insert row 16, Output 41, fader block 136, volume 15, delay 16, seven gaps of 4, edge 6).
 */
export const STRIP_MIN_HEIGHT = 'min-h-[297px]';
const percent = (v: number) => `${Math.round(v * 100)}%`;

function delayText(chain: readonly EffectConfig[], sampleRate: number, unit: DelayUnit): string {
  const { seconds, unknown } = chainLatency(chain, sampleRate);
  if (unknown) return 'Unknown';
  return unit === 'ms' ? `${(seconds * 1000).toFixed(1)} ms` : `${Math.round(seconds * sampleRate)}`;
}

const Heading: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <span className="px-1.5 text-[10px] text-text-secondary">{children}</span>
);

/** The send levels of a channel strip, drawn beside its fader. */
interface SendRows { levels: readonly number[]; onChange: (send: number, level: number) => void }

/**
 * The inserts of one strip: an insert is a numbered name on a raised row and opens the effect window (add,
 * remove, reorder there); the Add row is the next free slot. Heading and list are direct children of the strip
 * (`contents`), so the list alone can give way. bare: no heading and no side padding, for a send return row;
 * there the inserts share ONE line (the name gives way, the number stays, the title holds the name), so a
 * return is the same height with eight effects as with none: one per line made 445px of returns in 312px.
 */
const Inserts: React.FC<{ noun: 'insert' | 'effect'; owner: string; effects: readonly EffectConfig[]; disabled?: boolean; bare?: boolean; onOpen: () => void }> = ({
  noun, owner, effects, disabled, bare, onOpen,
}) => {
  const row = 'shrink-0 h-4 px-1 flex items-center gap-1 rounded-sm text-[10px] text-left disabled:opacity-40 disabled:cursor-not-allowed';
  return (
    <div className="contents">
      {!bare && <Heading>{noun === 'insert' ? 'Inserts' : 'Effects'}</Heading>}
      <div data-testid="mixer-insert-list" className={bare ? 'h-4 flex gap-px' : 'shrink min-h-4 overflow-y-auto flex flex-col gap-px px-1.5'}>
        {effects.map((fx, i) => {
          const name = effectDisplayName(fx);
          return (
            <button
              key={fx.id}
              type="button"
              disabled={disabled}
              onClick={onOpen}
              aria-label={`${owner}, ${noun}s ${i + 1}: ${name}`}
              title={name}
              className={`${row} ${bare ? 'flex-1 min-w-0 !px-0.5' : ''} bg-dark-bgActive ${fx.enabled ? 'text-text-primary' : 'text-text-muted line-through'}`}
            >
              <span className="font-mono text-text-muted">{i + 1}</span>
              <span className="truncate">{name}</span>
            </button>
          );
        })}
        {effects.length < MAX_INSERT_EFFECTS && (
          <button
            type="button"
            disabled={disabled}
            onClick={onOpen}
            aria-label={`${owner}, add ${noun}`}
            title={`Add an ${noun}`}
            className={`${row} ${bare && effects.length > 0 ? '' : 'flex-1 min-w-0'} bg-dark-bgTertiary text-text-muted hover:bg-dark-bgHover`}
          >
            <Plus size={10} className="shrink-0" />
            {!(bare && effects.length > 0) && <span className="truncate">{noun === 'insert' ? 'Add Insert' : 'Add Effect'}</span>}
          </button>
        )}
      </div>
    </div>
  );
};

/** The six sends of a channel: a letter in the send colour, its level fader and the level in percent. */
const SendList: React.FC<SendRows & { owner: string; disabled?: boolean }> = ({ owner, levels, onChange, disabled }) => (
  <div data-testid="mixer-send-list" className="shrink-0 flex flex-col gap-px">
    <span className="text-[10px] text-text-secondary">Sends</span>
    {levels.map((level, i) => {
      const letter = String.fromCharCode(65 + i);
      return (
        <div key={letter} className="flex items-center gap-1 text-[10px]">
          <span className="w-2 shrink-0 text-accent-highlight" title={`Send ${letter}`}>{letter}</span>
          <div className="flex-1 min-w-0">
            <Fader orientation="horizontal" fillWidth size="sm" value={level} min={0} max={1} disabled={disabled} title={`${owner}, send ${letter}: ${percent(level)}`} onChange={(v) => onChange(i, v)} />
          </div>
          <span className="w-6 shrink-0 text-right font-mono text-text-primary">{Math.round(level * 100)}</span>
        </div>
      );
    })}
  </div>
);

/** color: the channel's own colour for a channel strip; without one the meter keeps the theme colour. */
const Meter: React.FC<{ source: MeterSource; meters: MeterRegistry; color?: string; fill?: boolean }> = ({ source, meters, color, fill }) => {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    meters.set(el, source);
    return () => { meters.delete(el); };
  }, [meters, source]);
  return (
    <div className={`relative w-1.5 rounded-sm bg-dark-bg overflow-hidden ${fill ? '' : 'h-[120px]'}`} aria-hidden="true">
      <div ref={ref} data-testid="mixer-meter" className={`absolute inset-0 origin-bottom ${color ? '' : 'bg-accent-success'}`} style={{ transform: 'scaleY(0)', backgroundColor: color }} />
    </div>
  );
};

/** stacked: one button under the other (a strip with no sends); else side by side under the sends. */
const MuteSolo: React.FC<{ owner: string; muted: boolean; soloed?: boolean; stacked?: boolean; onMute: () => void; onSolo?: () => void }> = ({ owner, muted, soloed, stacked, onMute, onSolo }) => {
  const button = `${stacked ? 'w-full' : 'flex-1'} !px-0 font-normal text-[10px]`;
  return (
    <div className={stacked ? 'flex flex-col gap-1' : 'flex gap-1'}>
      <Button size="sm" variant={muted ? 'danger' : 'default'} className={button} aria-pressed={muted} aria-label={`Mute ${owner}`} onClick={onMute}>Mute</Button>
      {onSolo && (
        <Button size="sm" variant={soloed ? 'primary' : 'default'} className={button} aria-pressed={soloed} aria-label={`Solo ${owner}`} onClick={onSolo}>Solo</Button>
      )}
    </div>
  );
};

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
  <section aria-label={label} className={`${STRIP_WIDTH} flex flex-col gap-1 pb-1 rounded border border-dark-border ${bus ? 'bg-dark-bgTertiary' : 'bg-dark-bgSecondary'}`}>
    <div className={`shrink-0 h-1 rounded-t-sm ${bar}`} />
    <div className="shrink-0 px-1.5 h-5 flex items-center gap-1 text-[11px] font-medium text-text-primary">{name}</div>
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
      <Inserts noun="insert" owner={name} effects={channel.insertEffects} disabled={!routable} onOpen={() => onOpenChain({ kind: 'channel', channel: index })} />
      <div className="shrink-0 flex flex-col gap-0.5">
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
      {noSlot && <p className="shrink-0 px-1.5 text-[10px] leading-tight text-accent-warning">No free path: inserts, sends and output have no effect</p>}
      <PanFader owner={name} pan={channel.pan} volume={channel.volume} onPan={(v) => st.setChannelPan(index, v)} onVolume={(v) => st.setChannelVolume(index, v)} source={source} meters={meters} meterColor={meterColor}
        sends={{ levels: channel.sendLevels, onChange: (i, v) => st.setChannelSendLevel(index, i, v) }} disabled={!routable}
        muted={channel.muted} soloed={channel.soloed} onMute={() => st.setChannelMute(index, !channel.muted)} onSolo={() => st.setChannelSolo(index, !channel.soloed)} />
      <DelayRow text={delayText(channel.insertEffects, sampleRate, unit)} />
    </Strip>
  );
};

/**
 * The tallest block of a strip, used twice: Pan over the fader and its meter at the left, the sends with Mute and
 * Solo under them at the right. It takes the spare height of the strip, so the fader is as long as the panel allows.
 */
const PanFader: React.FC<{ owner: string; pan: number; volume: number; onPan: (v: number) => void; onVolume: (v: number) => void; source: MeterSource; meters: MeterRegistry; meterColor?: string; sends?: SendRows; disabled?: boolean; muted: boolean; soloed: boolean; onMute: () => void; onSolo: () => void }> = ({
  owner, pan, volume, onPan, onVolume, source, meters, meterColor, sends, disabled, muted, soloed, onMute, onSolo,
}) => (
  <>
    <div data-testid="mixer-fader-block" className="flex-1 min-h-[136px] px-1.5 flex items-stretch gap-1.5">
      <div className="shrink-0 w-10 flex flex-col items-center gap-1">
        <Knob label="Pan" value={Math.round(pan * 100)} min={-100} max={100} bipolar defaultValue={0} size="sm" hideValue title={`Pan of ${owner}`} onChange={(v) => onPan(v / 100)} />
        <div className="flex-1 min-h-0 flex items-stretch gap-1.5">
          <Fader size="lg" fillHeight value={volume} min={0} max={1} title={`Volume of ${owner}: ${percent(volume)}`} onChange={onVolume} />
          <Meter source={source} meters={meters} color={meterColor} fill />
        </div>
      </div>
      <div className={`flex-1 min-w-0 flex flex-col gap-1 ${sends ? 'justify-between' : 'justify-end'}`}>
        {sends && <SendList owner={owner} {...sends} disabled={disabled} />}
        <MuteSolo stacked={!sends} owner={owner} muted={muted} soloed={soloed} onMute={onMute} onSolo={onSolo} />
      </div>
    </div>
    <span className="shrink-0 text-center text-[10px] text-text-secondary">Volume <span className="font-mono text-text-primary">{percent(volume)}</span></span>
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
      <Inserts noun="insert" owner={group.name} effects={group.insertEffects} onOpen={() => onOpenChain({ kind: 'group', id })} />
      <PanFader owner={group.name} pan={group.pan} volume={group.volume} onPan={(v) => st.updateGroup(id, { pan: v })} onVolume={(v) => st.updateGroup(id, { volume: v })} source={source} meters={meters}
        muted={group.muted} soloed={group.soloed} onMute={() => st.updateGroup(id, { muted: !group.muted })} onSolo={() => st.updateGroup(id, { soloed: !group.soloed })} />
      <DelayRow text={delayText(group.insertEffects, sampleRate, unit)} />
    </Strip>
  );
};

/** One send return: a row of the Send Returns block, with the same parts a return strip had. */
const SendReturn: React.FC<StripContext & { index: number }> = ({ index, sampleRate, unit, onOpenChain }) => {
  const bus = useMixerStore((s) => s.sendBuses[index]);
  if (!bus) return null;
  const st = useMixerStore.getState();
  const delay = delayText(bus.effects, sampleRate, unit);
  return (
    <section aria-label={bus.name} className="shrink-0 px-1.5 py-0.5 flex flex-col gap-0.5 border-t border-dark-border">
      <div className="flex items-center gap-1.5 text-[10px]">
        <span className="w-14 shrink-0 truncate text-[11px] font-medium text-accent-highlight" title={bus.name}>{bus.name}</span>
        <div className="flex-1 min-w-0">
          <Fader orientation="horizontal" fillWidth size="sm" value={bus.volume} min={0} max={1} title={`Return volume of ${bus.name}: ${percent(bus.volume)}`} onChange={(v) => st.setSendBusVolume(index, v)} />
        </div>
        <span className="w-9 shrink-0 text-right font-mono text-text-primary">{percent(bus.volume)}</span>
        <Button size="sm" variant={bus.muted ? 'danger' : 'default'} className="w-10 shrink-0 !px-0 font-normal text-[10px]" aria-pressed={bus.muted} aria-label={`Mute ${bus.name}`} onClick={() => st.setSendBusMute(index, !bus.muted)}>Mute</Button>
      </div>
      <div className="flex items-start gap-1.5">
        <div className="flex-1 min-w-0 flex flex-col gap-px">
          <Inserts bare noun="effect" owner={bus.name} effects={bus.effects} onOpen={() => onOpenChain({ kind: 'send', bus: index })} />
        </div>
        <span
          className={`w-16 shrink-0 text-right text-[10px] ${delay === 'Unknown' ? 'text-accent-warning' : 'font-mono text-text-primary'}`}
          title={delay === 'Unknown' ? 'An effect here has no measured delay, so it is not compensated' : 'Delay of the effects in this send'}
        >{delay}</span>
      </div>
    </section>
  );
};

/**
 * Wide enough for an effect name of 12 letters beside the delay (212 - 12 edge - 64 delay - 6 gap = 130px for
 * number and name, 96px of it the name in the bitmap looks). 288px left four channels in a 1116px column.
 * A width with min-w-0, not a basis: the names of the effects on one line are counted whole in the smallest
 * width of the block, and with a basis alone it was 388px wide with the effects of Duty Cycle (measured).
 */
export const RETURNS_WIDTH = 'w-[212px] min-w-0 shrink-0';

/** The six send returns as rows of one block, so they stay in view beside the master. */
const SendReturns: React.FC<StripContext & { count: number }> = ({ count, ...strip }) => (
  <section aria-label="Send Returns" className={`${RETURNS_WIDTH} min-h-0 flex flex-col rounded border border-dark-border bg-dark-bgTertiary`}>
    <div className="shrink-0 h-1 rounded-t-sm bg-accent-highlight" />
    <div className="shrink-0 px-1.5 h-5 flex items-center text-[11px] font-medium text-text-primary">Send Returns</div>
    <div data-testid="mixer-return-list" className="flex-1 min-h-0 flex flex-col">
      {Array.from({ length: count }, (_, i) => <SendReturn key={i} index={i} {...strip} />)}
    </div>
  </section>
);

const MASTER_SOURCE: MeterSource = { kind: 'master' };

const MasterStrip: React.FC<Pick<StripContext, 'meters'>> = ({ meters }) => {
  const effects = useAudioStore((s) => s.masterEffects);
  const volume = useAudioStore((s) => s.masterVolume);
  return (
    <Strip label="Master" bar="bg-dark-borderLight" bus name="Master">
      <Inserts noun="effect" owner="Master" effects={effects} onOpen={() => useUIStore.getState().openModal('masterFx')} />
      <div className="flex-1" />
      <div className="shrink-0 flex justify-center items-end gap-1.5">
        <Fader size="lg" value={volume} min={-60} max={0} title={`Master volume: ${volume.toFixed(1)} dB`} onChange={(v) => useAudioStore.getState().setMasterVolume(v)} />
        <Meter source={MASTER_SOURCE} meters={meters} />
      </div>
      <span className="shrink-0 text-center text-[10px] text-text-secondary">Volume <span className="font-mono text-text-primary">{volume.toFixed(1)} dB</span></span>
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
    <div data-testid="mixer-panel" className={`flex flex-col bg-dark-bg border-t border-dark-border ${BOTTOM_PANEL_MAX_HEIGHT} max-sm:max-h-none`}>
      <div className={BOTTOM_PANEL_BAR}>
        {/* The phone sheet has its own title row. */}
        <span className="max-sm:hidden"><BottomPanelTitle>Mixer</BottomPanelTitle></span>
        <Button size="sm" className="shrink-0 font-normal whitespace-nowrap" disabled={groupIds.length >= MAX_MIXER_GROUPS} onClick={() => useMixerStore.getState().addGroup()}>
          <Plus size={12} /> Add Group
        </Button>
        {/* This caption gives way first (it asks for 3rem and grows to its text), so the bar wraps only when the
            controls themselves do not fit: a second line takes 28px from the strips. */}
        <span className="sm:ml-2 flex-1 min-w-[3rem] max-w-max truncate" title="Delay compensation">Delay compensation</span>
        <Toggle label="Delay compensation" hideLabel size="sm" value={compensation} onChange={(v) => useMixerStore.getState().setDelayCompensation(v)} />
        <span className="shrink-0 whitespace-nowrap" title="How much later the whole song plays, so that every path lines up">
          Total <span className="font-mono text-text-primary">{!compensation ? 'Off' : unit === 'ms' ? `${(total * 1000).toFixed(1)} ms` : Math.round(total * sampleRate)}</span>
        </span>
        <TabStrip tabs={DELAY_UNITS} active={unit} onChange={setUnit} ariaLabel="Delay unit" dense />
        <BottomPanelClose panel="mixer" title="the mixer" className="shrink-0 max-sm:hidden" corner />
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
      {/* The strips are as high as this row. In an editor column of 700px or more (a container query on the
          column, not the window: side panels narrow the column, not the window) the channels scroll between the
          left edge and the returns and master; in a narrower one, and in the phone sheet, all scroll together. */}
      {/* Height: a strip never gets lower than STRIP_MIN_HEIGHT. A panel lower than that scrolls up and down as
          one (this row), and BottomPanelMoreBelow shows that there is more; before, the strips were squeezed to
          the panel and their faders ran out under its edge. */}
      <div data-testid="mixer-strips" className="flex-1 min-h-0 p-1 flex gap-1 overflow-auto [@container(min-width:700px)]:overflow-x-hidden">
        <div data-testid="mixer-channels" className={`flex-none flex gap-1 ${STRIP_MIN_HEIGHT} [@container(min-width:700px)]:flex-1 [@container(min-width:700px)]:min-w-0 [@container(min-width:700px)]:overflow-x-auto [@container(min-width:700px)]:overflow-y-hidden`}>
          {channelNames.map((name, i) => <ChannelStrip key={i} index={i} name={name} routable={isolation.usable} {...strip} />)}
          {groupIds.length > 0 && <div className="shrink-0 w-px mx-1 bg-dark-borderLight" />}
          {groupIds.map((id) => <GroupStrip key={id} id={id} {...strip} />)}
        </div>
        <div data-testid="mixer-pinned" className={`shrink-0 flex gap-1 ${STRIP_MIN_HEIGHT}`}>
          <SendReturns count={sendCount} {...strip} />
          <MasterStrip meters={meters} />
        </div>
      </div>
      <BottomPanelMoreBelow after />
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
