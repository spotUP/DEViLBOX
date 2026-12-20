/** Navigation shell and tracker mockups, two alternatives each. Mock code: demo state only. */
import React, { useState } from 'react';
import { Grid3x3, Piano, SlidersHorizontal, Disc3, MoreHorizontal, ChevronDown, ChevronLeft, ChevronRight, Delete, ListOrdered, Undo2 } from 'lucide-react';
import { TabStrip } from '@components/ui/TabStrip';
import { DEMO_CHANNELS } from '@components/drafts/draftParts';
import { IconButton, ListRow, NavItem, Panel, PianoStrip, SheetInPlace, TopBar, TouchButton, TouchGrid, Transport, isPhoneForm, useForm, type Form } from './mockParts';

const VIEWS = [
  { id: 'tracker', label: 'Tracker', icon: Grid3x3 },
  { id: 'instruments', label: 'Instruments', icon: Piano },
  { id: 'mixer', label: 'Mixer', icon: SlidersHorizontal },
  { id: 'dj', label: 'DJ', icon: Disc3 },
  { id: 'more', label: 'More', icon: MoreHorizontal },
] as const;
type ViewId = (typeof VIEWS)[number]['id'];
const MORE_VIEWS = ['Effects', 'Drum pads', 'VJ', 'Jukebox', 'Arrangement', 'Dub deck'];

const INSTRUMENTS = ['01 Kick 909', '02 Snare tight', '03 Closed hat', '04 Acid bass (DB303)', '05 Lead saw', '06 Pad strings', '07 Arp pluck', '08 Vocal chop'];
const ORDERS = ['00  Pattern 00', '01  Pattern 01', '02  Pattern 01', '03  Pattern 02', '04  Pattern 03', '05  Pattern 02'];

const channelsFor = (form: Form): number[] =>
  form === 'phonePortrait' ? [0, 1, 2, 3] : form === 'phoneLandscape' ? [0, 1, 2, 3, 4] : form === 'tabletPortrait' ? [0, 1, 2, 3, 4, 5] : [0, 1, 2, 3, 4, 5, 6, 7];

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

const ViewBody: React.FC<{ view: string; form: Form }> = ({ view, form }) =>
  view === 'tracker' || view === 'Tracker'
    ? <TouchGrid channels={channelsFor(form)} cursorChannel={1} />
    : <div className="h-full flex items-center justify-center text-sm text-text-secondary">{VIEWS.find((v) => v.id === view)?.label ?? view} view</div>;

/** Shell A: a tab bar in thumb reach on a phone; the same entries as a rail in landscape and on tablets. */
export const ShellTabs: React.FC = () => {
  const form = useForm();
  const [view, setView] = useState<ViewId>('tracker');
  const items = VIEWS.map((v) => (
    <NavItem key={v.id} icon={<v.icon size={20} />} label={v.label} active={view === v.id} onClick={() => setView(v.id)} className={form === 'phonePortrait' ? 'flex-1' : ''} />
  ));
  return (
    <div className="h-full flex flex-col">
      <TopBar title="Supreme Synthetics - Track 04"><Transport compact={form === 'phonePortrait'} /></TopBar>
      <div className="flex-1 min-h-0 flex">
        {form !== 'phonePortrait' && (
          <nav aria-label="Views" className="shrink-0 w-[72px] p-1 flex flex-col gap-1 bg-dark-bgSecondary border-r border-dark-border overflow-y-auto pl-[max(4px,env(safe-area-inset-left))]">{items}</nav>
        )}
        <main className="relative flex-1 min-w-0">
          <ViewBody view={view} form={form} />
          {view === 'more' && isPhoneForm(form) && (
            <SheetInPlace title="More views">
              <div className="grid grid-cols-2 gap-2 p-3">{MORE_VIEWS.map((v) => <TouchButton key={v}>{v}</TouchButton>)}</div>
            </SheetInPlace>
          )}
        </main>
        {!isPhoneForm(form) && <InstrumentPanel className={`shrink-0 border-l border-dark-border ${form === 'tabletLandscape' ? 'w-80' : 'w-60'}`} />}
      </div>
      {form === 'phonePortrait' && (
        <nav aria-label="Views" className="shrink-0 flex gap-1 px-1 pt-1 pb-[max(4px,env(safe-area-inset-bottom))] bg-dark-bgSecondary border-t border-dark-border">{items}</nav>
      )}
    </div>
  );
};

