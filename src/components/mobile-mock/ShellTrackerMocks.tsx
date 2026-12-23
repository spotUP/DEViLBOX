/** The settled navigation shell (five entries) and the tracker mockup. Mock code: demo state only. */
import React, { useState } from 'react';
import { Grid3x3, Piano, Disc3, LayoutGrid, FolderOpen, Menu, ChevronLeft, ChevronRight, Delete, ListOrdered, Undo2 } from 'lucide-react';
import { TabStrip } from '@components/ui/TabStrip';
import { DjBothDecks } from './DjMocks';
import { BrowseMock, DrumPadMock } from './PanelMocks';
import { IconButton, InShell, ListRow, NavItem, Panel, SheetInPlace, TopBar, TouchButton, TouchGrid, Transport, isPhoneForm, openMock, useForm, type Form } from './mockParts';

const INSTRUMENTS = ['01 Kick 909', '02 Snare tight', '03 Closed hat', '04 Acid bass (DB303)', '05 Lead saw', '06 Pad strings', '07 Arp pluck', '08 Vocal chop'];
const ORDERS = ['00  Pattern 00', '01  Pattern 01', '02  Pattern 01', '03  Pattern 02', '04  Pattern 03', '05  Pattern 02'];

const channelsFor = (form: Form): number[] =>
  form === 'phonePortrait' ? [0, 1, 2, 3] : form === 'phoneLandscape' ? [0, 1, 2, 3] : form === 'tabletPortrait' ? [0, 1, 2, 3, 4, 5] : [0, 1, 2, 3, 4, 5, 6, 7];

const InstrumentPanel: React.FC<{ className?: string }> = ({ className }) => (
  <Panel title="Instruments" className={className}>
    {INSTRUMENTS.map((name, i) => <ListRow key={name} title={name} selected={i === 3} />)}
  </Panel>
);

const OrderPanel: React.FC<{ className?: string }> = ({ className }) => (
  <Panel title="Order list" className={className}>
    {ORDERS.map((name, i) => <ListRow key={name} title={name} selected={i === 2} />)}
  </Panel>
);

const NOTE_KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
type InputTab = 'notes' | 'values' | 'edit';
const INPUT_TABS: ReadonlyArray<{ id: InputTab; label: string }> = [{ id: 'notes', label: 'Notes' }, { id: 'values', label: 'Values' }, { id: 'edit', label: 'Edit' }];
const HEX_KEYS = '0123456789ABCDEF'.split('');
const EDIT_KEYS = ['Copy', 'Cut', 'Paste', 'Select', 'Insert row', 'Delete row', 'Transpose up', 'Transpose down'];

/** The input dock of the tracker: notes, hexadecimal values or edit actions, one tab at a time. */
const InputDock: React.FC<{ className?: string }> = ({ className = '' }) => {
  const [tab, setTab] = useState<InputTab>('notes');
  const [octave, setOctave] = useState(4);
  return (
    <div className={`shrink-0 p-2 flex flex-col gap-2 bg-dark-bgSecondary ${className}`}>
      <div className="flex items-center gap-2">
        <TabStrip tabs={INPUT_TABS} active={tab} onChange={setTab} ariaLabel="Input" tabHeight={44} className="flex-1" />
        <IconButton label="Undo"><Undo2 size={18} /></IconButton>
        <IconButton label="Clear cell"><Delete size={18} /></IconButton>
      </div>
      {tab === 'notes' && (
        <>
          <div className="grid grid-cols-6 gap-1">{NOTE_KEYS.map((k) => <TouchButton key={k} className="font-mono">{k}</TouchButton>)}</div>
          <div className="flex items-center gap-1">
            <IconButton label="Octave down" variant="default" onClick={() => setOctave((o) => Math.max(0, o - 1))}><ChevronLeft size={18} /></IconButton>
            <span className="w-20 text-center text-[11px] text-text-secondary">Octave <span className="font-mono text-text-primary">{octave}</span></span>
            <IconButton label="Octave up" variant="default" onClick={() => setOctave((o) => Math.min(8, o + 1))}><ChevronRight size={18} /></IconButton>
            <TouchButton className="ml-auto">Note off</TouchButton>
          </div>
        </>
      )}
      {tab === 'values' && <div className="grid grid-cols-8 gap-1">{HEX_KEYS.map((k) => <TouchButton key={k} className="font-mono">{k}</TouchButton>)}</div>}
      {tab === 'edit' && <div className="grid grid-cols-4 gap-1">{EDIT_KEYS.map((k) => <TouchButton key={k} className="!whitespace-normal !px-1">{k}</TouchButton>)}</div>}
    </div>
  );
};

