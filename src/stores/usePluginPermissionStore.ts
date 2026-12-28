/**
 * Which plugin addresses on other servers this person allowed on this device, and which one is being asked about.
 * Only the person's own action may call `allow`. Songs, presets, collaborators and agents have no way in:
 * nothing here is read from or written to a song.
 */
import { create } from 'zustand';
import { pluginAddress } from '@engine/wam/pluginAddress';

export const ALLOWED_PLUGINS_KEY = 'devilbox-allowed-plugins-v1';

interface PluginPermissionState {
  /** Exact addresses, as pluginAddress() writes them. */
  allowed: string[];
  /** Addresses a loaded song wants to use, not yet answered. */
  waiting: string[];
  /** The address the person asked to decide about, from a panel. */
  deciding: string | null;
  /** Answered with Do Not Load since the page was opened: no second question by itself. */
  declined: string[];
  allow: (address: string) => boolean;
  revoke: (href: string) => void;
  /** A song needs this plugin. */
  request: (address: string) => void;
  /** The person pressed the button in a panel. */
  decide: (address: string) => void;
  decline: (href: string) => void;
  /** Drop the questions nobody was shown; the panels keep their notices. */
  dropWaiting: () => void;
}

const foreignHref = (address: unknown): string | null => {
  const a = pluginAddress(address);
  return a.kind === 'foreign' ? a.href : null;
};

function readAllowed(): string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(ALLOWED_PLUGINS_KEY) ?? '[]');
    return Array.isArray(stored) ? stored.filter((x): x is string => typeof x === 'string' && foreignHref(x) === x) : [];
  } catch { return []; }
}

function writeAllowed(allowed: string[]): void {
  try { localStorage.setItem(ALLOWED_PLUGINS_KEY, JSON.stringify(allowed)); } catch { /* no storage: allowed until the page closes */ }
}

export const usePluginPermissionStore = create<PluginPermissionState>()((set, get) => ({
  allowed: readAllowed(),
  waiting: [],
  deciding: null,
  declined: [],

  allow: (address) => {
    const href = foreignHref(address);
    if (!href) return false;
    const allowed = [...new Set([...readAllowed(), ...get().allowed, href])];
    writeAllowed(allowed);
    set((s) => ({
      allowed,
      waiting: s.waiting.filter((x) => x !== href),
      declined: s.declined.filter((x) => x !== href),
      deciding: s.deciding === href ? null : s.deciding,
    }));
    return true;
  },

  revoke: (href) => {
    const allowed = get().allowed.filter((x) => x !== href);
    writeAllowed(allowed);
    set({ allowed });
  },

  request: (address) => {
    const href = foreignHref(address);
    const s = get();
    if (!href || s.allowed.includes(href) || s.waiting.includes(href) || s.declined.includes(href)) return;
    set({ waiting: [...s.waiting, href] });
  },

  decide: (address) => {
    const href = foreignHref(address);
    if (href && !get().allowed.includes(href)) set({ deciding: href });
  },

  // One No ends the round, so a song with many plugins cannot nag its way to a Yes.
  decline: (href) => set((s) => ({ declined: [...new Set([...s.declined, ...s.waiting, href])], waiting: [], deciding: null })),

  dropWaiting: () => { if (get().waiting.length) set({ waiting: [] }); },
}));

// Allowed or taken back in another tab, or in the page behind a hidden render frame.
globalThis.window?.addEventListener?.('storage', (e) => {
  if (e.key === ALLOWED_PLUGINS_KEY || e.key === null) usePluginPermissionStore.setState({ allowed: readAllowed() });
});
