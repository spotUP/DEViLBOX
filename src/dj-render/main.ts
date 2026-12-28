/**
 * Hidden page that renders one DEViLBOX song for a DJ deck (engine/dj/DJSongRender.ts opens it).
 * It has its own engine and stores, so the tracker's song and the other decks are not touched.
 */
import { installOfflinePage } from './offlinePage';
import type { SongRenderReply, SongRenderRequest } from '@engine/dj/DJSongRender';

const reply = (message: SongRenderReply, transfer: Transferable[] = []): void =>
  window.parent.postMessage(message, window.location.origin, transfer);

window.addEventListener('message', (event: MessageEvent<SongRenderRequest>) => {
  if (event.source !== window.parent || event.origin !== window.location.origin || event.data?.type !== 'dj-song-render') return;
  const { bytes, name, seconds, sampleRate, asExport } = event.data;
  const page = installOfflinePage(seconds + LEAD_SECONDS, sampleRate);
  // Loaded after the page is offline: these modules read AudioContext and the timers as they load.
  import('./renderSong')
    .then(({ renderSong }) => renderSong(page, new File([bytes], name), seconds, {
      onProgress: (progress) => reply({ type: 'progress', progress }),
      onChunk: (at, left, right) => reply({ type: 'chunk', at, left, right }, [left.buffer, right.buffer]),
      asExport,
    }))
    .then(({ left, right }) => reply({ type: 'done', left, right }, [left.buffer, right.buffer]))
    .catch((err: unknown) => reply({ type: 'error', error: err instanceof Error ? err.message : String(err) }));
});

/** Room for the scheduler's start offset before row 1. */
const LEAD_SECONDS = 1;

reply({ type: 'ready' });
