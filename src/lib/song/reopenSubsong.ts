/**
 * Switching the tune of a command-stream file (lib/import/fileSubsongs): the grid, the instruments
 * and the engine's start tune all belong to one tune, so the file is opened again at the new one
 * through openSong - the same open a drop is, with the song playing again if it was playing.
 */
import { useFormatStore } from '@stores/useFormatStore';
import { useTransportStore } from '@stores/useTransportStore';
import { notify } from '@stores/useNotificationStore';
import { fileSubsongDataFields } from '@/lib/import/fileSubsongs';
import { openSong } from '@/lib/song/openSong';

/** The bytes the loaded song's engine plays, from whichever registered format holds them. */
function loadedBytes(): ArrayBuffer | null {
  const store = useFormatStore.getState() as unknown as Record<string, unknown>;
  for (const field of fileSubsongDataFields()) {
    const value = store[field];
    if (value instanceof ArrayBuffer) return value;
  }
  // Played on nuade the format's own field is gone (withNuade.playOnNuade moved the module to nuadeFileData).
  const nuade = store.nuadeFileData;
  if (nuade instanceof ArrayBuffer) return nuade;
  // AdPlug files: the tune count needs the file name, so they are not in the FORMATS registry.
  const adplug = store.adplugFileData;
  return adplug instanceof ArrayBuffer ? adplug : null;
}

/**
 * The companion files the loaded song was opened with (smp.*, sample banks): a reopen is the same open as the first
 * load, so the parser and the engine (UADE or nuade, both read uadeCompanionFiles) get them again.
 */
function loadedCompanions(): Map<string, ArrayBuffer> | undefined {
  const files = useFormatStore.getState().uadeCompanionFiles;
  return files && files.size > 0 ? files : undefined;
}

/** Open the loaded file again on tune `index` (0-based). */
export async function reopenAtFileSubsong(index: number): Promise<void> {
  const tunes = useFormatStore.getState().fileSubsongs;
  const bytes = loadedBytes();
  const companions = loadedCompanions();
  if (!tunes || !bytes || index < 0 || index >= tunes.count || index === tunes.current) return;
  const wasPlaying = useTransportStore.getState().isPlaying;
  const r = await openSong(
    { kind: 'bytes', name: tunes.fileName, bytes: bytes.slice(0), companions },
    { origin: 'subsong', subsong: index, start: wasPlaying ? 'song' : false },
  );
  if (!r.ok) {
    if (!r.cancelled) notify.error(`Could not open subsong ${index + 1}: ${r.error}`);
    return;
  }
}

/**
 * Open the loaded non-editable UADE song again on tune `index` (0-based): its grid was drawn for
 * one tune (UADE scan or native parser), so the grid, the instruments and the audio subsong change together.
 */
export async function reopenAtUadeSubsong(index: number): Promise<void> {
  const fmt = useFormatStore.getState();
  const subs = fmt.uadeEditableSubsongs;
  const bytes = fmt.uadeEditableFileData;
  if (!subs || !bytes || !fmt.uadeEditableFileName || index < 0 || index >= subs.count || index === fmt.uadeEditableCurrentSubsong) return;
  const wasPlaying = useTransportStore.getState().isPlaying;
  const r = await openSong(
    { kind: 'bytes', name: fmt.uadeEditableFileName, bytes: bytes.slice(0), companions: loadedCompanions() },
    { origin: 'subsong', subsong: index, start: wasPlaying ? 'song' : false },
  );
  if (!r.ok && !r.cancelled) notify.error(`Could not open subsong ${index + 1}: ${r.error}`);
}
