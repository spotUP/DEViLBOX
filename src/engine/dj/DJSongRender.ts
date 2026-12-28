/**
 * Renders a DEViLBOX song (.dbx) for a DJ deck, in a hidden page with its own engine (src/dj-render).
 */
export const isDevilboxSong = (filename: string): boolean => /\.(dbx|dbox)$/i.test(filename);

/** A .dbx renders at about twice real time: a load that waits for one gets this long, any other its own limit. */
export const renderTimeoutMs = (filename: string, otherwise: number): number => (isDevilboxSong(filename) ? 15 * 60_000 : otherwise);

/** The page has this long to load and say it is ready. */
export const PAGE_READY_MS = 30_000;
/** Longest silence of a page at work: the engine and synths start without a message, then about one comes per second of song. */
export const PAGE_SILENT_MS = 120_000;

/** A render for the audio export: the song as its owner hears it in the tracker, not as a deck plays it. */
export interface SongRenderAsExport {
  unmuteAll: boolean;
  masterEffectsBypassed: boolean;
  /** Only this pattern, once. */
  patternIndex?: number;
  /** Only this channel, whatever the song's mutes and solos say: a stem. */
  soloChannel?: number;
}

export type SongRenderRequest = { type: 'dj-song-render'; bytes: ArrayBuffer; name: string; seconds: number; sampleRate: number; asExport?: SongRenderAsExport };
export type SongRenderReply =
  | { type: 'ready' }
  | { type: 'progress'; progress: number }
  | { type: 'chunk'; at: number; left: Float32Array<ArrayBuffer>; right: Float32Array<ArrayBuffer> }
  | { type: 'done'; left: Float32Array<ArrayBuffer>; right: Float32Array<ArrayBuffer> }
  | { type: 'error'; error: string };

/** Rejects when the page reports a fault, does not start or stops answering, and with the reason of `signal`. */
export function renderDeckSong(
  bytes: ArrayBuffer, name: string, seconds: number,
  { sampleRate = 48000, onProgress, onChunk, signal, asExport }: {
    sampleRate?: number; onProgress?: (progress: number) => void; signal?: AbortSignal; asExport?: SongRenderAsExport;
    /** The song's audio as it is rendered, front to back, `at` in frames. The result holds all of it again. */
    onChunk?: (at: number, left: Float32Array<ArrayBuffer>, right: Float32Array<ArrayBuffer>) => void;
  } = {},
): Promise<{ left: Float32Array<ArrayBuffer>; right: Float32Array<ArrayBuffer>; sampleRate: number; duration: number }> {
  return new Promise((resolve, reject) => {
    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;width:1px;height:1px;left:-10px;top:-10px;border:0;visibility:hidden';
    frame.setAttribute('aria-hidden', 'true');
    let watchdog: ReturnType<typeof setTimeout> | undefined;
    const expectAnswerWithin = (ms: number, fault: string): void => {
      clearTimeout(watchdog);
      watchdog = setTimeout(() => { end(); reject(new Error(fault)); }, ms);
    };
    const end = (): void => {
      clearTimeout(watchdog);
      window.removeEventListener('message', onMessage);
      signal?.removeEventListener('abort', onAbort);
      frame.remove();
    };
    const onAbort = (): void => { end(); reject(signal?.reason); };
    const onMessage = (event: MessageEvent<SongRenderReply>): void => {
      if (event.source !== frame.contentWindow) return;
      const m = event.data;
      expectAnswerWithin(PAGE_SILENT_MS, 'The song render page stopped answering');
      if (m.type === 'ready') {
        const copy = bytes.slice(0);
        const request: SongRenderRequest = { type: 'dj-song-render', bytes: copy, name, seconds, sampleRate, asExport };
        frame.contentWindow!.postMessage(request, window.location.origin, [copy]);
      } else if (m.type === 'progress') onProgress?.(m.progress);
      else if (m.type === 'chunk') onChunk?.(m.at, m.left, m.right);
      else if (m.type === 'done') { end(); resolve({ left: m.left, right: m.right, sampleRate, duration: m.left.length / sampleRate }); }
      else if (m.type === 'error') { end(); reject(new Error(m.error)); }
    };
    if (signal?.aborted) { reject(signal.reason); return; }
    signal?.addEventListener('abort', onAbort);
    window.addEventListener('message', onMessage);
    expectAnswerWithin(PAGE_READY_MS, 'The song render page did not start');
    frame.src = `${import.meta.env.BASE_URL}dj-render.html`;
    document.body.appendChild(frame);
  });
}
