import { useResponsiveSafe } from '@contexts/ResponsiveContext';

/** True on a phone and in a narrow desktop window: the fixed top bar is replaced by the phone menu there. */
export function useTopBarHidden(): boolean {
  const { isPhone, isMobile } = useResponsiveSafe();
  return isPhone || isMobile;
}