/** The tracker, grid first: as many channels as fit at finger size, entry from a dock, lists in sheets or a side column. */
const TrackerGridFirst: React.FC = () => {
  const form = useForm();
  const [sheet, setSheet] = useState<'order' | 'instruments' | null>(null);
  const [cursor, setCursor] = useState({ row: 8, channel: 1 });
  const phone = isPhoneForm(form);
  const grid = (
    <div className="relative flex-1 min-w-0 min-h-0">
      <TouchGrid channels={channelsFor(form)} cursorRow={cursor.row} cursorChannel={cursor.channel} onCursor={(row, channel) => setCursor({ row, channel })} />
      {sheet && (
        <SheetInPlace title={sheet === 'order' ? 'Order list' : 'Instruments'} onClose={() => setSheet(null)}>
          {(sheet === 'order' ? ORDERS : INSTRUMENTS).map((name, i) => <ListRow key={name} title={name} selected={i === 2} />)}
        </SheetInPlace>
      )}
    </div>
  );
  return (
    <div className="h-full flex flex-col">
      <TopBar title="Pattern 01">
        {phone && <IconButton label="Order list" latched={sheet === 'order'} onClick={() => setSheet(sheet === 'order' ? null : 'order')}><ListOrdered size={20} /></IconButton>}
        {phone && <IconButton label="Instruments" latched={sheet === 'instruments'} onClick={() => setSheet(sheet === 'instruments' ? null : 'instruments')}><Piano size={20} /></IconButton>}
        <Transport compact={form === 'phonePortrait'} />
      </TopBar>
      {form === 'phoneLandscape' ? (
        <div className="flex-1 min-h-0 flex">{grid}<InputDock className="w-[330px] border-l border-dark-border overflow-y-auto" /></div>
      ) : phone ? (
        <>{grid}<InputDock className="border-t border-dark-border pb-[max(8px,env(safe-area-inset-bottom))]" /></>
      ) : (
        <div className="flex-1 min-h-0 flex">
          <div className="flex-1 min-w-0 flex flex-col">{grid}<InputDock className="border-t border-dark-border" /></div>
          <div className={`shrink-0 flex flex-col border-l border-dark-border ${form === 'tabletLandscape' ? 'w-80' : 'w-60'}`}>
            <OrderPanel className="h-2/5 border-b border-dark-border" />
            <InstrumentPanel className="flex-1" />
          </div>
        </div>
      )}
    </div>
  );
};

/** What the Menu tab owns. `id` names the mock screen a row opens. */
const MENU_GROUPS: ReadonlyArray<{ title: string; rows: ReadonlyArray<{ title: string; detail?: string; id?: string }> }> = [
  { title: 'Song', rows: [
    { title: 'Save', detail: 'Song file or a copy', id: 'save' },
    { title: 'Export', detail: 'Audio, module, cartridge', id: 'export' },
    { title: 'Song information', id: 'song-information' },
  ] },
  { title: 'Views', rows: [
    { title: 'Instruments', detail: 'Plain synth editor', id: 'instrument' },
    { title: 'DB303', detail: 'Phone version of the hardware panel', id: 'db303' },
    { title: 'Hardware faceplate', detail: 'Elements', id: 'faceplate' },
    { title: 'Rings', detail: 'Hardware faceplate', id: 'rings' },
    { title: 'Plaits', detail: 'Hardware faceplate', id: 'plaits' },
    { title: 'Braids', detail: 'Hardware faceplate', id: 'braids' },
    { title: 'Lace', detail: 'Hardware faceplate', id: 'lace' },
    { title: 'TR-808', detail: 'Hardware faceplate', id: 'tr808' },
    { title: 'TR-707', detail: 'Hardware faceplate', id: 'tr707' },
    { title: 'Mixer', id: 'mixer' },
    { title: 'Master effects', id: 'effects' },
    { title: 'Dub deck', id: 'dub' },
    { title: 'VJ', id: 'vj' },
    { title: 'Piano roll', id: 'piano-roll' },
    { title: 'Arrangement', id: 'arrangement' },
  ] },
  { title: 'Application', rows: [{ title: 'Settings', id: 'settings' }, { title: 'Help', id: 'help' }] },
];

