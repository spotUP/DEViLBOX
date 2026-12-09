/**
 * Zound Monitor content detection, import-free so FormatRegistry (extensionless
 * rips by header) and the parser share THE one rule.
 */

/**
 * Return true if `buffer` is a ZoundMonitor module.
 *
 * When `filename` is provided, the basename is checked for either:
 *   - ".sng" extension (e.g. "hittheroad.sng")
 *   - "sng." prefix (UADE convention, e.g. "sng.hittheroad")
 *   - no extension at all (modland: zoundmonitor/AJ/AJSong/AJSong)
 *
 * The structural binary check (DTP_Check2) is always performed.
 */
export function isZoundMonitorFormat(buffer: ArrayBuffer | Uint8Array, filename?: string): boolean {
  const buf = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);

  // ── Filename check (optional fast-reject) ─────────────────────────────────
  if (filename !== undefined) {
    const base = (filename.split('/').pop() ?? filename).toLowerCase();
    if (base.includes('.') && !base.endsWith('.sng') && !base.startsWith('sng.')) return false;
  }

  if (buf.length < 870) return false;  // Need at least header + sample table + some data

  // ── Compute structural offset (DTP_Check2) ─────────────────────────────────
  const offset = (buf[0] + 1) * 16 + (buf[1] + 1) * 128 + 869;

  if (offset >= buf.length) return false;
  if (offset + 3 >= buf.length) return false;

  const b0 = buf[offset];
  const b1 = buf[offset + 1];
  const b2 = buf[offset + 2];
  const b3 = buf[offset + 3];

  if (b0 === 0x64 /* 'd' */) {
    // "df?:" pattern
    return b1 === 0x66 /* 'f' */ && b3 === 0x3a /* ':' */;
  } else {
    // "?amp" pattern
    return b1 === 0x61 /* 'a' */ && b2 === 0x6d /* 'm' */ && b3 === 0x70 /* 'p' */;
  }
}
