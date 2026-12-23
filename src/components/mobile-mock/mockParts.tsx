/**
 * Shared pieces of the phone and tablet mockups (?mobile-mock). Mock code: demo state only,
 * nothing is wired to a store or plays sound. Built from the real design-system components.
 */
import React, { createContext, useContext, useState } from 'react';
import { ChevronLeft, Play, Square, Circle } from 'lucide-react';
import { Button } from '@components/ui/Button';
import { Toggle } from '@components/controls/Toggle';
import { CustomSelect } from '@components/common/CustomSelect';
import { useResponsive } from '@/contexts/ResponsiveContext';
import { BREAKPOINTS } from '@/hooks/useBreakpoint';
import { DEMO_CHANNELS, demoCell, noise } from '@components/drafts/draftParts';

/** Size of an index frame. Null on a real device, where the viewport decides. */
// eslint-disable-next-line react-refresh/only-export-components -- one tiny context shared by the mock files
export const FrameSize = createContext<{ width: number; height: number } | null>(null);

/** The four layouts a mock draws: from the frame on the index, from the real viewport otherwise. */
export type Form = 'phonePortrait' | 'phoneLandscape' | 'tabletPortrait' | 'tabletLandscape';

// eslint-disable-next-line react-refresh/only-export-components -- one tiny hook shared by the mock files
export function useForm(): Form {
  const framed = useContext(FrameSize);
  const viewport = useResponsive();
  const { width, height } = framed ?? viewport;
  if (height < 500) return 'phoneLandscape';
  if (width < BREAKPOINTS.sm) return 'phonePortrait';
  return width < BREAKPOINTS.lg ? 'tabletPortrait' : 'tabletLandscape';
}

// eslint-disable-next-line react-refresh/only-export-components -- one tiny helper shared by the mock files
export const isPhoneForm = (form: Form): boolean => form === 'phonePortrait' || form === 'phoneLandscape';

/** 44 px is the smallest finger target in every mock. */
const TOUCH = '!min-h-[44px] !min-w-[44px] !h-auto font-normal';

type ButtonProps = React.ComponentProps<typeof Button>;

/** A design-system Button at finger size. `latched` is the solid accent on-state of the standard theme. */
export const TouchButton: React.FC<ButtonProps & { latched?: boolean; selected?: boolean }> = ({ latched, selected, className = '', variant, ...rest }) => (
  <Button
    {...rest}
    variant={latched ? 'primary' : variant ?? 'default'}
    aria-pressed={latched ?? selected}
    className={`${TOUCH} ${selected ? '!bg-dark-bgActive !text-text-primary' : ''} ${className}`}
  />
);

/** An icon-only finger target. The label is the accessible name. */
export const IconButton: React.FC<Omit<ButtonProps, 'children'> & { label: string; latched?: boolean; children: React.ReactNode }> = ({ label, children, className = '', ...rest }) => (
  <TouchButton {...rest} variant={rest.variant ?? 'ghost'} aria-label={label} title={label} className={`!px-0 ${className}`}>{children}</TouchButton>
);

/** Icon over a full word: a tab bar or rail entry. */
export const NavItem: React.FC<{ icon: React.ReactNode; label: string; active: boolean; onClick: () => void; className?: string }> = ({ icon, label, active, onClick, className = '' }) => (
  <Button
    variant="ghost"
    aria-current={active}
    onClick={onClick}
    className={`!h-auto !min-h-[48px] !min-w-[56px] !px-1 !flex-col !gap-0.5 font-normal text-[10px] ${active ? '!bg-dark-bgActive !text-text-primary' : ''} ${className}`}
  >
    {icon}
    <span>{label}</span>
  </Button>
);

/** Play, stop and record with the song position. Demo state only. */
export const Transport: React.FC<{ compact?: boolean; vertical?: boolean }> = ({ compact, vertical }) => {
  const [playing, setPlaying] = useState(false);
  const [recording, setRecording] = useState(false);
  return (
    <div className={`flex items-center gap-1 ${vertical ? 'flex-col' : ''}`}>
      <IconButton label={playing ? 'Pause' : 'Play'} latched={playing} onClick={() => setPlaying((p) => !p)}><Play size={20} /></IconButton>
      <IconButton label="Stop" onClick={() => setPlaying(false)}><Square size={18} /></IconButton>
      <IconButton label="Record" latched={recording} onClick={() => setRecording((r) => !r)}><Circle size={18} /></IconButton>
      {!compact && (
        <div className={`font-mono text-xs text-text-primary ${vertical ? 'text-center' : 'pl-2'}`}>
          <div>02:14</div>
          <div className="text-[10px] text-text-muted">125 BPM</div>
        </div>
      )}
    </div>
  );
};

/** Opens another mock screen at full size: how the menu rows and the back button move between screens. */
// eslint-disable-next-line react-refresh/only-export-components -- one tiny helper shared by the mock files
export const openMock = (id: string): void => { window.location.search = `?mobile-mock=${id}`; };

