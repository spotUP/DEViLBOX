import { useResponsiveSafe } from '@contexts/ResponsiveContext';

/**
 * True on a phone, on a tablet (coarse pointer) and in a narrow desktop window: the fixed top bar is
 * replaced by the menu there. Touch devices reach the views, the song browser and the menu from the
 * tab bar or side rail (MobileTabBar).
 */
export function useTopBarHidden(): boolean {
  const { isPhone, isMobile, isCoarsePointer } = useResponsiveSafe();
  return !!(isPhone || isMobile || isCoarsePointer);
}

/**
 * True where the side rail (MobileTabBar) is on screen: tablets and phones in landscape. The rail has the
 * app's Menu, so no other Menu button is shown there. A phone in portrait has the bottom bar instead.
 */
export function useSideRailShown(): boolean {
  const { isPhone, isCoarsePointer, width, height } = useResponsiveSafe();
  return isPhone ? width > height : !!isCoarsePointer;
}
