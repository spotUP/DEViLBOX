/**
 * MobileMenu - Hamburger menu for mobile devices
 * Provides access to MIDI, settings, export, and other features
 */

import React, { useState, useRef, useCallback } from 'react';
import { Menu, X, Check, Gauge, ChevronDown, ChevronRight, Settings, Download, HelpCircle, Sliders, Zap, FolderOpen, List, Music, Grid3x3, Clock, Smartphone, LogIn, LogOut, User, LayoutGrid, Radio, Disc3, Monitor, Columns, Grid2x2, Music4, Fingerprint, Share2, Undo2, Redo2, Crosshair, Repeat } from 'lucide-react';
import { useXyPadStore } from '@stores/useXyPadStore';
import { shareCurrentSong } from '@lib/share/shareService';
import { useHistoryStore } from '@stores/useHistoryStore';
import { useTrackerStore } from '@stores/useTrackerStore';
import { playPattern } from '@engine/keyboard/commands/transport';
import { useFT2ToolbarActions } from '@stores/useFT2ToolbarActions';
import type { MenuItem, MenuItemType } from '@components/common/ContextMenu';
import { useMainMenuItems } from './MainMenu';
import { haptics } from '@/utils/haptics';
import { MIDIToolbarDropdown } from '@components/midi/MIDIToolbarDropdown';
import { MIDILearnModal } from '@components/midi/MIDILearnModal';
import { AddToHomeScreenModal } from '@components/dialogs/AddToHomeScreenModal';
import { PasskeysModal } from '@components/dialogs/PasskeysModal';
import { GrooveSettingsModal } from '@components/dialogs/GrooveSettingsModal';
import { passkeySupported } from '@lib/auth/passkey';
import { useAuthStore } from '@stores/useAuthStore';
import { useUIStore } from '@stores/useUIStore';
import { useMobilePanelStore } from '@stores/useMobilePanelStore';
import { useResponsiveSafe } from '@/contexts/ResponsiveContext';
import { MOBILE_MENU_VIEWS } from '@/constants/viewOptions';
import { useSongCapabilities } from '@hooks/useSongCapabilities';

interface MobileMenuProps {
  onShowSettings?: () => void;
  onShowExport?: () => void;
  onShowHelp?: () => void;
  onShowMasterFX?: () => void;
  onShowPatterns?: () => void;
  onLoad?: () => void;
  onShowInstruments?: () => void;
  onShowPatternOrder?: () => void;
  onShowDrumpads?: () => void;
  onShowGrooveSettings?: () => void;
  onShowAuth?: () => void;
  /**
   * Given by a caller that opens the menu itself (the Menu entry of the touch tab bar). The fixed
   * hamburger button then shows only while the menu is open, as its close button.
   */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

/** A row of the menu: finger height, the size of a button label. */
const ROW = 'w-full min-h-[44px] flex items-center gap-3 px-3 py-2 rounded-lg bg-dark-bgSecondary hover:bg-dark-bgHover active:bg-dark-bgActive transition-colors text-left text-sm font-normal disabled:opacity-50 disabled:cursor-not-allowed';
/** Two rows side by side: the same row, with a label that may be cut. */
const HALF_ROW = `${ROW} !gap-2 !px-2.5 !text-[13px] min-w-0`;
/** A group heading; the first one of the list has no space above it. */
const HEADING_FIRST = 'text-[11px] font-medium text-text-muted mb-1.5 px-3';
const HEADING = `${HEADING_FIRST} !mt-5`;

// Icons for mobile menu views (keyed by view value)
const VIEW_ICONS: Record<string, React.ReactNode> = {
  tracker: <LayoutGrid size={18} />,
  dj: <Radio size={18} />,
  drumpad: <Disc3 size={18} />,
  vj: <Monitor size={18} />,
  studio: <Music4 size={18} />,
  split: <Columns size={18} />,
  grid: <Grid2x2 size={18} />,
  tb303: <Music size={18} />,
};

// Derived from single source of truth + local icons
const MENU_VIEW_OPTIONS = MOBILE_MENU_VIEWS.map(v => ({
  id: v.value,
  label: v.shortLabel,
  icon: VIEW_ICONS[v.value] || <LayoutGrid size={18} />,
}));

const ViewSwitcher: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const activeView = useUIStore((s) => s.activeView);

