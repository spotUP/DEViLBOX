import { useRef } from 'react';
import type React from 'react';

export const isPress = (e: React.KeyboardEvent): boolean => e.key === 'Enter' || e.key === ' ';

/**
 * Handlers of a drawn button: a click (`onPress`), or a hold (`onHold` gets down and up).
 * Every down gets one up, also when the pointer or the focus is lost, or when the button stops being a hold meanwhile.
 */
export function usePressHold(onPress?: () => void, onHold?: (down: boolean) => void): React.SVGProps<SVGGElement> {
  const held = useRef<typeof onHold>(undefined);
  const hold = (): void => { held.current = onHold; onHold?.(true); };
  const letGo = (): void => { const end = held.current; held.current = undefined; end?.(false); };
  return {
    onClick: onPress,
    onPointerDown: hold,
    onPointerUp: letGo,
    onPointerLeave: (e) => { if (e.buttons) letGo(); },
    onPointerCancel: letGo,
    onBlur: letGo,
    onKeyDown: (e) => { if (!isPress(e)) return; e.preventDefault(); if (e.repeat) return; if (onHold) hold(); else onPress?.(); },
    onKeyUp: (e) => { if (isPress(e)) letGo(); },
  };
}
