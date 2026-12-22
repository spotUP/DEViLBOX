/**
 * AppLayout - Main application layout container
 */

import React from 'react';
import { NavBar } from './NavBar';
import { AgentControlSign } from './AgentControlSign';
import { MobileMenu } from './MobileMenu';
import { MobileTabBar } from './MobileTabBar';
import { useAgentLink } from '@hooks/useAgentLink';
import { useResponsiveSafe } from '@/contexts/ResponsiveContext';
import { DevilboxLogo } from '@components/ui/DevilboxLogo';
import { useUIStore } from '@/stores';
import { AIPanel } from '@components/ai/AIPanel';

interface AppLayoutProps {
  children: React.ReactNode;
  onShowSettings?: () => void;
  onShowExport?: () => void;
  onShowHelp?: () => void;
  onShowMasterFX?: () => void;
  onShowPatterns?: () => void;
  onLoad?: () => void;
  onSave?: () => void;
  onNew?: () => void;
  onClear?: () => void;
  onShowInstruments?: () => void;
  onShowPatternOrder?: () => void;
  onShowDrumpads?: () => void;
  onShowGrooveSettings?: () => void;
  onShowAuth?: () => void;
}

export const AppLayout: React.FC<AppLayoutProps> = ({
  children,
  onShowSettings,
  onShowExport,
  onShowHelp,
  onShowMasterFX,
  onShowPatterns,
  onLoad,
  onSave,
  onNew,
  onClear,
  onShowInstruments,
  onShowPatternOrder,
  onShowDrumpads,
  onShowGrooveSettings,
  onShowAuth,
}) => {
  // The bottom tab bar follows the D1 signal: a coarse pointer AND a small
  // screen. See src/hooks/useBreakpoint.ts.
  const { isPhone, isMobile } = useResponsiveSafe();
  useAgentLink();
  const activeView = useUIStore((s) => s.activeView);
  const isFullscreenView = activeView === 'vj' || activeView === 'dj';
  // The hamburger also replaces the NavBar in a narrow desktop window. The
  // fullscreen views keep their own top bar there, view switch included.
  const isNarrowDesktop = isMobile && !isPhone && !isFullscreenView;
  const showMenu = isPhone || isNarrowDesktop;

  return (
    <div className="h-screen w-screen flex flex-col bg-dark-bg text-text-primary overflow-hidden">
      {/* Top Navigation Bar - Hidden on mobile and in fullscreen views (VJ, DJ) */}
      {!isFullscreenView && (
        <div className={showMenu ? 'hidden' : 'block'}>
          <NavBar showAgentSign={!showMenu} />
        </div>
      )}

      {/* Views without the navigation bar still show who is in control */}
      {(isFullscreenView || showMenu) && <AgentControlSign ownRow />}

      {/* Room for the fixed menu button, so it never covers the tracker toolbar */}
      {isNarrowDesktop && (
        <div className="flex items-center h-14 px-3 shrink-0 bg-dark-bgSecondary border-b border-dark-border">
          <DevilboxLogo variant="horizontal" size={20} />
        </div>
      )}

      {/* Hamburger menu: phones and narrow desktop windows */}
      {showMenu && (
        <MobileMenu
          onShowSettings={onShowSettings}
          onShowExport={onShowExport}
          onShowHelp={onShowHelp}
          onShowMasterFX={onShowMasterFX}
          onShowPatterns={onShowPatterns}
          onLoad={onLoad}
          onSave={onSave}
          onNew={onNew}
          onClear={onClear}
          onShowInstruments={onShowInstruments}
          onShowPatternOrder={onShowPatternOrder}
          onShowDrumpads={onShowDrumpads}
          onShowGrooveSettings={onShowGrooveSettings}
          onShowAuth={onShowAuth}
        />
      )}

      {/* Main Content Area — add bottom padding on mobile for tab bar */}
      <main
        key={isPhone ? activeView : 'desktop'}
        className={`flex-1 flex min-h-0 min-w-0 overflow-hidden ${isPhone ? 'mobile-bottom-padding animate-fade-in-fast' : ''}`}
      >
        {children}
        <AIPanel />
      </main>

      {/* Mobile Bottom Tab Bar */}
      {isPhone && (
        <MobileTabBar onShowInstruments={onShowInstruments} />
      )}
    </div>
  );
};
