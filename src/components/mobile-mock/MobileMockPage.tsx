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
import { useThemeStore } from '@stores/useThemeStore';
import { SolidBadge } from '@components/drafts/draftParts';
import { Shell, type ShellView } from './ShellTrackerMocks';
import { FrameSize } from './mockParts';
import { InstrumentMock, MixerMock, SettingsMock } from './PanelMocks';
import { BraidsMock, Db303Mock, FaceplateMock, LaceMock, PlaitsMock, RingsMock, RoomMock, RoomNightMock } from './HardwareMocks';
import { ExportMock, MasterEffectsMock, VjMock } from './MoreMocks';
import { Tr707Mock, Tr808Mock } from './DrumMachineMocks';
import { TR707_CONTROLS, TR808_CONTROLS } from './drumInventories';
import { ArrangementMock, DubDeckMock, HelpMock, PianoRollMock, SaveMock, SongInformationMock } from './Round3Mocks';
import { MODULE_FACEPLATES, moduleControls, type ModuleFaceplate } from './moduleInventories';
import { ARRANGEMENT_CONTROLS, DUB_DECK_CONTROLS, HELP_CONTROLS, PIANO_ROLL_CONTROLS, SAVE_CONTROLS, SONG_INFORMATION_CONTROLS, placedCount, type ViewControl } from './round3Inventories';
import { SILVER_MOCK_SCREENS } from './SilverComponentMocks';

interface MockScreen {
  id: string;
  title: string;
  /** One line on what this layout gives and costs. */
  tradeOff: string;
  recommended?: boolean;
  Component: React.ComponentType;
}

// The mockups always show the default theme. Saving is switched off first, so the user's own theme choice stays as it is.
useThemeStore.persist.setOptions({
  storage: { getItem: () => null, setItem: () => undefined, removeItem: () => undefined },
});
useThemeStore.getState().setThemeMode('original');
useThemeStore.getState().setFormatThemesEnabled(false);
useThemeStore.getState().setTheme('modern');

const inShell = (view: ShellView): React.FC => () => <Shell initial={view} />;

/** "N of M controls placed", counted from the control list the screen is drawn from. */
const placed = (controls: readonly ViewControl[]): string => {
  const { placed: n, total } = placedCount(controls);
  return `${n} of ${total} controls placed${n < total ? ` (${total - n} have no place on a touch page; each has a written reason)` : ''}.`;
};
const MODULE_MOCKS: Record<string, React.FC> = { rings: RingsMock, plaits: PlaitsMock, braids: BraidsMock, lace: LaceMock };
const moduleScreen = (plate: ModuleFaceplate): MockScreen => ({
  id: plate.id, title: `Hardware faceplate: ${plate.name}`, Component: MODULE_MOCKS[plate.id],
  tradeOff: `${moduleControls(plate).length} controls placed, by the Elements pattern: buttons and settings never leave the screen, the printed sections are pages.`,
});

