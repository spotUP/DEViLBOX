/**
 * "My Progressions": user-saved progressions in one versioned localStorage key.
 * Storage unavailable or unreadable = empty library; nothing throws.
 */
import type { Progression, Rhythm } from './theory';

export const USER_PROGRESSIONS_KEY = 'devilbox.chordProgressions.user.v1';

export interface UserProgression {
  id: string;
  name: string;
  progression: Progression;
  rhythm?: Rhythm;
  savedAt: number;
}

interface StoredLibrary {
  version: 1;
  items: UserProgression[];
}

function isUserProgression(x: unknown): x is UserProgression {
  if (!x || typeof x !== 'object') return false;
  const u = x as Partial<UserProgression>;
  const p = u.progression;
  return typeof u.id === 'string' && typeof u.name === 'string' && !!p
    && typeof p.keyRoot === 'number' && typeof p.scale === 'string' && Array.isArray(p.slots)
    && p.slots.every((s) => !!s && typeof s.chordType === 'string' && typeof s.rows === 'number');
}

export function loadUserProgressions(): UserProgression[] {
  try {
    const raw = localStorage.getItem(USER_PROGRESSIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Partial<StoredLibrary>;
    if (parsed.version !== 1 || !Array.isArray(parsed.items)) return [];
    return parsed.items.filter(isUserProgression);
  } catch {
    return [];
  }
}

function store(items: UserProgression[]): boolean {
  try {
    localStorage.setItem(USER_PROGRESSIONS_KEY, JSON.stringify({ version: 1, items } satisfies StoredLibrary));
    return true;
  } catch {
    return false;
  }
}

/** Save under `name`; an existing entry with the same name is replaced. Returns the entry, or null when storage failed. */
export function saveUserProgression(name: string, progression: Progression, rhythm?: Rhythm): UserProgression | null {
  const trimmed = name.trim();
  if (!trimmed) return null;
  const items = loadUserProgressions();
  const existing = items.find((i) => i.name === trimmed);
  const entry: UserProgression = {
    id: existing?.id ?? `user-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    name: trimmed,
    progression,
    rhythm,
    savedAt: Date.now(),
  };
  const next = existing ? items.map((i) => (i.id === existing.id ? entry : i)) : [...items, entry];
  return store(next) ? entry : null;
}

export function deleteUserProgression(id: string): boolean {
  const items = loadUserProgressions();
  const next = items.filter((i) => i.id !== id);
  return next.length !== items.length && store(next);
}
