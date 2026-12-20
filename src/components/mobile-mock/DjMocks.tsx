/** DJ mockups, two alternatives. Mock code: demo state only. */
import React, { useState } from 'react';
import { Play } from 'lucide-react';
import { TabStrip } from '@components/ui/TabStrip';
import { DemoFader, DemoKnob } from '@components/drafts/draftParts';
import { IconButton, TopBar, TouchButton, Waveform, isPhoneForm, useForm } from './mockParts';

interface DeckInfo { id: 'A' | 'B'; title: string; artist: string; bpm: string; tone: 'primary' | 'secondary' }
const DECKS: Record<'A' | 'B', DeckInfo> = {
  A: { id: 'A', title: 'Stardust Memories', artist: 'Jester / Sanity', bpm: '125.0', tone: 'primary' },
  B: { id: 'B', title: 'Enigma', artist: 'Tip and Firefox', bpm: '124.2', tone: 'secondary' },
};

const DeckHeader: React.FC<{ deck: DeckInfo }> = ({ deck }) => (
  <div className="flex items-center gap-2 min-w-0">
    <span className={`shrink-0 w-6 h-6 rounded-sm flex items-center justify-center text-[11px] text-text-inverse ${deck.tone === 'primary' ? 'bg-accent-primary' : 'bg-accent-secondary'}`}>{deck.id}</span>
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

/** A whole deck. `size` picks how much of it shows; nothing is dropped on a tablet. */
const Deck: React.FC<{ deck: DeckInfo; size: 'compact' | 'full'; className?: string }> = ({ deck, size, className = '' }) => (
  <section aria-label={`Deck ${deck.id}`} className={`min-w-0 min-h-0 p-2 flex flex-col gap-2 bg-dark-bgSecondary ${className}`}>
    <DeckHeader deck={deck} />
    <Waveform seed={deck.id === 'A' ? 1 : 2} tone={deck.tone} className={size === 'full' ? 'flex-1 min-h-[56px]' : 'h-14 shrink-0'} />
    <DeckButtons deck={deck} />
    {size === 'full' && (
      <>
        <HotCues columns={4} />
        <div className="flex gap-1">
          {['Loop 4', 'Loop 8', 'Halve', 'Double'].map((l) => <TouchButton key={l} className="flex-1 !px-1">{l}</TouchButton>)}
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[10px] text-text-secondary">Pitch</span>
          <div className="flex-1 min-w-0"><DemoFader initial={0.5} min={0} max={1} orientation="horizontal" fillWidth /></div>
          <TouchButton>Key lock</TouchButton>
        </div>
      </>
    )}
  </section>
);

const EqColumn: React.FC<{ label: string; size: 'sm' | 'md' }> = ({ label, size }) => (
  <div className="flex flex-col items-center gap-1" aria-label={`Equalizer ${label}`}>
    <DemoKnob initial={0.5} min={0} max={1} label="High" size={size} />
    <DemoKnob initial={0.5} min={0} max={1} label="Mid" size={size} />
    <DemoKnob initial={0.5} min={0} max={1} label="Low" size={size} />
    <DemoKnob initial={0.5} min={0} max={1} label="Filter" size={size} bipolar />
  </div>
);

const Crossfader: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div className={`shrink-0 px-3 py-2 flex items-center gap-2 bg-dark-bgSecondary ${className}`}>
    <span className="text-[11px] text-text-secondary">A</span>
    <div className="flex-1 min-w-0"><DemoFader initial={0.5} min={0} max={1} orientation="horizontal" fillWidth /></div>
    <span className="text-[11px] text-text-secondary">B</span>
  </div>
);

/** The centre mixer of the wide layouts: equalizer and filter per deck, two volume faders, crossfader. */
const CentreMixer: React.FC<{ short: boolean; className?: string }> = ({ short, className = '' }) => (
  <section aria-label="Mixer" className={`shrink-0 flex flex-col bg-dark-bgSecondary border-x border-dark-border ${className}`}>
    <div className="flex-1 min-h-0 p-2 flex justify-center gap-3 overflow-y-auto">
      <EqColumn label="deck A" size={short ? 'sm' : 'md'} />
      {!short && <div className="flex gap-3 items-stretch"><DemoFader initial={0.8} min={0} max={1} fillHeight /><DemoFader initial={0.8} min={0} max={1} fillHeight /></div>}
      <EqColumn label="deck B" size={short ? 'sm' : 'md'} />
    </div>
    <Crossfader className="border-t border-dark-border" />
  </section>
);