  const handleSwitch = useCallback((viewId: string) => {
    haptics.selection();
    useUIStore.getState().setActiveView(viewId as typeof activeView);
    onClose();
  }, [onClose]);

  return (
    <>
      <h3 className={HEADING_FIRST}>
        Views
      </h3>
      <div className="grid grid-cols-3 gap-2 mb-2">
        {MENU_VIEW_OPTIONS.map(({ id, label, icon }) => (
          <button data-ui="button"
            key={id}
            onClick={() => handleSwitch(id)}
            className={`
              flex flex-col items-center gap-1 py-2.5 px-1 rounded-lg transition-all active:scale-95
              ${activeView === id
                ? 'bg-accent-primary/20 text-accent-primary ring-1 ring-accent-primary/40'
                : 'bg-dark-bgSecondary text-text-muted hover:bg-dark-bgHover hover:text-text-primary'
              }
            `}
          >
            {icon}
            <span className="text-[10px] font-normal">{label}</span>
          </button>
        ))}
      </div>
    </>
  );
};

/** Entries of the shared Menu that have a row of their own here. Every other entry is drawn from the shared list. */
const OWN_ROWS: Record<string, true> = { load: true, 'play-pattern': true, share: true, undo: true, redo: true, export: true, help: true };

/** Groups that start closed: used a few times a session at most, and together four of the menu's five screens (owner 2026-12-28). */
const FOLDED: Record<string, true> = { Song: true, 'Generate and Up Rough': true, Panels: true };

/** A group behind one row: a tap opens it in place. `count` says how much is inside before it is opened. */
const Fold: React.FC<{ label: string; count?: number; children: React.ReactNode }> = ({ label, count, children }) => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button data-menu-fold={label} aria-expanded={open} onClick={() => { haptics.selection(); setOpen(!open); }} className={`${ROW} !mt-3`}>
        <span className="w-5 flex justify-center text-text-muted">{open ? <ChevronDown size={18} /> : <ChevronRight size={18} />}</span>
        <span className="flex-1 text-text-primary">{label}</span>
        {count !== undefined && <span className="font-mono text-[11px] text-text-muted">{count}</span>}
      </button>
      {open && <div data-menu-fold-rows={label} className="space-y-1.5 pl-3 border-l border-dark-borderLight ml-2.5">{children}</div>}
    </>
  );
};

const rowCount = (items: MenuItemType[]): number => items.filter((i) => i.type !== 'divider').length;

/** Rows for entries of the shared Menu. A named group or a submenu is a heading with its rows, or a fold if it is a rare one. */
const SharedRows: React.FC<{ items: MenuItemType[]; onPick: (item: MenuItem) => void; half?: boolean }> = ({ items, onPick, half }) => {
  const out: React.ReactNode[] = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (item.type === 'divider') {
      if (!item.label) continue;
      if (FOLDED[item.label]) {
        // Everything up to the next group belongs to this one.
        let end = i + 1;
        while (end < items.length && items[end].type !== 'divider') end++;
        const inside = items.slice(i + 1, end);
        out.push(<Fold key={item.label} label={item.label} count={rowCount(inside)}><SharedRows items={inside} onPick={onPick} /></Fold>);
        i = end - 1;
      } else {
        out.push(<h3 key={item.label} className={HEADING}>{item.label}</h3>);
      }
    } else if (item.submenu) {
      out.push(FOLDED[String(item.label)]
        ? <Fold key={item.id} label={String(item.label)} count={rowCount(item.submenu)}><SharedRows items={item.submenu} onPick={onPick} /></Fold>
        : <React.Fragment key={item.id}><h3 className={HEADING}>{item.label}</h3><SharedRows items={item.submenu} onPick={onPick} /></React.Fragment>);
    } else {
      out.push(
        <button
          key={item.id}
          onClick={() => onPick(item)}
          disabled={item.disabled}
          title={item.title}
          aria-pressed={item.checked}
          className={half ? HALF_ROW : ROW}
        >
          <span className={`w-5 shrink-0 flex justify-center ${item.danger ? 'text-accent-error' : 'text-accent-primary'}`}>{item.checked ? <Check size={20} /> : item.icon}</span>
          <span className={`${item.danger ? 'text-accent-error' : 'text-text-primary'}${half ? ' truncate' : ''}`}>{item.label}</span>
        </button>,
      );
    }
  }
  return <>{out}</>;
};

