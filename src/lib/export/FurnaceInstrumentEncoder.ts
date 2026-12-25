/**
 * FurnaceInstrumentEncoder - Serialize FurnaceConfig to DEViLBOX instrument binary format
 *
 * This encodes to the custom 0xF0B1 format consumed by our WASM wrapper:
 * See: furnace-wasm/common/FurnaceDispatchWrapper.cpp :: furnace_dispatch_set_instrument_full()
 *
 * Binary format (variable length):
 *   Header (32 bytes):
 *     [0-1]   magic: 0xF0 0xB1
 *     [2]     version
 *     [3]     type (DivInstrumentType)
 *     [4-7]   totalSize (uint32)
 *     [8-11]  fmOffset (uint32) - offset to FM data, 0 if none
 *     [12-15] stdOffset (uint32) - offset to STD/macro data
 *     [16-19] chipOffset (uint32) - offset to chip-specific data
 *     [20-23] sampleOffset (uint32) - offset to sample/amiga data
 *     [24-27] waveSynthOffset (uint32) - offset to wave synth data, 0 if none
 *     [28-31] nameLen (uint32)
 *   [32-...]  name (nameLen bytes, UTF-8)
 *   [...]     FM data (if fmOffset > 0)
 *   [...]     STD/macro data
 *   [...]     Chip-specific data
 *   [...]     Sample/amiga data
 *   [...]     Wave synth data
 */

import { n163ChannelWaves } from '@/lib/furnace/n163Channels';
import type { FurnaceConfig, FurnaceMacro } from '@typedefs/instrument';
import { readNoteMapEntry } from '@/lib/furnace/noteMap';

// DivInstrumentType values (from instrument.h)
const DIV_INS_STD = 0;
export const DIV_INS_FM = 1;
export const DIV_INS_GB = 2;
const DIV_INS_C64 = 3;
export const DIV_INS_AY = 6;
export const DIV_INS_POKEMINI = 47;
const DIV_INS_N163 = 17;
const DIV_INS_OPZ = 19;
const DIV_INS_MIKEY = 23;
const DIV_INS_VERA = 24;
const DIV_INS_SNES = 29;
const DIV_INS_OPL_DRUMS = 32;
const DIV_INS_OPM = 33;
const DIV_INS_OPLL = 13;
export const DIV_INS_OPL = 14;
const DIV_INS_FDS = 15;
const DIV_INS_ES5506 = 27;
export const DIV_INS_MULTIPCM = 28;
const DIV_INS_SU = 30;
const DIV_INS_ESFM = 55;
const DIV_INS_POWERNOISE = 56;
const DIV_INS_SID2 = 63;
export const DIV_INS_SID3 = 66;
export const DIV_INS_ADPCMA = 37;
export const DIV_INS_ADPCMB = 38;

/** All FM-based instrument types that have operator data */
const FM_INSTRUMENT_TYPES: ReadonlySet<number> = new Set([
  DIV_INS_STD,  // STD can have FM data too
  DIV_INS_FM,
  DIV_INS_OPLL,
  DIV_INS_OPL,
  DIV_INS_OPZ,
  DIV_INS_OPL_DRUMS,
  DIV_INS_OPM,
  DIV_INS_ESFM,
]);

/**
 * Binary writer helper class
 */
class BinaryWriter {
  private buffer: number[] = [];

  writeUint8(value: number): void {
    this.buffer.push(value & 0xFF);
  }

  writeUint16(value: number): void {
    this.buffer.push(value & 0xFF);
    this.buffer.push((value >> 8) & 0xFF);
  }

  writeUint32(value: number): void {
    this.buffer.push(value & 0xFF);
    this.buffer.push((value >> 8) & 0xFF);
    this.buffer.push((value >> 16) & 0xFF);
    this.buffer.push((value >> 24) & 0xFF);
  }

  writeInt32(value: number): void {
    this.writeUint32(value);
  }

  writeInt8(value: number): void {
    this.writeUint8(value < 0 ? value + 256 : value);
  }

  getPosition(): number {
    return this.buffer.length;
  }

  patchUint32(position: number, value: number): void {
    this.buffer[position] = value & 0xFF;
    this.buffer[position + 1] = (value >> 8) & 0xFF;
    this.buffer[position + 2] = (value >> 16) & 0xFF;
    this.buffer[position + 3] = (value >> 24) & 0xFF;
  }

  toUint8Array(): Uint8Array {
    return new Uint8Array(this.buffer);
  }
}

/** Convert boolean-or-number field to uint8 */
function boolToU8(val: boolean | number | undefined): number {
  if (val === undefined) return 0;
  if (typeof val === 'number') return val & 0xFF;
  return val ? 1 : 0;
}

