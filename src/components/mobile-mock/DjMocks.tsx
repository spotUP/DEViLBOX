/** DJ mockup: both decks always on screen. Mock code: demo state only. */
import React, { useState } from 'react';
import { Play } from 'lucide-react';
import { TabStrip } from '@components/ui/TabStrip';
import { DemoFader, DemoKnob } from '@components/drafts/draftParts';
import { TopBar, TouchButton, Waveform, useForm } from './mockParts';

interface DeckInfo { id: 'A' | 'B'; title: string; artist: string; bpm: string; tone: 'primary' | 'highlight' }
const DECKS: Record<'A' | 'B', DeckInfo> = {
  A: { id: 'A', title: 'Stardust Memories', artist: 'Jester / Sanity', bpm: '125.0', tone: 'primary' },
  B: { id: 'B', title: 'Enigma', artist: 'Tip and Firefox', bpm: '124.2', tone: 'highlight' },
};

const DeckHeader: React.FC<{ deck: DeckInfo }> = ({ deck }) => (
  <div className="flex items-center gap-2 min-w-0">
    <span className={`shrink-0 w-6 h-6 rounded-sm flex items-center justify-center text-[11px] text-text-inverse ${deck.tone === 'primary' ? 'bg-accent-primary' : 'bg-accent-highlight'}`}>{deck.id}</span>
    <div className="min-w-0 flex-1">
      <div className="truncate text-xs text-text-primary">{deck.title}</div>
      <div className="truncate text-[11px] text-text-secondary">{deck.artist}</div>
    </div>
    <div className="shrink-0 text-right font-mono text-xs text-text-primary">{deck.bpm}<div className="text-[10px] text-text-muted">-1:42</div></div>
  </div>
);

const DeckButtons: React.FC<{ deck: DeckInfo }> = ({ deck }) => {
  const [playing, setPlaying] = useState(deck.id === 'A');
  const [sync, setSync] = useState(false);
  return (
    <div className="flex gap-1">
      <TouchButton className="flex-1">Cue</TouchButton>
      <TouchButton className="flex-1" latched={playing} onClick={() => setPlaying((p) => !p)} icon={<Play size={16} />}>{playing ? 'Pause' : 'Play'}</TouchButton>
      <TouchButton className="flex-1" latched={sync} onClick={() => setSync((s) => !s)}>Sync</TouchButton>
    </div>
  );
};

const HotCues: React.FC<{ columns: 4 | 8 }> = ({ columns }) => (
  <div className={`grid gap-1 ${columns === 8 ? 'grid-cols-8' : 'grid-cols-4'}`}>
    {Array.from({ length: 8 }, (_, i) => <TouchButton key={i} className="font-mono !px-0" selected={i < 3}>{i + 1}</TouchButton>)}
  </div>
);

const LoopAndPitch: React.FC = () => (
  <>
    <div className="flex gap-1">
      {['Loop 4', 'Loop 8', 'Halve', 'Double'].map((l) => <TouchButton key={l} className="flex-1 !px-1">{l}</TouchButton>)}
    </div>
    <div className="flex items-center gap-2">
      <span className="text-[10px] text-text-secondary">Pitch</span>
      <div className="flex-1 min-w-0"><DemoFader initial={0.5} min={0} max={1} orientation="horizontal" fillWidth /></div>
      <TouchButton>Key lock</TouchButton>
    </div>
  </>
);

const EQ_KNOBS = ['High', 'Mid', 'Low', 'Filter'];
const EqKnobs: React.FC<{ volume?: boolean }> = ({ volume }) => (
  <>
    {EQ_KNOBS.map((l) => <DemoKnob key={l} initial={0.5} min={0} max={1} label={l} size="md" bipolar={l === 'Filter'} />)}
    {volume && <DemoKnob initial={0.8} min={0} max={1} label="Volume" size="md" />}
  </>
);

type DeckTab = 'cues' | 'eq' | 'loop';
const PHONE_TABS: ReadonlyArray<{ id: DeckTab; label: string }> = [{ id: 'cues', label: 'Hot cues' }, { id: 'eq', label: 'Equalizer' }, { id: 'loop', label: 'Loop and pitch' }];

/**
 * A whole deck. `full` (tablet) shows every control at once. `phone` keeps header, waveform and
 * transport in view and puts the rest behind three tabs of the deck's own, so nothing is dropped.
 * `withEq` is off in landscape, where the equalizer sits in the centre mixer.
 */
