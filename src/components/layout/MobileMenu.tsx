/**
 * MobileMenu - Hamburger menu for mobile devices
 * Provides access to MIDI, settings, export, and other features
 */

import React, { useState, useRef, useCallback } from 'react';
import { Menu, X, Check, Settings, Download, HelpCircle, Sliders, Zap, FolderOpen, List, Music, Grid3x3, Clock, Smartphone, LogIn, LogOut, User, LayoutGrid, Radio, Disc3, Monitor, Columns, Grid2x2, Music4, Fingerprint, Share2, Undo2, Redo2, Crosshair, Repeat } from 'lucide-react';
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
import { AddToHomeScreenModal } from '@components/dialogs/AddToHomeScreenModal';
import { PasskeysModal } from '@components/dialogs/PasskeysModal';
import { passkeySupported } from '@lib/auth/passkey';
import { useAuthStore } from '@stores/useAuthStore';
import { useUIStore } from '@stores/useUIStore';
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
      <h3 className="text-xs font-bold text-text-muted uppercase mb-2 px-3">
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
            <span className="text-[10px] font-medium">{label}</span>
          </button>
        ))}
      </div>
    </>
  );
};

/** Entries of the shared Menu that have a row of their own here. Every other entry is drawn from the shared list. */
const OWN_ROWS: Record<string, true> = { load: true, 'play-pattern': true, share: true, undo: true, redo: true, export: true, help: true };

