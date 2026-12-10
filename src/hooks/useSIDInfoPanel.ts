/**
 * useSIDInfoPanel — data + actions for the docked SID information panel in the
 * tracker view: DeepSID composer profile, HVSC file info, the composer's
 * discography, and "edit as GoatTracker song".
 *
 * Title, author, chip and subsong are not here on purpose: the tracker already
 * shows and switches them.
 */

import { useState, useEffect, useCallback } from 'react';
import { useFormatStore } from '@stores';
import { notify } from '@stores/useNotificationStore';
import {
  fetchComposerProfile,
  fetchComposerTunes,
  fetchFileInfoByPath,
} from '@/lib/sid/composerApi';
import type {
  ComposerProfile as ComposerData,
  DeepSIDFileInfo,
  ComposerTune,
} from '@/lib/sid/composerApi';
import { downloadHVSCFile } from '@/lib/hvscApi';
import { openSong } from '@/lib/song/openSong';

/** HVSC path of the loaded tune as DeepSID stores it (spaces become underscores). */
export function sidHvscPath(composerFullname: string, title: string): string {
  return composerFullname + '/' + title.replace(/\s+/g, '_') + '.sid';
}

/** DeepSID composer profile + HVSC file info (STIL, tags, YouTube) of the loaded SID. */
export function useSIDComposerInfo(author: string | undefined, title: string | undefined) {
  const [composer, setComposer] = useState<ComposerData | null>(null);
  const [composerLoading, setComposerLoading] = useState(false);
  const [fileInfo, setFileInfo] = useState<DeepSIDFileInfo | null>(null);

  useEffect(() => {
    setComposer(null);
    if (!author) return;
    let cancelled = false;
    setComposerLoading(true);
    fetchComposerProfile({ author })
      .then((result) => { if (!cancelled && result.found) setComposer(result); })
      .finally(() => { if (!cancelled) setComposerLoading(false); });
    return () => { cancelled = true; };
  }, [author]);

  useEffect(() => {
    setFileInfo(null);
    if (!composer?.fullname || !title) return;
    let cancelled = false;
    fetchFileInfoByPath(sidHvscPath(composer.fullname, title))
      .then((info) => { if (!cancelled && info) setFileInfo(info); });
    return () => { cancelled = true; };
  }, [composer?.fullname, title]);

  return { composer, composerLoading, fileInfo };
}

export function useSIDInfoPanel() {
  const sidMetadata = useFormatStore((state) => state.sidMetadata);
  const { composer, composerLoading, fileInfo } = useSIDComposerInfo(sidMetadata?.author, sidMetadata?.title);

  const [tunes, setTunes] = useState<ComposerTune[]>([]);
  const [tunesTotal, setTunesTotal] = useState(0);
  const [loadingTuneId, setLoadingTuneId] = useState<number | null>(null);

  const handleLoadTune = useCallback(
    async (tune: ComposerTune) => {
      if (loadingTuneId !== null) return;
      setLoadingTuneId(tune.id);
      try {
        const buffer = await downloadHVSCFile(tune.path);
        const file = new File([buffer], tune.filename || tune.path.split('/').pop() || 'tune.sid');
        const result = await openSong({ kind: 'file', file }, { origin: 'dialog', sourceKey: `hvsc:${tune.path}` });
        if (result.ok) {
          if (!result.notified) notify.success(result.message);
        } else {
          notify.error(result.error);
        }
      } catch (err) {
        notify.error(err instanceof Error ? err.message : 'Failed to load tune');
      } finally {
        setLoadingTuneId(null);
      }
    },
    [loadingTuneId]
  );

  /** The loaded SID traced into an editable GoatTracker song, opened through the normal .sng path. */
  const handleEditAsGoatTracker = useCallback(async () => {
    const sid = useFormatStore.getState().c64SidFileData;
    if (!sid || !sidMetadata) { notify.error('No SID loaded'); return; }
    const { sidToGoatTrackerSng } = await import('@/lib/import/formats/sidToSng');
    const conv = await sidToGoatTrackerSng(sid, sidMetadata.title);
    if (!conv) { notify.error('This SID could not be traced into notes'); return; }
    const name = `${sidMetadata.title || 'sid'}.sng`;
    const result = await openSong({ kind: 'bytes', name, bytes: conv.sng.slice().buffer }, { origin: 'dialog' });
    if (result.ok) { if (!result.notified) notify.success(result.message); } else notify.error(result.error);
  }, [sidMetadata]);

  useEffect(() => {
    setTunes([]);
    setTunesTotal(0);
    if (!sidMetadata?.author) return;
    let cancelled = false;
    fetchComposerTunes({ author: sidMetadata.author, limit: 50 }).then((result) => {
      if (cancelled) return;
      setTunes(result.tunes);
      setTunesTotal(result.total);
    });
    return () => { cancelled = true; };
  }, [sidMetadata?.author]);

  return {
    sidMetadata,
    composer,
    composerLoading,
    fileInfo,
    tunes,
    tunesTotal,
    loadingTuneId,
    handleLoadTune,
    handleEditAsGoatTracker,
  };
}
