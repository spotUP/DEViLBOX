/**
 * The authentic Amiga narrator voice, read from a Workbench ADF the user owns.
 *
 * Commodore/SoftVoice tables are not redistributable, so DEViLBOX ships none: the user
 * uploads a Workbench disk image, we find devs/narrator.device on it and pull the tables
 * narrator-ts needs. A port of narrator-ts tools/gen-voice.py + extract-phonemes.py +
 * extract-rewrite-rules.py (offsets are hunk-relative for build 33.2 only).
 */
import type { VoiceData, Rule } from './vendor/narrator/index';

const BSIZE = 512;
const HT_SIZE = BSIZE / 4 - 56; // 72 hash slots per header block
const ST_USERDIR = 2;
const ST_FILE = -3;

const i32 = (d: Uint8Array, o: number): number => ((d[o] << 24) | (d[o + 1] << 16) | (d[o + 2] << 8) | d[o + 3]);

/** Read one file from an OFS/FFS AmigaDOS floppy image; `path` like 'devs/narrator.device'. Null if absent. */
export function readAdfFile(adf: Uint8Array, path: string): Uint8Array | null {
  if (adf.length < BSIZE * 4 || adf[0] !== 0x44 || adf[1] !== 0x4f || adf[2] !== 0x53) return null; // 'DOS'
  const ffs = (adf[3] & 1) === 1;
  const blocks = adf.length / BSIZE;
  const blk = (n: number): Uint8Array | null =>
    n > 0 && n < blocks ? adf.subarray(n * BSIZE, (n + 1) * BSIZE) : null;
  const nameOf = (b: Uint8Array): string =>
    String.fromCharCode(...b.subarray(BSIZE - 79, BSIZE - 79 + Math.min(b[BSIZE - 80], 30)));

  let dir = blk(Math.floor(blocks / 2)); // root block
  const parts = path.split('/');
  for (let p = 0; p < parts.length; p++) {
    if (!dir) return null;
    const want = parts[p].toLowerCase();
    let found: Uint8Array | null = null;
    // Walk every hash chain rather than hashing the name: no international-mode hash variant to get wrong.
    for (let h = 0; h < HT_SIZE && !found; h++) {
      let guard = 0;
      for (let n = i32(dir, 24 + h * 4); n && guard++ < 1000;) {
        const b = blk(n);
        if (!b) break;
        if (nameOf(b).toLowerCase() === want) { found = b; break; }
        n = i32(b, BSIZE - 16);
      }
    }
    if (!found) return null;
    const sec = i32(found, BSIZE - 4);
    if (p < parts.length - 1) { if (sec !== ST_USERDIR) return null; dir = found; continue; }
    if (sec !== ST_FILE) return null;
    // File: the header's data-block table runs backwards from its last slot, then extension blocks.
    const size = i32(found, BSIZE - 188) >>> 0;
    const out = new Uint8Array(size);
    let at = 0;
    let hdr: Uint8Array | null = found;
    for (let ext = 0; hdr && at < size && ext < 1000; ext++) {
      for (let k = HT_SIZE - 1; k >= 0 && at < size; k--) {
        const d = blk(i32(hdr, 24 + k * 4));
        if (!d) break;
        const chunk = ffs ? d : d.subarray(24, 24 + Math.min(i32(d, 12), BSIZE - 24));
        const n = Math.min(chunk.length, size - at);
        out.set(chunk.subarray(0, n), at);
        at += n;
      }
      hdr = blk(i32(hdr, BSIZE - 8));
    }
    return at === size ? out : null;
  }
  return null;
}

// ── narrator.device 33.2 tables (hunk offsets; the load file's hunk-0 data starts 0x28 in) ──
const FILE_BIAS = 0x28;
const NAMES = 0xe88;
const NAME_COUNT = 112;
const ATTRS = 0x2f08;
const ATTR_COUNT = 102;
const DURATION = 0x3806;
const DURATION_UNSTRESSED = 0x3886;
const PARAM_TABLES: Record<string, number> = {
  f1: 0x3506, f2: 0x3586, f3: 0x3606, a1: 0x3686, a2: 0x3706, a3: 0x3786, voicing: 0x3a06,
  rank: 0x3a86, weight: 0x3b06, transitionIn: 0x3906, transitionOut: 0x3986, mouth: 0x30a0,
};
const PARAM_TABLES_ALT: Record<string, number> = { f1: 0x50ae, f2: 0x512e, f3: 0x51ae };
const GAIN = 0x2cfc;
const AMP_TABLE = 0x3106;
const WAVE_TABLE = 0x4aae;
const FRICATIVES = 0x3bae;
const FRICATIVE_LEN = 0x1e0;
const RULE_TABLES = { allophones: 0x968, frames: 0xae3 } as const;

