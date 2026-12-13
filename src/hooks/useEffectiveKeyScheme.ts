/**
 * The keyboard scheme in force for the loaded song's editor: the format's original scheme unless Settings switches
 * that editor to the global scheme. Grid, Piano Roll and Matrix see the same value, since it follows the song.
 */
import { useKeyboardStore } from '@stores/useKeyboardStore';
import { useFormatStore } from '@stores/useFormatStore';
import { effectiveKeyScheme } from '@lib/tracker/formatModeKeyOwnership';

export function useEffectiveKeyScheme(): string {
  const activeScheme = useKeyboardStore((s) => s.activeScheme);
  const useGlobalFor = useKeyboardStore((s) => s.useGlobalSchemeFor);
  const editorMode = useFormatStore((s) => s.editorMode);
  return effectiveKeyScheme(activeScheme, editorMode, useGlobalFor);
}

/** Non-React read of the same value, for keydown handlers. */
export function getEffectiveKeyScheme(): string {
  const k = useKeyboardStore.getState();
  return effectiveKeyScheme(k.activeScheme, useFormatStore.getState().editorMode, k.useGlobalSchemeFor);
}