/** Shell B: no tab bar. The view name opens a view sheet; the transport sits in a dock in thumb reach. */
export const ShellDock: React.FC = () => {
  const form = useForm();
  const [view, setView] = useState('Tracker');
  const [open, setOpen] = useState(true);
  const all = ['Tracker', 'Instruments', 'Mixer', 'DJ', ...MORE_VIEWS];
  const landscapePhone = form === 'phoneLandscape';
  return (
    <div className="h-full flex flex-col">
      <TopBar title={
        <TouchButton variant="ghost" onClick={() => setOpen((o) => !o)} icon={<ChevronDown size={16} />} iconPosition="right">{view}</TouchButton>
      }>
        <span className="truncate text-[11px] text-text-secondary">Supreme Synthetics - Track 04</span>
      </TopBar>
      <div className="flex-1 min-h-0 flex">
        <main className="relative flex-1 min-w-0">
          <ViewBody view={view} form={form} />
          {open && (
            <SheetInPlace title="Views" onClose={() => setOpen(false)}>
              <div className={`grid gap-2 p-3 ${isPhoneForm(form) && !landscapePhone ? 'grid-cols-2' : 'grid-cols-5'}`}>
                {all.map((v) => <TouchButton key={v} selected={v === view} onClick={() => { setView(v); setOpen(false); }}>{v}</TouchButton>)}
              </div>
            </SheetInPlace>
          )}
        </main>
        {!isPhoneForm(form) && <InstrumentPanel className={`shrink-0 border-l border-dark-border ${form === 'tabletLandscape' ? 'w-80' : 'w-60'}`} />}
        {landscapePhone && (
          <div className="shrink-0 px-1 flex items-center bg-dark-bgSecondary border-l border-dark-border pr-[max(4px,env(safe-area-inset-right))]"><Transport vertical /></div>
        )}
      </div>
      {!landscapePhone && (
        <div className="shrink-0 h-14 px-2 flex items-center gap-2 bg-dark-bgSecondary border-t border-dark-border pb-[env(safe-area-inset-bottom)] box-content">
          <Transport />
          <span className="ml-auto font-mono text-[11px] text-text-secondary">Position 02  Row 08</span>
        </div>
      )}
    </div>
  );
};

const NOTE_KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
type InputTab = 'notes' | 'values' | 'edit';
const INPUT_TABS: ReadonlyArray<{ id: InputTab; label: string }> = [{ id: 'notes', label: 'Notes' }, { id: 'values', label: 'Values' }, { id: 'edit', label: 'Edit' }];
const HEX_KEYS = '0123456789ABCDEF'.split('');
const EDIT_KEYS = ['Copy', 'Cut', 'Paste', 'Select', 'Insert row', 'Delete row', 'Transpose up', 'Transpose down'];

/** The input dock of tracker A: notes, hexadecimal values or edit actions, one tab at a time. */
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

/** Tracker A, grid first: as many channels as fit at finger size, entry from a dock, lists in sheets or a side column. */
export const TrackerGridFirst: React.FC = () => {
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

/** Tracker B, one channel in focus: every column of one channel at large rows, the others as overview strips, a piano for entry. */
export const TrackerChannelFocus: React.FC = () => {
  const form = useForm();
  const [channel, setChannel] = useState(3);
  const phone = isPhoneForm(form);
  const tabs = DEMO_CHANNELS.map((c, i) => ({ id: String(i), label: c.name }));
  const others = DEMO_CHANNELS.map((_, i) => i).filter((i) => i !== channel);
  const focus = (
    <div className="flex-1 min-w-0 min-h-0 flex">
      <div className={phone ? 'flex-1 min-w-0' : 'w-[300px] shrink-0'}>
        <TouchGrid channels={[channel]} rowHeight={40} effects cursorChannel={channel} />
      </div>
      {/* Overview: the other channels, narrow. A tap moves the focus there. */}
      <div className={phone ? 'w-[132px] shrink-0 border-l border-dark-borderLight' : 'flex-1 min-w-0 border-l border-dark-borderLight'} onClick={() => setChannel(others[0])}>
        <TouchGrid channels={phone ? others.slice(0, 1) : others.slice(0, form === 'tabletLandscape' ? 6 : 4)} rowHeight={40} />
      </div>
    </div>
  );
  return (
    <div className="h-full flex flex-col">
      <TopBar title="Pattern 01"><Transport compact={form === 'phonePortrait'} /></TopBar>
      <div className="shrink-0 px-2 py-1 overflow-x-auto bg-dark-bgSecondary border-b border-dark-border">
        <TabStrip tabs={tabs} active={String(channel)} onChange={(id) => setChannel(Number(id))} ariaLabel="Channel in focus" tabHeight={44} className="min-w-[560px]" />
      </div>
      {form === 'phoneLandscape' ? (
        <div className="flex-1 min-h-0 flex">{focus}<div className="w-[340px] shrink-0 flex flex-col justify-end border-l border-dark-border"><PianoStrip className="h-full" /></div></div>
      ) : (
        <>{focus}<PianoStrip octaves={phone ? 1 : 2} className="border-t border-dark-border mb-[env(safe-area-inset-bottom)]" /></>
      )}
    </div>
  );
};