/** The fifth entry: everything that is not one of the four main views. Opening a song is the Browse tab's job, so it is not repeated here. */
const MenuMock: React.FC = () => {
  const form = useForm();
  return (
    <div className="h-full flex flex-col">
      <TopBar title="Supreme Synthetics - Track 04" />
      <div className={`flex-1 min-h-0 overflow-y-auto ${form === 'phonePortrait' ? '' : 'grid grid-cols-2 gap-x-4 content-start px-2'}`}>
        {MENU_GROUPS.map((g) => (
          <section key={g.title} aria-label={g.title} className={g.title === 'Views' && form !== 'phonePortrait' ? 'row-span-2' : ''}>
            <h2 className="px-3 pt-3 pb-1 text-[11px] font-normal text-text-secondary">{g.title}</h2>
            {g.rows.map((r) => (
              <ListRow key={r.title} title={r.title} detail={r.detail} badge={r.id ? undefined : 'Round 3'} onClick={r.id ? () => openMock(r.id as string) : undefined}
                trailing={r.id ? <span className="w-11 h-11 flex items-center justify-center text-text-secondary"><ChevronRight size={18} /></span> : undefined} />
            ))}
          </section>
        ))}
      </div>
    </div>
  );
};

const VIEWS = [
  { id: 'tracker', label: 'Tracker', icon: Grid3x3, Body: TrackerGridFirst },
  { id: 'dj', label: 'DJ', icon: Disc3, Body: DjBothDecks },
  { id: 'pads', label: 'Pads', icon: LayoutGrid, Body: DrumPadMock },
  { id: 'browse', label: 'Browse', icon: FolderOpen, Body: BrowseMock },
  { id: 'menu', label: 'Menu', icon: Menu, Body: MenuMock },
] as const;
export type ShellView = (typeof VIEWS)[number]['id'];

/**
 * The settled shell: five entries, as a tab bar in thumb reach on a phone in portrait and as a rail
 * in landscape and on tablets. The four main views live inside it; the Menu entry leads everywhere else.
 */
export const Shell: React.FC<{ initial?: ShellView }> = ({ initial = 'tracker' }) => {
  const form = useForm();
  const [view, setView] = useState<ShellView>(initial);
  const portrait = form === 'phonePortrait';
  const Body = (VIEWS.find((v) => v.id === view) ?? VIEWS[0]).Body;
  const items = VIEWS.map((v) => (
    <NavItem key={v.id} icon={<v.icon size={20} />} label={v.label} active={view === v.id} onClick={() => setView(v.id)} className={portrait ? 'flex-1' : ''} />
  ));
  return (
    <InShell.Provider value>
      <div className={`h-full flex ${portrait ? 'flex-col' : ''}`}>
        {!portrait && (
          <nav aria-label="Views" className="shrink-0 w-[72px] p-1 flex flex-col gap-1 bg-dark-bgSecondary border-r border-dark-border overflow-y-auto pl-[max(4px,env(safe-area-inset-left))]">{items}</nav>
        )}
        <main className="flex-1 min-w-0 min-h-0"><Body /></main>
        {portrait && (
          <nav aria-label="Views" className="shrink-0 flex gap-1 px-1 pt-1 pb-[max(4px,env(safe-area-inset-bottom))] bg-dark-bgSecondary border-t border-dark-border">{items}</nav>
        )}
      </div>
    </InShell.Provider>
  );
};