/** The panels the status line registers when it is not drawn: the knob bank and the loudness meter. */
const STATUS_LINE_PANELS = ['knob-bank', 'loudness'];

export const MobileMenu: React.FC<MobileMenuProps> = ({
  onShowSettings,
  onShowExport,
  onShowHelp,
  onShowMasterFX,
  onShowPatterns,
  onLoad,
  onShowInstruments,
  onShowPatternOrder,
  onShowDrumpads,
  onShowGrooveSettings,
  onShowAuth,
  open,
  onOpenChange,
}) => {
  const [ownOpen, setOwnOpen] = useState(false);
  const isOpen = open ?? ownOpen;
  const setIsOpen = onOpenChange ?? setOwnOpen;
  const caps = useSongCapabilities();
  // Pattern Order edits the pattern grid; a stream song (raw SID, SC68) has none.
  const noGridReason = caps.reason('pattern-grid') ?? undefined;
  const [showInstallModal, setShowInstallModal] = useState(false);
  const [showPasskeys, setShowPasskeys] = useState(false);
  // The desktop opens Groove Settings from the editor bar, which a phone keeps in a closed sheet: the menu shows the dialog itself.
  const [showGroove, setShowGroove] = useState(false);
  const [showMidiSetup, setShowMidiSetup] = useState(false);
  const showGrooveSettings = onShowGrooveSettings ?? (() => setShowGroove(true));
  const { user, logout, isServerAvailable } = useAuthStore();

  // Swipe right to close. Only a sideways swipe counts: a thumb that scrolls moves in an arc and often ends far to the
  // right, and that closed the menu (owner 2026-12-28).
  const swipe = useRef<{ x: number; y: number; scrollTop: number } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const handleTouchStart = useCallback((e: React.TouchEvent) => {
    const { clientX: x, clientY: y } = e.touches[0];
    swipe.current = e.touches.length === 1 ? { x, y, scrollTop: listRef.current?.scrollTop ?? 0 } : null;
  }, []);
  const handleTouchEnd = useCallback((e: React.TouchEvent) => {
    const start = swipe.current;
    swipe.current = null;
    if (!start || (listRef.current?.scrollTop ?? 0) !== start.scrollTop) return;
    const right = e.changedTouches[0].clientX - start.x;
    const upDown = Math.abs(e.changedTouches[0].clientY - start.y);
    if (right > 60 && right > 2 * upDown) {
      haptics.selection();
      setIsOpen(false);
    }
  }, [setIsOpen]);

  const activeView = useUIStore((s) => s.activeView);
  const { isPhone } = useResponsiveSafe();
  // The status line is away in the phone's own views (StatusBar, PHONE_VIEWS_WITHOUT_LINE). Its two buttons are
  // in the Panels box of the tracker's bar; the Launcher has no such box, so the menu has them in every view.
  const statusLinePanels = useMobilePanelStore((s) => s.panels).filter((panel) => STATUS_LINE_PANELS.includes(panel.id) && panel.onPress);
  const canUndo = useHistoryStore((s) => s.canUndo());
  const canRedo = useHistoryStore((s) => s.canRedo());
  // The rest of the shared Menu: up to its first divider the file, share and play entries, then everything else.
  const { items, dialogs } = useMainMenuItems();
  // Null until the tracker toolbar was shown once (a phone keeps it in a sheet); the phone's transport bar plays the song there.
  const canPlaySong = useFT2ToolbarActions((s) => s.playSong !== null);
  const shared = items.filter((i) => i.type === 'divider' || (!OWN_ROWS[i.id] && (i.id !== 'play-song' || canPlaySong)));
  const firstDivider = shared.findIndex((i) => i.type === 'divider');
  const handleMenuClick = (action?: () => void) => {
    haptics.light();
    if (action) action();
    setIsOpen(false);
  };

  return (
    <>
      {/* Hamburger Button */}
      {(!onOpenChange || isOpen) && <button data-ui="button"
        onClick={() => setIsOpen(!isOpen)}
        className="fixed z-[99999] p-2 bg-dark-bgSecondary border border-dark-border rounded-lg shadow-lg hover:bg-dark-bgHover transition-colors"
        style={{
          top: 'calc(0.5rem + env(safe-area-inset-top, 0px))',
          right: 'calc(0.5rem + env(safe-area-inset-right, 0px))'
        }}
        aria-label={isOpen ? 'Close menu' : 'Menu'}
      >
        {isOpen ? <X size={24} /> : <Menu size={24} />}
      </button>}

      {/* Menu Overlay */}
      {isOpen && (
        <>
          {/* Backdrop */}
          <div
            className="fixed inset-0 bg-dark-bg/50 z-[99997]"
            onClick={() => setIsOpen(false)}
          />

          {/* Menu Panel — swipe right to dismiss */}
          <div
            data-mobile-menu=""
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
            onTouchCancel={() => { swipe.current = null; }}
            className="fixed top-0 right-0 bottom-0 w-full bg-dark-bgTertiary z-[99998] flex flex-col animate-slide-in-right"
          >
            {/* Header */}
            <div className="flex-shrink-0 bg-dark-bgSecondary border-b border-dark-border p-4 flex items-center justify-between">
              <h2 className="text-sm font-medium text-text-primary">Menu</h2>
            </div>

            {/* Menu Items - Scrollable */}
            <div ref={listRef} data-mobile-menu-list="" className="flex-1 overflow-y-auto overscroll-contain p-4 space-y-1.5">
              {/* View Switcher — always visible so users can never get stuck */}
              <ViewSwitcher onClose={() => setIsOpen(false)} />

              {/* What a hand reaches for while it edits comes first: Undo and Redo, then the editors and panels. They were below File and below every shared group. */}
              <h3 className={HEADING}>Edit</h3>
              <div className="grid grid-cols-2 gap-1.5">
                <button onClick={() => handleMenuClick(() => useTrackerStore.getState().undoEdit())} disabled={!canUndo} className={HALF_ROW}>
                  <Undo2 size={18} className="shrink-0 text-accent-primary" />
                  <span className="text-text-primary truncate">Undo</span>
                </button>
                <button onClick={() => handleMenuClick(() => useTrackerStore.getState().redoEdit())} disabled={!canRedo} className={HALF_ROW}>
                  <Redo2 size={18} className="shrink-0 text-accent-primary" />
                  <span className="text-text-primary truncate">Redo</span>
                </button>
              </div>

              <h3 className={HEADING}>Open</h3>
              <div data-menu-open-group="" className="grid grid-cols-1 min-[340px]:grid-cols-2 gap-1.5">
                {onShowInstruments && (
                  <button onClick={() => handleMenuClick(onShowInstruments)} className={HALF_ROW}>
                    <Music size={18} className="shrink-0 text-accent-primary" />
                    <span className="text-text-primary truncate">Instrument Editor</span>
                  </button>
                )}
                {onShowMasterFX && (
                  <button onClick={() => handleMenuClick(onShowMasterFX)} className={HALF_ROW}>
                    <Sliders size={18} className="shrink-0 text-accent-primary" />
                    <span className="text-text-primary truncate">Master Effects</span>
                  </button>
                )}
                {onShowPatternOrder && (
                  <button onClick={() => handleMenuClick(onShowPatternOrder)} disabled={noGridReason !== undefined} title={noGridReason} className={HALF_ROW}>
                    <List size={18} className="shrink-0 text-accent-primary" />
                    <span className="text-text-primary truncate">Pattern Order</span>
                  </button>
                )}
                {onShowPatterns && (
                  // On a phone the library is a sheet; the desktop's switch showed nothing there.
                  <button onClick={() => handleMenuClick(isPhone ? () => useMobilePanelStore.getState().openPanel('pattern-library') : onShowPatterns)} className={HALF_ROW}>
                    <Zap size={18} className="shrink-0 text-accent-primary" />
                    <span className="text-text-primary truncate">Patterns</span>
                  </button>
                )}
                {(activeView === 'tracker' || activeView === 'launcher' || activeView === 'dj') && (
                  <button onClick={() => handleMenuClick(() => useXyPadStore.getState().setOpen(!useXyPadStore.getState().open))} className={HALF_ROW}>
                    <Crosshair size={18} className="shrink-0 text-accent-primary" />
                    <span className="text-text-primary truncate">Effect pad</span>
                  </button>
                )}
                {statusLinePanels.map((panel) => (
                  <button key={panel.id} data-menu-status-panel={panel.id} onClick={() => handleMenuClick(() => panel.onPress?.())} className={HALF_ROW}>
                    <Gauge size={18} className="shrink-0 text-accent-primary" />
                    <span className="text-text-primary truncate">{panel.title}</span>
                  </button>
                ))}
                {onShowDrumpads && (
                  // A phone has the Pads view built for it; the dialog is the desktop's and does not fit a phone.
                  <button onClick={() => handleMenuClick(isPhone ? () => useUIStore.getState().setActiveView('drumpad') : onShowDrumpads)} className={HALF_ROW}>
                    <Grid3x3 size={18} className="shrink-0 text-accent-primary" />
                    <span className="text-text-primary truncate">Drum Pads</span>
                  </button>
                )}
                <button onClick={() => handleMenuClick(showGrooveSettings)} className={HALF_ROW}>
                  <Clock size={18} className="shrink-0 text-accent-primary" />
                  <span className="text-text-primary truncate">Groove Settings</span>
                </button>
                {onShowSettings && (
                  <button onClick={() => handleMenuClick(onShowSettings)} className={HALF_ROW}>
                    <Settings size={18} className="shrink-0 text-accent-primary" />
                    <span className="text-text-primary truncate">Settings</span>
                  </button>
                )}
              </div>

              {/* File Operations */}
              <h3 className={HEADING}>File</h3>

              {/* Two to a row, Save beside Load: as full rows Save was the fifth and under the fold of the first screen. */}
              <div data-menu-file-rows className="grid grid-cols-2 gap-1.5">
                {onLoad && (
                  <button onClick={() => handleMenuClick(onLoad)} className={HALF_ROW}>
                    <FolderOpen size={18} className="shrink-0 text-accent-primary" />
                    <span className="text-text-primary truncate">Load</span>
                  </button>
                )}
                <SharedRows half items={shared.slice(0, firstDivider)} onPick={(item) => handleMenuClick(item.onClick)} />
                {/* The FT2 panel's Share: the phone has no panel row for it. */}
                <button onClick={() => handleMenuClick(() => void shareCurrentSong())} className={HALF_ROW}>
                  <Share2 size={18} className="shrink-0 text-accent-primary" />
                  <span className="text-text-primary truncate">Share</span>
                </button>
                {onShowExport && (
                  <button onClick={() => handleMenuClick(onShowExport)} className={HALF_ROW}>
                    <Download size={18} className="shrink-0 text-accent-primary" />
                    <span className="text-text-primary truncate">Export / Import</span>
                  </button>
                )}
                {/* The bar's Play plays the song; this loops the current pattern. */}
                <button onClick={() => handleMenuClick(() => playPattern())} className={HALF_ROW}>
                  <Repeat size={18} className="shrink-0 text-accent-primary" />
                  <span className="text-text-primary truncate">Play Pattern</span>
                </button>
              </div>

              {/* The shared Menu names its own groups from here on. */}
              <SharedRows items={shared.slice(firstDivider)} onPick={(item) => handleMenuClick(item.onClick)} />

              {/* Options */}
              <h3 className={HEADING}>
                Options
              </h3>

              {/* Add to Home Screen */}
              <button
                onClick={() => {
                  setShowInstallModal(true);
                  setIsOpen(false);
                }}
                className={ROW}
              >
                <Smartphone size={20} className="text-accent-primary" />
                <span className="text-text-primary">Add to Home Screen</span>
              </button>

              {onShowHelp && (
                <button
                  onClick={() => handleMenuClick(onShowHelp)}
                  className={ROW}
                >
                  <HelpCircle size={20} className="text-accent-primary" />
                  <span className="text-text-primary">Help</span>
                </button>
              )}

              {/* MIDI Settings — at bottom, not needed for most sessions */}
              <Fold label="MIDI">
                <div className="bg-dark-bgSecondary rounded-lg p-3">
                  <MIDIToolbarDropdown inline={true} onOpenSetup={() => handleMenuClick(() => setShowMidiSetup(true))} />
                </div>
              </Fold>

              {/* User Account */}
              {isServerAvailable && (
                <div className="mt-4">
                  <h3 className={HEADING_FIRST}>
                    Account
                  </h3>
                  {user ? (
                    <div className="bg-dark-bgSecondary rounded-lg p-3">
                      <div className="flex items-center gap-3 mb-3">
                        <div className="p-2 rounded-full bg-accent-primary/20 text-accent-primary">
                          <User size={16} />
                        </div>
                        <div className="flex-1">
                          <div className="text-sm font-medium text-text-primary">{user.username}</div>
                          <div className="text-xs text-text-muted">Signed in</div>
                        </div>
                      </div>
                      {passkeySupported() && (
                        <button data-ui="button"
                          onClick={() => {
                            setShowPasskeys(true);
                            setIsOpen(false);
                          }}
                          className="w-full flex items-center justify-center gap-2 px-3 py-2 mb-2 rounded bg-dark-bgTertiary hover:bg-dark-bgHover transition-colors text-text-secondary hover:text-text-primary text-sm"
                        >
                          <Fingerprint size={14} />
                          Passkeys
                        </button>
                      )}
                      <button data-ui="button"
                        onClick={() => {
                          logout();
                          setIsOpen(false);
                        }}
                        className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded bg-dark-bgTertiary hover:bg-dark-bgHover transition-colors text-text-secondary hover:text-text-primary text-sm"
                      >
                        <LogOut size={14} />
                        Sign Out
                      </button>
                    </div>
                  ) : onShowAuth ? (
                    <button
                      onClick={() => handleMenuClick(onShowAuth)}
                      className={ROW}
                    >
                      <LogIn size={20} className="text-accent-primary" />
                      <div>
                        <div className="text-text-primary font-medium">Sign In</div>
                        <div className="text-xs text-text-muted">Save files to the cloud</div>
                      </div>
                    </button>
                  ) : null}
                </div>
              )}
            </div>
          </div>
        </>
      )}

      {dialogs}

      {/* Add to Home Screen Modal */}
      <AddToHomeScreenModal
        isOpen={showInstallModal}
        onClose={() => setShowInstallModal(false)}
      />
      <PasskeysModal isOpen={showPasskeys} onClose={() => setShowPasskeys(false)} />
      <MIDILearnModal isOpen={showMidiSetup} onClose={() => setShowMidiSetup(false)} />
      {showGroove && <GrooveSettingsModal onClose={() => setShowGroove(false)} />}
    </>
  );
};
