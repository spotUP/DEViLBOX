/**
 * The share the open song came from: its public id (never an owner key) and the load generation it belongs to.
 * Kept with the project in this browser's storage only, so Send Changes Back survives a reload; exported and shared
 * files never hold it (see storedProject in useProjectPersistence.ts).
 */
import { create } from 'zustand';
import { currentSongGeneration } from '@/lib/song/songLifecycle';

interface OpenedShare { opened: { id: string; generation: number } | null }

/** A store, so the menus re-render when the id arrives after the song. */
export const useOpenedShareStore = create<OpenedShare>(() => ({ opened: null }));

/** The song open now came from share `id`; anything that is no share id clears it. */
export function setOpenedShare(id: unknown): void {
  const valid = typeof id === 'string' && /^[0-9A-Za-z]{8}$/.test(id);
  useOpenedShareStore.setState({ opened: valid ? { id, generation: currentSongGeneration() } : null });
}

/** The share id, only while the song opened from it is still the current song. */
export function openedShareId(): string | undefined {
  const { opened } = useOpenedShareStore.getState();
  return opened?.generation === currentSongGeneration() ? opened.id : undefined;
}