/** True inside the navigation shell, where the Menu tab owns load, save, export and the other views. */
// eslint-disable-next-line react-refresh/only-export-components -- one tiny context shared by the mock files
export const InShell = createContext(false);

/**
 * The top bar every mock shares. One of the five main views (inside the shell) has no leading
 * button: the Menu tab is the only way to the menu. Every other screen is opened from the menu
 * and leads back to it.
 */
export const TopBar: React.FC<{ title: React.ReactNode; children?: React.ReactNode }> = ({ title, children }) => {
  const inShell = useContext(InShell);
  return (
    <header className={`h-12 shrink-0 pr-2 flex items-center gap-1 bg-dark-bgSecondary border-b border-dark-border ${inShell ? 'pl-3' : 'pl-1'}`}>
      {!inShell && <IconButton label="Back to menu" onClick={() => openMock('menu')}><ChevronLeft size={22} /></IconButton>}
      <div className="min-w-0 flex-1 truncate text-xs font-medium text-text-primary">{title}</div>
      {children}
    </header>
  );
};

/** The real Toggle at one and a half size inside a 60 x 44 finger target. The whole box switches it. */
export const TouchToggle: React.FC<{ label: string; value: boolean; onChange: (value: boolean) => void }> = ({ label, value, onChange }) => (
  <div role="switch" aria-checked={value} aria-label={label} tabIndex={0} onClick={(e) => { e.stopPropagation(); onChange(!value); }}
    className="shrink-0 min-w-[60px] min-h-[44px] flex items-center justify-center rounded focus:outline-none focus-visible:ring-1 focus-visible:ring-accent-primary">
    <div aria-hidden className="pointer-events-none scale-150"><Toggle label="" hideLabel value={value} onChange={onChange} /></div>
  </div>
);

/** A titled panel: the side column on a tablet, the body of a sheet on a phone. */
export const Panel: React.FC<{ title: string; className?: string; children: React.ReactNode; action?: React.ReactNode }> = ({ title, className = '', children, action }) => (
  <section className={`min-h-0 flex flex-col bg-dark-bgSecondary ${className}`}>
    <header className={`${action ? 'h-11 pr-0' : 'h-9'} shrink-0 px-3 flex items-center border-b border-dark-border`}>
      <h3 className="flex-1 text-[11px] font-medium text-text-primary">{title}</h3>
      {action}
    </header>
    <div className="flex-1 min-h-0 overflow-y-auto">{children}</div>
  </section>
);

/** A bottom sheet drawn in place (not an overlay), so a frame shows its open state without a tap. */
export const SheetInPlace: React.FC<{ title: string; onClose?: () => void; children: React.ReactNode; className?: string }> = ({ title, onClose, children, className = '' }) => (
  <div className={`absolute inset-x-0 bottom-0 max-h-[70%] flex flex-col rounded-t-md bg-dark-bgSecondary border-t border-dark-borderLight shadow-lg ${className}`}>
    <div className="shrink-0 h-11 px-3 flex items-center">
      <span className="flex-1 text-xs font-medium text-text-primary">{title}</span>
      {onClose && <TouchButton variant="ghost" onClick={onClose}>Close</TouchButton>}
    </div>
    <div className="min-h-0 overflow-y-auto pb-[env(safe-area-inset-bottom)]">{children}</div>
  </div>
);

/** A list row at finger height. */
export const ListRow: React.FC<{ title: string; detail?: string; badge?: string; selected?: boolean; onClick?: () => void; trailing?: React.ReactNode }> = ({ title, detail, badge, selected, onClick, trailing }) => (
  <div className={`min-h-[52px] pl-3 pr-1 flex items-center gap-2 border-b border-dark-border ${selected ? 'bg-dark-bgActive' : ''}`} onClick={onClick} role={onClick ? 'button' : undefined}>
    <div className="min-w-0 flex-1">
      <div className="truncate text-xs text-text-primary">{title}</div>
      {detail && <div className="truncate text-[11px] text-text-secondary">{detail}</div>}
    </div>
    {badge && <span className="shrink-0 h-4 px-1.5 rounded-sm bg-dark-bgTertiary text-[9px] leading-4 text-text-secondary">{badge}</span>}
    {trailing}
  </div>
);

const hex2 = (n: number) => n.toString(16).toUpperCase().padStart(2, '0');

export interface TouchGridProps {
  /** Indexes into DEMO_CHANNELS. */
  channels: number[];
  /** Row height in px. Finger metrics start at 32. */
  rowHeight?: number;
  /** Show the effect columns beside note, instrument and volume. */
  effects?: boolean;
  cursorChannel?: number;
  onCursor?: (row: number, channel: number) => void;
  cursorRow?: number;
}

/**
 * A mock pattern grid at finger metrics, from the tracker text tokens. The real grid is a WebGL
 * worker renderer that needs a loaded song. It fills its box and clips; the real one scrolls.
 */
