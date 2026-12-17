/**
 * vibeFirmwareLabels.ts - what the faceplate prints on each VIBE control and the hover hint, from the firmware's own data
 * only (never a made-up name):
 * - knobs: SDK 24 Link (vibe_link_encoder in vibe_on_draw, read through the vibe_wasm_link export, struct link_state in
 *   vibe-wasm/sdk/sdk/src/vibe_sdk.c): the name and value of each encoder on the page shown now;
 * - F / K buttons: vibe_label (the 7-character caption), widened to the param group page it names;
 * - hints: the param's own name, unit, group and its vibe_param_help text (SDK 9 editor table, vibe_wasm_editor).
 * A control the firmware does not name keeps the host's label and says so (fromFirmware false).
 */
import type { VibeParamInfo } from './VibeHostSynth';

/** a param plus its vibe_param_help text, when the firmware gives one */
export type VibeParamWithHelp = VibeParamInfo & { help?: string };

/** VE_COUNT in vibe.h: VE_1..VE_4, VE_A, VE_B, VE_DATA */
const VE_COUNT = 7;
/** sizeof(link_state): serial u32, page[20], name[7][12], value[7][12] */
export const VIBE_LINK_BYTES = 4 + 20 + VE_COUNT * 12 * 2;

export interface VibeLink { serial: number; page: string; encoders: Array<{ name: string; value: string }> }

const ascii = (b: Uint8Array, at: number, n: number): string => {
  let s = '';
  for (let i = 0; i < n && b[at + i]; i++) s += String.fromCharCode(b[at + i]);
  return s.trim();
};

/** The link_state bytes (VIBE_LINK_BYTES from the vibe_wasm_link pointer) in encoder id order (VE_1..VE_4, A, B, DATA). */
export function parseVibeLink(b: Uint8Array): VibeLink {
  const serial = (b[0] | b[1] << 8 | b[2] << 16 | b[3] << 24) >>> 0;
  const encoders = Array.from({ length: VE_COUNT }, (_, e) => ({ name: ascii(b, 24 + e * 12, 12), value: ascii(b, 24 + VE_COUNT * 12 + e * 12, 12) }));
  return { serial, page: ascii(b, 4, 20), encoders };
}

interface CoreView { x: Record<string, unknown>; dv: DataView; cstr(p: number): string }

/** vibe_param_help texts, by param index ('' = none). ed in vibe_sdk.c: help (const char *const *) at byte 28 on wasm32. */
export function readVibeParamHelp(core: CoreView, count: number): string[] {
  const help = new Array<string>(count).fill('');
  const ed = typeof core.x.vibe_wasm_editor === 'function' ? (core.x.vibe_wasm_editor as () => number)() : 0;
  const table = ed ? core.dv.getUint32(ed + 28, true) : 0;
  if (table) for (let i = 0; i < count; i++) help[i] = core.cstr(core.dv.getUint32(table + i * 4, true)).trim();
  return help;
}

export interface VibeControlText {
  /** printed on the faceplate */
  label: string;
  /** hover text (title attribute) */
  hint: string;
  /** false: the firmware names nothing here, label and hint are the host's */
  fromFirmware: boolean;
}

const pageOf = (group: string) => (group.split(' · ').pop() ?? group).trim();
const unitOf = (p: VibeParamInfo) => (p.unit ? ` (${p.unit})` : '');

/** The param a Link encoder name stands for (the name is cut to 11 characters): one on the page first, else anywhere. */
function paramFor(name: string, page: string, params: readonly VibeParamWithHelp[]): VibeParamWithHelp | undefined {
  const n = name.toLowerCase();
  const hits = params.filter((p) => p.name.toLowerCase() === n || (n.length >= 11 && p.name.toLowerCase().startsWith(n)));
  return hits.find((p) => pageOf(p.group).toLowerCase() === page.toLowerCase()) ?? hits[0];
}

