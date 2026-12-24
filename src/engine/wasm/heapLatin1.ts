/** The NUL-terminated latin1 string at `ptr` of a wasm heap, without its padding. */
export function heapLatin1(heap: Uint8Array, ptr: number): string {
  return String.fromCharCode(...heap.subarray(ptr, heap.indexOf(0, ptr))).trimEnd();
}