/**
 * Map our internal chipType IDs to Furnace DivInstrumentType values.
 * The WASM decoder expects DivInstrumentType in the binary header byte [3].
 * Our internal chipType values (from getDefaultFurnaceConfig) don't always
 * match DivInstrumentType — e.g. SID_6581=45, SID_8580=46 but DIV_INS_C64=3.
 */
/**
 * Map internal DEViLBOX chipType → DivInstrumentType for FM chips.
 * Internal chipType values (from getDefaultFurnaceConfig) do NOT match
 * DivInstrumentType — e.g. OPL is chipType=2 but DIV_INS_OPL=14.
 */
const CHIPTYPE_TO_DIV_INS: Record<number, number> = {
  0: DIV_INS_FM,         // OPN → DIV_INS_FM (1)
  1: DIV_INS_OPM,        // OPM → DIV_INS_OPM (33)
  2: DIV_INS_OPL,        // OPL → DIV_INS_OPL (14)
  11: DIV_INS_OPLL,      // OPLL → DIV_INS_OPLL (13)
  12: DIV_INS_AY,        // AY-3-8910 → DIV_INS_AY (6); unmapped it fell through to 12 = VRC6
  13: DIV_INS_FM,        // OPNA → DIV_INS_FM (1) — same FM engine
  14: DIV_INS_FM,        // OPNB → DIV_INS_FM (1)
  22: DIV_INS_OPZ,       // OPZ → DIV_INS_OPZ (19)
  23: DIV_INS_OPL,       // Y8950 → DIV_INS_OPL (14) — OPL variant
  25: DIV_INS_MIKEY,     // Lynx → DIV_INS_MIKEY (23)
  26: DIV_INS_OPL,       // OPL4 → DIV_INS_OPL (14)
  36: DIV_INS_VERA,      // VERA → DIV_INS_VERA (24)
  47: DIV_INS_FM,        // OPN2203 → DIV_INS_FM (1)
  48: DIV_INS_FM,        // OPNBB → DIV_INS_FM (1)
  49: DIV_INS_ESFM,      // ESFM → DIV_INS_ESFM (55)
  50: 7,                 // AY8930 → DIV_INS_AY8930 (7)
};

/** An FM voice (operator data on an FM instrument type). PSG configs built on DEFAULT_FURNACE carry operators too. */
export function isFmInstrumentConfig(config: FurnaceConfig): boolean {
  return !!config.operators && config.operators.length > 0 && FM_INSTRUMENT_TYPES.has(resolveInsType(config));
}

export function resolveInsType(config: FurnaceConfig): number {
  // An explicit instrument type (Neo Geo SSG / ADPCM-A / ADPCM-B voice) wins over every inference below.
  if (config.divInsType !== undefined) return config.divInsType;
  // If config has chip-specific data, use the corresponding DivInstrumentType
  if (config.c64) return DIV_INS_C64;       // 3
  if (config.gb) return DIV_INS_GB;          // 2
  if (config.n163) return DIV_INS_N163;      // 17
  if (config.fds) return DIV_INS_FDS;        // 15
  if (config.snes) return DIV_INS_SNES;      // 29
  if (config.esfm) return DIV_INS_ESFM;      // 55
  if (config.es5506) return DIV_INS_ES5506;  // 27
  if (config.multipcm) return DIV_INS_MULTIPCM; // 28
  if (config.soundUnit) return DIV_INS_SU;   // 30
  if (config.sid2) return DIV_INS_SID2;      // 63
  if (config.sid3) return DIV_INS_SID3;      // 66
  if (config.powerNoiseOctave !== undefined) return DIV_INS_POWERNOISE; // 56
  // Map internal chipType to DivInstrumentType for FM and other types
  const mapped = CHIPTYPE_TO_DIV_INS[config.chipType];
  if (mapped !== undefined) return mapped;
  // Fall back to chipType as-is (for types where the values coincide: STD=0, FM=1)
  return config.chipType;
}

/**
 * Encode a complete Furnace instrument to binary format
 *
 * Reference: furnace-wasm/common/FurnaceDispatchWrapper.cpp:3631
 */
