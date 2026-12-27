/**
 * The effect menu of the Ensoniq VFX, read from the owner's own OS 2.10B firmware (public/roms/vfx/vfx.zip, never in
 * the repo): the 22 effect names in panel order and, per effect, every setting its edit pages show, with range,
 * choices, default and the bits it owns in the 10 setting bytes the ES5510 routine reads. Nothing here is invented:
 * names, labels and choices are the firmware's own text, put in readable case by readable().
 *
 * Layout (addresses in the 128 KB image, high ROM = even bytes), read from the tables and from the field handlers:
 *   0x129d0        22 names of 16 characters, panel order
 *   0x17ea + n     panel number -> effect record
 *   0x11e5c + 16e  effect record: byte 4 = edit screen, bytes 6..15 = default of settings 0..9
 *   0x17b84 + 42s  edit screen: 3 pages of 7 words (page title, 6 field records; bit 0 clear, + 0x10000)
 *   field record   byte 1 = 2 * setting, byte 3 = kind, bytes 4-5 = range or choice list, word 6 = label
 * Kinds: 0x02 number 0..127 · 0x00 and 0x11 number lowest..highest · 0x03 signed number · 0x0c choice in the low
 * nibble · 0x0d choice in the high nibble · 0x12 choice in bit 7. Fields can share one setting byte.
 * Not read: units, and the print form of kind 0x11 (shown as the plain number).
 */

export interface VFXEffectField {
  /** Which of the 10 setting bytes (0..9) holds this field. */
  setting: number;
  mask: number;
  shift: number;
  min: number;
  max: number;
  default: number;
  /** Readable label; firmwareLabel is the text as the VFX shows it. */
  label: string;
  firmwareLabel: string;
  page: string;
  options?: string[];
  /** A choice of modulation source (keyboard, wheel, pedal ...). */
  modulation: boolean;
}

export interface VFXEffect {
  name: string;
  firmwareName: string;
  /** The 10 setting bytes the firmware loads with the effect. */
  defaults: number[];
  fields: VFXEffectField[];
}

export const VFX_EFFECT_COUNT = 22;
/** The most fields one effect has (ROTO-SPKR+DELAY); the panel and the MIDI routes carry this many. */
export const VFX_EFFECT_FIELDS = 12;

/** Stored `effect` (0..1) to panel number; -1 = off. */
export const vfxEffectFromUnit = (unit: number): number => Math.round(unit * VFX_EFFECT_COUNT) - 1;
export const vfxEffectToUnit = (effect: number): number => (effect + 1) / VFX_EFFECT_COUNT;
/** Stored `fxN` (0..1) to the field's own value and back. */
export const vfxFieldFromUnit = (field: VFXEffectField, unit: number): number =>
  field.min + Math.round(Math.max(0, Math.min(1, unit)) * (field.max - field.min));
export const vfxFieldToUnit = (field: VFXEffectField, value: number): number =>
  field.max === field.min ? 0 : (value - field.min) / (field.max - field.min);
/**
 * The choices of a Modulation Source setting are the firmware's source numbers (routine 0xc096d8, table 0xc14b7c).
 * This instrument feeds 0 Key Gate, 1 Keyboard (the MIDI key number) and 2 Velocity; 11 is Off. Pressure, the
 * wheels, the pedals, Xcontrol, Timbre and Patch Select (3..10) have no source here: the firmware reads 0 for them.
 */
export const vfxSourceFed = (source: number): boolean => source <= 2 || source >= 11;

/** One setting byte: the firmware default with the bits of every stored field (`units[i]` = fxN, 0..1; undefined = default) put in. */
export function vfxSettingByte(effect: VFXEffect, setting: number, units: ReadonlyArray<number | undefined>): number {
  let byte = effect.defaults[setting];
  effect.fields.forEach((field, i) => {
    const unit = units[i];
    if (field.setting !== setting || unit === undefined) return;
    byte = (byte & ~field.mask) | ((vfxFieldFromUnit(field, unit) << field.shift) & field.mask);
  });
  return byte;
}

/** The settings a newly chosen effect starts from, by panel key: its own defaults, as on the VFX. */
export const vfxEffectDefaults = (effect: VFXEffect | undefined): Record<string, number> =>
  Object.fromEntries((effect?.fields ?? []).map((field, i) => [`fx${i + 1}`, vfxFieldToUnit(field, field.default)]));

/** The firmware table last read, for code with no table at hand (a controller route). */
let lastTable: VFXEffect[] | null = null;
export const vfxKnownEffect = (unit: number): VFXEffect | undefined => lastTable?.[vfxEffectFromUnit(unit)];

export const vfxFieldText = (field: VFXEffectField, value: number): string => field.options?.[value] ?? String(value);

