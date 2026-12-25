/** How long a lost context may take to come back. The browser restores within about a second when it can. */
export const RESTORE_GRACE_MS = 3000;

/**
 * The GPU can take a WebGL context away: a driver reset, a busy machine, or the
 * browser dropping the oldest context when a page holds too many. The canvas
 * then stays blank for good unless the loss is accepted here and everything the
 * renderer built in the old context (programs, buffers, atlas) is built again.
 *
 * Draw calls into a lost context do nothing, so the old renderer may stay in
 * place until `rebuild` replaces it. A context that is not restored in time, or
 * cannot be built again, ends in one `giveUp`; a later restore is then ignored.
 */
export function recoverLostContext(canvas: OffscreenCanvas, rebuild: () => void, giveUp: (err: unknown) => void): void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let over = false;
  const end = (err: unknown) => { over = true; giveUp(err); };
  canvas.addEventListener('webglcontextlost', (e) => {
    // Without preventDefault the browser never restores the context.
    e.preventDefault();
    clearTimeout(timer);
    if (!over) timer = setTimeout(() => end(new Error('WebGL context lost and not restored')), RESTORE_GRACE_MS);
  });
  canvas.addEventListener('webglcontextrestored', () => {
    clearTimeout(timer);
    if (over) return;
    try { rebuild(); } catch (err) { end(err); }
  });
}
