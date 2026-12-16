/**
 * NavBar - Top navigation bar with app title, tabs, and controls
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { BUILD_HASH, BUILD_DATE, BUILD_NUMBER } from '@constants/version';
import { Plus, X, Download, LogOut, User, Users, Settings, Lightbulb, Play, Fingerprint, GraduationCap } from 'lucide-react';
import { DJSetBrowser } from '@components/dj/DJSetBrowser';
import { DownloadModal } from '@components/dialogs/DownloadModal';
import { SettingsModal } from '@components/dialogs/SettingsModal';
import { AuthModal } from '@components/dialogs/AuthModal';
import { PasskeysModal } from '@components/dialogs/PasskeysModal';
import { passkeySupported } from '@lib/auth/passkey';
import { closeStartDialog } from '@lib/startup/startupSequence';
import { CollaborationModal } from '@components/collaboration/CollaborationModal';
import { Button } from '@components/ui/Button';
import { openTutorial } from '@/engine/tour/tutorials';
import { isElectron } from '@utils/electron';
import { useNavBar } from '@hooks/views/useNavBar';
import { VIEW_OPTIONS, switchView } from '@/constants/viewOptions';
import { useUIStore } from '@stores';
import { useThemeStore } from '@stores/useThemeStore';
import { useTourStore } from '@stores/useTourStore';
import { useProjectStore } from '@stores/useProjectStore';
import { useTabsStore } from '@stores/useTabsStore';
import { CustomSelect } from '@components/common/CustomSelect';
import { ServerStatusBadges } from './ServerStatusBadges';
import { useTransportStore } from '@stores/useTransportStore';
import { useHistoryStore } from '@stores/useHistoryStore';
import { useFT2ToolbarActions } from '@stores/useFT2ToolbarActions';
import { ActiveTabSongInfo, useActiveTabSongInfo } from './ActiveTabSongInfo';
import { CinterShrinklerReadout } from '@components/tracker/FT2Toolbar/CinterShrinklerReadout';

const NavBarComponent: React.FC = () => {
  const n = useNavBar();
  // Platform logos from the design card (e.g. Amiga tick-mark), right end of the bar.
  const platformLogos = useThemeStore((s) => s.getCurrentTheme().layers?.logos);
  const activeSongInfo = useActiveTabSongInfo(n.tabs.find((t) => t.id === n.activeTabId)?.name ?? '');

  const editorFullscreen = useUIStore((state) => state.editorFullscreen);
  const openModal = useUIStore((state) => state.openModal);
  const modalOpen = useUIStore((state) => state.modalOpen);
  const closeModal = useUIStore((state) => state.closeModal);
  const startupStage = useUIStore((state) => state.startupJingleStage);
  const tourActive = useTourStore((s) => s.isActive);

  // Dub deck transport bar — shown in the header while the FT2 toolbar's own
  // action row is hidden, so the transport is never absent and never doubled.
  const isPlaying = useTransportStore((s) => s.isPlaying);
  const isLooping = useTransportStore((s) => s.isLooping);
  const isPlayingSong    = isPlaying && !isLooping;
  const isPlayingPattern = isPlaying && isLooping;
  const canUndo = useHistoryStore((s) => s.canUndo);
  const canRedo = useHistoryStore((s) => s.canRedo);
  const ft2Actions = useFT2ToolbarActions();
  /**
   * Show the compact transport exactly when the FT2 toolbar is NOT showing one.
   *
   * `TrackerView` hides `FT2Toolbar` on `editorFullscreen`, and this row exists
   * to replace it while it is hidden. Gating on `!stripCollapsed` instead made
   * those two different questions, and the answers come apart: enabling the bus
   * expands the strip, and expanding the strip sets fullscreen — but each of
   * those effects only fires when ITS OWN input changed, so anything that turns
   * fullscreen off without touching the strip leaves the strip expanded and the
   * toolbar visible. Both rows then render: the doubled Play/Stop pair reported
   * repeatedly, and "fixed" once as a NavBar grid overflow, which it was not.
   *
   * One condition, read from the same flag that hides the toolbar, so the two
   * cannot disagree.
   */
  const dubDeckTransportActive = n.activeView === 'tracker' && editorFullscreen;

  const handleStartTour = useCallback(async () => {
    const { getTourEngine } = await import('@/engine/tour/TourEngine');
    getTourEngine().start();
  }, []);

  const [showDownloadModal, setShowDownloadModal] = useState(false);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [showPasskeys, setShowPasskeys] = useState(false);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [showSettings, setShowSettings] = useState(false);

  // Auto-close collab modal when connection succeeds
  useEffect(() => {
    // Not while the start gesture is pending: a ?collab= start shows this modal
    // as the one start dialog, and only the user's own close (a click) may end
    // it, because that click starts the jingle and unlocks audio.
    if (n.collabStatus === 'connected' && modalOpen === 'collab' && startupStage !== 'awaiting-gesture') {
      closeModal();
    }
  }, [n.collabStatus, modalOpen, closeModal, startupStage]);

  // Close user menu when clicking outside
  useEffect(() => {
    if (!showUserMenu) return;
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (!target.closest('[data-user-menu]')) {
        setShowUserMenu(false);
      }
    };
    document.addEventListener('click', handleClickOutside);
    return () => document.removeEventListener('click', handleClickOutside);
  }, [showUserMenu]);

  const handleAddTab = () => {
    void n.addTab();
  };

  const handleCloseTab = (e: React.MouseEvent, tabId: string) => {
    e.stopPropagation();
    n.closeTab(tabId);
  };

  // ── Editable tab name ───────────────────────────────────────────────────
  const [editingTabId, setEditingTabId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const editInputRef = useRef<HTMLInputElement>(null);

  const commitTabRename = useCallback(() => {
    if (editingTabId && editingName.trim()) {
      useTabsStore.getState().updateTabName(editingTabId, editingName.trim());
      // Also update the project metadata if this is the active tab
      if (editingTabId === n.activeTabId) {
        useProjectStore.getState().setMetadata({ name: editingName.trim() });
      }
    }
    setEditingTabId(null);
  }, [editingTabId, editingName, n.activeTabId]);

  const startTabEdit = useCallback((tabId: string, currentName: string) => {
    setEditingTabId(tabId);
    setEditingName(currentName || 'Untitled');
    // Focus the input on next render
    requestAnimationFrame(() => editInputRef.current?.select());
  }, []);

  return (
    <div data-navbar className="bg-dark-bgSecondary border-b border-dark-border relative z-40">
      {/* Top Bar: Title and Volume */}
      {/* Track template is [auto_1fr_auto], NOT three equal 1fr columns: the left
          group (title + badges + Desktop App + Tips + Tour) is intrinsically wider
          than a 1fr third and grid tracks do not clip overflow, so with grid-cols-3
          it bled into the centered transport and the Tour button overlapped Play
          Song. auto side tracks size to their content and never overflow; the 1fr
          middle absorbs the slack and centers the transport in the gap. */}
      <nav className="grid grid-cols-[auto_1fr_auto] items-center px-4 py-2 border-b border-dark-border">
        {/* Left: App Title */}
        <div className="flex items-center gap-4">
          <h1 className="font-bold text-lg tracking-tight">
            <span className="text-text-primary">DEViLBOX</span>
          </h1>
          <span
            data-version-chip
            className="inline-flex items-center h-6 text-xs font-medium text-text-inverse bg-accent-primary px-2 rounded cursor-help"
            title={`${BUILD_HASH} • ${BUILD_DATE}`}
          >
            1.0.{BUILD_NUMBER}
          </span>
          <ServerStatusBadges />
          {!isElectron() && (
            <Button
              variant="primary"
              size="sm" className="h-6"
              onClick={() => setShowDownloadModal(true)}
              icon={<Download size={14} />}
              iconPosition="left"
              title="Download Desktop App"
            >
              <span className="hidden sm:inline uppercase whitespace-nowrap">Desktop App</span>
            </Button>
          )}
          <button data-ui="button"
            onClick={() => openModal('tips', { initialTab: 'tips' })}
            className="flex items-center gap-1.5 h-6 px-2.5 rounded bg-accent-warning/10 text-accent-warning hover:bg-accent-warning/20 transition-colors"
            title="Tip of the Day"
          >
            <Lightbulb size={14} />
            <span className="text-xs font-bold uppercase tracking-tight">Tips</span>
          </button>
          {!tourActive && (
            <button data-ui="button"
              onClick={handleStartTour}
              className="flex items-center gap-1.5 h-6 px-2.5 rounded bg-accent-primary/10 text-accent-primary hover:bg-accent-primary/20 transition-colors"
              title="Start guided tour (Ctrl+Shift+T)"
            >
              <Play size={14} />
              <span className="text-xs font-bold uppercase tracking-tight">Tour</span>
            </button>
          )}
          {!tourActive && (
            <Button
              variant="ghost"
              size="sm"
              icon={<GraduationCap size={14} />}
              onClick={() => openTutorial('gt-ultra')}
              title="Tutorial: write a SID song in GT Ultra, step by step"
            >
              Tutorial
            </Button>
          )}
        </div>

        {/* Center: FT2 transport — visible when dub deck is expanded.
            min-w-0 lets the 1fr track shrink below content width on narrow
            viewports so the side groups are never pushed/overlapped. */}
        <div className="flex items-center justify-center gap-1 min-w-0 overflow-x-auto no-scrollbar">
        {dubDeckTransportActive && (<>
            <Button
              variant={isPlayingSong ? 'danger' : 'primary'}
              size="sm" className="h-6"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => ft2Actions.playSong?.()}
            >{isPlayingSong ? 'Stop Song' : 'Play Song'}</Button>
            <Button
              variant={isPlayingPattern ? 'danger' : 'primary'}
              size="sm" className="h-6"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => ft2Actions.playPattern?.()}
            >{isPlayingPattern ? 'Stop Pattern' : 'Play Pattern'}</Button>
            <div className="w-px h-4 bg-dark-border mx-0.5 shrink-0" />
            {/* The App-level browser: always mounted, unlike the toolbar's, which is
                hidden by the very fullscreen this row exists for. */}
            <Button variant="ghost" size="sm" className="h-6" onClick={() => useUIStore.getState().setShowFileBrowser(true)}>Load</Button>
            <Button variant="ghost" size="sm" className="h-6" onClick={() => ft2Actions.save?.()}>Save</Button>
            <Button variant="ghost" size="sm" className="h-6" onClick={() => ft2Actions.undo?.()} disabled={!canUndo()}>Undo</Button>
            <Button variant="ghost" size="sm" className="h-6" onClick={() => ft2Actions.redo?.()} disabled={!canRedo()}>Redo</Button>
          </>)}
        </div>

        {/* Right: View Switcher, Settings, MIDI */}
        <div className="flex items-center justify-end gap-2">
          {/* View Switcher */}
          <CustomSelect
            value={n.activeView}
            onChange={(v) => switchView(v, n.activeView)}
            options={VIEW_OPTIONS.map((v) => ({ value: v.value, label: v.label }))}
            title="Switch view"
          />

          {/* Settings */}
          <Button
            variant="ghost"
            size="sm" className="h-6"
            onClick={() => setShowSettings(true)}
            icon={<Settings size={14} />}
            iconPosition="left"
            title="Settings (Ctrl+,)"
          >
            <span className="hidden sm:inline">Settings</span>
          </Button>

          {/* DJ Sets — only shown in DJ and VJ views */}
          {(n.activeView === 'dj' || n.activeView === 'vj') && <DJSetBrowser />}

          {/* Collab */}
          <button data-ui="button"
            onClick={() => useUIStore.getState().openModal('collab')}
            className={`flex items-center gap-1 h-6 px-2 text-[10px] font-medium rounded transition-colors ${
              n.collabStatus === 'connected'
                ? 'bg-accent-primary/20 text-accent-primary'
                : 'text-text-secondary hover:text-text-primary hover:bg-dark-bgHover'
            }`}
            title={n.collabStatus === 'connected' ? 'Collaboration active' : 'Start live collaboration'}
          >
            <Users size={14} />
            <span className="hidden sm:inline">Collab</span>
            {n.collabStatus === 'connected' && (
              <span className="w-1.5 h-1.5 rounded-full bg-accent-success animate-pulse" />
            )}
          </button>

          {/* Sign In / User Menu (far right, Web only) */}
          {!isElectron() && n.isServerAvailable && (
            <div className="relative flex" data-user-menu>
              {n.authUser ? (
                <>
                  <button
                    onClick={() => setShowUserMenu(!showUserMenu)}
                    className="flex items-center gap-2 h-6 px-2 rounded text-[10px] text-text-secondary hover:text-text-primary hover:bg-dark-bgHover transition-colors"
                    title={`Logged in as ${n.authUser.username}`}
                  >
                    <User size={14} className="text-accent-success" />
                    <span className="hidden sm:inline">{n.authUser.username}</span>
                  </button>
                  {showUserMenu && (
                    <div className="absolute right-0 top-full mt-1 bg-dark-bgTertiary border border-dark-border rounded-md shadow-lg z-[99990] min-w-[160px]">
                      <div className="px-3 py-2 border-b border-dark-border">
                        <p className="text-xs text-text-muted">Signed in as</p>
                        <p className="text-sm font-medium text-text-primary truncate">{n.authUser.username}</p>
                      </div>
                      {passkeySupported() && (
                        <button
                          onClick={() => {
                            setShowPasskeys(true);
                            setShowUserMenu(false);
                          }}
                          className="w-full text-left px-3 py-2 text-sm text-text-secondary hover:bg-dark-bgHover hover:text-text-primary transition-colors flex items-center gap-2"
                        >
                          <Fingerprint size={14} />
                          Passkeys
                        </button>
                      )}
                      <button
                        onClick={() => {
                          n.logout();
                          setShowUserMenu(false);
                        }}
                        className="w-full text-left px-3 py-2 text-sm text-text-secondary hover:bg-dark-bgHover hover:text-text-primary transition-colors flex items-center gap-2"
                      >
                        <LogOut size={14} />
                        Sign Out
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <Button
                  variant="ghost"
                  size="sm" className="h-6"
                  onClick={() => setShowAuthModal(true)}
                  icon={<User size={14} />}
                  iconPosition="left"
                  title="Sign in to save files to the cloud"
                >
                  <span className="hidden sm:inline whitespace-nowrap">Sign In</span>
                </Button>
              )}
            </div>
          )}
          {platformLogos?.map((logo) => (
            <img key={logo} src={`/images/platform-logos/${logo}`} alt="" className="h-[1lh] w-auto" />
          ))}
        </div>
      </nav>

      {/* Tab Bar — hidden in DJ/VJ views and editor fullscreen */}
      {n.activeView !== 'dj' && n.activeView !== 'vj' && !editorFullscreen && <div className="flex items-center px-2 py-1 border-b border-dark-border bg-dark-bgTertiary">
        {/* Tabs */}
        {/* scrollbar-hidden: the active tab's -mb-px overflows by 1px, which drew a vertical scrollbar beside the tab */}
        <div className="flex items-center gap-1 overflow-x-auto scrollbar-hidden">
          {n.tabs.map((tab) => (
            <button data-ui="button"
              key={tab.id}
              onClick={() => n.setActiveTab(tab.id)}
              title={n.activeTabId === tab.id ? activeSongInfo.tooltip || undefined : undefined}
              onDoubleClick={() => startTabEdit(tab.id, tab.name)}
              className={`
                group flex items-center gap-2 px-3 py-1.5 rounded-t-md text-sm font-medium
                transition-all duration-150 flex-shrink-0
                ${n.activeTabId === tab.id
                  ? 'bg-dark-bg text-text-primary border-t border-x border-dark-border -mb-px'
                  : 'bg-dark-bgSecondary text-text-secondary hover:text-text-primary hover:bg-dark-bg/50'
                }
              `}
            >
              {editingTabId === tab.id ? (
                <input
                  ref={editInputRef}
                  type="text"
                  value={editingName}
                  onChange={(e) => setEditingName(e.target.value)}
                  onBlur={commitTabRename}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commitTabRename();
                    if (e.key === 'Escape') setEditingTabId(null);
                    e.stopPropagation();
                  }}
                  onClick={(e) => e.stopPropagation()}
                  className="bg-dark-bgSecondary border border-accent-primary/50 rounded px-1 py-0 text-sm font-medium text-text-primary outline-none min-w-[80px]"
                  autoFocus
                />
              ) : (
                <span className="flex items-center">
                  {n.activeTabId === tab.id
                    ? <ActiveTabSongInfo info={activeSongInfo} />
                    : (tab.name || 'Untitled')}
                  {tab.isDirty && <span className="text-accent-primary ml-1">*</span>}
                  {n.activeTabId === tab.id && <CinterShrinklerReadout />}
                </span>
              )}
              {n.tabs.length > 1 && (
                <span
                  onClick={(e) => handleCloseTab(e, tab.id)}
                  className={`
                    flex-shrink-0 p-0.5 rounded hover:bg-dark-border/50
                    ${n.activeTabId === tab.id ? 'opacity-60 hover:opacity-100' : 'opacity-0 group-hover:opacity-60 hover:!opacity-100'}
                  `}
                >
                  <X size={12} />
                </span>
              )}
            </button>
          ))}
        </div>

        {/* Add Tab Button */}
        <button
          onClick={handleAddTab}
          className="flex-shrink-0 ml-2 p-1.5 rounded hover:bg-dark-border/50 text-text-muted hover:text-text-primary transition-colors"
          title="New project tab"
        >
          <Plus size={16} />
        </button>
      </div>}

      {/* Download Modal */}
      <DownloadModal
        isOpen={showDownloadModal}
        onClose={() => setShowDownloadModal(false)}
      />

      {/* Auth Modal */}
      <AuthModal
        isOpen={showAuthModal}
        onClose={() => setShowAuthModal(false)}
      />

      <PasskeysModal isOpen={showPasskeys} onClose={() => setShowPasskeys(false)} />

      {/* Collaboration Modal */}
      {modalOpen === 'collab' && (
        <CollaborationModal
          isOpen={true}
          onClose={closeStartDialog}
        />
      )}

      {/* Settings Modal */}
      {showSettings && <SettingsModal onClose={() => setShowSettings(false)} />}
    </div>
  );
};

// PERFORMANCE: Wrap in React.memo to prevent unnecessary re-renders
export const NavBar = React.memo(NavBarComponent);
