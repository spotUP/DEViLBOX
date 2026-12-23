import type { NormalizedKeyEvent } from './types';

export class KeyboardNormalizer {
  static isMac(): boolean {
    // Try modern API first (Chrome 90+, Edge 90+)
    if ('userAgentData' in navigator && navigator.userAgentData) {
      const platform = navigator.userAgentData.platform;
      return platform.toUpperCase().indexOf('MAC') >= 0;
    }

    // Fallback to legacy API (all browsers)
    const platform = navigator.platform;
    return platform.toUpperCase().indexOf('MAC') >= 0;
  }

  /** On a Mac the Option key changes the typed character (Option+M is not "m"), so shortcuts read the key itself. */
  private static physicalKey(code: string): string | undefined {
    return /^(?:Key([A-Z])|Digit([0-9]))$/.exec(code)?.slice(1).find(Boolean)?.toLowerCase();
  }

  static normalize(e: KeyboardEvent): NormalizedKeyEvent {
    const isMac = this.isMac();

    return {
      key: (isMac && e.altKey && this.physicalKey(e.code)) || e.key,
      ctrl: e.ctrlKey || (isMac && e.metaKey),
      alt: e.altKey,
      shift: e.shiftKey,
      meta: e.metaKey,
      code: e.code,
    };
  }
}
