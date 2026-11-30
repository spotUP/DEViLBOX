import { useEffect, useState } from 'react';
import { listCloudPlaylists, type CloudPlaylistSummary } from '@/lib/playlistCloudApi';

/** Playlists users published (GET /api/playlists), fetched once per mount. */
export function useCloudPublicPlaylists(): CloudPlaylistSummary[] {
  const [list, setList] = useState<CloudPlaylistSummary[]>([]);
  useEffect(() => {
    let cancelled = false;
    listCloudPlaylists({ limit: 100 })
      .then((r) => { if (!cancelled) setList(r.playlists); })
      .catch((err) => console.error('Failed to load community playlists:', err));
    return () => { cancelled = true; };
  }, []);
  return list;
}
