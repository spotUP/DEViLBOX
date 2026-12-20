/**
 * The phone and tablet mockups, shown in place of the app under ?mobile-mock (development builds
 * only). `?mobile-mock` is the index: one screen in four frames (phone and tablet, both ways).
 * `?mobile-mock=<id>` is that screen alone at the size of the window, for a real phone or tablet.
 * Mock code: looks only, nothing plays sound or changes a song. main.tsx does not start the MCP
 * bridge on this page, so it never claims the relay's browser slot.
 */
import React, { useEffect, useState } from 'react';
import { Button } from '@components/ui/Button';
import { reportRevealPartWhenPainted } from '@/lib/startup/revealGate';
import { SolidBadge } from '@components/drafts/draftParts';
import { ShellTabs, ShellDock, TrackerGridFirst, TrackerChannelFocus } from './ShellTrackerMocks';
import { DjBothDecks, DjFocusDeck } from './DjMocks';
import { FrameSize } from './mockParts';
import { BrowseMock, DrumPadMock, InstrumentMock, MixerMock, SettingsMock } from './PanelMocks';

interface MockScreen {
  id: string;
  title: string;
  /** One line on what this layout gives and costs. */
  tradeOff: string;
  recommended?: boolean;
  Component: React.ComponentType;
}

const SCREENS: MockScreen[] = [
  { id: 'shell-a', title: 'Navigation A: tabs and rail', recommended: true, Component: ShellTabs,
    tradeOff: 'One tap to any main view, always visible. Costs 56 px of height on a phone in portrait.' },
  { id: 'shell-b', title: 'Navigation B: view sheet and transport dock', Component: ShellDock,
    tradeOff: 'Transport always under the thumb and more room for content. Changing view takes two taps.' },
  { id: 'tracker-a', title: 'Tracker A: grid first', recommended: true, Component: TrackerGridFirst,
    tradeOff: 'Several channels in view at finger size, entry from a dock. Effect columns need a sideways swipe on a phone.' },
  { id: 'tracker-b', title: 'Tracker B: one channel in focus', Component: TrackerChannelFocus,
    tradeOff: 'Every column of one channel at large rows with a piano. The other channels shrink to an overview.' },
  { id: 'dj-a', title: 'DJ A: both decks', recommended: true, Component: DjBothDecks,
    tradeOff: 'Both decks and the crossfader always on screen. On a phone in portrait the equalizer shares a row with the hot cues.' },
  { id: 'dj-b', title: 'DJ B: one deck in focus', Component: DjFocusDeck,
    tradeOff: 'Every control of one deck at full size. The other deck is a strip with play only, one tap away.' },
  { id: 'browse', title: 'Song browser and jukebox', Component: BrowseMock,
    tradeOff: 'Search first, sources as tabs, tall rows. A tablet adds the preview beside the list.' },
  { id: 'instrument', title: 'Instrument editor', Component: InstrumentMock,
    tradeOff: 'A phone shows one section of knobs at a time; a tablet shows all. Hardware view pans at full size.' },
  { id: 'mixer', title: 'Mixer and effects', Component: MixerMock,
    tradeOff: 'Strips scroll sideways, master pinned. The effect chain of the selected channel sits under or beside.' },
  { id: 'drumpad', title: 'Drum pads', Component: DrumPadMock,
    tradeOff: 'Pads fill the short side; the selected pad\'s knobs take the rest.' },
  { id: 'settings', title: 'Settings', Component: SettingsMock,
    tradeOff: 'A full page with groups, in place of a small centred dialog.' },
];

const FRAMES = [
  { label: 'Phone portrait', width: 390, height: 844 },
  { label: 'Phone landscape', width: 844, height: 390 },
  { label: 'Tablet portrait', width: 820, height: 1180 },
  { label: 'Tablet landscape', width: 1180, height: 820 },
];
/** Frames are drawn at half size; the page inside still lays out at the real size. */
const SCALE = 0.5;

const params = new URLSearchParams(window.location.search);
const urlFor = (id: string) => `?mobile-mock=${id}`;

const MobileMockPage: React.FC = () => {
  const single = SCREENS.find((s) => s.id === params.get('mobile-mock'));
  const [activeId, setActiveId] = useState(SCREENS[0].id);
  useEffect(() => { reportRevealPartWhenPainted('app'); }, []);

  if (single) {
    // 100dvh: the visible height on a phone, with the browser bars taken off.
    return <div className="h-[100dvh] w-screen overflow-hidden bg-dark-bg text-text-primary font-sans"><single.Component /></div>;
  }

  const active = SCREENS.find((s) => s.id === activeId) ?? SCREENS[0];
  return (
    <div className="h-screen flex flex-col bg-dark-bg text-text-primary font-sans">
      <header className="h-9 shrink-0 px-3 flex items-center gap-2 bg-dark-bgSecondary border-b border-dark-border">
        <span className="text-xs font-medium">DEViLBOX phone and tablet mockups</span>
        <SolidBadge>Mockup</SolidBadge>
        <span className="text-[11px] text-text-secondary">Looks only. Nothing here plays sound or changes a song.</span>
      </header>
      <div className="flex-1 min-h-0 flex">
        <nav aria-label="Screens" className="w-64 shrink-0 p-2 flex flex-col gap-1 bg-dark-bgSecondary border-r border-dark-border overflow-y-auto">
          {SCREENS.map((s) => (
            <Button key={s.id} variant="ghost" size="sm" fullWidth aria-current={s.id === active.id} onClick={() => setActiveId(s.id)}
              className={`!justify-start !h-auto py-1.5 text-left whitespace-normal font-normal ${s.id === active.id ? 'bg-dark-bgActive text-text-primary' : ''}`}>
              {s.title}
            </Button>
          ))}
        </nav>
        <main className="flex-1 min-w-0 overflow-auto p-4 flex flex-col gap-3">
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-sm font-medium">{active.title}</h1>
            {active.recommended && <SolidBadge tone="success">Recommended</SolidBadge>}
            <span className="text-[11px] text-text-secondary">{active.tradeOff}</span>
            <a href={urlFor(active.id)} target="_blank" rel="noreferrer" className="ml-auto text-[11px] text-accent-primary underline">Open full size (use this address on a phone or tablet)</a>
          </div>
          <div className="flex flex-wrap items-start gap-4">
            {FRAMES.map((f) => (
              <figure key={f.label} className="m-0 flex flex-col gap-1">
                <figcaption className="text-[11px] text-text-secondary">{f.label} <span className="font-mono">{f.width} x {f.height}</span></figcaption>
                <div className="rounded-md border border-dark-borderLight overflow-hidden" style={{ width: f.width * SCALE, height: f.height * SCALE }}>
                  <div key={active.id} className="overflow-hidden" style={{ width: f.width, height: f.height, transform: `scale(${SCALE})`, transformOrigin: '0 0' }}>
                    <FrameSize.Provider value={f}><active.Component /></FrameSize.Provider>
                  </div>
                </div>
              </figure>
            ))}
          </div>
        </main>
      </div>
    </div>
  );
};

export default MobileMockPage;