/**
 * Knob texts in VibePanel order (KNOB 1..4, DATA, A, B; VIBE_KNOB) for the page Link reports now.
 * fallback: the host's labels in the same order, used where the firmware names no encoder.
 */
export function vibeKnobTexts(
  link: VibeLink | null, params: readonly VibeParamWithHelp[], fallback: ReadonlyArray<{ label: string; name: string }>,
): VibeControlText[] {
  const ENC_ID = [0, 1, 2, 3, 6, 4, 5];   // VibePanel knob index to VIBE encoder id
  return fallback.map((fb, i) => {
    const enc = link?.encoders[ENC_ID[i]];
    if (!enc?.name) return { label: fb.label, hint: fb.name, fromFirmware: false };
    const p = paramFor(enc.name, link?.page ?? '', params);
    const head = p ? `${p.name}${unitOf(p)}` : enc.name;
    const hint = [link?.page ? `${link.page} page` : '', enc.value ? `${head}: ${enc.value}` : head, p?.help ?? ''].filter(Boolean).join(' - ');
    return { label: enc.name, hint, fromFirmware: true };
  });
}

/**
 * The FM-1 stock caption words (the SDK's F / K captions, 7 characters at most) in full. Sources: the FM-1 button names
 * (VibePanel VIBE_BUTTON_NAME) and the SDK's encoder names (vibe.h: ALGORITHM = VE_A, PRESETS = VE_B).
 */
export const VIBE_CAPTION_WORDS: Readonly<Record<string, string>> = {
  FX: 'Effects', SEL: 'Select', ENV: 'Envelope', EDIT: 'Edit', GLO: 'Global', ARP: 'Arpeggio', SEQ: 'Sequence',
  REC: 'Record', OCT: 'Octave', HOME: 'Home', SAVE: 'Save', PLAY: 'Play', LFO: 'LFO', ALGO: 'Algorithm', PRE: 'Preset',
  HOLD: 'Hold',
};

/** A caption in full words: stock abbreviations spelled out, a trailing - or < = Previous, + or > = Next ('ALGO -'). */
export function vibeCaptionWords(cap: string): string {
  const m = /^(.*?)\s*([-+<>])$/.exec(cap.trim());
  const body = (m ? m[1] : cap).trim();
  const words = body.split(/\s+/).filter(Boolean).map((w) => VIBE_CAPTION_WORDS[w.toUpperCase()] ?? w).join(' ');
  if (!m || !words) return words || cap.trim();
  return `${m[2] === '-' || m[2] === '<' ? 'Previous' : 'Next'} ${words}`;
}

/**
 * An F / K button's texts. printed: the firmware's vibe_label caption ('' = none). A caption that names a param group
 * page (exactly, or as its start: GLO for GLOBAL) prints that page's full name and lists the page's params as the hint.
 */
export function vibeButtonText(
  printed: string, params: readonly VibeParamWithHelp[], fallback: { label: string; name: string },
): VibeControlText {
  const cap = printed.trim();
  if (!cap) return { label: fallback.label, hint: fallback.name, fromFirmware: false };
  const c = cap.toLowerCase();
  const groups = [...new Set(params.map((p) => p.group))];
  const group = groups.find((g) => pageOf(g).toLowerCase() === c) ?? groups.find((g) => pageOf(g).toLowerCase().startsWith(c));
  if (!group) {
    const label = vibeCaptionWords(cap);
    return { label, hint: label === cap ? cap : `${label} (printed ${cap})`, fromFirmware: true };
  }
  const page = pageOf(group);
  const names = params.filter((p) => p.group === group).map((p) => p.name);
  const list = names.length > 8 ? `${names.slice(0, 8).join(', ')} and ${names.length - 8} more` : names.join(', ');
  return { label: page.length > cap.length ? page : vibeCaptionWords(cap), hint: `${group}: ${list}`, fromFirmware: true };
}
