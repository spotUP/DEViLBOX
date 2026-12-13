/**
 * The message for a file AdPlug refuses. Every real packed EdLib song starts 00 06 FE FD
 * (92 of 92 on Modland); the 87 others hold pieces of an archive, not a song
 * (thoughts/shared/research/2026-12-13-edl-depack.md).
 */
export function adplugLoadError(fileName: string, data: ArrayBuffer): string {
  if (fileName.toLowerCase().endsWith('.edl')) {
    const head = new Uint8Array(data, 0, Math.min(4, data.byteLength));
    const isEdLib = [0x00, 0x06, 0xfe, 0xfd].every((byte, i) => head[i] === byte);
    if (!isEdLib) return `${fileName} is damaged: it has no EdLib header and holds no song`;
  }
  return `AdPlug could not load: ${fileName}`;
}