export function encodeFurnaceInstrument(config: FurnaceConfig, name: string = 'Instrument'): Uint8Array {
  console.log(`[FurnaceEncoder] Encoding instrument "${name}", chipType=${config.chipType}, hasC64=${!!config.c64}`);
  const writer = new BinaryWriter();

  // Header magic: 0xF0 0xB1
  writer.writeUint8(0xF0);
  writer.writeUint8(0xB1);

  // Version
  writer.writeUint8(1);

  // Instrument type — resolve to DivInstrumentType for WASM decoder
  const insType = resolveInsType(config);
  writer.writeUint8(insType);

  // Reserve space for header offsets (will patch later)
  const totalSizePos = writer.getPosition();
  writer.writeUint32(0); // [4-7]   totalSize
  writer.writeUint32(0); // [8-11]  fmOffset
  writer.writeUint32(0); // [12-15] stdOffset
  writer.writeUint32(0); // [16-19] chipOffset
  writer.writeUint32(0); // [20-23] sampleOffset
  writer.writeUint32(0); // [24-27] waveSynthOffset

  // Name length + name bytes
  const nameBytes = new TextEncoder().encode(name);
  writer.writeUint32(nameBytes.length);
  for (const byte of nameBytes) {
    writer.writeUint8(byte);
  }

  // === FM data ===
  // Reference: FurnaceDispatchWrapper.cpp:3654-3692
  // C++ reads: fm[0]=alg, fm[1]=fb, fm[2]=fms, fm[3]=ams, fm[4]=fms2, fm[5]=ams2, fm[6]=ops, fm[7]=opllPreset, fm[8]=block
  // Then operators at fm+9, 24 bytes each:
  //   [0]=enable [1]=am [2]=ar [3]=dr [4]=mult [5]=rr [6]=sl [7]=tl
  //   [8]=dt2 [9]=rs [10]=dt(signed) [11]=d2r [12]=ssgEnv [13]=dam [14]=dvb [15]=egt
  //   [16]=ksl [17]=sus [18]=vib [19]=ws [20]=ksr [21]=kvs [22-23]=pad
  let fmOffset = 0;
  if (FM_INSTRUMENT_TYPES.has(insType) && config.operators && config.operators.length > 0) {
    fmOffset = writer.getPosition();

    writer.writeUint8(config.algorithm || 0);
    writer.writeUint8(config.feedback || 0);
    writer.writeUint8(config.fms || 0);
    writer.writeUint8(config.ams || 0);
    writer.writeUint8(config.fms2 || 0);
    writer.writeUint8(config.ams2 || 0);
    writer.writeUint8(config.ops || 4);
    writer.writeUint8(config.opllPreset || 0);
    writer.writeUint8(config.block || 0);         // [8]  block/octave

    // Write 4 operators (24 bytes each)
    for (let i = 0; i < 4; i++) {
      if (i < config.operators.length) {
        const op = config.operators[i];
        writer.writeUint8(op.enabled ? 1 : 0);   // [0]  enable
        writer.writeUint8(boolToU8(op.am));       // [1]  am
        writer.writeUint8(op.ar || 0);            // [2]  ar
        writer.writeUint8(op.dr || 0);            // [3]  dr
        writer.writeUint8(op.mult || 0);          // [4]  mult
        writer.writeUint8(op.rr || 0);            // [5]  rr
        writer.writeUint8(op.sl || 0);            // [6]  sl
        writer.writeUint8(op.tl || 0);            // [7]  tl
        writer.writeUint8(op.dt2 || 0);           // [8]  dt2
        writer.writeUint8(op.rs || 0);            // [9]  rs
        writer.writeInt8(op.dt || 0);             // [10] dt (signed)
        writer.writeUint8(op.d2r || 0);           // [11] d2r
        writer.writeUint8(op.ssg || 0);           // [12] ssgEnv
        writer.writeUint8(boolToU8(op.dam));      // [13] dam
        writer.writeUint8(boolToU8(op.dvb));      // [14] dvb
        writer.writeUint8(boolToU8(op.egt));      // [15] egt
        writer.writeUint8(op.ksl || 0);           // [16] ksl
        writer.writeUint8(boolToU8(op.sus));      // [17] sus
        writer.writeUint8(boolToU8(op.vib));      // [18] vib
        writer.writeUint8(op.ws || 0);            // [19] ws
        writer.writeUint8(boolToU8(op.ksr));      // [20] ksr
        writer.writeUint8(op.kvs ?? 2);           // [21] kvs (Furnace default 2: carriers scale with volume)
        writer.writeUint8(0);                     // [22] pad
        writer.writeUint8(0);                     // [23] pad
      } else {
        for (let j = 0; j < 24; j++) writer.writeUint8(0);
      }
    }
  }

  // === STD/Macro data ===
  // Reference: FurnaceDispatchWrapper.cpp:3696-3730 and Furnace instrument.h:106-128
  // Format per macro: [0]=len [1]=delay [2]=speed [3]=loop [4]=rel [5]=mode [6]=open
  // Then len × int32 values
  // 22 macros in order matching DIV_MACRO_* enum:
  //   0=vol, 1=arp, 2=duty, 3=wave, 4=pitch, 5=ex1, 6=ex2, 7=ex3,
  //   8=alg, 9=fb, 10=fms, 11=ams, 12=panL, 13=panR, 14=phaseReset,
  //   15=ex4, 16=ex5, 17=ex6, 18=ex7, 19=ex8, 20=ex9, 21=ex10
  // C64 uses: ex4(15)=special, ex5(16)=attack, ex6(17)=decay, ex7(18)=sustain, ex8(19)=release
  let stdOffset = 0;
  const waveMacro = config.macros?.find(m => (m.code ?? m.type) === 3);
  console.log(`[FurnaceEncoder] "${name}" macros: ${config.macros?.length ?? 0} total, wave macro: ${waveMacro ? `len=${waveMacro.data?.length}, data=[${waveMacro.data?.slice(0,4).join(',')}...]` : 'NONE'}`);
  // Operator macros live in the same block: an instrument that has only those needs it too.
  if (config.macros?.length || config.opMacroArrays?.some((a) => a?.length)) {
    stdOffset = writer.getPosition();

    // Index macros by code (0-21). The 'code' field is the macro slot number.
    // Fallback to 'type' for backward compatibility (old saved projects may have
    // code=undefined with slot number accidentally stored in type).
    const macrosByCode: (FurnaceMacro | null)[] = new Array(22).fill(null);
    for (const macro of config.macros ?? []) {
      const code = macro.code ?? macro.type;
      if (code !== undefined && code >= 0 && code < 22) {
        macrosByCode[code] = macro;
      }
    }

    for (let i = 0; i < 22; i++) {
      const macro = macrosByCode[i];

      if (macro && macro.data && macro.data.length > 0) {
        // Log each non-empty macro for debugging
        console.log(`[FurnaceEncoder] macro[${i}] len=${macro.data.length} loop=${macro.loop ?? 255} rel=${macro.release ?? 255} data=[${macro.data.slice(0,4).join(',')}${macro.data.length > 4 ? '...' : ''}]`);
        writer.writeUint8(macro.data.length);                                   // len
        writer.writeUint8(macro.delay ?? 0);                                    // delay
        writer.writeUint8(macro.speed ?? 1);                                    // speed
        writer.writeUint8(macro.loop !== undefined ? macro.loop : 255);         // loop (255 = no loop)
        writer.writeUint8(macro.release !== undefined ? macro.release : 255);   // rel (255 = no release)
        writer.writeUint8(macro.mode ?? 0);                                     // mode
        writer.writeUint8((macro.open ?? 0) & 15);                              // open bits (ADSR, LFO, active release)

        for (const value of macro.data) {
          writer.writeInt32(value);
        }
      } else {
        // Empty macro header (7 bytes, all zero)
        for (let j = 0; j < 7; j++) writer.writeUint8(0);
      }
    }

    // Write operator macros: 4 operators × 20 params each = 80 macros
    // Must match the order expected by C++ reader: op 0-3, param 0-19 per op
    // Param order: AM(0), AR(1), DR(2), MULT(3), RR(4), SL(5), TL(6), DT2(7),
    //              RS(8), DT(9), D2R(10), SSG(11), DAM(12), DVB(13), EGT(14),
    //              KSL(15), SUS(16), VIB(17), WS(18), KSR(19)
    // Sentinel 0xA0 tells the C++ reader that operator macros follow
    if (config.opMacroArrays && config.opMacroArrays.length > 0) {
      writer.writeUint8(0xA0);  // Operator macro sentinel
      for (let op = 0; op < 4; op++) {
        const opMacros: FurnaceMacro[] = op < config.opMacroArrays.length ? config.opMacroArrays[op] : [];
        // Index macros by code (0-19)
        const macrosByCode: (FurnaceMacro | null)[] = new Array(20).fill(null);
        for (const macro of opMacros) {
          const code = macro.code ?? macro.type;
          if (code !== undefined && code >= 0 && code < 20) {
            macrosByCode[code] = macro;
          }
        }

        for (let p = 0; p < 20; p++) {
          const macro = macrosByCode[p];
          if (macro && macro.data && macro.data.length > 0) {
            writer.writeUint8(macro.data.length);                                   // len
            writer.writeUint8(macro.delay ?? 0);                                    // delay
            writer.writeUint8(macro.speed ?? 1);                                    // speed
            writer.writeUint8(macro.loop !== undefined ? macro.loop : 255);         // loop
            writer.writeUint8(macro.release !== undefined ? macro.release : 255);   // rel
            writer.writeUint8(macro.mode ?? 0);                                     // mode
            writer.writeUint8((macro.open ?? 0) & 15);                              // open bits (ADSR, LFO, active release)
            for (const value of macro.data) {
              writer.writeInt32(value);
            }
          } else {
            for (let j = 0; j < 7; j++) writer.writeUint8(0);
          }
        }
      }
    }
  }

  // === Chip-specific data ===
  // Reference: FurnaceDispatchWrapper.cpp:3732-3809
  let chipOffset = 0;

  if (insType === DIV_INS_GB && config.gb) {
    chipOffset = writer.getPosition();
    const gb = config.gb;
    writer.writeUint8(gb.envVol || 0);
    writer.writeUint8(gb.envDir || 0);
    writer.writeUint8(gb.envLen || 0);
    writer.writeUint8(gb.soundLen ?? 64); // 64 = no limit, the default of instrument.h; 0 cuts the note to a click
    writer.writeUint8(gb.softEnv ? 1 : 0);
    writer.writeUint8(gb.alwaysInit ? 1 : 0);
    writer.writeUint8(0); // doubleWave (not in our type, default 0)
    const hwSeqLen = gb.hwSeq?.length ?? 0;
    writer.writeUint8(hwSeqLen);
    if (gb.hwSeq) {
      for (const entry of gb.hwSeq) {
        writer.writeUint8(entry.cmd);
        writer.writeUint16(entry.data);
      }
    }
  }

  if (insType === DIV_INS_C64 && config.c64) {
    chipOffset = writer.getPosition();
    const c64 = config.c64;
    
    // DEBUG: Log the full config object
    console.log(`[FurnaceEncoder] C64 FULL CONFIG for "${name}":`, JSON.stringify(c64, null, 2));
    
    // DEBUG: Log what we received from config
    console.log(`[FurnaceEncoder] C64 INPUT from config "${name}": tri=${c64.triOn} saw=${c64.sawOn} pulse=${c64.pulseOn} noise=${c64.noiseOn} ADSR=${c64.a}/${c64.d}/${c64.s}/${c64.r} duty=${c64.duty}`);
    
    // Fix C64 instruments with no waveform flags set (race condition workaround)
    // Reference: furnace-master c64.cpp line 445 - note-on initializes wave from static
    // flags before macros process, causing silent notes if all flags are false.
    let pulseOnOverride = false;
    const hasWaveform = c64.triOn || c64.sawOn || c64.pulseOn || c64.noiseOn;
    if (!hasWaveform) {
      const duty = c64.duty || 0;
      if (duty !== 0 && duty !== 2048) {
        // Non-default duty → must be pulse (duty only affects pulse waveform)
        console.log(`[FurnaceEncoder] C64 instrument "${name}" has no waveform but duty=${duty}, forcing pulseOn`);
        pulseOnOverride = true;
      } else {
        // No waveform and default/zero duty → default to pulse
        console.log(`[FurnaceEncoder] C64 instrument "${name}" has no waveform, defaulting to pulseOn`);
        pulseOnOverride = true;
      }
    }
    
    // Byte 0: waveform flags
    let waveFlags = 0;
    if (c64.triOn) waveFlags |= 1;
    if (c64.sawOn) waveFlags |= 2;
    if (c64.pulseOn || pulseOnOverride) waveFlags |= 4;  // Apply override directly
    if (c64.noiseOn) waveFlags |= 8;
    console.log(`[FurnaceEncoder] C64 instrument "${name}" waveFlags=0x${waveFlags.toString(16)} (tri=${c64.triOn} saw=${c64.sawOn} pulse=${c64.pulseOn||pulseOnOverride} noise=${c64.noiseOn}) ADSR=${c64.a}/${c64.d}/${c64.s}/${c64.r}`);
    
    // CRITICAL DEBUG: Check if waveFlags is 0 (would cause silent note)
    if (waveFlags === 0) {
      console.error(`[FurnaceEncoder] *** CRITICAL: C64 instrument "${name}" has waveFlags=0 - this will be SILENT! pulseOnOverride=${pulseOnOverride} ***`);
    }
    writer.writeUint8(waveFlags);
    
    // Fix broken ADSR: if sustain is 0, the note drops to silence immediately.
    // While Furnace allows this, it makes instruments effectively silent.
    // Enforce minimum sustain=1 (~6% volume) to prevent stuck-silent voices.
    const a = c64.a || 0;
    const d = c64.d || 0;
    let s = c64.s || 0;
    const r = c64.r || 0;
    if (s === 0 && (a === 0 && d === 0 && r === 0)) {
      // All-zero ADSR is always silent - provide minimal defaults
      console.warn(`[FurnaceEncoder] C64 instrument "${name}" has all-zero ADSR (silent), setting default sustain s=8`);
      s = 8;  // 53% volume - audible but not maxed out (matches typical bass/arp instruments)
    }
    console.log(`[FurnaceEncoder] C64 "${name}" ADSR FINAL: ${a}/${d}/${s}/${r} (original was ${c64.a || 0}/${c64.d || 0}/${c64.s || 0}/${c64.r || 0})`);
    writer.writeUint8(a);
    writer.writeUint8(d);
    writer.writeUint8(s);
    writer.writeUint8(r);
    writer.writeUint16(c64.duty || 0);
    writer.writeUint8(c64.ringMod ? 1 : 0);
    writer.writeUint8(c64.oscSync ? 1 : 0);
    // Byte 9: filter/config flags
    let filterFlags = 0;
    if (c64.toFilter) filterFlags |= 1;
    if (c64.initFilter) filterFlags |= 2;
    const dutyIsAbs = 'dutyIsAbs' in c64 ? c64.dutyIsAbs : false;
    if (dutyIsAbs) filterFlags |= 4;
    const filterIsAbs = c64.filterIsAbs ?? false;
    if (filterIsAbs) filterFlags |= 8;
    const noTest = c64.noTest ?? false;
    if (noTest) filterFlags |= 16;
    // Furnace's own default (engine/instrument.h): without it the SID never gets the duty, and a pulse voice is silent.
    const resetDuty = c64.resetDuty ?? true;
    if (resetDuty) filterFlags |= 32;
    writer.writeUint8(filterFlags);
    writer.writeUint8(c64.filterResonance ?? c64.filterRes ?? 0);
    writer.writeUint16(c64.filterCutoff ?? 0);
    // Byte 13: filter type flags
    // Support both naming conventions: filterHP/filterLP/filterBP (InstrumentConverter) and hp/lp/bp (raw parser)
    const c64Any = c64 as unknown as Record<string, unknown>;
    let filterTypeFlags = 0;
    if (c64.filterHP || c64Any.hp) filterTypeFlags |= 1;
    if (c64.filterLP || c64Any.lp) filterTypeFlags |= 2;
    if (c64.filterBP || c64Any.bp) filterTypeFlags |= 4;
    if (c64.filterCh3Off || c64Any.ch3off) filterTypeFlags |= 8;
    writer.writeUint8(filterTypeFlags);
    
    // DEBUG: Log the C64 chip data bytes for verification
    const chipEndPos = writer.getPosition();
    console.log(`[FurnaceEncoder] C64 chip data for "${name}": ${chipEndPos - chipOffset} bytes starting at offset ${chipOffset}`);
    console.log(`[FurnaceEncoder] C64 final: wave=0x${waveFlags.toString(16)} ADSR=${a}/${d}/${s}/${r} duty=${c64.duty || 0} filterFlags=${filterFlags.toString(2).padStart(8,'0')} filterRes=${c64.filterResonance ?? c64.filterRes ?? 0} filterCut=${c64.filterCutoff ?? 0} filterType=${filterTypeFlags.toString(2).padStart(4,'0')}`);
  }

  if (insType === DIV_INS_N163 && config.n163) {
    chipOffset = writer.getPosition();
    const n163 = config.n163;
    writer.writeUint32(n163.wave || 0);
    writer.writeUint32(n163.wavePos || 0);
    writer.writeUint32(n163.waveLen || 0);
    writer.writeUint8(n163.waveMode || 0);
    writer.writeUint8(n163.perChPos ? 1 : 0);
    if (n163.perChPos) {
      const { chPos, chLen } = n163ChannelWaves(n163);
      for (const v of [...chPos, ...chLen]) writer.writeUint8(v);
    }
  }

  if (insType === DIV_INS_FDS && config.fds) {
    chipOffset = writer.getPosition();
    const fds = config.fds;
    writer.writeUint32(fds.modSpeed || 0);
    writer.writeUint32(fds.modDepth || 0);
    writer.writeUint8(fds.initModTableWithFirstWave ? 1 : 0);
    // 32-step mod table (signed bytes)
    const table = fds.modTable || [];
    for (let i = 0; i < 32; i++) {
      writer.writeInt8(i < table.length ? table[i] : 0);
    }
  }

  if (insType === DIV_INS_SNES && config.snes) {
    chipOffset = writer.getPosition();
    const snes = config.snes;
    writer.writeUint8(snes.useEnv ? 1 : 0);
    writer.writeUint8(snes.sus ?? 0);
    writer.writeUint8(typeof snes.gainMode === 'number' ? snes.gainMode : 0);
    writer.writeUint8(snes.gain || 0);
    writer.writeUint8(snes.a || 0);
    writer.writeUint8(snes.d || 0);
    writer.writeUint8(snes.s || 0);
    writer.writeUint8(snes.r || 0);
    writer.writeUint8(snes.d2 ?? 0);
  }

  if (insType === DIV_INS_ES5506 && config.es5506) {
    chipOffset = writer.getPosition();
    const es = config.es5506;
    writer.writeUint8(es.filter.mode || 0);
    writer.writeUint16(es.filter.k1 || 0);
    writer.writeUint16(es.filter.k2 || 0);
    writer.writeUint16(es.envelope.ecount || 0);
    writer.writeInt8(es.envelope.lVRamp || 0);
    writer.writeInt8(es.envelope.rVRamp || 0);
    writer.writeInt8(es.envelope.k1Ramp || 0);
    writer.writeInt8(es.envelope.k2Ramp || 0);
    writer.writeUint8(es.envelope.k1Slow ? 1 : 0);
    writer.writeUint8(es.envelope.k2Slow ? 1 : 0);
  }

  if (insType === DIV_INS_MULTIPCM && config.multipcm) {
    chipOffset = writer.getPosition();
    const mp = config.multipcm;
    writer.writeUint8(mp.ar || 0);
    writer.writeUint8(mp.d1r || 0);
    writer.writeUint8(mp.dl || 0);
    writer.writeUint8(mp.d2r || 0);
    writer.writeUint8(mp.rr || 0);
    writer.writeUint8(mp.rc || 0);
    writer.writeUint8(mp.lfo || 0);
    writer.writeUint8(mp.vib || 0);
    writer.writeUint8(mp.am || 0);
    let mpFlags = 0;
    if (mp.damp) mpFlags |= 1;
    if (mp.pseudoReverb) mpFlags |= 2;
    if (mp.lfoReset) mpFlags |= 4;
    if (mp.levelDirect) mpFlags |= 8;
    writer.writeUint8(mpFlags);
  }

  if (insType === DIV_INS_SU && config.soundUnit) {
    chipOffset = writer.getPosition();
    const su = config.soundUnit;
    writer.writeUint8(su.switchRoles ? 1 : 0);
    writer.writeUint8(su.hwSeqLen || 0);
    if (su.hwSeq) {
      for (let i = 0; i < su.hwSeqLen; i++) {
        const entry = su.hwSeq[i];
        writer.writeUint8(entry.cmd);
        writer.writeUint8(entry.bound);
        writer.writeUint8(entry.val);
        writer.writeUint16(entry.speed);
      }
    }
  }

  if (insType === DIV_INS_ESFM && config.esfm) {
    chipOffset = writer.getPosition();
    const esfm = config.esfm;
    writer.writeUint8(esfm.noise & 0x03);
    for (let i = 0; i < 4; i++) {
      const op = esfm.operators[i];
      writer.writeUint8(
        ((op.delay & 0x07) << 5) |
        ((op.outLvl & 0x07) << 2) |
        ((op.right ? 1 : 0) << 1) |
        (op.left ? 1 : 0)
      );
      writer.writeUint8(
        (op.modIn & 0x07) |
        ((op.fixed ? 1 : 0) << 3)
      );
      writer.writeInt8(op.ct || 0);
      writer.writeInt8(op.dt || 0);
    }
  }

  if (insType === DIV_INS_POWERNOISE && config.powerNoiseOctave !== undefined) {
    chipOffset = writer.getPosition();
    writer.writeUint8(config.powerNoiseOctave);
  }

  if (insType === DIV_INS_SID2 && config.sid2) {
    chipOffset = writer.getPosition();
    const sid2 = config.sid2;
    writer.writeUint8(
      (sid2.volume & 0x0F) |
      ((sid2.mixMode & 0x03) << 4) |
      ((sid2.noiseMode & 0x03) << 6)
    );
  }

  if (insType === DIV_INS_SID3 && config.sid3) {
    // The byte layout of Furnace's "S3" instrument feature (instrument.cpp writeFeatureS3).
    chipOffset = writer.getPosition();
    const s3 = config.sid3;
    const bits = (...flags: boolean[]) => flags.reduce((sum, on) => (sum << 1) | (on ? 1 : 0), 0);
    writer.writeUint8(bits(s3.dutyIsAbs, false, false, false, s3.noiseOn, s3.pulseOn, s3.sawOn, s3.triOn));
    for (const v of [s3.a, s3.d, s3.s, s3.sr, s3.r, s3.mixMode]) writer.writeUint8(v);
    writer.writeUint16(s3.duty);
    writer.writeUint8(bits(
      s3.phaseMod, s3.specialWaveOn, s3.oneBitNoise, s3.separateNoisePitch,
      s3.doWavetable, s3.resetDuty, s3.oscSync, s3.ringMod,
    ));
    for (const v of [s3.phaseModSource, s3.ringModSource, s3.syncSource, s3.specialWave, s3.phaseInv, s3.feedback]) writer.writeUint8(v);
    const filters = s3.filters.slice(0, 4);
    writer.writeUint8(filters.length);
    for (const f of filters) {
      writer.writeUint8(bits(
        f.enabled, f.init, f.absoluteCutoff, f.bindCutoffToNote,
        f.bindCutoffToNoteDir, f.bindCutoffOnNote, f.bindResonanceToNote, f.bindResonanceToNoteDir,
      ));
      writer.writeUint8(f.bindResonanceOnNote ? 0x80 : 0);
      writer.writeUint16(f.cutoff);
      for (const v of [
        f.resonance, f.outputVolume, f.distortion, f.mode, f.filterMatrix,
        f.bindCutoffToNoteStrength, f.bindCutoffToNoteCenter, f.bindResonanceToNoteStrength, f.bindResonanceToNoteCenter,
      ]) writer.writeUint8(v);
    }
  }

  // === Sample/amiga data ===
  // Reference: FurnaceDispatchWrapper.cpp:3812-3830
  let sampleOffset = 0;
  if (config.amiga) {
    sampleOffset = writer.getPosition();
    const amiga = config.amiga;
    writer.writeUint16(amiga.initSample ?? -1);
    let sampleFlags = 0;
    if (amiga.useNoteMap) sampleFlags |= 1;
    if (amiga.useSample) sampleFlags |= 2;
    if (amiga.useWave) sampleFlags |= 4;
    writer.writeUint8(sampleFlags);
    writer.writeUint8(amiga.waveLen || 0);

    // Note map (180 entries x 8 bytes each, index = row note like Furnace's DivInstrumentAmiga::noteMap)
    if (amiga.useNoteMap && amiga.noteMap) {
      for (let i = 0; i < 180; i++) {
        const entry = readNoteMapEntry(amiga.noteMap[i], i);  // missing entry: no remap, no sample
        writer.writeUint32(entry.freq);             // freq (int32)
        writer.writeUint16(entry.map);              // map (int16)
        writer.writeInt8(0);                        // dpcmFreq
        writer.writeInt8(0);                        // dpcmDelta
      }
    }
  }

  // === Wave synth data ===
  // Reference: FurnaceDispatchWrapper.cpp readWaveSynth()
  let waveSynthOffset = 0;
  if (config.ws) {
    waveSynthOffset = writer.getPosition();
    const ws = config.ws;
    writer.writeInt32(ws.wave1);
    writer.writeInt32(ws.wave2);
    writer.writeUint8(ws.rateDivider);
    writer.writeUint8(ws.effect);
    writer.writeUint8((ws.oneShot ? 1 : 0) | (ws.enabled ? 2 : 0) | (ws.global ? 4 : 0));
    for (const v of [ws.speed, ws.param1, ws.param2, ws.param3, ws.param4]) writer.writeUint8(v);
  }

  // Patch header with final offsets
  const totalSize = writer.getPosition();
  writer.patchUint32(totalSizePos, totalSize);
  writer.patchUint32(totalSizePos + 4, fmOffset);
  writer.patchUint32(totalSizePos + 8, stdOffset);
  writer.patchUint32(totalSizePos + 12, chipOffset);
  writer.patchUint32(totalSizePos + 16, sampleOffset);
  writer.patchUint32(totalSizePos + 20, waveSynthOffset);

  return writer.toUint8Array();
}

/**
 * Rebuild and re-upload a Furnace instrument to the engine
 * Call this whenever the user edits a Furnace instrument in the UI
 */
export function updateFurnaceInstrument(
  config: FurnaceConfig,
  name: string,
  instrumentIndex: number
): Uint8Array {
  console.log(`[FurnaceEncoder] Encoding instrument ${instrumentIndex}: "${name}" (type=${config.chipType})`);
  const binaryData = encodeFurnaceInstrument(config, name);
  console.log(`[FurnaceEncoder] Encoded ${binaryData.length} bytes`);
  return binaryData;
}
