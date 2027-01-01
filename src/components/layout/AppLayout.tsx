/**
 * AppLayout - Main application layout container
 */

import React, { useEffect, useState } from 'react';
import { NavBar } from './NavBar';
import { AgentControlSign } from './AgentControlSign';
import { MobileMenu } from './MobileMenu';
import { MobileTabBar } from './MobileTabBar';
import { useBottomBarFlag } from './responsive/useBottomBarFlag';
import { installTouchArea } from '@/lib/touch/touchArea';
import { PhoneInstrumentSheet } from '@components/instruments/mobile/PhoneInstrumentSheet';
import { PHONE_INSTRUMENT_SHEET } from '@components/instruments/mobile/phoneInstrumentSheetId';
import { useMobilePanelStore } from '@stores/useMobilePanelStore';
import { useAgentLink } from '@hooks/useAgentLink';
import { useResponsiveSafe } from '@/contexts/ResponsiveContext';
import { useSideRailShown, useTopBarHidden } from './useTopBarHidden';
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
  onShowInstruments,
  onShowPatternOrder,
  onShowDrumpads,
  onShowGrooveSettings,
  onShowAuth,
}) => {
  // The bottom tab bar follows the D1 signal: a coarse pointer AND a small
  // screen. See src/hooks/useBreakpoint.ts.
  const { isPhone, isCoarsePointer } = useResponsiveSafe();
  // Touch navigation (Tracker, DJ, Pads, Browse, Menu): a bottom bar on a phone in portrait, a side
  // rail on a tablet and on a phone in landscape. It owns the menu button there.
  const touchNav = isPhone || !!isCoarsePointer;
  const railShown = useSideRailShown();
  const bottomBar = isPhone && !railShown;
  useBottomBarFlag(bottomBar, isPhone);
  // The 24 px controls of the pixel looks take a finger on 44 px; it decides per tap whether it applies.
  useEffect(() => installTouchArea(), []);
  const [menuOpen, setMenuOpen] = useState(false);
  const instrumentListOpen = useMobilePanelStore((s) => s.openPanelId === PHONE_INSTRUMENT_SHEET);
  // A tablet has the list beside the pattern, a phone only here.
  const instrumentEntry = isPhone
    ? { onShowInstrumentList: () => useMobilePanelStore.getState().openPanel(PHONE_INSTRUMENT_SHEET), instrumentListOpen }
    : {};
  useAgentLink();
  const activeView = useUIStore((s) => s.activeView);
  // The hamburger replaces the NavBar on a phone and in a narrow desktop window, in every view:
  // the DJ and VJ views have no view switch of their own any more.
  const showMenu = useTopBarHidden();
  const isNarrowDesktop = showMenu && !touchNav;

  return (
    <div className="h-screen w-screen flex flex-col bg-dark-bg text-text-primary overflow-hidden">
      {/* The fixed top bar: the same in every view, DJ and VJ included. Hidden where the phone menu replaces it.
          VJ fullscreen (its own element goes fullscreen) and drum pad Perform mode (fixed, on top) cover it. */}
      <div className={showMenu ? 'hidden' : 'block'}>
        <NavBar showAgentSign={!showMenu} />
      </div>

      {/* Without the navigation bar the layout still shows who is in control */}
      {showMenu && <AgentControlSign ownRow />}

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
          onShowInstruments={onShowInstruments}
          onShowPatternOrder={onShowPatternOrder}
          onShowDrumpads={onShowDrumpads}
          onShowGrooveSettings={onShowGrooveSettings}
          onShowAuth={onShowAuth}
          {...(touchNav ? { open: menuOpen, onOpenChange: setMenuOpen } : {})}
        />
      )}

      <div className="flex-1 flex min-h-0 min-w-0">
        {/* Side rail: tablets and phones in landscape */}
        {railShown && (
          <MobileTabBar orientation="rail" narrow={isPhone} onBrowse={onLoad} onShowMenu={() => setMenuOpen(true)} menuOpen={menuOpen} {...instrumentEntry} />
        )}

        {/* Main Content Area: bottom padding where the bottom tab bar covers it */}
        <main
          key={isPhone ? activeView : 'desktop'}
          className={`flex-1 flex min-h-0 min-w-0 overflow-hidden ${bottomBar ? 'mobile-bottom-padding' : isPhone ? 'safe-area-right' : ''} ${isPhone ? 'animate-fade-in-fast' : ''}`}
        >
          {children}
          <AIPanel />
        </main>
      </div>

      {isPhone && <PhoneInstrumentSheet onShowInstruments={onShowInstruments} />}

      {/* Bottom tab bar: phones in portrait */}
      {bottomBar && (
        <MobileTabBar onBrowse={onLoad} onShowMenu={() => setMenuOpen(true)} menuOpen={menuOpen} {...instrumentEntry} />
      )}
    </div>
  );
};