const SCREENS: MockScreen[] = [
  { id: 'db303', title: 'DB303 for a phone', Component: Db303Mock,
    tradeOff: '75 of 75 controls placed. The classic row never leaves the screen; the five sections are tabs on a phone and all open on a tablet.' },
  { id: 'shell', title: 'Shell: Tracker', Component: inShell('tracker'),
    tradeOff: 'The settled shell: Tracker, DJ, Pads, Browse and Menu as tabs on a phone, as a rail in landscape and on tablets. Grid first, entry from a dock.' },
  { id: 'dj', title: 'Shell: DJ', Component: inShell('dj'),
    tradeOff: 'Both decks and the crossfader always on screen. On a phone each deck keeps hot cues, equalizer, loop and pitch behind its own three tabs.' },
  { id: 'pads', title: 'Shell: Pads', Component: inShell('pads'),
    tradeOff: 'Pads fill the short side; the selected pad\'s knobs take the rest.' },
  { id: 'browse', title: 'Shell: Browse', Component: inShell('browse'),
    tradeOff: 'Search first, sources as tabs, tall rows. A tablet adds the preview beside the list.' },
  { id: 'menu', title: 'Shell: Menu', Component: inShell('menu'),
    tradeOff: 'The fifth entry owns save, export and every view that is not a tab. Each row opens that screen; its back button returns here.' },
  { id: 'faceplate', title: 'Hardware faceplate: Elements', Component: FaceplateMock,
    tradeOff: '50 of 50 controls placed. The drawn panel is cut into its printed sections, one page each on a phone; a tablet shows all three.' },
  { id: 'room', title: 'Hardware at night: one room', Component: RoomMock,
    tradeOff: 'Three instruments under one lamp. Each keeps its own colour; the light direction, the darkness and the falloff are shared, and colours spill onto neighbours.' },
  { id: 'room-night', title: 'Hardware at night: one room, no colour', Component: RoomNightMock,
    tradeOff: 'The same three instruments under the neutral night lamp: no instrument colour on any panel and no spill between neighbours.' },
  { id: 'instrument', title: 'Instrument editor', Component: InstrumentMock,
    tradeOff: 'A plain synth: a phone shows one section of knobs at a time; a tablet shows all.' },
  { id: 'mixer', title: 'Mixer and effects', Component: MixerMock,
    tradeOff: 'Strips scroll sideways, master pinned. The effect chain of the selected channel sits under or beside.' },
  { id: 'effects', title: 'Master effects', Component: MasterEffectsMock,
    tradeOff: 'The chain is a list with move, switch and remove at finger size; the open effect\'s knobs sit under or beside it.' },
  { id: 'dub', title: 'Dub deck', Component: DubDeckMock,
    tradeOff: `${placed(DUB_DECK_CONTROLS)} Move pads take the screen; Hold All Channels, Tape Stop and Kill stay pinned. The channel card is drawn once, for the aimed channel.` },
  { id: 'vj', title: 'VJ view', Component: VjMock,
    tradeOff: 'The picture fills the screen; five actions in thumb reach; presets in a sheet or a side panel.' },
  { id: 'export', title: 'Export', Component: ExportMock,
    tradeOff: 'A full page in place of a dialog: nine kinds as a grid, targets as tall rows, one export button pinned.' },
  { id: 'settings', title: 'Settings', Component: SettingsMock,
    tradeOff: 'A full page with groups, in place of a small centred dialog.' },
  ...MODULE_FACEPLATES.map(moduleScreen),
  { id: 'tr808', title: 'Hardware faceplate: TR-808', Component: Tr808Mock,
    tradeOff: `${TR808_CONTROLS.length} of ${TR808_CONTROLS.length} controls placed, none on a tab. The columns of the panel stay columns; a phone in portrait lays each on its side as a row, with the step keys pinned. A name plate shows the steps of its drum.` },
  { id: 'tr707', title: 'Hardware faceplate: TR-707', Component: Tr707Mock,
    tradeOff: `${TR707_CONTROLS.length} of ${TR707_CONTROLS.length} controls placed, none on a tab. Twelve level faders in one row, or two rows of six on a phone in portrait. The sixteen keys stay pinned: they play the voices, or write the steps of one voice with Edit on.` },
  { id: 'piano-roll', title: 'Piano roll', Component: PianoRollMock,
    tradeOff: `${placed(PIANO_ROLL_CONTROLS)} A tap removes a note, Erase wipes every note under a dragged finger, Undo stays pinned; every note has a grip for its length; a fader does what the scroll wheel does.` },
  { id: 'arrangement', title: 'Arrangement', Component: ArrangementMock,
    tradeOff: `${placed(ARRANGEMENT_CONTROLS)} Order and matrix are two tabs; a held finger opens the menu of the right mouse button.` },
  { id: 'song-information', title: 'Song information', Component: SongInformationMock,
    tradeOff: `${placed(SONG_INFORMATION_CONTROLS)} A full page in place of a dialog; Cancel and Save stay pinned.` },
  { id: 'help', title: 'Help', Component: HelpMock,
    tradeOff: `${placed(HELP_CONTROLS)} The five tabs of the dialog as a full page.` },
  { id: 'save', title: 'Save', Component: SaveMock,
    tradeOff: `${placed(SAVE_CONTROLS)} Save is one press; Save As is the file browser as a page with filename and Save pinned.` },
  ...SILVER_MOCK_SCREENS,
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