const Deck: React.FC<{ deck: DeckInfo; size: 'phone' | 'full'; withEq?: boolean; className?: string }> = ({ deck, size, withEq = true, className = '' }) => {
  const [tab, setTab] = useState<DeckTab>('cues');
  const tabs = withEq ? PHONE_TABS : PHONE_TABS.filter((t) => t.id !== 'eq');
  return (
    <section aria-label={`Deck ${deck.id}`} className={`min-w-0 min-h-0 p-2 flex flex-col gap-2 bg-dark-bgSecondary ${className}`}>
      <DeckHeader deck={deck} />
      <Waveform seed={deck.id === 'A' ? 1 : 2} tone={deck.tone} className={size === 'full' ? 'flex-1 min-h-[56px]' : 'h-14 shrink-0'} />
      <DeckButtons deck={deck} />
      {size === 'full' ? <><HotCues columns={4} /><LoopAndPitch /></> : (
        <>
          <TabStrip tabs={tabs} active={tab} onChange={setTab} ariaLabel={`Deck ${deck.id} controls`} tabHeight={44} />
          {tab === 'cues' && <HotCues columns={withEq ? 8 : 4} />}
          {tab === 'eq' && <div className="flex justify-around"><EqKnobs volume /></div>}
          {tab === 'loop' && <LoopAndPitch />}
        </>
      )}
    </section>
  );
};

const EqColumn: React.FC<{ label: string; grid: boolean }> = ({ label, grid }) => (
  <div className={grid ? 'grid grid-cols-2 gap-x-2 gap-y-1 content-center' : 'flex flex-col items-center gap-1'} aria-label={`Equalizer ${label}`}><EqKnobs /></div>
);

const Crossfader: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div className={`shrink-0 px-3 py-2 flex items-center gap-2 bg-dark-bgSecondary ${className}`}>
    <span className="text-[11px] text-text-secondary">A</span>
    <div className="flex-1 min-w-0"><DemoFader initial={0.5} min={0} max={1} orientation="horizontal" fillWidth /></div>
    <span className="text-[11px] text-text-secondary">B</span>
  </div>
);

/** The centre mixer of the wide layouts: equalizer and filter per deck (56 px knobs, two by two when short), two volume faders, crossfader. */
const CentreMixer: React.FC<{ short: boolean; className?: string }> = ({ short, className = '' }) => (
  <section aria-label="Mixer" className={`shrink-0 flex flex-col bg-dark-bgSecondary border-x border-dark-border ${className}`}>
    <div className="flex-1 min-h-0 p-2 flex justify-center gap-3 overflow-y-auto">
      <EqColumn label="deck A" grid={short} />
      <div className="flex gap-3 items-stretch"><DemoFader initial={0.8} min={0} max={1} fillHeight /><DemoFader initial={0.8} min={0} max={1} fillHeight /></div>
      <EqColumn label="deck B" grid={short} />
    </div>
    <Crossfader className="border-t border-dark-border" />
  </section>
);

/** DJ: both decks always on screen. Stacked on a phone in portrait; deck, mixer, deck when wide. */
export const DjBothDecks: React.FC = () => {
  const form = useForm();
  if (form === 'phonePortrait') {
    return (
      <div className="h-full flex flex-col">
        <TopBar title="DJ" />
        <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-px bg-dark-border">
          <Deck deck={DECKS.A} size="phone" />
          <Deck deck={DECKS.B} size="phone" className="flex-1" />
        </div>
        <Crossfader className="border-t border-dark-border" />
      </div>
    );
  }
  const short = form === 'phoneLandscape';
  return (
    <div className="h-full flex flex-col">
      {!short && <TopBar title="DJ" />}
      <div className="flex-1 min-h-0 flex">
        <Deck deck={DECKS.A} size={short ? 'phone' : 'full'} withEq={false} className="flex-1 overflow-y-auto" />
        <CentreMixer short={short} className={short ? 'w-[372px]' : form === 'tabletLandscape' ? 'w-[340px]' : 'w-[280px]'} />
        <Deck deck={DECKS.B} size={short ? 'phone' : 'full'} withEq={false} className="flex-1 overflow-y-auto" />
      </div>
    </div>
  );
};