/** DJ A: both decks always on screen. Stacked on a phone in portrait; deck, mixer, deck when wide. */
export const DjBothDecks: React.FC = () => {
  const form = useForm();
  const [eq, setEq] = useState(false);
  if (form === 'phonePortrait') {
    return (
      <div className="h-full flex flex-col">
        <TopBar title="DJ"><TouchButton latched={eq} onClick={() => setEq((e) => !e)}>Equalizer</TouchButton></TopBar>
        <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-px bg-dark-border">
          <Deck deck={DECKS.A} size="compact" />
          {eq ? (
            <div className="p-2 flex justify-around bg-dark-bgSecondary">
              {(['A', 'B'] as const).map((d) => (
                <div key={d} className="flex gap-2">
                  {['High', 'Mid', 'Low', 'Filter'].map((l) => <DemoKnob key={l} initial={0.5} min={0} max={1} label={l} size="sm" />)}
                </div>
              ))}
            </div>
          ) : (
            <div className="p-2 flex flex-col gap-2 bg-dark-bgSecondary"><HotCues columns={8} /></div>
          )}
          <Deck deck={DECKS.B} size="compact" />
          <div className="flex-1 p-2 flex flex-col gap-2 bg-dark-bgSecondary"><HotCues columns={8} /></div>
        </div>
        <Crossfader className="border-t border-dark-border pb-[max(8px,env(safe-area-inset-bottom))]" />
      </div>
    );
  }
  const short = form === 'phoneLandscape';
  return (
    <div className="h-full flex flex-col">
      {!short && <TopBar title="DJ" />}
      <div className="flex-1 min-h-0 flex">
        <Deck deck={DECKS.A} size={short ? 'compact' : 'full'} className="flex-1 overflow-y-auto" />
        <CentreMixer short={short} className={short ? 'w-[230px]' : form === 'tabletLandscape' ? 'w-[340px]' : 'w-[280px]'} />
        <Deck deck={DECKS.B} size={short ? 'compact' : 'full'} className="flex-1 overflow-y-auto" />
      </div>
    </div>
  );
};

const DECK_TABS = [{ id: 'A', label: 'Deck A' }, { id: 'B', label: 'Deck B' }] as const;

/** The deck that is not in focus: title, waveform and a play button, never hidden. */
const MiniDeck: React.FC<{ deck: DeckInfo; onFocus: () => void }> = ({ deck, onFocus }) => (
  <div className="shrink-0 p-2 flex items-center gap-2 bg-dark-bgSecondary">
    <div className="min-w-0 flex-1" onClick={onFocus} role="button" aria-label={`Focus deck ${deck.id}`}>
      <DeckHeader deck={deck} />
      <Waveform seed={deck.id === 'A' ? 1 : 2} tone={deck.tone} className="h-8 mt-1" />
    </div>
    <IconButton label={`Play deck ${deck.id}`} variant="default"><Play size={18} /></IconButton>
  </div>
);

/** DJ B: one deck in focus with every control at finger size; the other deck as a strip; crossfader always at the bottom. */
export const DjFocusDeck: React.FC = () => {
  const form = useForm();
  const [focus, setFocus] = useState<'A' | 'B'>('A');
  const other = focus === 'A' ? 'B' : 'A';
  const phone = isPhoneForm(form);
  const knobs = (
    <div className="p-2 flex flex-wrap justify-around gap-y-2 bg-dark-bgSecondary">
      {['High', 'Mid', 'Low', 'Filter', 'Volume'].map((l) => <DemoKnob key={l} initial={l === 'Volume' ? 0.8 : 0.5} min={0} max={1} label={l} size={phone ? 'md' : 'lg'} />)}
    </div>
  );
  const tabs = <TabStrip tabs={DECK_TABS} active={focus} onChange={setFocus} ariaLabel="Deck in focus" tabHeight={44} className="w-48" />;
  if (form === 'phonePortrait') {
    return (
      <div className="h-full flex flex-col">
        <TopBar title="DJ">{tabs}</TopBar>
        <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-px bg-dark-border">
          <Deck deck={DECKS[focus]} size="full" className="flex-1" />
          {knobs}
          <MiniDeck deck={DECKS[other]} onFocus={() => setFocus(other)} />
        </div>
        <Crossfader className="border-t border-dark-border pb-[max(8px,env(safe-area-inset-bottom))]" />
      </div>
    );
  }
  return (
    <div className="h-full flex flex-col">
      <TopBar title="DJ">{tabs}</TopBar>
      <div className="flex-1 min-h-0 flex gap-px bg-dark-border">
        <Deck deck={DECKS[focus]} size={form === 'phoneLandscape' ? 'compact' : 'full'} className="flex-[3] overflow-y-auto" />
        <div className="flex-[2] min-w-0 flex flex-col gap-px overflow-y-auto">
          <MiniDeck deck={DECKS[other]} onFocus={() => setFocus(other)} />
          {knobs}
          {form !== 'phoneLandscape' && <div className="flex-1 p-2 bg-dark-bgSecondary"><HotCues columns={4} /></div>}
          <Crossfader />
        </div>
      </div>
    </div>
  );
};
