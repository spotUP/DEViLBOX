/**
 * Renders a DEViLBOX song (.dbx) for a DJ deck, in a hidden page with its own engine (src/dj-render).
 */
export const isDevilboxSong = (filename: string): boolean => /\.(dbx|dbox)$/i.test(filename);

/** A .dbx renders at about twice real time: a load that waits for one gets this long, any other its own limit. */
export const renderTimeoutMs = (filename: string, otherwise: number): number => (isDevilboxSong(filename) ? 15 * 60_000 : otherwise);

export type SongRenderRequest = { type: 'dj-song-render'; bytes: ArrayBuffer; name: string; seconds: number; sampleRate: number };
export type SongRenderReply =
  | { type: 'ready' }
  | { type: 'progress'; progress: number }
  | { type: 'chunk'; at: number; left: Float32Array<ArrayBuffer>; right: Float32Array<ArrayBuffer> }
  | { type: 'done'; left: Float32Array<ArrayBuffer>; right: Float32Array<ArrayBuffer> }
  | { type: 'error'; error: string };

export function renderDeckSong(
  bytes: ArrayBuffer, name: string, seconds: number,
  { sampleRate = 48000, onProgress, onChunk, signal }: {
    sampleRate?: number; onProgress?: (progress: number) => void; signal?: AbortSignal;
    /** The song's audio as it is rendered, front to back, `at` in frames. The result holds all of it again. */
    onChunk?: (at: number, left: Float32Array<ArrayBuffer>, right: Float32Array<ArrayBuffer>) => void;
  } = {},
): Promise<{ left: Float32Array<ArrayBuffer>; right: Float32Array<ArrayBuffer>; sampleRate: number; duration: number }> {
  return new Promise((resolve, reject) => {
    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;width:1px;height:1px;left:-10px;top:-10px;border:0;visibility:hidden';
    frame.setAttribute('aria-hidden', 'true');
    const end = (): void => {
      window.removeEventListener('message', onMessage);
      signal?.removeEventListener('abort', onAbort);
      frame.remove();
    };
    const onAbort = (): void => { end(); reject(signal?.reason); };
    const onMessage = (event: MessageEvent<SongRenderReply>): void => {
      if (event.source !== frame.contentWindow) return;
      const m = event.data;
      if (m.type === 'ready') {
        const copy = bytes.slice(0);
        const request: SongRenderRequest = { type: 'dj-song-render', bytes: copy, name, seconds, sampleRate };
        frame.contentWindow!.postMessage(request, window.location.origin, [copy]);
      } else if (m.type === 'progress') onProgress?.(m.progress);
      else if (m.type === 'chunk') onChunk?.(m.at, m.left, m.right);
      else if (m.type === 'done') { end(); resolve({ left: m.left, right: m.right, sampleRate, duration: m.left.length / sampleRate }); }
      else if (m.type === 'error') { end(); reject(new Error(m.error)); }
    };
    if (signal?.aborted) { reject(signal.reason); return; }
    signal?.addEventListener('abort', onAbort);
    window.addEventListener('message', onMessage);
    frame.src = `${import.meta.env.BASE_URL}dj-render.html`;
    document.body.appendChild(frame);
  });
}