/** `narrator.device 33.2 (5 Mar 1986)` style version string, or null. */
export function narratorVersion(bin: Uint8Array): string | null {
  const text = String.fromCharCode(...bin.subarray(0, Math.min(bin.length, 0x8000)));
  const m = /narrator[ .]?(?:device)?\s+(\d+)\.(\d+)\s*\(/.exec(text);
  return m ? `${m[1]}.${m[2]}` : null;
}

function readRules(d: Uint8Array, base: number): Rule[] {
  const rules: Rule[] = [];
  let off = base;
  for (let r = 0; r < 512; r++) {
    const length = d[off + 3] & 0x0f;
    // Tests: three groups, each ending on a byte with bit 7 set (the last rule has length 0 and is still a rule).
    let end = off + 7;
    for (let g = 0; g < 3; g++) { while (!(d[end] & 0x80)) end++; end++; }
    if (length && end - off !== length) throw new Error(`rule table damaged at ${off.toString(16)}`);
    rules.push({
      match: d[off], left: d[off + 1], right: d[off + 2], flags: d[off + 3] >> 4,
      replace: d[off + 4], insertBefore: d[off + 5], insertAfter: d[off + 6],
      tests: Array.from(d.subarray(off + 7, end)),
    });
    if (length === 0) return rules;
    off += length;
  }
  throw new Error('rule table has no terminator');
}

/** narrator-ts VoiceData from a narrator.device 33.2 load file. Throws on any other build. */
export function voiceFromNarratorDevice(bin: Uint8Array): VoiceData {
  const version = narratorVersion(bin);
  if (version !== '33.2') {
    throw new Error(`narrator.device ${version ?? '(unknown version)'} found; the voice reader needs 33.2 (Workbench 1.2 or 1.3)`);
  }
  const d = bin.subarray(FILE_BIAS);
  const bytes = (o: number, n: number): number[] => Array.from(d.subarray(o, o + n));
  const cols = (t: Record<string, number>): Record<string, number[]> =>
    Object.fromEntries(Object.entries(t).map(([k, o]) => [k, bytes(o, ATTR_COUNT)]));
  const names: string[] = [];
  for (let i = 0; i < NAME_COUNT; i++) {
    names.push(String.fromCharCode(...d.subarray(NAMES + 2 * i, NAMES + 2 * i + 2)).replace(/\0+$/, ''));
  }
  const attrs: number[] = [];
  for (let i = 0; i < NAME_COUNT; i++) attrs.push(i < ATTR_COUNT ? i32(d, ATTRS + 4 * i) >>> 0 : 0);
  return {
    version,
    source: 'narrator.device 33.2 (user Workbench ADF)',
    names,
    attrs,
    params: cols(PARAM_TABLES),
    paramsAlt: cols(PARAM_TABLES_ALT),
    stressed: bytes(DURATION, ATTR_COUNT),
    unstressed: bytes(DURATION_UNSTRESSED, ATTR_COUNT),
    gain: bytes(GAIN, 0x20),
    rules: {
      allophones: { rules: readRules(d, RULE_TABLES.allophones) },
      frames: { rules: readRules(d, RULE_TABLES.frames) },
    },
    wave: Array.from(d.subarray(WAVE_TABLE)),
    amp: bytes(AMP_TABLE, 0x400),
    fricatives: Array.from({ length: 8 }, (_, i) => bytes(FRICATIVES + i * FRICATIVE_LEN, FRICATIVE_LEN)),
  };
}

/** devs/narrator.device from a Workbench ADF. Throws with a user-facing message when absent. */
export function narratorDeviceFromAdf(adf: Uint8Array): Uint8Array {
  const dev = readAdfFile(adf, 'devs/narrator.device');
  if (!dev) throw new Error('No devs/narrator.device on this disk (needs an AmigaDOS Workbench 1.2 or 1.3 ADF)');
  return dev;
}

/** The Amiga voice from a Workbench ADF: finds devs/narrator.device and reads it. */
export function voiceFromAdf(adf: Uint8Array): VoiceData {
  return voiceFromNarratorDevice(narratorDeviceFromAdf(adf));
}