export const TouchGrid: React.FC<TouchGridProps> = ({ channels, rowHeight = 32, effects = false, cursorChannel, cursorRow = 8, onCursor }) => (
  <div className="h-full min-h-0 flex overflow-hidden bg-dark-bg font-mono text-xs select-none">
    <div className="shrink-0 w-8 text-right text-text-muted border-r border-dark-border">
      <div className="h-8 bg-dark-bgSecondary border-b border-dark-border" />
      {Array.from({ length: 48 }, (_, r) => <div key={r} className="pr-1.5" style={{ height: rowHeight, lineHeight: `${rowHeight}px` }}>{hex2(r)}</div>)}
    </div>
    {channels.map((c) => (
      <div key={c} className="flex-1 min-w-0 border-r border-dark-border">
        <div className="h-8 px-1.5 flex items-center gap-1.5 bg-dark-bgSecondary border-b border-dark-border font-sans text-[11px] text-text-primary">
          <span className="w-2 h-2 rounded-sm shrink-0" style={{ background: DEMO_CHANNELS[c].color }} />
          <span className="truncate">{DEMO_CHANNELS[c].name}</span>
        </div>
        {Array.from({ length: 48 }, (_, r) => {
          const cell = demoCell(7, r, c);
          const cursor = r === cursorRow && c === cursorChannel;
          return (
            <div
              key={r}
              onClick={() => onCursor?.(r, c)}
              className={`px-1.5 flex gap-1.5 whitespace-nowrap overflow-hidden ${cursor ? 'bg-accent-primary text-text-inverse' : r === cursorRow ? 'bg-dark-bgActive' : r % 4 === 0 ? 'bg-dark-bgSecondary' : ''}`}
              style={{ height: rowHeight, lineHeight: `${rowHeight}px` }}
            >
              <span className={cursor ? '' : cell.note === '---' ? 'text-text-muted' : 'text-text-primary'}>{cell.note}</span>
              <span className={cursor ? '' : 'text-text-secondary'}>{cell.instrument}</span>
              <span className={cursor ? '' : 'text-text-muted'}>{cell.volume}</span>
              {effects && <span className={cursor ? '' : 'text-text-muted'}>{noise(r * 31 + c) > 0.8 ? 'A04' : '...'}</span>}
            </div>
          );
        })}
      </div>
    ))}
  </div>
);

/** A fake waveform from bars. `played` is the 0..1 share drawn as already played. */
export const Waveform: React.FC<{ seed: number; played?: number; tone?: 'primary' | 'highlight'; className?: string }> = ({ seed, played = 0.35, tone = 'primary', className = '' }) => (
  <div className={`flex items-center gap-px overflow-hidden rounded bg-dark-bg border border-dark-border px-1 ${className}`}>
    {Array.from({ length: 96 }, (_, i) => (
      <span
        key={i}
        className={`flex-1 min-w-0 rounded-sm ${tone === 'primary' ? 'bg-accent-primary' : 'bg-accent-highlight'} ${i / 96 < played ? 'opacity-40' : ''}`}
        style={{ height: `${18 + noise(seed * 97 + i) * 78}%` }}
      />
    ))}
  </div>
);

const NATURALS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const SHARP_AFTER = [true, true, false, true, true, true, false];

/** A piano strip for note entry and for testing an instrument. White keys are 52 px or wider, black keys 44 px. */
export const PianoStrip: React.FC<{ octaves?: number; className?: string }> = ({ octaves = 1, className = '' }) => {
  const keys = Array.from({ length: octaves * 7 }, (_, i) => i);
  return (
    <div className={`relative flex h-24 shrink-0 select-none ${className}`}>
      {keys.map((i) => (
        <div key={i} role="button" aria-label={`${NATURALS[i % 7]} ${4 + Math.floor(i / 7)}`} className="relative flex-1 min-w-[52px] flex items-end justify-center pb-1 bg-text-primary text-text-inverse text-[10px] border-r border-dark-border rounded-b-sm">
          {NATURALS[i % 7]}
          {SHARP_AFTER[i % 7] && <span role="button" aria-label={`${NATURALS[i % 7]} sharp`} className="absolute z-10 top-0 -right-[22px] w-11 h-[58%] bg-dark-bg border border-dark-borderLight rounded-b-sm" />}
        </div>
      ))}
    </div>
  );
};

/** A labelled drop-down at finger height, holding its own demo value. CustomSelect swaps its whole look for a caller's class list, so the list is complete. */
export const LabeledSelect: React.FC<{ label: string; options: readonly string[]; className?: string }> = ({ label, options, className = '' }) => {
  const [value, setValue] = useState(options[0] ?? '');
  return (
    <label className={`min-w-0 flex flex-col gap-1 text-[10px] text-text-secondary ${className}`}>
      {label}
      <CustomSelect value={value} onChange={setValue} title={label} options={options.map((o) => ({ value: o, label: o }))}
        className="h-11 min-h-[44px] w-full pl-2 pr-1.5 whitespace-nowrap bg-dark-bgTertiary text-text-primary text-[11px] border border-dark-borderLight rounded cursor-pointer hover:bg-dark-bgHover transition-colors" />
    </label>
  );
};
