/**
 * NavBar - the fixed top bar, the same in every view: logo, the five views, Settings (top left),
 * then the secondary buttons; below it the Menu and the song tabs. Without song tabs (DJ, VJ, fullscreen) the Menu is in the bar.
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { BUILD_HASH, BUILD_DATE, BUILD_NUMBER } from '@constants/version';
import { Plus, X, Download, LogOut, User, Settings, Lightbulb, Play, Fingerprint, GraduationCap, ChevronDown } from 'lucide-react';
import { DropdownButton, type MenuItemType } from '@components/common/ContextMenu';
import { DownloadModal } from '@components/dialogs/DownloadModal';
import { SettingsModal } from '@components/dialogs/SettingsModal';
import { AuthModal } from '@components/dialogs/AuthModal';
import { PasskeysModal } from '@components/dialogs/PasskeysModal';
import { passkeySupported } from '@lib/auth/passkey';
import { closeStartDialog } from '@lib/startup/startupSequence';
import { CollaborationModal } from '@components/collaboration/CollaborationModal';
import { Button } from '@components/ui/Button';
import { XyPadButton } from '@components/xypad/XyPadBar';
import { DevilboxLogo } from '@components/ui/DevilboxLogo';
import { openTutorial } from '@/engine/tour/tutorials';
import { isElectron } from '@utils/electron';
import { useNavBar } from '@hooks/views/useNavBar';
import { NAV_BAR_VIEWS, switchView } from '@/constants/viewOptions';
import { useUIStore } from '@stores';
import { useTourStore } from '@stores/useTourStore';
import { useProjectStore } from '@stores/useProjectStore';
import { useTabsStore } from '@stores/useTabsStore';
import { AgentControlSign } from './AgentControlSign';
import { MainMenu } from './MainMenu';
import { useCalmLayout, useMoreControls } from '@components/ui/CalmLayout';
import { useQuietTextColor } from './quietText';
import { useThemeStore, exclusiveThemeActive } from '@stores/useThemeStore';
import { ServerStatusBadges } from './ServerStatusBadges';
import { useTransportStore } from '@stores/useTransportStore';
import { useHistoryStore } from '@stores/useHistoryStore';
import { useFT2ToolbarActions } from '@stores/useFT2ToolbarActions';
import { ActiveTabSongInfo, useActiveTabSongInfo } from './ActiveTabSongInfo';
import { CinterShrinklerReadout } from '@components/tracker/FT2Toolbar/CinterShrinklerReadout';

/** `showAgentSign`: false while the bar is hidden and AppLayout shows the sign itself. */
const NavBarComponent: React.FC<{ showAgentSign?: boolean }> = ({ showAgentSign = true }) => {
  const n = useNavBar();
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
  const showSongTabs = n.activeView !== 'dj' && n.activeView !== 'vj' && !editorFullscreen;
  // Modern Dark only: the secondary buttons sit behind one More button.
  const more = useMoreControls('md', 'ghost');
  const calm = useCalmLayout();
  // "Quiet line": the bar sits on the page colour, only Menu has a fill, all other text rests in the inactive colour.
  const quietText = useQuietTextColor();
  const rest = 'text-[color:var(--quiet-text)]';
  const quiet = `h-7 px-2 ${rest} hover:text-text-primary focus-visible:ring-1 focus-visible:ring-accent-primary`;
  // The Silver 303 looks stay pure: no amber line, the active view is a reversed printed block.
  const printed = useThemeStore(exclusiveThemeActive);
  const activeView = printed
    ? 'h-7 px-2 !rounded-sm !bg-text-primary !text-text-inverse'
    : 'h-7 px-2 !rounded-none !text-text-primary border-b-2 border-b-accent-primary';
  // Tips, Tour and Tutorial in one dropdown. While a tour runs the two that would start another are disabled.
  const learnItems: MenuItemType[] = [
    { id: 'tips', label: 'Tips', icon: <Lightbulb size={13} />, title: 'Tip of the Day', onClick: () => openModal('tips', { initialTab: 'tips' }) },
    { id: 'tour', label: 'Tour', icon: <Play size={13} />, title: 'Start guided tour', shortcut: 'Ctrl+Shift+T', disabled: tourActive, onClick: () => void handleStartTour() },
    { id: 'tutorial', label: 'Tutorial', icon: <GraduationCap size={13} />, title: 'Write a SID song in GT Ultra, step by step', disabled: tourActive, onClick: () => openTutorial('gt-ultra') },
  ];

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
    <div data-navbar className="bg-dark-bg relative z-40" style={{ '--quiet-text': quietText } as React.CSSProperties}>
      {/* Top Bar: Title and Volume */}
      {/* Track template is [auto_1fr_auto], NOT three equal 1fr columns: the left
          group (title + badges + Desktop App + Tips + Tour) is intrinsically wider
          than a 1fr third and grid tracks do not clip overflow, so with grid-cols-3
          it bled into the centered transport and the Tour button overlapped Play
          Song. auto side tracks size to their content and never overflow; the 1fr
          middle absorbs the slack and centers the transport in the gap. */}
      <nav className="grid grid-cols-[auto_1fr_auto] items-center h-8 px-3 border-b border-dark-border">
        {/* Left: App Title */}
        <div className="flex items-center gap-1.5">
          <h1 className="flex items-center mr-1.5">
            <DevilboxLogo variant="horizontal" size={17} />
          </h1>
          {/* The Menu stands left of the song tabs; a view without that row keeps it here. */}
          {!showSongTabs && <MainMenu />}
          <div data-view-switcher role="group" aria-label="Views" className="inline-flex items-center gap-0.5 shrink-0">
            {NAV_BAR_VIEWS.map((v) => (
              <Button
                key={v.value}
                variant="ghost"
                size="md"
                aria-pressed={n.activeView === v.value}
                className={n.activeView === v.value ? activeView : quiet}
                onClick={() => switchView(v.value, n.activeView)}
                title={v.label}
              >
                {/* Short names until the window is wide enough for the full ones. */}
                <span className="2xl:hidden">{v.shortLabel}</span>
                <span className="hidden 2xl:inline whitespace-nowrap">{v.label}</span>
              </Button>
            ))}
          </div>
          <Button
            variant="ghost"
            size="md"
            className={quiet}
            onClick={() => setShowSettings(true)}
            icon={<Settings size={13} />}
            iconPosition="left"
            title="Settings (Ctrl+,)"
            data-settings-button
          >
            Settings
          </Button>
          <span
            data-version-chip
            className={`inline-flex items-center h-7 text-[11px] font-mono ${rest} cursor-help`}
            title={`${BUILD_HASH} • ${BUILD_DATE}`}
          >
            1.0.{BUILD_NUMBER}
          </span>
          {more.button}
          {more.wrap(<>
          <ServerStatusBadges />
          {!isElectron() && (
            <Button
              variant="ghost"
              size="md"
              className={quiet}
              onClick={() => setShowDownloadModal(true)}
              icon={<Download size={13} />}
              iconPosition="left"
              title="Download Desktop App"
            >
              <span className="hidden sm:inline whitespace-nowrap">Desktop App</span>
            </Button>
          )}
          <DropdownButton items={learnItems} zIndex={200} dataUi="learn-menu" title="Learn: tips, the guided tour and the tutorial"
            className={`inline-flex items-center justify-center gap-1.5 font-normal transition-colors focus:outline-none btn-ghost btn-md ${quiet}`}>
            <GraduationCap size={13} />
            Learn
            <ChevronDown size={11} aria-hidden />
          </DropdownButton>
          </>)}
        </div>

        {/* Center: FT2 transport — visible when dub deck is expanded.
            min-w-0 lets the 1fr track shrink below content width on narrow
            viewports so the side groups are never pushed/overlapped. */}
        <div className="flex items-center justify-center gap-1 min-w-0 overflow-x-auto no-scrollbar">
        {dubDeckTransportActive && (<>
            <Button
              variant={isPlayingSong ? 'danger' : 'primary'}
              size="md"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => ft2Actions.playSong?.()}
            >{isPlayingSong ? 'Stop Song' : 'Play Song'}</Button>
            <Button
              variant={isPlayingPattern ? 'danger' : 'primary'}
              size="md"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => ft2Actions.playPattern?.()}
            >{isPlayingPattern ? 'Stop Pattern' : 'Play Pattern'}</Button>
            <div className="w-px h-4 bg-dark-border mx-0.5 shrink-0" />
            {/* The App-level browser: always mounted, unlike the toolbar's, which is
                hidden by the very fullscreen this row exists for. */}
            <Button variant="ghost" size="md" onClick={() => useUIStore.getState().setShowFileBrowser(true)}>Load</Button>
            <Button variant="ghost" size="md" onClick={() => ft2Actions.save?.()}>Save</Button>
            <Button variant="ghost" size="md" onClick={() => ft2Actions.undo?.()} disabled={!canUndo()}>Undo</Button>
            <Button variant="ghost" size="md" onClick={() => ft2Actions.redo?.()} disabled={!canRedo()}>Redo</Button>
          </>)}
        </div>

        {/* Right: agent sign, Effect pad, account */}
        <div className="flex items-center justify-end gap-1.5">
          {showAgentSign && <AgentControlSign />}
          {(n.activeView === 'tracker' || n.activeView === 'launcher' || n.activeView === 'dj') && <XyPadButton />}
          {more.wrap(<>
          {/* Sign In / User Menu (far right, Web only) */}
          {!isElectron() && n.isServerAvailable && (
            <div className="relative flex" data-user-menu>
              {n.authUser ? (
                <>
                  <Button
                    variant="ghost"
                    size="md"
                    className={quiet}
                    onClick={() => setShowUserMenu(!showUserMenu)}
                    icon={<User size={13} className="text-accent-success" />}
                    title={`Logged in as ${n.authUser.username}`}
                  >
                    <span className="hidden sm:inline">{n.authUser.username}</span>
                  </Button>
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
                  size="md"
                  className={quiet}
                  onClick={() => setShowAuthModal(true)}
                  icon={<User size={13} />}
                  iconPosition="left"
                  title="Sign in to save files to the cloud"
                >
                  <span className="hidden sm:inline whitespace-nowrap">Sign In</span>
                </Button>
              )}
            </div>
          )}
          </>)}
        </div>
      </nav>

      {/* Tab Bar — hidden in DJ/VJ views and editor fullscreen */}
      {/* Calmer Modern Dark: no strip under the tabs, they stand on the row's bottom line and the active one has the panel's colour. */}
      {showSongTabs && <div data-song-tabs className={`flex px-3 ${calm ? 'items-end pt-1' : 'items-center py-1'} border-b border-dark-border bg-dark-bgTertiary`}>
        {/* Calm: the tabs stand on the row's bottom line, the Menu and + do not. */}
        <div className={`flex-shrink-0 mr-2 ${calm ? 'mb-1' : ''}`}><MainMenu /></div>
        {/* Tabs fill the row's height: the top edge of the Menu and the +, down to the row's bottom line (owner 2026-12-27).
            Where the row centres its buttons that is the height of the Menu and the +. data-ft-free-height: the 24 px
            control height of the pixel looks (card-look.css) made the tabs shorter than that and left them 4 px low. */}
        {/* scrollbar-hidden: the active tab's -mb-px overflows by 1px, which drew a vertical scrollbar beside the tab */}
        <div className="flex self-stretch gap-1 overflow-x-auto scrollbar-hidden">
          {n.tabs.map((tab) => (
            <button data-ui="button" data-ft-free-height
              key={tab.id}
              onClick={() => n.setActiveTab(tab.id)}
              title={n.activeTabId === tab.id ? activeSongInfo.tooltip || undefined : undefined}
              onDoubleClick={() => startTabEdit(tab.id, tab.name)}
              className={`
                group flex items-center gap-2 px-3 box-border rounded-t-md text-sm font-medium
                transition-all duration-150 flex-shrink-0
                ${n.activeTabId === tab.id
                  ? `${calm ? 'bg-dark-bgSecondary' : 'bg-dark-bg'} text-text-primary border-t border-x border-dark-border -mb-px`
                  : `${calm ? 'bg-dark-bg hover:bg-dark-bgHover' : 'bg-dark-bgSecondary hover:bg-dark-bg/50'} text-text-secondary hover:text-text-primary`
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
        <Button
          variant="default"
          size="md"
          onClick={handleAddTab}
          className={`flex-shrink-0 ml-2 h-7 !px-1.5 ${calm ? 'mb-1' : ''}`}
          title="New project tab"
          aria-label="New project tab"
        >
          <Plus size={14} />
        </Button>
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