const WORDS: Record<string, string> = {
  REVRB: 'Reverb', REV: 'Reverb', VERBS: 'Reverbs', DLY: 'Delay', SPKR: 'Speaker', HF: 'High Frequency',
  LF: 'Low Frequency', REFL: 'Reflection', VOL: 'Volume', LO: 'Low', HI: 'High', MIN: 'Minimum', MAX: 'Maximum',
  MOD: 'Modulation', MODSRC: 'Modulation Source', REGEN: 'Regeneration', SIN: 'Sine', TRI: 'Triangle',
  CONTIN: 'Continuous', PITCHWHL: 'Pitch Wheel', MODWHEEL: 'Modulation Wheel', MODPEDAL: 'Modulation Pedal',
  SUS: 'Sustain', PEDL: 'Pedal', PATCHSEL: 'Patch Select', '*OFF*': 'Off', FX1: 'FX1', FX2: 'FX2',
};

/** Firmware text in readable case. Words not in the list above stay as the firmware spells them. */
export function readable(text: string): string {
  return text
    .replace(/\*?[A-Z][A-Z0-9]*\*?/g, (word) => WORDS[word] ?? word[0] + word.slice(1).toLowerCase())
    .replace(/\.|(?<=\S)-(?=\S)/g, ' ').replace(/\s+/g, ' ').trim();
}

/** The effect table of the firmware, or null when the bytes are not the layout above. */
export function parseVFXEffectTable(high: Uint8Array, low: Uint8Array): VFXEffect[] | null {
  if (high.length < 0x10000 || low.length < 0x10000) return null;
  const B = (at: number): number => (at & 1 ? low : high)[at >> 1] ?? 0;
  const W = (at: number): number => (B(at) << 8) | B(at + 1);
  const text = (at: number, length = 40): string => {
    let out = '';
    for (let i = 0; i < length; i++) {
      const c = B(at + i);
      if (c === 0) break;
      if (c === 0x7f) { out += ' '; i++; continue; }   // 0x7f + one byte moves the display cursor
      if (c < 0x20 || c > 0x7e) throw new Error('not text');
      out += String.fromCharCode(c);
    }
    return out;
  };
  // A label is plain text, or a list of pointers to text parts that ends in 0
  const label = (at: number): string => {
    if (at === 0) return '';
    if (B(at) >= 0x20) return text(at);
    let out = '';
    for (let i = 0; i < 16 && W(at + 2 * i) !== 0; i++) out += text(W(at + 2 * i));
    return out;
  };
  const choices = (record: number): string[] => {
    const list = 0x10000 + W(record + 4);
    const width = B(list + 2);
    const count = B(list + 3);
    if (width === 0 || count === 0 || count > 32) throw new Error('not a choice list');
    return Array.from({ length: count }, (_, i) => text(0x10000 + W(list) + i * width, width).trim());
  };
  const signed = (byte: number): number => (byte << 24) >> 24;

  try {
    const effects: VFXEffect[] = [];
    for (let n = 0; n < VFX_EFFECT_COUNT; n++) {
      const firmwareName = text(0x129d0 + 16 * n, 16).trim();
      const record = 0x11e5c + 16 * B(0x17ea + n);
      const screen = B(record + 4);
      if (!firmwareName || B(0x17ea + n) >= VFX_EFFECT_COUNT || screen > 10) return null;
      const defaults = Array.from({ length: 10 }, (_, i) => B(record + 6 + i));
      const fields: VFXEffectField[] = [];
      const seen = new Set<number>();
      for (let page = 0; page < 3; page++) {
        const at = 0x17b84 + 42 * screen + 14 * page;
        const title = readable(label(W(at)));
        for (let slot = 1; slot <= 6; slot++) {
          const word = W(at + 2 * slot);
          const field = 0x10000 + (word & ~1);
          const setting = B(field + 1) >> 1;
          // a wide field stands in two slots; setting 10 is the effect select itself
          if (word === 0 || seen.has(field) || setting === 10) continue;
          seen.add(field);
          if (setting > 9) return null;
          const kind = B(field + 3);
          const byte = defaults[setting];
          const firmwareLabel = label(W(field + 6)).replace(/\s+/g, ' ').trim();
          const base = { setting, firmwareLabel, label: readable(firmwareLabel), page: title, modulation: false };
          if (kind === 0x0c || kind === 0x0d || kind === 0x12) {
            const mask = kind === 0x0c ? 0x0f : kind === 0x0d ? 0xf0 : 0x80;
            const shift = kind === 0x0c ? 0 : kind === 0x0d ? 4 : 7;
            const options = choices(field);
            fields.push({ ...base, mask, shift, min: 0, max: options.length - 1, default: (byte & mask) >> shift,
              options: options.map(readable), modulation: options.includes('MODWHEEL') });
          } else if (kind === 0x03) {
            fields.push({ ...base, mask: 0xff, shift: 0, min: signed(B(field + 4)), max: signed(B(field + 5)), default: signed(byte) });
          } else if (kind === 0x00 || kind === 0x02 || kind === 0x11) {
            const min = kind === 0x02 ? 0 : B(field + 4);
            const max = kind === 0x02 ? 127 : B(field + 5);
            const mask = max <= 127 ? 0x7f : 0xff;
            fields.push({ ...base, mask, shift: 0, min, max, default: byte & mask });
          } else return null;
        }
      }
      if (fields.length > VFX_EFFECT_FIELDS) return null;
      effects.push({ name: readable(firmwareName), firmwareName, defaults, fields });
    }
    lastTable = effects;
    return effects;
  } catch {
    return null;
  }
}
