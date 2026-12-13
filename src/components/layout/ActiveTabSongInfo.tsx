/**
 * ActiveTabSongInfo - the loaded song's info inside the active project tab:
 * name, format, community score, authors and genre. The tooltip text comes from the same helper (useActiveTabSongInfo).
 */
import React from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useFormatStore } from '@stores';
import { useTrackerAnalysisStore, selectGenre } from '@/stores/useTrackerAnalysisStore';
import { SongScore } from '@/components/shared/SongScore';
import { songTabInfo, type SongTabInfo } from '@/lib/song/songTabInfo';
import { loadedFormat } from '@lib/import/FormatRegistry';
import { heldModuleBytes } from '@/engine/formatFileDataFields';
import { useSongCapabilities } from '@/hooks/useSongCapabilities';
import { formatDisplayName } from '@/lib/formats/EditableFormatRegistry';

export type ActiveTabSongInfoData = SongTabInfo & { songSourceKey: string | null; formatName: string | null };

export function useActiveTabSongInfo(tabName: string): ActiveTabSongInfoData {
  const { songDBInfo, sidMetadata, songSourceKey, sourceFileName, bytes, activeFormatId } = useFormatStore(
    useShallow((s) => ({ activeFormatId: s.activeFormatId, songDBInfo: s.songDBInfo, sidMetadata: s.sidMetadata, songSourceKey: s.songSourceKey, sourceFileName: s.sourceFileName, bytes: heldModuleBytes(s) }))
  );
  const genre = useTrackerAnalysisStore(selectGenre);
  // The parsed format id names the format (StarTrekker AM in a .mod); a native id without editor UI by its registry name; the file name only when no id is set.
  const capsFormatName = useSongCapabilities().formatName;
  const nativeName = activeFormatId ? formatDisplayName(activeFormatId) : null;
  return { ...songTabInfo({ tabName, songDBInfo, sidMetadata, genre }), songSourceKey, formatName: capsFormatName ?? (nativeName !== activeFormatId ? nativeName : null) ?? loadedFormat(sourceFileName, bytes)?.label ?? null };
}

export const ActiveTabSongInfo: React.FC<{ info: ActiveTabSongInfoData }> = ({ info }) => (
  <>
    <span>{info.displayName}</span>
    {info.formatName && (
      <span data-ui="badge" className="ml-1.5 px-1 text-[10px] font-mono text-accent-primary bg-accent-primary/20 border border-accent-primary/40 rounded" title="Loaded module format">{info.formatName}</span>
    )}
    {info.songSourceKey && <span className="ml-1.5 inline-flex"><SongScore fileName={info.songSourceKey} /></span>}
    {info.authors && <span className="ml-1.5 text-xs text-text-muted">by {info.authors}</span>}
    {info.genre && <span className="ml-1.5 text-xs text-accent-primary">{info.genre}</span>}
  </>
);
