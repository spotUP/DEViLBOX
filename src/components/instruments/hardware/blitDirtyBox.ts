/**
 * Copies the box a plug-in view has just drawn to its canvas. `boxPtr` is what the view's tick returned: four int32
 * (x, y, width, height) in the module's memory. JUCE writes [B,G,R,A], the canvas wants [R,G,B,A].
 */
export function blitDirtyBox(heap: Uint8Array, fbPtr: number, boxPtr: number, ctx: CanvasRenderingContext2D, imgData: ImageData): void {
  if (!fbPtr) return;
  const [x, y, width, height] = new Int32Array(heap.buffer, boxPtr, 4);
  const rowBytes = imgData.width * 4;
  const src = heap.subarray(fbPtr, fbPtr + rowBytes * imgData.height);
  const dst = imgData.data;
  for (let row = y; row < y + height; row++) {
    const end = row * rowBytes + (x + width) * 4;
    for (let off = row * rowBytes + x * 4; off < end; off += 4) {
      dst[off] = src[off + 2];
      dst[off + 1] = src[off + 1];
      dst[off + 2] = src[off];
      dst[off + 3] = 255;
    }
  }
  ctx.putImageData(imgData, 0, 0, x, y, width, height);
}