/** Rows for entries of the shared Menu; a submenu becomes a heading with its rows. */
const SharedRows: React.FC<{ items: MenuItemType[]; onPick: (item: MenuItem) => void }> = ({ items, onPick }) => (
  <>
    {items.map((item) => {
      if (item.type === 'divider') return item.label ? <h3 key={item.label} className="text-xs font-medium text-text-muted mb-2 px-3 mt-6">{item.label}</h3> : null;
      if (item.submenu) {
        return (
          <React.Fragment key={item.id}>
            <h3 className="text-xs font-medium text-text-muted mb-2 px-3 mt-6">{item.label}</h3>
            <SharedRows items={item.submenu} onPick={onPick} />
          </React.Fragment>
        );
      }
      return (
        <button
          key={item.id}
          onClick={() => onPick(item)}
          disabled={item.disabled}
          title={item.title}
          aria-pressed={item.checked}
          className="w-full flex items-center gap-3 px-3 py-3 rounded-lg bg-dark-bgSecondary hover:bg-dark-bgHover transition-colors text-left disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <span className={`w-5 flex justify-center ${item.danger ? 'text-accent-error' : 'text-accent-primary'}`}>{item.checked ? <Check size={20} /> : item.icon}</span>
          <span className={item.danger ? 'text-accent-error' : 'text-text-primary'}>{item.label}</span>
        </button>
      );
    })}
  </>
);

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
  const { user, logout, isServerAvailable } = useAuthStore();

  // Swipe-to-dismiss: track touch start X, close on rightward swipe
  const touchStartX = useRef(0);
  const panelRef = useRef<HTMLDivElement>(null);
  const handleTouchStart = useCallback((e: React.TouchEvent) => {
    touchStartX.current = e.touches[0].clientX;
  }, []);
  const handleTouchEnd = useCallback((e: React.TouchEvent) => {
    const deltaX = e.changedTouches[0].clientX - touchStartX.current;
    if (deltaX > 60) { // Swipe right > 60px to dismiss
      haptics.selection();
      setIsOpen(false);
    }
  }, []);

  const activeView = useUIStore((s) => s.activeView);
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
            ref={panelRef}
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
            className="fixed top-0 right-0 bottom-0 w-full bg-dark-bgTertiary z-[99998] flex flex-col animate-slide-in-right"
          >
            {/* Header */}
            <div className="flex-shrink-0 bg-dark-bgSecondary border-b border-dark-border p-4 flex items-center justify-between">
              <h2 className="font-bold text-lg text-text-primary">Menu</h2>
            </div>

            {/* Menu Items - Scrollable */}
            <div className="flex-1 overflow-y-auto p-4 space-y-2">
              {/* View Switcher — always visible so users can never get stuck */}
              <ViewSwitcher onClose={() => setIsOpen(false)} />

              {/* File Operations */}
              <h3 className="text-xs font-bold text-text-muted uppercase mb-2 px-3 mt-6">
                File
              </h3>

              {onLoad && (
                <button
                  onClick={() => handleMenuClick(onLoad)}
                  className="w-full flex items-center gap-3 px-3 py-3 rounded-lg bg-dark-bgSecondary hover:bg-dark-bgHover transition-colors text-left"
                >
                  <FolderOpen size={20} className="text-accent-primary" />
                  <span className="text-text-primary font-medium">Load</span>
                </button>
              )}

              {/* The FT2 panel's Share, Undo and Redo: the phone has no panel row for them. */}
              <button
                onClick={() => handleMenuClick(() => void shareCurrentSong())}
                className="w-full flex items-center gap-3 px-3 py-3 rounded-lg bg-dark-bgSecondary hover:bg-dark-bgHover transition-colors text-left disabled:opacity-50"
              >
                <Share2 size={20} className="text-accent-primary" />
                <span className="text-text-primary font-medium">Share</span>
              </button>

              {/* The bar's Play plays the song; this loops the current pattern. */}
              <button
                onClick={() => handleMenuClick(() => playPattern())}
                className="w-full flex items-center gap-3 px-3 py-3 rounded-lg bg-dark-bgSecondary hover:bg-dark-bgHover transition-colors text-left disabled:opacity-50"
              >
                <Repeat size={20} className="text-accent-primary" />
                <span className="text-text-primary font-medium">Play Pattern</span>
              </button>

              <button
                onClick={() => handleMenuClick(() => useTrackerStore.getState().undoEdit())}
                disabled={!canUndo}
                className="w-full flex items-center gap-3 px-3 py-3 rounded-lg bg-dark-bgSecondary hover:bg-dark-bgHover transition-colors text-left disabled:opacity-50"
              >
                <Undo2 size={20} className="text-accent-primary" />
                <span className="text-text-primary font-medium">Undo</span>
              </button>

              <button
                onClick={() => handleMenuClick(() => useTrackerStore.getState().redoEdit())}
                disabled={!canRedo}
                className="w-full flex items-center gap-3 px-3 py-3 rounded-lg bg-dark-bgSecondary hover:bg-dark-bgHover transition-colors text-left disabled:opacity-50"
              >
                <Redo2 size={20} className="text-accent-primary" />
                <span className="text-text-primary font-medium">Redo</span>
              </button>

              {onShowExport && (
                <button
                  onClick={() => handleMenuClick(onShowExport)}
                  className="w-full flex items-center gap-3 px-3 py-3 rounded-lg bg-dark-bgSecondary hover:bg-dark-bgHover transition-colors text-left"
                >
                  <Download size={20} className="text-accent-primary" />
                  <span className="text-text-primary font-medium">Export / Import</span>
                </button>
              )}

              <SharedRows items={shared.slice(0, firstDivider)} onPick={(item) => handleMenuClick(item.onClick)} />

              {/* The shared Menu names its own groups from here on. */}
              <SharedRows items={shared.slice(firstDivider)} onPick={(item) => handleMenuClick(item.onClick)} />

              {/* View / Panels */}
              <h3 className="text-xs font-bold text-text-muted uppercase mb-2 px-3 mt-6">
                View
              </h3>

              {onShowPatternOrder && (
                <button
                  onClick={() => handleMenuClick(onShowPatternOrder)}
                  disabled={noGridReason !== undefined}
                  title={noGridReason}
                  className="w-full flex items-center gap-3 px-3 py-3 rounded-lg bg-dark-bgSecondary hover:bg-dark-bgHover transition-colors text-left disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <List size={20} className="text-accent-primary" />
                  <span className="text-text-primary font-medium">Pattern Order</span>
                </button>
              )}

              {onShowInstruments && (
                <button
                  onClick={() => handleMenuClick(onShowInstruments)}
                  className="w-full flex items-center gap-3 px-3 py-3 rounded-lg bg-dark-bgSecondary hover:bg-dark-bgHover transition-colors text-left"
                >
                  <Music size={20} className="text-accent-primary" />
                  <span className="text-text-primary font-medium">Instruments</span>
                </button>
              )}

              {(activeView === 'tracker' || activeView === 'launcher' || activeView === 'dj') && (
                <button
                  onClick={() => handleMenuClick(() => useXyPadStore.getState().setOpen(!useXyPadStore.getState().open))}
                  className="w-full flex items-center gap-3 px-3 py-3 rounded-lg bg-dark-bgSecondary hover:bg-dark-bgHover transition-colors text-left"
                >
                  <Crosshair size={20} className="text-accent-primary" />
                  <span className="text-text-primary font-medium">Effect pad</span>
                </button>
              )}

              {onShowDrumpads && (
                <button
                  onClick={() => handleMenuClick(onShowDrumpads)}
                  className="w-full flex items-center gap-3 px-3 py-3 rounded-lg bg-dark-bgSecondary hover:bg-dark-bgHover transition-colors text-left"
                >
                  <Grid3x3 size={20} className="text-accent-primary" />
                  <span className="text-text-primary font-medium">Drum Pads</span>
                </button>
              )}

              {onShowPatterns && (
                <button
                  onClick={() => handleMenuClick(onShowPatterns)}
                  className="w-full flex items-center gap-3 px-3 py-3 rounded-lg bg-dark-bgSecondary hover:bg-dark-bgHover transition-colors text-left"
                >
                  <Zap size={20} className="text-accent-primary" />
                  <span className="text-text-primary font-medium">Patterns</span>
                </button>
              )}

              {onShowMasterFX && (
                <button
                  onClick={() => handleMenuClick(onShowMasterFX)}
                  className="w-full flex items-center gap-3 px-3 py-3 rounded-lg bg-dark-bgSecondary hover:bg-dark-bgHover transition-colors text-left"
                >
                  <Sliders size={20} className="text-accent-primary" />
                  <span className="text-text-primary font-medium">Master Effects</span>
                </button>
              )}

              {/* Options */}
              <h3 className="text-xs font-bold text-text-muted uppercase mb-2 px-3 mt-6">
                Options
              </h3>

              {/* Add to Home Screen */}
              <button
                onClick={() => {
                  setShowInstallModal(true);
                  setIsOpen(false);
                }}
                className="w-full flex items-center gap-3 px-3 py-3 rounded-lg bg-dark-bgSecondary hover:bg-dark-bgHover transition-colors text-left"
              >
                <Smartphone size={20} className="text-accent-primary" />
                <span className="text-text-primary font-medium">Add to Home Screen</span>
              </button>

              {onShowGrooveSettings && (
                <button
                  onClick={() => handleMenuClick(onShowGrooveSettings)}
                  className="w-full flex items-center gap-3 px-3 py-3 rounded-lg bg-dark-bgSecondary hover:bg-dark-bgHover transition-colors text-left"
                >
                  <Clock size={20} className="text-accent-primary" />
                  <span className="text-text-primary font-medium">Groove Settings</span>
                </button>
              )}

              {onShowSettings && (
                <button
                  onClick={() => handleMenuClick(onShowSettings)}
                  className="w-full flex items-center gap-3 px-3 py-3 rounded-lg bg-dark-bgSecondary hover:bg-dark-bgHover transition-colors text-left"
                >
                  <Settings size={20} className="text-accent-primary" />
                  <span className="text-text-primary font-medium">Settings</span>
                </button>
              )}

              {onShowHelp && (
                <button
                  onClick={() => handleMenuClick(onShowHelp)}
                  className="w-full flex items-center gap-3 px-3 py-3 rounded-lg bg-dark-bgSecondary hover:bg-dark-bgHover transition-colors text-left"
                >
                  <HelpCircle size={20} className="text-accent-primary" />
                  <span className="text-text-primary font-medium">Help</span>
                </button>
              )}

              {/* MIDI Settings — at bottom, not needed for most sessions */}
              <h3 className="text-xs font-bold text-text-muted uppercase mb-2 px-3 mt-6">
                MIDI
              </h3>
              <div className="bg-dark-bgSecondary rounded-lg p-3">
                <MIDIToolbarDropdown inline={true} />
              </div>

              {/* User Account */}
              {isServerAvailable && (
                <div className="mt-4">
                  <h3 className="text-xs font-bold text-text-muted uppercase mb-2 px-3">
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
                      className="w-full flex items-center gap-3 px-3 py-3 rounded-lg bg-dark-bgSecondary hover:bg-dark-bgHover transition-colors text-left"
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
    </>
  );
};
