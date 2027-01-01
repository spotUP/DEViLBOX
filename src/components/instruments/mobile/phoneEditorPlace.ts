/**
 * Where the phone's Instruments page was left: the section tab and how far its controls were scrolled. The page is
 * unmounted while another view is on screen (nothing of it renders there), so coming back finds its place from here.
 * One place, for the instrument it was left on: another instrument starts on its first tab at the top.
 */
export interface PhoneEditorPlace {
  tab: string;
  scroll: number;
}

let kept: { key: string; place: PhoneEditorPlace } | null = null;

export function readPhoneEditorPlace(key: string): PhoneEditorPlace | null {
  return kept?.key === key ? { ...kept.place } : null;
}

export function keepPhoneEditorPlace(key: string, change: Partial<PhoneEditorPlace>): void {
  const from = kept?.key === key ? kept.place : { tab: '', scroll: 0 };
  kept = { key, place: { ...from, ...change } };
}

export function forgetPhoneEditorPlace(): void {
  kept = null;
}
