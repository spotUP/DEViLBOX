/**
 * Richard Joseph Player song detection, import-free so the server-reachable
 * companion resolver and FormatRegistry share THE one .sng content rule (U4.5).
 */

/** 'RJP' at offset 0 and 'SMOD' at offset 4. */
export function isRichardJosephSong(head: Uint8Array): boolean {
  return head.length >= 8
    && head[0] === 0x52 && head[1] === 0x4a && head[2] === 0x50
    && head[4] === 0x53 && head[5] === 0x4d && head[6] === 0x4f && head[7] === 0x44;
}
