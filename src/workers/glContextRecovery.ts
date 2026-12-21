/**
 * The GPU can take a WebGL context away: a driver reset, a busy machine, or the
 * browser dropping the oldest context when a page holds too many. The canvas
 * then stays blank for good unless the loss is accepted here and everything the
 * renderer built in the old context (programs, buffers, atlas) is built again.
 *
 * Draw calls into a lost context do nothing, so the old renderer may stay in
 * place until `rebuild` replaces it.
 */
export function recoverLostContext(canvas: OffscreenCanvas, rebuild: () => void): void {
  // Without preventDefault the browser never restores the context.
  canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
  canvas.addEventListener('webglcontextrestored', rebuild);
}
