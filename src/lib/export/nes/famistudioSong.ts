/**
 * Furnace NES song -> FamiStudio sound engine data (third-party/famistudio, MIT), for the
 * NROM player public/nes/famistudio/player.nes. Replaces the register-stream capture route
 * (nesRecord/nesStream/nesCapture) once the check tool passes.
 *
 * Data layout follows FamiStudio's FamitoneMusicFile.cs (FamiStudio kernel, FamiTracker tempo),
 * emitted as bytes for a fixed base address instead of asm text: header (OutputHeader),
 * instruments (OutputInstruments), envelopes (ProcessEnvelope), DPCM mappings
 * (OutputDPCMMappings), then one opcode stream per channel. Plan + mapping table:
 * thoughts/shared/plans/2026-11-17-nes-native-player.md, section "FamiStudio route".
 *
 * Scope now: 2A03 (2 pulse, triangle, noise) + DPCM. Expansion chips are reported lossy.
 */

import { compatFlagLosses, ignoresNextOrder, rowJump, straightenJumps } from '../furnaceCompatLosses';
import type { FurnaceModule } from '../../import/formats/FurnaceSongParser';
import type { FurnaceInstrument, FurnaceMacro } from '../../import/formats/furnace/FurnaceInstrumentParser';
import type { FurnacePatternCell } from '../../import/formats/furnace/FurnacePatternParser';
import { nesScreenText, nesScrollText, type NesScreenInfo } from './nesCartridge';
import L_p from '../../../../public/nes/famistudio/player.json';
import L_p_fme7 from '../../../../public/nes/famistudio/player-fme7.json';
import L_p_vrc6 from '../../../../public/nes/famistudio/player-vrc6.json';
import L_p_vrc6w from '../../../../public/nes/famistudio/player-vrc6w.json';
import L_p_mmc5 from '../../../../public/nes/famistudio/player-mmc5.json';
import L_p_mmc5w from '../../../../public/nes/famistudio/player-mmc5w.json';
import L_p_s5b from '../../../../public/nes/famistudio/player-s5b.json';
import L_p_vrc7 from '../../../../public/nes/famistudio/player-vrc7.json';
import L_p_vrc7w from '../../../../public/nes/famistudio/player-vrc7w.json';
import L_p_fds from '../../../../public/nes/famistudio/player-fds.json';
import L_p_n163_1 from '../../../../public/nes/famistudio/player-n163-1.json';
import L_p_n163_2 from '../../../../public/nes/famistudio/player-n163-2.json';
import L_p_n163_4 from '../../../../public/nes/famistudio/player-n163-4.json';
import L_p_n163_8 from '../../../../public/nes/famistudio/player-n163-8.json';
import L_p_n163_1w from '../../../../public/nes/famistudio/player-n163-1w.json';
import L_p_n163_2w from '../../../../public/nes/famistudio/player-n163-2w.json';
import L_p_n163_4w from '../../../../public/nes/famistudio/player-n163-4w.json';
import L_p_n163_8w from '../../../../public/nes/famistudio/player-n163-8w.json';
import { convertFurnaceNoteValue } from '../../import/formats/furnace/FurnacePatternParser';
import { macroValuesFromPre245 } from '../../furnace/macroUnits';
/** Furnace note value of a cell, -1 = no note. convertFurnaceNoteValue also returns -1 (and below) for a real note under
 *  C-0 (old-format octave -1: turtle_byte pulse 2 order 20 row 48, B-(-1)), which read as an empty cell and dropped the
 *  note, instrument and duty. Here such a note counts as a note at 0; the note byte itself uses the true value (below). */
const noteVal = (c: FurnacePatternCell): number => {
  const v = convertFurnaceNoteValue(c);
  return v < 0 && c.note >= 0 && c.note <= 12 && !(c.note === 0 && c.octave === 0) ? 0 : v;
};

const isEmptyCell = (c?: FurnacePatternCell): boolean => !c || (noteVal(c) < 0 && c.instrument < 0 && c.volume < 0 && !c.effects.length);

export interface FamistudioMeta { musicAddr: number; musicCap: number; dpcmAddr: number; dpcmCap: number; prgOffset: number; tickAddr: number; titleAddr: number; authorAddr: number; textLen: number; chipAddr: number; chipLen: number; scrollAddr: number; scrollLen: number; nsubAddr: number; nmiAddr: number; sourceHash: string; /** Initial FamiTracker tempo accumulator word (player.s fs_tacc). */ taccAddr?: number
  /** player-n163-<n>w: fs_chn_bank, 32 bytes = PRG bank of each channel stream ($ff = stream in the fixed $8000 window). */ bankAddr?: number
  /** -D FME7=1 builds (FAMISTUDIO_USE_DPCM_BANKSWITCHING): PRG bank of each 8 KB DPCM bank, mapped at $C000 per sample; sample entries are 5 bytes. */ dpcmBanks?: number[]
  /** NSF INIT / PLAY entry points (player.s fs_nsfinit, fs_nsfplay); the FDS build has none. */ nsfInitAddr?: number; nsfPlayAddr?: number }
/** Frames (song start = 0) where the converter knows the pitch cannot match Furnace (a lossy slide), per channel. */
/** Frames [from, to] on channel ch where the ROM cannot follow Furnace; `field` limits the excuse to that checker field (default: any). */
export interface PitchLossySpan { ch: number; from: number; to: number; field?: 'vol' | 'sounding' }
export interface FamistudioSong { /** Initial tempo accumulator (8.8; 0x600 = engine default). */ tempoAcc?: number; /** ROM frames (60 or 50 per second) of the song played to its end plus one more pass of the loop. */ twoPassFrames?: number; /** Start frame (ROM frames, unrounded) of each [order][row], first pass. */ rowFrames?: number[][]; music: Uint8Array; dpcm: Uint8Array; lossy: string[]; pitchLossy: PitchLossySpan[]; channelsWithNotes: boolean[]; firstNotes: number[]; firstNoteFrames: number[];
  /** Bytes of each music-area part: song header + instrument table, DPCM sample table, envelopes, and one entry per channel stream. */ sizes: { header: number; samples: number; envelopes: number; streams: number[] }
  /** Expansion chip whose channels follow the five 2A03 ones (undefined = 2A03 only). vrc6: mapper-24 player; mmc5: mapper-5
   *  player, MMC5 PCM dropped; s5b / vrc7 / n163 / fds: player-<chip>, song header carries the expansion instrument table. */ chip?: FamistudioChip
  /** N163 channel count (1, 2, 4 or 8): picks player-n163-<n>. */ n163Channels?: number
  /** Music past 16 KB, assembled for $6000: 2A03 songs need the FME-7 player, VRC6 songs player-vrc6w; N163, MMC5 and
   *  VRC7 songs the banked player-n163-<n>w / -mmc5w / -vrc7w (famistudioPlayerName). */ fme7?: boolean
  /** Banked build: 8 KB stream banks (PRG banks 0..STREAM_BANKS-1, mapped at $A000) and each channel's bank ($ff = in music). */
  banks?: Uint8Array[]; chnBank?: number[]
  /** Furnace A-4 tuning (Hz); buildFamistudioRom retunes the player's note table to it. */ tuning?: number
  /** Furnace 2A03 clock (clockSel): the note table rounds on its grid. */ clock?: number
  /** PAL song (clockSel=1) on 2A03, VRC6, MMC5 or VRC7: built for the PAL player (player-*-pal, 50 Hz frames, PAL periods). */ pal?: boolean
  /** Song with Furnace's subtractive (newVolumeScaling off) or ceil volume scaling: buildFamistudioRom rewrites the player's
   *  2A03 / MMC5 pulse volume table (famistudio_volume_table_2a03) to it. */ volScaling?: { newVolumeScaling: boolean; ceilVolumeScaling: boolean } }

class Lossy {
  private counts = new Map<string, number>();
  add(item: string, n = 1): void { this.counts.set(item, (this.counts.get(item) ?? 0) + n); }
  list(): string[] { return [...this.counts].map(([k, n]) => `${k}: ${n}`); }
  save(): Map<string, number> { return new Map(this.counts); }
  restore(saved: Map<string, number>): void { this.counts = saved; }
  /** Adds every item of probe to this list except item; true when probe held item. */
  takeAllBut(probe: Lossy, item: string): boolean {
    for (const [k, n] of probe.counts) if (k !== item) this.add(k, n);
    return probe.counts.has(item);
  }
}
/** An arp macro cut at 240 frames is lossy only on the notes that play past the cut: they get a pitch span, not a song-wide item. */
const ARP_CUT = 'arp macro longer than 240 frames (cut)';

export type FamistudioChip = 'vrc6' | 'mmc5' | 's5b' | 'vrc7' | 'n163' | 'fds';
/** Chips whose FamiStudio song header has the expansion instrument pointer (famistudio_ca65.s FAMISTUDIO_EXP_*: 16-byte records). */
const EXP_TABLE_CHIPS: ReadonlySet<FamistudioChip> = new Set(['s5b', 'vrc7', 'n163', 'fds']);
const MAX_EXP_INSTRUMENTS = 256; // player.s FAMISTUDIO_USE_INSTRUMENT_EXTENDED_RANGE: 16-bit index x 16, one byte of index
export const AY_SYSTEM = 0x80; // Furnace file system id: AY-3-8910; flags chipType=2 makes it a Sunsoft 5B (ay.cpp setFlags)
const MACRO_WAVE = 3; // Furnace AY wave macro: psgMode bits 0 tone, 1 noise, 2 envelope (ay.h)
export const MMC5_SYSTEM = 0x8b; // Furnace file system id: MMC5 (channels 5-6 pulse, 7 PCM after the five 2A03 ones)
const VRC6_SYSTEM = 0x88; // Furnace file system id: VRC6 (channels 5-7 after the five 2A03 ones: pulse, pulse, saw)
export const N163_SYSTEM = 0x8c; // Furnace file system id: Namco 163 (FurnaceSongParser.ts 0x8c; 8 wave channels 5-12, flag channels=N plays N+1)
export const FDS_SYSTEM = 0x8a; // Furnace file system id: Famicom Disk System (one wave channel, channel 5)
const VRC7_SYSTEM = 0x9d; // Furnace file system id: Konami VRC7 (sysDef.cpp: 6 OPLL channels, VRC7 patch set; channels 5-10)
const VRC6_SAW_INS = 26; // Furnace instrument type DIV_INS_VRC6_SAW
export const NES_SYSTEM = 0x06; // Furnace file system id (FurnaceSongParser.ts:172)
const CHANNELS = 5; // square 1, square 2, triangle, noise, DPCM (FamiStudio 2A03 order = Furnace order)
const DPCM_CH = 4;
/** DPCM channel op: the $4015 = $00, $1F Furnace writes where a song with loopModality 0/1 loops (nes.cpp reset()). */
const CHIP_RESET = [0x60, 0x1f];
const NOISE_CH = 3;
const MAX_INSTRUMENTS = 256; // player.s FAMISTUDIO_USE_INSTRUMENT_EXTENDED_RANGE: index 64-255 via opcode $54 nn (insOp)
/** Instrument change bytes: 0x80|(n<<1) holds 0-63; past that the extended-instrument opcode $54 + index byte (famistudio_ca65.s @opcode_extended_instrument). */
export const insOp = (n: number): number[] => (n < 64 ? [0x80 | (n << 1)] : [0x54, n]);
const MAX_EMPTY = 64; // 0x81|(n<<1) waits n+1 rows, n <= 63
/** FamiStudio note N plays NoteTables index N; index 46 = A-4 440 Hz (pulse). Measured with `furnace -vgmout`: the
 *  flat value 45 (convertFurnaceNoteValue) sounds 440 Hz on a 2A03 pulse. Pulse and triangle share one period table
 *  in both engines (triangle an octave below a pulse at the same period), so one offset serves both. */
const NOTE_OFFSET = -1;
/** famistudio_fds_note_table index N sounds two octaves below the 2A03 table at N (index 70 = 1031 = A-4 440 Hz, index 46
 *  = 258 = A-2; f = 1789773 * period / 65536 / 64). The driver indexes both tables with the same note byte, so an FDS note
 *  is the pulse note + 24. Measured on infinity.fur: Furnace FDS period 1034 against ROM 265 before the shift. */
const FDS_NOTE_SHIFT = 24;
/** Last FDS table index whose period fits the 12-bit $4082/$4083 register (index 93 = 3893, 94 = 4125 wraps). */
const FDS_TOP_NOTE = 93;
/** Furnace vibrato offset in 1/128 semitone at sine position `phase` for depth y: vibTable = (short)(127 sin) truncates;
 *  pitch = ((depth * vibTable * vibratoFine(15)) >> 4) / 15, C division truncates. */
const vibUnits = (y: number, phase: number, fine = 15): number => Math.trunc(((y * Math.trunc(127 * Math.sin(2 * Math.PI * (phase & 63) / 64)) * fine) >> 4) / 15);
/** Furnace's own FDS frequency table (dev258 pitchTable.cpp DivPitchTable, fds.cpp: divider 262144, limit 0xffff) at index `idx`
 *  (70 = A-4 = Furnace note 105) + `u` 1/128 semitone: 13 rounded entries of one octave, shifted down with one carry bit for each
 *  lower octave and interpolated between two semitones. It is not the exact frequency (infinity frame 93: 1229, exact 1230). */
const freqTables = new Map<string, { shift: number; pitch: number[] }>();
export const furnaceTableFreq = (idx: number, u: number, a4: number, clock: number): number => {
  const key = `${a4}/${clock}`;
  let t = freqTables.get(key);
  if (!t) {
    const at = (nbase: number): number => Math.round((a4 * 2 ** ((nbase + 3) / 12) * 262144) / clock);
    let shift = 14;
    while (shift > 0 && at((shift - 5) * 12) > 0xffff) shift--;
    freqTables.set(key, t = { shift, pitch: Array.from({ length: 13 }, (_, i) => at(i + (shift - 5) * 12)) });
  }
  const offset = Math.max(0, Math.round((idx + 35) * 128 + u)), coarse = offset >> 7, i = coarse % 12, octave = t.shift - Math.floor(coarse / 12);
  if (octave < 0) return 0xffff;
  const halve = (v: number): number => (octave > 0 ? (v >> octave) + ((v >> (octave - 1)) & 1) : v);
  return halve(t.pitch[i]) + ((halve(t.pitch[i + 1] - t.pitch[i]) * (offset & 127)) >> 7);
};
/** FDS frequency offset (driver pitch-envelope units, positive = higher) for `u` 1/128 semitone on FDS table index `idx`, the
 *  note index the driver plays (note + arp step): FamiStudio adds the envelope to the table entry. */
export const fdsPitchOffset = (idx: number, u: number, tuning = 440, clock = NES_NTSC): number =>
  furnaceTableFreq(idx, u, tuning, clock) - furnaceTableFreq(idx, 0, tuning, clock);
/** N163 pitch offset in driver units for `u` 1/128 semitone on famistudio_n163_note_table index `idx` (58 = A-4, cut off, 16 bits)
 *  of the `channels`-channel player. The driver shifts fine pitch and pitch envelopes left by FAMISTUDIO_N163_PITCH_SHIFT (2-5), so
 *  one unit is 1 << shift table steps: 4 cents at 14,000 on 8 channels, coarser on lower notes. */
export const n163PitchOffset = (idx: number, u: number, channels: number): number => {
  const [from, to] = n163Steps(idx, u, channels);
  return Math.round((to - from) / (4 * channels));
};
/** Table steps of note `idx` and of `u` 1/128 semitone past it. */
const n163Steps = (idx: number, u: number, channels: number): [number, number] => {
  const f = (440 * 2 ** ((idx - 58) / 12) * 15 * 65536 * 32 * channels) / 1789773 / 4;
  const top = (v: number): number => Math.min(0xffff, Math.floor(v));
  return [top(f), top(f * 2 ** (u / 1536))];
};
/** Cents the driver is off when it plays `u` 1/128 semitone past note `idx` in whole N163 driver units. */
export const n163PitchError = (idx: number, u: number, channels: number): number => {
  const [from, to] = n163Steps(idx, u, channels);
  return Math.abs(1200 * Math.log2((from + n163PitchOffset(idx, u, channels) * 4 * channels) / to));
};
/** Furnace nes.cpp noiseTable: period index for note position ntPos when the song lacks properNoiseLayout (old files). */
const NOISE_TABLE = [6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 5, 4, ...[0, 1, 2, 3, 4, 5, 6].flatMap((r) => (r === 0 || r % 2 === 1 ? [15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4] : [3, 2, 1, 0, 11, 10, 9, 8, 7, 6, 5, 4]))];
/** Arp macro step that pins a fixed note (flat note = value). Furnace engine.cpp calcArp: fixed when bit 30 differs from
 *  the sign bit (a negative relative step such as -2 = 0xFFFFFFFE has bit 30 set and is NOT fixed). */
const ARP_FIXED = 0x40000000;
export const arpIsFixed = (v: number): boolean => ((v & ARP_FIXED) !== 0) !== (v < 0);
/** Fixed arp step -> flat note (calcArp: arp|0x40000000 when negative, arp&~0x40000000 when positive). */
export const arpFixedNote = (v: number): number => (v < 0 ? v | ARP_FIXED : v & ~ARP_FIXED);
/** FamiStudio noise note whose period index (15 - (note & 15), famistudio_ca65.s) equals Furnace's for note position
 *  ntPos (nes.cpp: properNoiseLayout 15 - (ntPos & 15), else noiseTable[ntPos]). */
export const noiseNote = (ntPos: number, proper: boolean): number => 32 + (proper ? ntPos & 15 : 15 - (NOISE_TABLE[Math.max(0, ntPos)] ?? 15));
/** FamiTracker tempo 150 = one Furnace tick per 60 Hz frame (FamitoneMusicFile.cs OutputHeader). */
const FT_TEMPO = 150;

/** Macro code -> FamiStudio envelope slot (instrument entry order vol, arp, duty, pitch). */
const MACRO_VOL = 0, MACRO_ARP = 1, MACRO_DUTY = 2, MACRO_PITCH = 4;

/** ProcessEnvelope (FamitoneMusicFile.cs:325-432) for one envelope; values already in env units. */
// 'wave' = FDS / N163 wave index envelope: famistudio_do_fds_note_attack / _n163_ start its pointer at 1 (index 0 is the release point), as volume.
export function encodeEnvelope(values: number[], loop: number, release: number, kind: 'vol' | 'arp' | 'duty' | 'pitch' | 'wave', relative = false): number[] {
  const lead = kind === 'vol' || kind === 'pitch' || kind === 'wave';
  const allowReleases = kind === 'vol' || kind === 'wave';
  if (values.length === 1 && !relative && release < 0) {
    const v = 192 + clampEnv(values[0]);
    return lead ? [0x00, v, 0x7f, 0x00, 0x02] : [v, 0x7f, 0x00, 0x00];
  }
  const data: number[] = lead ? [kind === 'pitch' && relative ? 0x80 : 0x00] : [];
  let ptrLoop = -1, relCount = 0, foundRelease = false;
  let prevVal = 192 + clampEnv(values[0]) + 1;
  const allowRle = !relative;
  for (let j = 0; j < values.length; j++) {
    // A relative pitch step past +-63 goes out as 0x01, lo, hi (patched famistudio_ca65.s @pitch_relative_wide; relative envelopes have no RLE).
    if (kind === 'pitch' && relative && clampEnv(values[j]) !== values[j]) {
      if (j === loop) ptrLoop = data.length;
      const w = Math.max(-32768, Math.min(32767, values[j]));
      data.push(0x01, w & 0xff, (w >> 8) & 0xff);
      prevVal = -1;
      continue;
    }
    const val = 192 + clampEnv(values[j]);
    if (prevVal !== val || !allowRle || j === loop || (allowReleases && j === release) || j === values.length - 1 || (relCount === 127 && kind === 'pitch')) {
      if (relCount !== 0) {
        if (relCount === 1) data.push(prevVal);
        else { while (relCount > 127) { data.push(127); relCount -= 127; } data.push(relCount); }
        relCount = 0;
      }
      if (j === loop) ptrLoop = data.length;
      if (j === release && allowReleases) {
        foundRelease = true;
        data.push(0, ptrLoop);
        data[0] = data.length;
      }
      data.push(val);
      prevVal = val;
    } else relCount++;
  }
  if (ptrLoop < 0 || foundRelease) {
    if (kind === 'pitch' && relative && (prevVal < 0 || data[data.length - 1] !== 192)) data.push(192); // prevVal < 0: ends on a wide step, whose hi byte can read 192
    ptrLoop = data.length - 1;
  }
  data.push(0, ptrLoop);
  return data;
}
const clampEnv = (v: number): number => Math.max(-64, Math.min(63, v));

const DEFAULT_ENV: Record<'vol' | 'arp' | 'duty' | 'pitch', number[]> = {
  vol: encodeEnvelope([15], -1, -1, 'vol'),
  arp: [0xc0, 0x7f, 0x00, 0x01],
  duty: [0x7f, 0x00, 0x00],
  pitch: [0x00, 0xc0, 0x7f, 0x00, 0x02],
};

/** Furnace macro -> envelope values + loop/release, expanding speed and delay into frames. */
/**
 * Furnace macros are sequences, ADSR (open bits 1-2 = 1) or LFO (= 2). The latter two store parameters in data[]
 * (macroInt.cpp 19-47, 141-300), not values: run the same per-tick state machine here and return a plain sequence.
 * The reference is Furnace dev258: songs before version 245 get their parameters converted on load (instrument.cpp
 * convertOldADSRLFO), then every song runs the same 16-bit state machine (macroInt.cpp prepare / doMacro).
 * `withRelease` (volume envelopes): an ADSR that stands still (decay or sustain rate 0) ends on that step, followed by the
 * release phase from there; `loop` = the held step, `release` = the first step of the release phase.
 * shortcut: without `withRelease`, and for an ADSR that never stands still, the note release is ignored and the ADSR is cut
 * at 240 ticks (adsrReleaseLost names the volume case in the loss list); an LFO keeps running through a release as in Furnace. Delay ticks ignore macro speed.
 * The result has release -1: the 255 "none" byte is a real step index once an LFO cycle runs past 255 steps (up to 1024).
 */
export function expandProcMacro(mac: FurnaceMacro, version = 245, withRelease = false): FurnaceMacro {
  const kind = ((mac.type & 15) >> 1) & 3;
  if (kind !== 1 && kind !== 2) return mac;
  const v = version < 245 ? macroValuesFromPre245(mac.data, mac.type) : mac.data.slice();
  const [low, high, ar, ht, dr, sl, st, sr, rr] = v, speed = v[11], wave = v[12] & 3, phase = v[13];
  const inv = low > high, d = inv ? -1 : 1; // low above high mirrors every comparison
  const out: number[] = [];
  const seq = (loop: number): FurnaceMacro => ({ ...mac, type: mac.type & ~6, data: out, length: out.length, loop, release: -1 });
  if (kind === 1) {
    const bottom = (low << 8) | (inv ? 0xff : 0), top = (high << 8) | (inv ? 0 : 0xff), sus = (sl << 8) | (inv ? 0 : 0xff);
    let pos = bottom, state = 0, delay = 0;
    while (out.length < 240) {
      if (delay > 0) delay--;
      else if (state === 0) { pos += d * ar; if (d * (pos - top) >= 0) { pos = top; state = 1; delay = ht; } }
      else if (state === 1) { pos -= d * dr; if (d * (pos - sus) <= 0) { pos = sus; state = 2; delay = st; } }
      else if (state === 2) { pos -= d * sr; if (d * (pos - bottom) <= 0) { pos = bottom; state = 4; } }
      else { out.push(low); break; }
      out.push(pos >> 8);
      if (withRelease && rr > 0 && delay === 0 && ((state === 1 && dr === 0 && d * (pos - sus) > 0) || (state === 2 && sr === 0 && d * (pos - bottom) > 0))) {
        // macroInt.cpp doMacro: the release takes its first step on the tick of the note release.
        const hold = out.length - 1;
        while (d * (pos - bottom) > 0) { pos -= d * rr; if (d * (pos - bottom) < 0) pos = bottom; out.push(pos >> 8); }
        return { ...seq(hold), release: hold + 1 };
      }
    }
    return seq(255);
  }
  // LFO: the start position uses the plain bottom / top, the running one the inverted bounds.
  const b = low << 8, tp = (high << 8) | 0xff, lo = inv ? high << 8 : b, hi = inv ? (low << 8) | 0xff : tp;
  let up = inv; // triangle direction
  let pos = phase << 6;
  if (wave === 0) { up = ((phase & 512) === 0) !== inv; pos = phase & 512 ? tp + (((b - tp) * (phase & 511)) >> 9) : b + (((tp - b) * phase) >> 9); }
  else if (wave === 1) pos = b + (((tp - b) * phase) >> 10);
  const seen: string[] = [], at: number[] = [];
  while (out.length < 1024) {
    if (wave === 0) {
      pos += up ? speed : -speed;
      if (up && pos > hi) { up = false; pos -= speed * 2; } else if (!up && pos < lo) { up = true; pos += speed * 2; }
    } else if (wave === 1) { pos += d * speed; if (inv ? pos < lo : pos > hi) pos -= d * (hi - lo); }
    else pos = (pos + speed) & 65535;
    const state = `${pos}/${up}`, back = seen.indexOf(state);
    if (back >= 0) return seq(back);
    seen.push(state); at.push(pos);
    out.push(wave === 2 ? (pos & 32768 ? high : low) : pos >> 8);
  }
  // shortcut: no exact cycle within 1024 ticks (a saw step rarely divides the range): loop where the position comes closest
  // to the first one, which drifts by that rest every pass; store more steps if a song needs it exact.
  let cut = 1023;
  for (let i = 1; i < 1024; i++) if (seen[i].endsWith(`${seen[0].split('/')[1]}`) && Math.abs(at[i] - at[0]) < Math.abs(at[cut] - at[0])) cut = i;
  out.length = cut;
  return seq(0);
}

/** True when a note release `ticks` after the note start leaves an ADSR volume macro at a level the envelope's one fixed release
 *  phase does not start from: Furnace releases from the current level (macroInt.cpp doMacro), the driver jumps to a fixed step. */
export function adsrReleaseLost(mac: FurnaceMacro, version: number, ticks: number): boolean {
  if ((((mac.type & 15) >> 1) & 3) !== 1) return false;
  const e = expandProcMacro(mac, version, true), i = Math.max(0, ticks - Math.max(0, mac.delay || 0) - 1);
  return e.release >= 0 ? i < e.loop && e.data[i] !== e.data[e.loop] : e.data.slice(i).some((v) => v !== e.data[i]);
}

function macroEnvelope(macIn: FurnaceMacro, kind: 'vol' | 'arp' | 'duty' | 'pitch', lossy: Lossy, step?: (v: number) => number, rate = 1, version = 245, ph = 0): number[] {
  const f = macroFrames(macIn, kind, lossy, step, rate, version, ph);
  return encodeEnvelope(f.vals, f.loop, f.release, kind, f.relative);
}

/** Per-tick [arp, pitch] pairs of a noise note: Furnace nes.cpp:348-355 sets pitch2 from the pitch macro (absolute mode)
 *  and nes.cpp:379 adds it to the noise position (ntPos += pitch2) before the period lookup, while the FamiStudio driver
 *  never applies the pitch envelope on noise (famistudio_ca65.s noise period = (note + arp) & 15). Both macros run on
 *  their own speed, delay and loop; the pairs repeat from `loop` (-1: the last pair holds). */
export function noiseArpPitchTicks(arpMac: FurnaceMacro | undefined, pitchMac: FurnaceMacro, version = 245): { vals: Array<[number, number]>; loop: number } {
  const ticks = (macIn: FurnaceMacro): { vals: number[]; loop: number } => {
    const mac = expandProcMacro(macIn, version), speed = Math.max(1, mac.speed || 1), delay = Math.max(0, mac.delay || 0);
    const vals = [...Array<number>(delay).fill(mac.data[0]), ...mac.data.slice(0, mac.length).flatMap((v) => Array<number>(speed).fill(v))];
    return { vals, loop: mac.loop >= 0 && mac.loop < mac.length ? delay + mac.loop * speed : -1 };
  };
  const at = (m: { vals: number[]; loop: number }, t: number): number =>
    t < m.vals.length ? m.vals[t] : m.loop < 0 ? m.vals[m.vals.length - 1] : m.vals[m.loop + ((t - m.loop) % (m.vals.length - m.loop))];
  const a = arpMac ? ticks(arpMac) : { vals: [0], loop: -1 }, p = ticks(pitchMac);
  const cyc = (m: { vals: number[]; loop: number }): number => (m.loop < 0 ? 1 : m.vals.length - m.loop);
  const gcd = (x: number, y: number): number => (y ? gcd(y, x % y) : x);
  const head = Math.max(a.vals.length, p.vals.length), looped = a.loop >= 0 || p.loop >= 0;
  const len = Math.min(240, head + (looped ? (cyc(a) * cyc(p)) / gcd(cyc(a), cyc(p)) : 0));
  return { vals: Array.from({ length: len }, (_, t): [number, number] => [at(a, t), at(p, t)]), loop: looped && head < len ? head : -1 };
}

/** The last engine tick (counted from song tick 0) a 60 Hz frame shows, at rate = Furnace ticks per frame. Tick j lands
 *  in frame round(j / rate), as rowFrame and the Furnace reference bin it (ties go to the earlier frame: the VGM sample
 *  is floored). Famitune1, 56 Hz: frame 1 shows tick 1 and frame 8 repeats tick 7. `ph` = the note's start time minus
 *  its frame (-0.5..0.5): at 50 Hz a note starting 0.4 frame late shows its tick 0 on two frames. */
/** The 60 Hz frame a row starting at Furnace time t (frames) plays on. halfDown: off 60 Hz the player starts its tempo
 *  accumulator at 6 x 256 + step / 2 and fires each row on the nearest frame, ties to the earlier one, as tickAtFrame and the
 *  reference (floored VGM sample) bin it (Super cool and awesome samurai, 128 Hz speed 6: row 8 at 22.5 -> frame 22).
 *  Otherwise round (60 Hz virtual tempo: the player fires a tie on the later frame, infinity 200/150 row 1 at 1.5 -> 2). */
export const rowFrameAt = (t: number, halfDown: boolean): number => (halfDown ? Math.ceil(t - 0.5 - 1e-9) : Math.round(t));
export const tickAtFrame = (f: number, rate: number, ph = 0): number => Math.ceil((f + 0.5 - ph) * rate + 1e-9) - 1;
/** A delayed note's start phase at the frame the stream plays it on (row frame + rounded delay): row and delay round apart, so
 *  the sum can pass 0.5 (turtle_byte 50 Hz, ED01: 554.4 + 1.2 at frame 555 = 0.6). Past 0.5 tickAtFrame gives tick -1 on
 *  frame 0 and the envelope gets a NaN byte. The stream already starts that note a frame early, so its envelope plays the
 *  same ticks a frame early: phase - 1. */
export const notePhase = (ph: number): number => (ph > 0.5 + 1e-10 ? ph - 1 : ph);

/** Per-frame envelope values of a Furnace macro (what macroEnvelope encodes). */
function macroFrames(macIn: FurnaceMacro, kind: 'vol' | 'arp' | 'duty' | 'pitch', lossy: Lossy, step?: (v: number) => number, rate = 1, version = 245, ph = 0): { vals: number[]; loop: number; release: number; relative: boolean } {
  const mac = expandProcMacro(macIn, version, kind === 'vol'), adsrRel = mac !== macIn && mac.release >= 0;
  const speed = Math.max(1, mac.speed || 1);
  const delay = Math.max(0, mac.delay || 0);
  const vals: number[] = [];
  for (let i = 0; i < delay; i++) vals.push(mac.data[0]);
  for (const v of mac.data.slice(0, mac.length)) for (let i = 0; i < speed; i++) vals.push(v);
  const at = (i: number): number => (i >= 0 && i < mac.length ? delay + i * speed : -1);
  let loop = at(mac.loop);
  let release = at(mac.release);
  if (adsrRel) {
    // The hold must fill a frame of its own when a frame spans several ticks.
    const pad = rate > 1 ? Math.ceil(2 * rate) : 0;
    vals.splice(release, 0, ...Array<number>(pad).fill(vals[loop]));
    release += pad;
  } else if (kind === 'vol') {
    // Furnace holds at the release step until note release; FamiStudio loops [loop, release) then jumps on.
    // Furnace (macroInt.cpp doMacro) plays the release step once more on the tick of the release, then advances; the
    // driver's release opcode jumps and reads the release index in that same frame. Repeat the release step once so the
    // jump lands on it (Future_Re-ference Hi-Tat noise volume left its hold a frame early).
    if (release >= 0) {
      if (loop < 0 || loop > release) loop = release;
      if (release + 1 < vals.length) { vals.splice(release + 1, 0, vals[release]); release++; }
      else { release = -1; loop = vals.length - 1; }
    }
  } else if (release >= 0) {
    lossy.add(`${kind} macro release point (FamiStudio has releases on volume only)`);
    if (loop < 0 || loop > release) { vals.length = release + 1; loop = -1; }
  }
  // Furnace steps macros once per engine tick; FamiStudio once per 60 Hz frame. Resample (rate = ticks per frame);
  // relative pitch macros are increments per tick and stay unresampled.
  if (rate !== 1 && (kind !== 'pitch' || (mac.mode & 1) === 0) && vals.length > 1) {
    const src = vals.slice();
    vals.length = 0;
    // A frame can hold several ticks: a one-shot macro runs on until a frame shows its last tick, so it ends on its
    // last value (samurai 128 Hz noise kick volume 0) instead of the tick before it. A looped one keeps its length.
    const more = (f: number): boolean => tickAtFrame(f, rate, ph) < src.length || (loop < 0 && tickAtFrame(f - 1, rate, ph) < src.length - 1);
    for (let f = 0; more(f); f++) vals.push(src[Math.min(src.length - 1, tickAtFrame(f, rate, ph))]);
    // A looped macro whose cycle (L ticks) is not a whole number of frames drifts a step per pass (Famitune1 duty 18 ticks = 16.8
    // frames at 56 Hz): unroll k cycles with kL / rate whole frames, as the 00xy arpeggio does.
    const L = src.length - loop;
    if (loop >= 0 && release < 0 && Math.abs(L / rate - Math.round(L / rate)) > 1e-6) {
      const fr0 = Math.floor(loop / rate + ph + 0.5 - 1e-9);
      for (let k = 2; k <= 60; k++) {
        const P = (k * L) / rate;
        if (Math.abs(P - Math.round(P)) > 1e-6 || fr0 + Math.round(P) > 240) continue;
        vals.length = 0;
        for (let f = 0; f < fr0 + Math.round(P); f++) { const t = tickAtFrame(f, rate, ph); vals.push(src[t < src.length ? t : loop + ((t - loop) % L)]); }
        break;
      }
    }
    const fr = (i: number): number => (i < 0 ? -1 : Math.min(vals.length - 1, Math.max(0, Math.floor(i / rate + ph + 0.5 - 1e-9))));
    loop = fr(loop); release = fr(release);
  }
  // An ADSR volume has at most 64 levels, so its run-length coded envelope fits 255 bytes at any length.
  if (vals.length > 240 && !adsrRel) { lossy.add(`${kind} macro longer than 240 frames (cut)`); vals.length = 240; if (loop >= 240) loop = -1; if (release >= 240) release = -1; }
  if (vals.length > 0 && loop < 0 && kind !== 'vol' && kind !== 'pitch') loop = -1;
  // `step` maps a macro value to envelope units (arp: per-note target; pitch: linear 1/128 semitone -> period units).
  return { vals: vals.map((v) => (step ? step(v) : kind !== 'arp' ? v : (v << 2) >> 2)), loop, release: kind === 'vol' ? release : -1, relative: kind === 'pitch' && (mac.mode & 1) === 1 };
}

/**
 * Furnace adds vibrato (chan.pitch) and the pitch macro (pitch2); FamiStudio's 0x49 override replaces the instrument
 * pitch envelope, so both go into one relative envelope: per-frame deltas of (macro offset + vibrato), +-63 per step.
 * `vib` is one looping vibrato cycle (absolute offsets); `mac` is the macro as macroFrames gives it (period units).
 */
/** The engine's pitch envelope value after it read step k (0 = first frame) of a pitch override (encodeEnvelope semantics:
 * a loop repeats from `loop`, no loop holds the last value / stops adding). k < 0: nothing read yet (0).
 * `base`: a relative override sent without a note attack starts from the running offset it inherited (0x49 keeps it). */
export function overrideValue(env: { vals: number[]; loop: number; rel: boolean; base?: number }, k: number): number {
  const L = env.vals.length, idx = (i: number): number => (i < L ? i : env.loop >= 0 ? env.loop + ((i - env.loop) % (L - env.loop)) : -1);
  if (k < 0 || !L) return env.rel ? env.base ?? 0 : 0;
  if (!env.rel) { const i = idx(k); return clampEnv(env.vals[i < 0 ? L - 1 : i]); }
  let sum = env.base ?? 0;
  for (let i = 0; i <= k; i++) { const j = idx(i); if (j < 0) break; sum += env.vals[j]; } // relative steps past +-63 play wide (encodeEnvelope)
  return sum;
}

/** The rest of a frame arp envelope from step k on (k = frames since its attack), as an envelope of its own: a loop
 * rotates so step 0 is step k; no loop holds the last step. */
export function arpFrom(a: { vals: number[]; loop: number }, k: number): { vals: number[]; loop: number } {
  const L = a.vals.length;
  if (k <= 0 || !L) return a;
  if (k < L) return a.loop < 0 ? { vals: a.vals.slice(k), loop: -1 } : a.loop >= k ? { vals: a.vals.slice(k), loop: a.loop - k } : { vals: [...a.vals.slice(k), ...a.vals.slice(a.loop, k)], loop: 0 };
  if (a.loop < 0) return { vals: [a.vals[L - 1]], loop: -1 };
  const i = a.loop + ((k - a.loop) % (L - a.loop));
  return { vals: [...a.vals.slice(i), ...a.vals.slice(a.loop, i)], loop: 0 };
}

export function mergeVibratoPitch(vib: number[], mac: { vals: number[]; loop: number; relative: boolean }, lossy: { add(s: string): void }, vibShort?: number[]): { deltas: number[]; loop: number } {
  let len = mac.vals.length;
  // A held tail (ADSR sustain, trailing zero increments) repeats already: end the macro part where it stops moving.
  if (mac.loop < 0) while (len > 1 && (mac.relative ? mac.vals[len - 1] === 0 : mac.vals[len - 1] === mac.vals[len - 2])) len--;
  const lp = mac.loop >= 0 && mac.loop < len ? len - mac.loop : 0;
  const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
  const period = lp ? (lp * vib.length) / gcd(lp, vib.length) : vib.length;
  // Past the macro's last frame both parts repeat (macro loop or hold, vibrato cycle), so the deltas loop from there.
  let end = len + period, loop = len;
  // An unrolled multi-cycle vibrato that no longer fits next to the macro falls back to its one-cycle loop.
  if (end > 240 && vibShort && vibShort.length < vib.length) return mergeVibratoPitch(vibShort, mac, lossy);
  if (end > 240) { lossy.add('vibrato + pitch macro envelope longer than 240 frames (cut, no loop)'); end = 240; loop = -1; }
  const macAt = (f: number): number => (f < len ? f : lp ? mac.loop + ((f - len) % lp) : -1);
  const deltas: number[] = [];
  let macAbs = 0, prev = 0;
  for (let f = 0; f < end; f++) {
    const i = macAt(f);
    if (mac.relative) macAbs += i >= 0 ? mac.vals[i] : 0;
    else macAbs = i >= 0 ? mac.vals[i] : mac.vals[len - 1] ?? 0;
    const total = macAbs + vib[f % vib.length];
    const d = total - prev;
    deltas.push(d);
    prev += d;
  }
  return { deltas, loop };
}

/**
 * An LFO pitch macro is expanded to a 240-frame delta list; its rounded deltas repeat exactly, so a tail that repeats
 * twice with a zero-sum cycle becomes one cycle plus a loop point (the engine replays it forever, as the LFO does).
 */
export function loopPeriodicTail(d: number[]): { deltas: number[]; loop: number } {
  const n = d.length;
  let best = { cut: n, loop: -1 };
  for (let q = 1; 2 * q <= n; q++) {
    let l = n - q;
    while (l > 0 && d[l - 1] === d[l - 1 + q]) l--;
    if (n - l < 2 * q || l + q >= best.cut) continue;
    let sum = 0;
    for (let i = l; i < l + q; i++) sum += d[i];
    if (sum === 0) best = { cut: l + q, loop: l };
  }
  return { deltas: d.slice(0, best.cut), loop: best.loop };
}

/** 8-bit level stream -> 1-bit delta DPCM bytes (FamiStudio DPCM encoder logic, no resampling). */
/** 7-bit levels (0..127) to DPCM bits, one bit per PCM sample: Furnace sample.cpp render() exactly (accum from 63, step 1, clamp 0..127),
 *  so the ROM plays the bytes Furnace writes to DPCM memory. */
function pcmToDpcm(levels: number[]): number[] {
  const out = new Array<number>((levels.length + 7) >> 3).fill(0xaa); // the bits after the last sample keep Furnace's 0xaa pad
  let accum = 63;
  levels.forEach((next, i) => {
    if (next > accum) { out[i >> 3] |= 1 << (i & 7); accum++; } else { out[i >> 3] &= ~(1 << (i & 7)); accum--; }
    accum = Math.max(0, Math.min(127, accum));
  });
  return out;
}

/** 2A03 pulse period of FamiStudio note n (index 46 = A-4 at `a4` Hz); the triangle period is half. */
// Furnace's NTSC NES clock, COLOR_NTSC / 2 (dispatch.h, nes.cpp); 1789773 flipped near-half roundings (turtle_byte kick frame 77).
const NES_NTSC = 315000000 / 88 / 2;
const periodRawAt = (n: number, a4: number): number => NES_NTSC / (16 * a4 * 2 ** ((n - 46) / 12));

/** Furnace 2A03 clock per chip flag clockSel (nes.cpp setFlags): NTSC, PAL, Dendy. */
const NES_CLOCKS = [NES_NTSC, 4433618.75 * 3 / 8, 4433618.75 * 2 / 5];
export const furnaceNesClock = (m: { chipFlags?: string[] }): number => NES_CLOCKS[Number(/clockSel=(\d)/.exec(m.chipFlags?.[0] ?? '')?.[1] ?? 0)] ?? NES_NTSC;

/** NTSC period + 1 for an exact NTSC period + 1 (`raw`), rounded where Furnace rounds: on the song's clock grid. A PAL song
 *  plays an integer PAL period P; the NTSC ROM sounds the same pitch at round((P + 1) * 1789773 / clock) - 1. Rounding the
 *  exact NTSC value instead lands +-1 off (turtle_byte, A-4 = 436 PAL: 24 of 96 note-table entries). NTSC: Math.round. */
export const roundOnClock = (raw: number, clock: number): number => (clock === NES_NTSC ? Math.round(raw) : Math.round(Math.round(raw * clock / NES_NTSC) * NES_NTSC / clock));
/** Furnace's own period table (pitchTable.cpp DivPitchTable) for FamiStudio note `n` + `u` 1/128 semitone, before the chip's freq--.
 *  Furnace keeps 13 rounded periods of one octave, halves them (rounding again) for each higher octave and interpolates between two
 *  semitones, so it does not play the exact period: C-3 at A-440 NTSC is 3420 >> 2 = 855, G#2 is 2155 >> 1 = 1078 for an exact 1077.17.
 *  `max`: the chip's limit, which picks the octave of the table: 0x800 (2A03, MMC5) or 0x1000 (VRC6, 5B). */
const periodTables = new Map<string, { shift: number; pitch: number[] }>();
export const furnaceTablePeriod = (n: number, u: number, a4: number, clock: number, max = 0x800, divider = 16, linear = true): number => {
  const key = `${a4}/${clock}/${max}/${divider}`;
  let t = periodTables.get(key);
  if (!t) {
    const at = (nbase: number): number => Math.round(clock / (a4 * 0.0625 * 2 ** ((nbase + 3) / 12)) / divider);
    let shift = 0;
    while (shift < 14 && at((shift - 4) * 12) > max) shift++;
    periodTables.set(key, t = { shift, pitch: Array.from({ length: 13 }, (_, i) => at(i + (shift - 5) * 12)) });
  }
  const offset = Math.round((n + 59) * 128 + u), coarse = Math.max(0, offset >> 7), i = coarse % 12, octave = Math.floor(coarse / 12) - t.shift;
  if (octave < 0 && linear) return max;
  const halve = (v: number): number => (octave > 0 ? (v >> octave) + ((v >> (octave - 1)) & 1) : v);
  return halve(t.pitch[i]) + ((halve(t.pitch[i + 1] - t.pitch[i]) * (offset & 127)) >> 7);
};
const SLIDE_FX = new Set([0x01, 0x02, 0x03, 0xe1, 0xe2]);
/** Frames an open slide (no later note or slide in its pass) is followed to its stop note or the period clamp; the loop
 *  breaks there. A slide still running after this has no envelope (0x50 slide). */
const OPEN_SLIDE_FRAMES = 1024;
const clamp8 = (v: number): number => Math.max(-127, Math.min(127, Math.round(v)));
/** Furnace VOL_SCALE_LINEAR_BROKEN (dispatch.h): channel volume x macro volume. Default floors; FamiStudio's volume table
 *  rounds up, so a channel volume under 15 is baked into the volume envelope and the channel volume sent as 15. */
/** Volume cache value that forces the next 0x70 (-1 instead skips it on a note: the slide or default volume is in place). */
const LAST_VOL_UNKNOWN = -2;
/** + KEY_PHASE * (501 + start phase in 1/1000 frame): one instrument copy per distinct resampled macro set. */
const KEY_PHASE = 2 ** 34; // above KEY_BAKE * 33 (FDS bakes raw channel volume 0-31)
type PhaseStat = { over: boolean; uses: Map<number, number>; copies: Map<number, Set<number>> };
const SAW_BAKE = 33; // bake number of an instrument copy for the VRC6 saw: raw 0-63 volumes, where the pulses take 0-15
const KEY_BAKE = 2 ** 28; // instrument key = macro index + KEY_BAKE * (1 + baked channel volume; FDS: raw 0-31)
const scaleVol = (vol: number, env: number, flags: { newVolumeScaling?: unknown; ceilVolumeScaling?: unknown } | undefined, range = 15): number => {
  const e = Math.min(range, env);
  if (flags?.newVolumeScaling === false) return Math.max(0, Math.min(range, vol + e - range));
  return flags?.ceilVolumeScaling ? Math.floor((vol * e + range - 1) / range) : Math.floor((vol * e) / range);
};
/** FDS envelope value: fds.cpp outVol = VOL_SCALE_LINEAR_BROKEN(C, M, 32) on raw 0-32 channel / macro volumes. The patched
 *  player (famistudio_ca65.s @compute_volume) writes the raw 0-32 envelope to $4080 at channel volume 15; below 15 it plays
 *  2 * table[c][env / 2] (fdsTrackVol). */
const FDS_VOL_LOSSY = 'FDS volume column odd or above 28 without a volume macro (player scales a 0-32 envelope by a 0-15 channel volume)';
const fdsVol = (c: number, mv: number, flags: Parameters<typeof scaleVol>[2]): number => Math.min(32, scaleVol(c, mv, flags, 32));
/** $4080 gain the patched player writes for channel volume c (0-15) over a raw 0-32 FDS envelope value e. */
const fdsTrackVol = (c: number, e: number): number => (c === 15 ? e : 2 * Math.floor((c * Math.min(15, e >> 1)) / 15));

export interface FurnaceWaveSynth { wave1: number; wave2: number; rateDivider: number; effect: number; global: boolean; speed: number; param1: number; param2: number }
/** Per-frame wave output of one note under Furnace's wave synth (waveSynth.cpp tick / changeWave1; width W, height H:
 *  FDS 64 x 63, PCE 32 x 31),
 *  with the wave macro applied first each frame as fds.cpp tick does. `wave(n)` = wave n scaled to 0-63 (changeWave1).
 *  Returns the frames up to the first repeated state and the frame the rest loops to (undefined: no repeat within `cap`). */
export function fdsWaveSynthFrames(ws: FurnaceWaveSynth, wave: (n: number) => number[], macro: { vals: number[]; loop: number } | undefined, cap = 1024, W = 64, H = 63): { frames: number[][]; loop: number | undefined } {
  const eff = ws.effect, p1 = ws.param1;
  let wave1 = wave(ws.wave1), out = [...wave1], pos = 0, stage = 0, dir = false, div = 0, first = true, cur = -1;
  const wave2 = wave(ws.wave2), frames: number[][] = [], seen = new Map<string, number>();
  const run = (f: () => void): void => { for (let i = 0; i <= ws.speed; i++) { f(); if (++pos >= W) { pos = 0; wrap(); } } };
  let wrap = (): void => {};
  for (let t = 0; t < cap; t++) {
    const mt = !macro || !macro.vals.length ? -1 : t < macro.vals.length ? t : macro.loop >= 0 ? macro.loop + ((t - macro.loop) % (macro.vals.length - macro.loop)) : -1;
    const key = [mt < 0 ? -1 : mt, cur, pos, stage, dir, div, out.join(), wave1.join()].join('|');
    const at = seen.get(key);
    if (at !== undefined) return { frames, loop: at };
    seen.set(key, t);
    if (mt >= 0 && (cur !== macro!.vals[mt] || first)) { // fds.cpp: wave != std.wave.val || ws.activeChanged() -> changeWave1 (not forced)
      cur = macro!.vals[mt]; wave1 = wave(cur); first = true;
      if (eff <= 4) out = [...wave1]; // effectOnlyAltersOutput
    }
    first = false;
    if (--div <= 0) {
      wrap = (): void => {};
      if (eff === 1) run(() => { out[pos] = H - out[pos]; });
      else if (eff === 2) run(() => { out[pos] += Math.min(H, p1); if (out[pos] >= H) out[pos] -= H; });
      else if (eff === 3) run(() => { out[pos] -= Math.min(H, p1); if (out[pos] < 0) out[pos] += H; });
      else if (eff === 4) run(() => { const q = pos + 1 >= W ? 0 : pos + 1; out[pos] = Math.max(0, Math.min(H, (128 + out[pos] * (256 - p1) + out[q] * p1) >> 8)); });
      else if (eff === 5) { wrap = () => { if (++stage >= W) stage = 0; }; run(() => { out[pos] = wave1[(pos + stage) % W]; }); }
      else if (eff === 6) { wrap = () => { stage += p1; while (stage >= W) stage -= W; }; run(() => { out[pos] = (wave1[pos] + wave1[(pos + stage) % W]) >> 1; }); }
      else if (eff === 129) { wrap = () => { stage = stage ? 0 : 1; }; run(() => { out[pos] = Math.max(0, Math.min(H, stage & 1 ? wave1[pos] : wave2[pos])); }); }
      else if (eff === 130) { wrap = () => { stage = Math.min(512, stage + 1 + p1); }; run(() => { out[pos] = wave1[pos] + (((wave2[pos] - wave1[pos]) * stage) >> 9); }); }
      else if (eff === 131) {
        wrap = () => { if (dir) { stage -= 1 + p1; if (stage <= 0) { dir = false; stage = 0; } } else { stage += 1 + p1; if (stage >= 256) { dir = true; stage = 256; } } };
        run(() => { out[pos] = wave1[pos] + (((wave2[pos] - wave1[pos]) * stage) >> 8); });
      } else if (eff === 132) run(() => { out[pos] += wave2[pos]; if (out[pos] >= H) out[pos] -= H; });
      else if (eff === 133) run(() => { out[pos] -= wave2[pos]; if (out[pos] < 0) out[pos] += H; });
      else if (eff === 134) { wrap = () => { if (++stage >= W * 2) stage = 0; }; run(() => { const n = (pos + stage) % (W * 2); out[pos] = n >= W ? wave2[n - W] : wave1[n]; }); }
      else if (eff === 135) { wrap = () => { stage += p1; while (stage >= W) stage -= W; }; run(() => { out[pos] = (wave1[pos] + wave2[(pos + stage) % W]) >> 1; }); }
      else if (eff === 136) { wrap = () => { stage = Math.min(ws.param2, stage + p1); }; run(() => { out[pos] = wave1[(pos + Math.trunc((wave2[pos] * (ws.param2 - stage) * W) / (64 * (H + 1)))) % W]; }); }
      div = ws.rateDivider;
    }
    frames.push([...out]);
  }
  return { frames, loop: undefined };
}

/** Music area (musicAddr / musicCap) of each player build, read from its public/nes/famistudio/<name>.json. */
/** fs-n163w.cfg: PRG banks 0-11 hold channel streams, mapped at $A000 one channel at a time (player.s fs_chn_bank). */
const STREAM_BANKS = 12;
type MusicArea = Pick<FamistudioMeta, 'musicAddr' | 'musicCap' | 'dpcmAddr' | 'dpcmBanks' | 'bankAddr'>;
/** Bytes the song data may use: player-fds lets music run on through the DPCM area ($C000 up) when the song has no DPCM;
 *  every other build ends its music area at or before dpcmAddr, so this is musicCap there. */
const musicRoom = (a: MusicArea, dpcmBytes: number): number => (dpcmBytes ? Math.min(a.musicCap, a.dpcmAddr - a.musicAddr) : a.musicCap);
const PLAYER_MUSIC: Record<string, MusicArea> = {
  'player': L_p,
  'player-fme7': L_p_fme7,
  'player-vrc6': L_p_vrc6,
  'player-vrc6w': L_p_vrc6w,
  'player-mmc5': L_p_mmc5,
  'player-mmc5w': L_p_mmc5w,
  'player-s5b': L_p_s5b,
  'player-vrc7': L_p_vrc7,
  'player-vrc7w': L_p_vrc7w,
  'player-fds': L_p_fds,
  'player-n163-1': L_p_n163_1,
  'player-n163-2': L_p_n163_2,
  'player-n163-4': L_p_n163_4,
  'player-n163-8': L_p_n163_8,
  'player-n163-1w': L_p_n163_1w,
  'player-n163-2w': L_p_n163_2w,
  'player-n163-4w': L_p_n163_4w,
  'player-n163-8w': L_p_n163_8w,
};
/** The music area the song's player loads: the song data is assembled for its musicAddr. */
const musicArea = (song: Pick<FamistudioSong, 'chip' | 'fme7' | 'n163Channels'>): MusicArea => {
  const a = PLAYER_MUSIC[famistudioPlayerName(song).replace(/-pal$/, '')] /* PAL builds: same linker config, same areas */;
  if (!a) throw new Error(`no FamiStudio player layout for ${famistudioPlayerName(song)}`);
  return a;
};

/** A song with MMC5 but no 2A03 (MMC5 first, or after N163 etc.): the same module with five empty 2A03 channels in front and
 *  MMC5 moved to second place, so it runs the 2A03 + MMC5 path (player-mmc5); every other chip stays after it and is reported
 *  lossy there. Any other song comes back unchanged. */
export function withEmpty2A03(m: FurnaceModule): FurnaceModule {
  const k = m.systems.indexOf(MMC5_SYSTEM);
  if (m.systems[0] === NES_SYSTEM || m.systems.includes(NES_SYSTEM) || k < 0) return m;
  const at = m.systemChans.slice(0, k).reduce((a, b) => a + b, 0), n = m.systemChans[k];
  const rest = Array.from({ length: m.chans }, (_, j) => j).filter((j) => j < at || j >= at + n);
  const src = [-1, -1, -1, -1, -1, ...Array.from({ length: n }, (_, i) => at + i), ...rest]; // new channel -> old channel (-1 = empty 2A03)
  const order = [k, ...m.systems.map((_, i) => i).filter((i) => i !== k)];
  const patterns: FurnaceModule['patterns'] = new Map();
  m.subsongs.forEach((_, si) => src.forEach((j, i) => { if (j >= 0) for (const [key, p] of m.patterns) if (key.startsWith(`${si}_${j}_`)) patterns.set(`${si}_${i}_${key.slice(`${si}_${j}_`.length)}`, p); }));
  const pick = <T,>(a: T[], empty: T): T[] => src.map((j) => (j < 0 ? empty : a[j]));
  return {
    ...m, patterns, chans: src.length, systemLen: m.systemLen + 1,
    systems: [NES_SYSTEM, ...order.map((i) => m.systems[i])], systemChans: [5, ...order.map((i) => m.systemChans[i])],
    chipFlags: m.chipFlags && ['', ...order.map((i) => m.chipFlags![i] ?? '')],
    subsongs: m.subsongs.map((s) => ({ ...s, orders: pick(s.orders, Array(s.ordersLen).fill(0)), effectColumns: pick(s.effectColumns, 1), channelNames: pick(s.channelNames, ''), channelShortNames: pick(s.channelShortNames, '') })),
  };
}

/** Furnace dev258 removed the legacy sample mode and converts songs before version 239 on load (fur.cpp 2467, legacySample.cpp
 *  convertLegacySampleMode): a DPCM note before the first sample instrument (2A03, Amiga or "use sample") of the channel gets an
 *  Amiga instrument that plays sample 12 * bank (EBxx) + note % 12 at the sample's own rate. Patterns convert once, in order-list
 *  order, so a pattern keeps this even where a later pass comes after a sample instrument. The 2A03 is the first chip here. */
export function convertLegacySamples(m: FurnaceModule): FurnaceModule {
  if (m.version >= 239 || m.systems[0] !== NES_SYSTEM || m.instruments.length > 254) return m;
  const usesSample = (x: FurnaceInstrument | undefined): boolean => !!x && (x.type === 34 || x.type === 4 || !!x.amiga?.useSample);
  // shortcut: other sample chips' instruments (SNES, QSound, ...) are not counted as users; only matters for a sample whose old rate differs.
  const used = new Set<number>(m.instruments.filter(usesSample).flatMap((x) => (x.amiga?.useNoteMap && x.amiga.noteMap ? x.amiga.noteMap.map((e) => e.map) : [x.amiga?.initSample ?? 0])));
  const patterns: FurnaceModule['patterns'] = new Map(m.patterns), oldRate = new Set<number>(), first = m.instruments.length;
  let converted = false;
  m.subsongs.forEach((s, si) => {
    let normal = false, bank = 0;
    for (const pi of new Set((s.orders[4] ?? []).slice(0, s.ordersLen))) {
      const key = `${si}_4_${pi}`, pat = m.patterns.get(key);
      if (!pat) continue;
      patterns.set(key, { ...pat, rows: pat.rows.map((c, r) => {
        if (r >= s.patLen) return c;
        for (const e of c.effects) if (e.type === 0xeb) bank = Math.max(0, e.value);
        const effects = c.effects.filter((e) => e.type !== 0xeb);
        if (c.instrument >= 0 && usesSample(m.instruments[c.instrument])) normal = true;
        if (normal || c.note > 12 || noteVal(c) < 0) return { ...c, effects };
        converted = true;
        const sample = 12 * bank + (c.note % 12);
        if (m.samples[sample] && !used.has(sample)) oldRate.add(sample);
        return { ...c, effects, instrument: Math.min(255, first + bank) };
      }) });
    }
  });
  if (!converted) return { ...m, patterns };
  const banks = Array.from({ length: Math.min(256 - first, Math.floor((11 + m.samples.length) / 12)) }, (_, bank): FurnaceInstrument => ({
    name: bank ? `Legacy Samples (bank ${bank})` : 'Legacy Samples', type: 4, macros: [], samples: [], wavetables: [],
    amiga: { initSample: 0, useNoteMap: true, useSample: false, useWave: false, waveLen: 0, noteMap: Array.from({ length: 180 }, (_, i) => ({ freq: 108, map: 12 * bank + (i % 12) })) },
  }));
  return { ...m, patterns, instruments: [...m.instruments, ...banks], samples: m.samples.map((x, i) => (oldRate.has(i) ? { ...x, c4Rate: x.compatRate } : x)) };
}

const DPCM_DROPPED = 'DPCM samples past the 8 KB area (dropped)';
export function furnaceToFamistudio(mIn: FurnaceModule, subsong = 0, dpcmCap = 0x2000): FamistudioSong {
  // The song plays from row 0 of each order, so jumps to other rows become orders of their own.
  const { m: flat, lossy: jumpLoss } = straightenJumps(convertLegacySamples(withEmpty2A03(mIn)), subsong, Infinity);
  // ADSR and LFO macros store parameters: the arp range checks and the wave lists read data[] as steps. The other codes stay
  // as they are: volume needs its release phase, and the pitch envelopes tell an ADSR or LFO from a sequence by its type.
  const m = { ...flat, instruments: flat.instruments.map((x) => ({ ...x, macros: x.macros.map((mac) => (mac.code === MACRO_ARP || mac.code === MACRO_WAVE ? expandProcMacro(mac, flat.version) : mac)) })) };
  // The loop pass (end-of-song state at the loop target) is tried first in each music area and kept on as many channels
  // as fit with nothing else dropped: it never moves a song to another area. Then note cuts cost 2 bytes per row, a held 01/02 slide
  // 3 extra bytes per note; when the song is over the cap, drop cuts first, then held slides (the notes then play
  // unslid), then both.
  // Macro phase copies past the 256-instrument cap: the least-used instruments fall back to one copy.
  const noPhase = new Set<number>();
  // Per-note arp override at the note's own phase for instruments that lost their phase copies: kept only when the song still fits the first music area.
  let phaseArp = false;
  let banked = false; // banked wide build (N163, MMC5, VRC7): channel streams go to 8 KB banks
  let dpcmBanks: readonly number[] = []; // target build's DPCM banks (FME-7 builds): 5-byte sample entries, samples past 8 KB in further banks
  const conv = (cuts: boolean, held: boolean, b: number, loop: number): FamistudioSong => {
    for (;;) {
      const stat: PhaseStat = { over: false, uses: new Map(), copies: new Map() };
      const song = convert(m, subsong, dpcmCap, cuts, held, b, loop, noPhase, stat, phaseArp, banked, dpcmBanks);
      song.lossy.push(...jumpLoss);
      const multi = [...stat.copies].filter(([, c]) => c.size > 1).sort((x, y) => (stat.uses.get(x[0]) ?? 0) - (stat.uses.get(y[0]) ?? 0));
      if (!stat.over || !multi.length) {
        if (noPhase.size) song.lossy.push(`macro start phase copies dropped for ${noPhase.size} instruments (256-instrument cap)`);
        return song;
      }
      let excess = [...stat.copies.values()].reduce((n, c) => n + c.size, 0) + [...noPhase].filter((k) => stat.uses.has(k)).length - MAX_INSTRUMENTS;
      for (const [k, c] of multi) { noPhase.add(k); excess -= c.size - 1; if (excess <= 0) break; }
    }
  };
  const fit = (): FamistudioSong => {
    // Songs past the first area move to the wide build at $6000 where one exists (2A03: player-fme7, VRC6: player-vrc6w).
    const chip = chipOf(m), n163Channels = chip === 'n163' ? n163ChannelsOf(m).build : undefined;
    const first = musicArea({ chip, n163Channels }), wide = musicArea({ chip, fme7: true, n163Channels });
    let base = first.musicAddr;
    banked = false;
    dpcmBanks = first.dpcmBanks ?? [];
    let song = conv(true, true, base, Infinity);
    let cap = musicRoom(first, song.dpcm.length); // shortcut: a song with DPCM never gives the DPCM area to music, drop samples first when a song needs it
    // No loop pass on any channel is the smallest the loop pass can make it: when that is still over the cap, no k fits,
    // so skip the per-channel walk (a 13-channel N163 song paid 13 conversions per fit here; carve_your_own_path timed out).
    let walk = true;
    if (song.music.length > cap) { const none = conv(true, true, base, 0); if (none.music.length > cap) { song = none; walk = false; } }
    // Over the cap: keep the loop pass on as many channels as fit, dropping it from the last channel down. A channel without
    // it replays first-pass bytes after the loop, so off 60 Hz (song length not whole frames) its arp / vibrato / macro
    // envelopes play the first pass's sub-frame phase (Famitune1, 56 Hz: every 7th 00xy note a step off for 12 frames).
    // shortcut: the third pass on replays the loop pass's phases (the phase moves on each pass), needs an engine tick at the song rate.
    for (let k = song.sizes.streams.length - 1; walk && k >= 0 && song.music.length > cap; k--) {
      const n = song.sizes.streams.length;
      song = conv(true, true, base, k);
      if (k > 0 && song.music.length <= cap) song.lossy.push(`song loop pass kept on channels 1-${k} of ${n} only (music area full): the others replay first-pass phases after the loop`);
    }
    // DPCM past the first build's 8 KB also moves to the wide build when that one switches DPCM banks (player-fme7).
    const toWide = (song.music.length > cap || (!!wide.dpcmBanks && song.lossy.some((l) => l.startsWith(DPCM_DROPPED)))) && wide !== first;
    if (toWide) { // shortcut: Sunsoft 5B starts on the 24 KB build and FDS in RAM, both drop to fit; add a player-<chip>w build when a song needs more
      base = wide.musicAddr;
      cap = musicRoom(wide, song.dpcm.length);
      banked = wide.bankAddr !== undefined;
      dpcmBanks = wide.dpcmBanks ?? [];
      song = conv(true, true, base, Infinity);
    }
    for (const [cuts, held] of [[true, true], [false, true], [true, false], [false, false]]) {
      if (song.music.length <= cap) break;
      song = conv(cuts, held, base, 0);
      if (!cuts) song.lossy.push(`note cut EC dropped to fit the ${+(cap / 1024).toFixed(1)} KiB music area`);
      if (!held) song.lossy.push(`01/02 slide held over later notes dropped to fit the ${+(cap / 1024).toFixed(1)} KiB music area`);
    }
    if (toWide) song.fme7 = true;
    return song;
  };
  const fitDrops = (x: FamistudioSong): number => x.lossy.filter((l) => l.includes('to fit the')).length;
  phaseArp = false;
  const plain = fit();
  phaseArp = true;
  const rich = fit();
  return !!rich.fme7 === !!plain.fme7 && fitDrops(rich) <= fitDrops(plain) ? rich : plain;
}

export interface StreamRef { at: number; events: number; target: number }
export interface PackedStream { out: number[]; efx: Array<[number, number]>; loopAt: number; refs: StreamRef[]; chunkEnds: number[] }
const REF_OP = 0x41; // engine opcode_set_reference: len (events), 16-bit address; counts events (note, wait or slide byte), then returns
const REF_SIZE = 4;

/**
 * FamiStudio-style pattern references. A chunk = the ops before an event plus the event (`ev` = stream length after each
 * event). A run of chunks equal to earlier literal chunks becomes `0x41 len addr` when that is shorter. References never
 * nest (the engine keeps one return pointer) and never hide the loop target. Chunks match on bytes and envelope ids
 * (`efx`: [offset, envelope id]). Returns the stream without the loop op; `target` is a stream offset (caller adds the base).
 */
export function compressRefs(out: number[], ev: number[], efx: Array<[number, number]>, loopAt: number): PackedStream {
  const n = ev.length;
  const starts = ev.map((_, i) => (i ? ev[i - 1] : 0));
  const envAt = new Map(efx);
  const ids = new Map<string, number>();
  const key = starts.map((a, i) => {
    let k = '';
    for (let o = a; o < ev[i]; o++) { if (envAt.has(o)) { k += `e${envAt.get(o)},`; o++; } else k += `${out[o]},`; }
    // Release (0x45) jumps to the engine's ref-row check with X clobbered by the envelope index (famistudio_ca65.s @opcode_release_note),
    // so a reference cannot count it: give it a key nothing else shares.
    if (out[ev[i] - 1] === 0x45 && ev[i] - a === 1) k = `release${i}`;
    return ids.get(k) ?? (ids.set(k, ids.size), ids.size - 1);
  });
  const literal = new Array<boolean>(n).fill(true);
  const plan = new Map<number, { len: number; j: number }>();
  for (let i = 0; i < n;) {
    let cap = Math.min(255, n - i);
    for (let k = i + 1; k < i + cap; k++) if (starts[k] === loopAt) { cap = k - i; break; }
    let best = 0, bestJ = -1, bestSave = 0;
    for (let j = 0; j < i; j++) {
      let l = 0, bytes = 0;
      while (l < cap && j + l < i && literal[j + l] && key[j + l] === key[i + l]) { bytes += ev[i + l] - starts[i + l]; l++; }
      if (bytes - REF_SIZE > bestSave) { best = l; bestJ = j; bestSave = bytes - REF_SIZE; }
    }
    if (best > 0) { plan.set(i, { len: best, j: bestJ }); for (let k = 0; k < best; k++) literal[i + k] = false; i += best; } else i++;
  }
  const res: number[] = [], newEfx: Array<[number, number]> = [], refs: StreamRef[] = [], chunkEnds: number[] = [];
  const newStart = new Array<number>(n).fill(-1);
  let loop = loopAt >= (ev[n - 1] ?? 0) ? -1 : loopAt;
  for (let i = 0; i < n;) {
    if (starts[i] === loopAt) loop = res.length;
    const r = plan.get(i);
    if (r) {
      refs.push({ at: res.length, events: r.len, target: newStart[r.j] });
      res.push(REF_OP, r.len, 0, 0); i += r.len;
      continue;
    }
    newStart[i] = res.length;
    for (let o = starts[i]; o < ev[i]; o++) { if (envAt.has(o)) newEfx.push([res.length, envAt.get(o)!]); res.push(out[o]); }
    chunkEnds.push(res.length); i++;
  }
  // Ops after the last event (loop-entry register restores before the 0x42 jump) stay literal.
  if (loop < 0) loop = res.length;
  for (let o = ev[n - 1] ?? 0; o < out.length; o++) { if (envAt.has(o)) newEfx.push([res.length, envAt.get(o)!]); res.push(out[o]); }
  if (res.length > (chunkEnds.at(-1) ?? 0)) chunkEnds.push(res.length);
  return { out: res, efx: newEfx, loopAt: loop, refs, chunkEnds };
}

/** Inverse of compressRefs (references replaced by the chunks they replay), for tests. Envelope placeholders stay zero. */
export function expandRefs(p: PackedStream): number[] {
  const lit: Array<[number, number]> = []; // literal chunks [start, end)
  const refAt = new Map(p.refs.map((r) => [r.at, r]));
  const out: number[] = [];
  for (let o = 0; o < p.out.length;) {
    const r = refAt.get(o);
    if (r) { const k = lit.findIndex(([s]) => s === r.target); for (const [s, e] of lit.slice(k, k + r.events)) out.push(...p.out.slice(s, e)); o += REF_SIZE; continue; }
    const e = p.chunkEnds.find((x) => x > o)!;
    lit.push([o, e]); out.push(...p.out.slice(o, e)); o = e;
  }
  return out;
}

/**
 * FamiStudio slide step (half-periods per frame, signed) that best follows Furnace's linear-pitch slide.
 * Furnace moves `unitsPerTick` 1/128 semitones per tick up to `totalUnits` (Infinity for 01/02, which slide on) and
 * writes round(rawFrom * 2^(-(u + furPitch)/1536)) - 1 (calcFreq with E5 fine pitch, NES freq--). FamiStudio starts at
 * 2 * (from - to) half-periods, adds the step every frame and plays to + fsOffset (its fine pitch) + floor(pitch / 2).
 * Rounding the average step drifts by one mid-slide (one_sided_love 030D: 140 -> 132 wants 6, round(6.5) = 7), so
 * every step is simulated and the closest curve wins. Returns [signed step, summed period error]; an error above 0
 * means no constant FamiStudio step reproduces the slide.
 */
export function bestSlideStep(o: { rawFrom: number; fromPeriod: number; toPeriod: number; unitsPerTick: number; totalUnits: number; dirUp: boolean; furPitch: number; fsOffset: number; frames: number; perTick: number; guess: number; clock?: number; furAt?: (u: number) => number }): [number, number] {
  const sign = o.toPeriod < o.fromPeriod ? -1 : 1;
  const fur: number[] = [];
  for (let f = 0; f < o.frames; f++) {
    const u = Math.min(o.totalUnits, o.unitsPerTick * (Math.floor(f / o.perTick) + 1));
    fur.push(o.furAt ? o.furAt(u) : roundOnClock(o.rawFrom * 2 ** (-((o.dirUp ? u : -u) + o.furPitch) / 1536), o.clock ?? NES_NTSC) - 1);
  }
  let best = Math.max(1, Math.min(127, Math.round(o.guess))), bestCost = Infinity;
  for (let st = 1; st <= 127; st++) {
    let pitch = 2 * (o.fromPeriod - o.toPeriod), cost = 0;
    for (let f = 0; f < o.frames && cost <= bestCost; f++) {
      pitch += sign * st;
      if (sign < 0 ? pitch < 0 : pitch > 0) pitch = 0;
      cost += Math.abs(o.toPeriod + o.fsOffset + Math.floor(pitch / 2) - fur[f]);
    }
    if (cost < bestCost || (cost === bestCost && Math.abs(st - o.guess) < Math.abs(best - o.guess))) { best = st; bestCost = cost; }
  }
  return [sign * best, bestCost];
}

function convert(m: FurnaceModule, subsong: number, dpcmCap: number, withCuts: boolean, withHeld: boolean, base: number, loopChannels: number, noPhase: Set<number> = new Set(), stat?: PhaseStat, withPhaseArp = true, banked = false, dpcmBanks: readonly number[] = []): FamistudioSong {
  const lossy = new Lossy();
  const pitchLossy: PitchLossySpan[] = [];
  const s = m.subsongs[subsong];
  for (const l of compatFlagLosses(m, subsong, s.orders.length, ['compatibleArpeggio', 'arpNonPorta', 'brokenShortcutSlides', 'ignoreDuplicateSlides', 'stopPortaOnNoteOff', 'e1e2StopOnSameNote', 'e1e2AlsoTakePriority', 'brokenSpeedSel', 'legacyVolumeSlides', 'noteOffResetsSlides', 'newInsTriggersInPorta', 'arp0Reset', 'oldSampleOffset'])) lossy.add(l);
  // Period offsets (fine pitch, vibrato, pitch macro, slides) are taken against the note table buildFamistudioRom
  // retunes to the song's A-4, so they use the same tuning (one_sided_love, A-4 = 445: offsets were 1 off at 440).
  // PAL/Dendy songs round every period on their own clock's grid, then map to NTSC (see roundOnClock).
  const clock = furnaceNesClock(m);
  // A PAL 2A03, VRC6, MMC5 or VRC7 song runs on the PAL player: the ROM writes Furnace's own PAL periods (1906..2047 fit; on NTSC they
  // pass the 11-bit limit) and a frame is 1/50 s. shortcut: other expansion chips and Dendy songs stay on the NTSC players,
  // add PAL builds of those players when such a song needs its low notes.
  const palChip = chipOf(m), pal = clock === NES_CLOCKS[1] && (!palChip || palChip === 'vrc6' || palChip === 'mmc5' || palChip === 'vrc7');
  const romHz = pal ? 50 : 60, stepDiv = FT_TEMPO * romHz / 60; // tempo step per ROM frame = 256 x tempo / stepDiv
  // Virtual tempo N/D advances the row counter N/D per engine tick: rows scale by D/N, effects and macros still run at hz.
  const vtScale = s.virtualTempo > 0 && s.virtualTempoD > 0 ? s.virtualTempoD / s.virtualTempo : 1;
  // Linear pitch (Furnace default): slides move in 1/128 semitone x pitchSlideSpeed per tick, not in period units.
  const linear = Number(m.compatFlags?.linearPitch ?? 2) !== 0;
  const properNoise = !!m.compatFlags?.properNoiseLayout;
  const slideUnit = Number(m.compatFlags?.pitchSlideSpeed ?? 4) || 4;
  if (!s) throw new Error(`subsong ${subsong} missing`);
  if (m.systems[0] !== NES_SYSTEM) throw new Error(`first chip is system ${m.systems[0]}, not NES 2A03`);
  const chip = chipOf(m);
  const vrc6 = chip === 'vrc6'; // mapper-24 board + FAMISTUDIO_EXP_VRC6 player (player-vrc6.nes)
  const mmc5 = chip === 'mmc5'; // mapper-5 board + FAMISTUDIO_EXP_MMC5 player (player-mmc5.nes); MMC5 PCM (Furnace ch 7) dropped
  const s5b = chip === 's5b'; // FAMISTUDIO_EXP_S5B player (player-s5b.nes); 5B tone/noise/volume, no hardware envelope
  const vrc7 = chip === 'vrc7'; // FAMISTUDIO_EXP_VRC7 player (player-vrc7.nes); 6 FM channels, one custom patch slot
  const n163 = chip === 'n163'; // FAMISTUDIO_EXP_N163 player (player-n163-<n>.nes); wave channels, instrument waves uploaded to N163 RAM
  const n163Ch = n163 ? n163ChannelsOf(m) : undefined;
  const fds = chip === 'fds'; // FAMISTUDIO_EXP_FDS player (player-fds.bin on a .fds disk); one wave channel, own note table
  /** Semitones a wave length moves the note: with lenCompensate Furnace scales the N163 frequency by length / 32 (n163.cpp:271), the
   *  engine's note table is for 32 samples at every length. */
  const n163Comp = n163 && /lenCompensate=true/.test(m.chipFlags?.[1] ?? '');
  const n163Shift = (ins: FurnaceInstrument | undefined): number => (n163Comp ? 12 * Math.log2((((ins?.n163?.waveLen ?? 32) & 0xfc) || 32) / 32) : 0);
  if (n163Ch && n163Ch.build !== n163Ch.furnace) lossy.add(`N163 ${n163Ch.furnace} channels played on the ${n163Ch.build}-channel player (other channel mix rate)`);
  const expTable = !!chip && EXP_TABLE_CHIPS.has(chip); // channels >= 5 take instruments from the expansion table
  const chipName = fds ? 'FDS' : vrc7 ? 'VRC7' : 'N163'; // expansion chip with its own pitch units, for the loss list
  const NCH = vrc7 ? 11 : n163Ch ? CHANNELS + n163Ch.build : vrc6 || s5b ? 8 : mmc5 ? 7 : fds ? 6 : CHANNELS;
  // Volume column range per channel: the VRC6 saw is 0-63, every other channel (2A03, VRC6 / MMC5 pulse, 5B) 0-15.
  // FDS channel volume rides opcode $61 (famistudio_ca65.s @chan_scale: floor(C * env / 32), Furnace linear scaling);
  // the log / ceil compat scalings keep the baked-envelope path.
  const fdsChanOp = fds && m.compatFlags?.newVolumeScaling !== false && !m.compatFlags?.ceilVolumeScaling;
  const volMax = (ch: number): number => (vrc6 && ch === 7 ? 63 : fds && ch === 5 ? 32 : 15); // VRC6 saw 0-63, FDS 0-32
  // Furnace scales channel volume x macro with the compat flags (VOL_SCALE_LINEAR_BROKEN) on 2A03 (nes.cpp), MMC5 pulses and FDS;
  // N163 (n163.cpp) and VRC6 (vrc6.cpp) always floor. The 2A03 / MMC5 pulses read famistudio_volume_table_2a03, rewritten to the
  // song's scaling (buildFamistudioRom); N163 / VRC6 pulses read the floor table. Other chips keep the default-flags-only rule.
  const volTablePatch = m.compatFlags?.newVolumeScaling === false || !!m.compatFlags?.ceilVolumeScaling;
  // The FDS player shares the floor table with the 2A03 (no room for the copy), so FDS songs keep baking the 2A03 channels.
  const table2a03 = (ch: number): boolean => !fds && (ch < DPCM_CH || (mmc5 && (ch === 5 || ch === 6)));
  const floorCh = (ch: number): boolean => (n163 || vrc6) && ch >= 5;
  const volFlags = (ch: number): typeof m.compatFlags | undefined => (floorCh(ch) ? undefined : m.compatFlags);
  // Furnace volume (0-max) -> FamiStudio envelope units 0-15: the player ORs the envelope into the volume-track nibble, so a value past 15 indexes the next row.
  const volUnits = (max: number): ((v: number) => number) | undefined => (max === 63 ? (v) => Math.min(63, v) : max === 32 ? (v) => Math.min(32, v) : undefined); // FDS: raw 0-32 envelope
  if (mmc5) lossy.add('MMC5 PCM channel (FamiStudio engine has no MMC5 PCM; dropped)');
  for (const sys of m.systems.slice(chip ? 2 : 1)) lossy.add(`expansion chip system ${sys} (channels dropped; 2A03 only so far)`);
  if (m.subsongs.length > 1) lossy.add('other subsongs (only one exported)');
  // Furnace speeds: the pattern advances one entry per row (playback.cpp curSpeed); 09xx sets entry 0 (or picks groove xx when the song has grooves), 0Fxx entry 1 when there are two and no grooves.
  const speeds = s.speedPattern?.length ? [...s.speedPattern] : s.speed2 !== s.speed1 ? [s.speed1, s.speed2] : [s.speed1];
  // FamiTracker tempo: frames per row = speed x 150 / tempo. Below the engine's 32 (slow tick rates such as 10 Hz),
  // multiply tempo and every speed by the same integer so frames per row stay exact.
  const macroRate = (s.hz > 0 ? s.hz : 60) / romHz;
  const tempoBase = FT_TEMPO * (s.hz > 0 ? s.hz : 60) / 60 / vtScale;
  const cellAt = (ch: number, o: number, r: number): FurnacePatternCell | undefined => m.patterns.get(`${subsong}_${ch}_${s.orders[ch]?.[o]}`)?.rows[r];
  // Flow and speed effects (0B/0D/09/0F/FD/FE) are global in Furnace: they act from every channel, dropped expansion channels included.
  const rowFx = (o: number, r: number): Array<{ type: number; value: number }> => s.orders.flatMap((_, ch) => cellAt(ch, o, r)?.effects ?? []);

  // Order lengths (0B/0D in any channel ends the order) and the loop target (last 0B, else order 0).
  const orderLen: number[] = [];
  let loopOrder = 0, endOrder = s.ordersLen;
  for (let o = 0; o < endOrder; o++) {
    let len = s.patLen;
    for (let r = 0; r < s.patLen && len === s.patLen; r++) {
      const to = rowJump(rowFx(o, r), Number(m.compatFlags?.jumpTreatment ?? 0), ignoresNextOrder(m, subsong, o)).order;
      if (to !== -1) len = r + 1;
      if (to >= 0 && to <= o) { loopOrder = to; endOrder = o + 1; }
    }
    orderLen.push(len);
  }

  // Frame at which each row starts (speed effects in any channel apply to all; tick rate scales frames per tick).
  const rowFrame: number[][] = [], rowFrameT: number[][] = [], rowSpeed: number[][] = [];
  // Per row, as Furnace counts it: ticks (speed entry) and virtual tempo [N, D] from that row on.
  const rowTk: number[][] = [], rowVt: number[][][] = [];
  /** Furnace engine tick of each row: first pass, and the loop pass (orders loopOrder.. after the song end). */
  const rowEngTk: number[][] = [], loopEngTk: number[][] = [];
  /** The same per loop-pass row. Furnace loops with the end-of-song speeds (loopModality 2; 0 and 1 reset them), so until the
   *  song sets them again its rows can last longer or shorter than on the first pass. */
  let loopFrameT: number[][] = [], loopSpeed = rowSpeed, loopTk = rowTk, loopEndT = 0;
  let songEndT = 0, vt0 = [1, 1];
  {
    let f = 0, cur = 0;
    let sp = [...speeds];
    // FDxx / FExx set the virtual tempo numerator / denominator from their row on (playback.cpp, zero ignored): the row
    // lasts speed x D / N ticks. rowSpeed holds that length in start-tempo speed units (speed x start tempo / row tempo).
    // Unset start tempo: Furnace's 150/150 (song.h), so an FDxx/FExx scales against a real denominator, never 1.
    let vtN = s.virtualTempo > 0 && s.virtualTempoD > 0 ? s.virtualTempo : 150, vtD = s.virtualTempo > 0 && s.virtualTempoD > 0 ? s.virtualTempoD : 150, loopVt = '';
    const vtFx = (o: number, r: number): void => { for (const e of rowFx(o, r)) { if (e.type === 0xfd && e.value > 0) vtN = e.value; if (e.type === 0xfe && e.value > 0) vtD = e.value; } };
    const grooves = m.grooves ?? [];
    vt0 = [vtN, vtD];
    const perTick = romHz / (s.hz > 0 ? s.hz : 60) * vtScale;
    const speedFxOf = (o: number, r: number): void => {
      for (const e of rowFx(o, r)) {
        // playback.cpp 0x09/0x0f: with grooves, 09xx selects groove xx (a copy) and restarts it; 0Fxx sets entry 0.
        if (e.type === 0x09 && grooves.length) { if (e.value < grooves.length) { sp = grooves[e.value].val.slice(0, Math.max(1, grooves[e.value].len)); cur = 0; } }
        else if (e.type === 0x09 && e.value > 0) sp[0] = e.value;
        if (e.type === 0x0f && e.value > 0) sp[sp.length === 2 && !grooves.length ? 1 : 0] = e.value;
      }
    };
    let loopSp = '';
    for (let o = 0; o < endOrder; o++) {
      rowFrame.push([]); rowFrameT.push([]); rowSpeed.push([]); rowTk.push([]); rowVt.push([]);
      for (let r = 0; r < orderLen[o]; r++) {
        if (o === loopOrder && r === 0) loopSp = `${sp.join()}/${cur}`;
        speedFxOf(o, r);
        vtFx(o, r);
        if (o === loopOrder && r === 0) loopVt = `${vtN}/${vtD}`;
        const len = sp[cur] * (vtD / vtN) / vtScale;
        rowFrame[o].push(Math.round(f)); rowFrameT[o].push(f);
        rowSpeed[o].push(len); rowTk[o].push(sp[cur]); rowVt[o].push([vtN, vtD]);
        f += len * perTick;
        cur = (cur + 1) % sp.length;
      }
    }
    songEndT = f;
    const resetLoop = (m.compatFlags?.loopModality ?? 2) !== 2, endSp = `${sp.join()}/${cur}`;
    if (resetLoop || endSp === loopSp) {
      loopFrameT = rowFrameT.map((row, o) => (o < loopOrder ? [] : row.map((t) => t + songEndT - rowFrameT[loopOrder][0])));
      loopEndT = 2 * songEndT - (rowFrameT[loopOrder]?.[0] ?? 0);
    } else {
      loopSpeed = []; loopTk = [];
      for (let o = 0; o < endOrder; o++) {
        loopFrameT.push([]); loopSpeed.push([]); loopTk.push([]);
        for (let r = 0; o >= loopOrder && r < orderLen[o]; r++) {
          speedFxOf(o, r);
          const len = sp[cur] * (rowVt[o][r][1] / rowVt[o][r][0]) / vtScale;
          loopFrameT[o].push(f); loopSpeed[o].push(len); loopTk[o].push(sp[cur]);
          f += len * perTick;
          cur = (cur + 1) % sp.length;
        }
      }
      loopEndT = f;
      // A groove picked again on the loop row, or one entry against two equal ones: same rows, keep the first pass's.
      if (loopTk.every((row, o) => o < loopOrder || row.every((v, r) => v === rowTk[o][r]))) { loopSpeed = rowSpeed; loopTk = rowTk; }
      if (`${sp.join()}/${cur}` !== endSp) lossy.add('song speed differs again after the second pass (later passes keep the speeds of the second)');
    }
    // The engine tick of every row, run the way playback.cpp nextTick counts it: each tick adds N to tempoAccum and takes D
    // off per speed tick, but stops at the tick that starts a row, so the rest waits for the next tick (clamped to 1023).
    // ceil(t + D / N) - 1 from the exact row time drifts from that by a tick (Byte-Sized Bop 155/112, loop pass order 10
    // row 97: Furnace runs it on tick 5973, the closed form said 5974 and the vibrato ran a tick late, pulse1 147 for 145).
    // loopModality 0/1: playSub zeroes the accumulator and plays the loop row on the end tick; 2 runs straight on.
    {
      let acc = 0, left = 1, k = 0, [vn, vd] = vt0;
      const nextRow = (tk: number[][], o: number, r: number, reset: boolean): number => {
        for (;; k++) {
          acc += vn;
          let hit = false;
          while (acc >= vd) { acc -= vd; if (--left <= 0) { hit = true; break; } }
          if (reset && hit) acc = 0;
          if (acc > 1023) acc = 1023;
          if (hit) { left = tk[o][r]; [vn, vd] = rowVt[o][r]; return k++; }
        }
      };
      for (let o = 0; o < endOrder; o++) rowEngTk.push(rowTk[o].map((_, r) => nextRow(rowTk, o, r, false)));
      for (let o = 0; o < endOrder; o++) loopEngTk.push(o < loopOrder ? [] : loopTk[o].map((_, r) => nextRow(loopTk, o, r, resetLoop && o === loopOrder && r === 0)));
    }
    // shortcut: the loop pass reuses the first pass's virtual tempos; a tempo the loop row does not set again stays lossy.
    vtFx(loopOrder, 0);
    if (`${vtN}/${vtD}` !== loopVt) lossy.add('virtual tempo FDxx/FExx at the song end differs from the loop target (rows after the loop keep the first pass tempo)');
  }
  // The engine adds a 8.8 step of 256 x tempo / 150 per frame and starts a row when the integer part reaches the speed.
  // A rounded step drifts a row by a frame every few hundred rows (virtual tempo 155/112: step 354.29), so speeds and
  // tempo are scaled by the smallest q that makes the step whole (speed bit 7 = paused: speed x q <= 127).
  const maxSpd = Math.ceil(Math.max(1, ...rowSpeed.flat(), ...loopSpeed.flat()));
  const qMin = tempoBase < 32 ? Math.ceil(32 / tempoBase) : 1;
  const stepFits = (q: number): boolean => 256 * tempoBase * q / stepDiv < (256 - maxSpd * q) * 256;
  // The step divides by the player's own frame rate (64 Hz on the 50-frame player: 256 x 160 x q / 125, never whole in range).
  // Without a whole step the q nearest to one is taken and the speed bytes below carry the rest.
  const stepOff = (q: number): number => { const st = 256 * tempoBase * q / stepDiv; return Math.abs(st - Math.round(st)) / st; };
  let spdMul = qMin;
  for (let q = qMin; q * maxSpd <= 126 && stepFits(q); q++) if (stepOff(q) < stepOff(spdMul) - 1e-9) spdMul = q;
  // Rounded step / wanted step: 1 when whole. A clamped tempo is reported below and keeps 1.
  const stepRatio = stepOff(spdMul) < 1e-8 || !stepFits(spdMul) ? 1 : Math.round(256 * tempoBase * spdMul / stepDiv) / (256 * tempoBase * spdMul / stepDiv);
  // A groove ([2,1]) changes speed every row: one 0x46 op per row overflowed Future_Re-ference's FME-7 area. With tempo x2
  // (step 2.0 per frame) the accumulator's odd phase lets one speed byte play the groove (speed 3: rows 2,1,2,1), so a
  // speed op lands only where the byte must change. spdOut = byte per row on channel 0 (-1 = none); kept only when a
  // replay of the driver (acc >= speed -> new row, acc -= speed; acc += 2 per frame) matches every row on both passes.
  let spdOut: number[][] | null = null;
  if ((m.grooves ?? []).length && loopSpeed === rowSpeed && tempoBase === 150 && spdMul === 1 && rowSpeed.every((row) => row.every(Number.isInteger))) {
    const k = 2, out = rowSpeed.map((row) => row.map(() => -1));
    const rowLen = (sb: number, ph: number): number => Math.max(1, Math.ceil((sb - ph) / k));
    let sb = -1, ph = 0;
    for (let o = 0; o < endOrder; o++) for (let r = 0; r < rowSpeed[o].length; r++) {
      const len = rowSpeed[o][r], next = rowSpeed[o][r + 1] ?? rowSpeed[o + 1]?.[0];
      if (sb < 0 || (o === loopOrder && r === 0) || rowLen(sb, ph) !== len) {
        // Of the bytes that give this row's length, take one that also gives the next row's (fewer ops later).
        sb = ph + len * k;
        for (let c = ph + len * k; c > ph + (len - 1) * k; c--) if (next !== undefined && rowLen(c, ph + len * k - c) === next) { sb = c; break; }
        out[o][r] = sb;
      }
      ph += len * k - sb;
    }
    let ok = true; sb = -1; ph = 0;
    for (const o of [...Array(endOrder).keys(), ...Array(endOrder - loopOrder).keys()].map((x, i) => (i < endOrder ? x : x + loopOrder)))
      for (let r = 0; r < rowSpeed[o].length; r++) {
        if (out[o][r] >= 0) sb = out[o][r];
        if (sb > 127 || rowLen(sb, ph) !== rowSpeed[o][r]) ok = false;
        ph += rowLen(sb, ph) * k - sb;
      }
    if (ok) { spdOut = out; spdMul = k; }
  }
  // The player's tempoAcc start (below) for a tick rate off 60 Hz without a virtual tempo: rows fire ties-down (rowFrameAt).
  const halfDown = Math.abs((s.hz > 0 ? s.hz : 60) - romHz) > 0.5 && s.virtualTempo === s.virtualTempoD && stepFits(spdMul) && tempoBase * spdMul >= 32;
  // Speed byte per row. A row under a mid-song FDxx/FExx tempo is rarely a whole count of tempo steps (Byte-Sized Bop:
  // 155/112 then FD68, 6 x 7 x 155 / 104 = 62.6), so each byte is the rounded running total less what was sent: every row
  // starts within a tempo step of its Furnace time and nothing drifts. Whole lengths give the same bytes as before.
  const spdByte: number[][] = [];
  let spdWant = 0, spdSent = 0;
  // With a rounded step the total is scaled by the same ratio, so the rows do not drift. It is cut down, not rounded: a row
  // may start a small part of a frame early (same frame), while a late one that lands on a tie moves to the next frame.
  const speedBytes = (rows: number[][]): number[][] => rows.map((row) => row.map((v) => { spdWant += v * spdMul * stepRatio; const b = (stepRatio === 1 ? Math.round(spdWant) : Math.floor(spdWant)) - spdSent; spdSent += b; return b; }));
  spdByte.push(...speedBytes(rowSpeed));
  // A tempo change mid-song (60 Hz): Furnace starts rows on whole frames (playback.cpp: accumulator += N per frame, one
  // tick per D, the leftover kept over an FDxx/FExx and over the loop), so the rounded total above is a frame off on some
  // rows and the loop pass has its own phase (Byte-Sized Bop: DPCM hit a frame early at 6671). Replay Furnace's counter
  // over both passes, then the driver's (row when acc >= speed x 256, acc -= that, acc += step per frame; start
  // residue as tempoAcc below), and give each row a byte that starts the next row on Furnace's frame.
  let spdByte2 = loopSpeed === rowSpeed ? spdByte : speedBytes(loopSpeed);
  const stepRaw = 256 * tempoBase * spdMul / stepDiv;
  if (!spdOut && Math.abs((s.hz > 0 ? s.hz : 60) - romHz) < 0.5 && Math.abs(stepRaw - Math.round(stepRaw)) < 1e-6 && new Set(rowVt.flat().map(String)).size > 1) {
    const step = Math.round(stepRaw), rows: Array<[number, number]> = [];
    for (let o = 0; o < endOrder; o++) for (let r = 0; r < orderLen[o]; r++) rows.push([o, r]);
    const n1 = rows.length;
    for (let o = loopOrder; o < endOrder; o++) for (let r = 0; r < orderLen[o]; r++) rows.push([o, r]);
    rows.push([loopOrder, 0]);
    const fr: number[] = [];
    let acc = 0, ticks = 1, [n, d] = vt0, frame = 0;
    for (const [o, r] of rows) {
      for (;; frame++) { acc += n; let hit = false; while (acc >= d && !hit) { acc -= d; hit = --ticks <= 0; } if (hit) break; }
      fr.push(frame++); ticks = (fr.length <= n1 ? rowTk : loopTk)[o][r]; [n, d] = rowVt[o][r];
    }
    const p1 = rowSpeed.map((row) => [...row]), p2 = loopSpeed.map((row) => [...row]);
    let res = step - 256 * spdMul;
    for (let i = 0; i + 1 < rows.length; i++) {
      const [o, r] = rows[i], top = res + (fr[i + 1] - fr[i]) * step;
      const lo = Math.floor((top - step) / 256) + 1, hi = Math.min(127, Math.floor(top / 256));
      if (lo > hi) lossy.add('row longer than the FamiStudio speed range (virtual tempo FDxx/FExx)');
      const x = Math.max(1, Math.min(hi, Math.max(lo, Math.round((i < n1 ? rowSpeed : loopSpeed)[o][r] * spdMul))));
      (i < n1 ? p1 : p2)[o][r] = x; res = top - 256 * x;
    }
    spdByte.splice(0, spdByte.length, ...p1); spdByte2 = p2;
  }

  // Instruments by first use; envelopes deduplicated by content.
  const insMap = new Map<number, number>();
  const insNo = (i: number): number => {
    if (!insMap.has(i)) { if (insMap.size >= MAX_INSTRUMENTS) { lossy.add('instruments past 256'); if (stat) stat.over = true; return 0; } insMap.set(i, insMap.size); }
    return insMap.get(i)!;
  };
  // Expansion-table instruments (channels >= 5 on s5b / vrc7 / n163 / fds): own numbering, 16-byte records, 256 at most.
  const expMap = new Map<number, number>();
  const expInsNo = (i: number): number => {
    if (!expMap.has(i)) { if (expMap.size >= MAX_EXP_INSTRUMENTS) { lossy.add('expansion instruments past 256 dropped'); if (stat) stat.over = true; return 0; } expMap.set(i, expMap.size); }
    return expMap.get(i)!;
  };
  // Off 60 Hz a note's first tick spans one or two frames by where the note starts between frames (oby1 at 50 Hz:
  // arp/duty steps a frame early on some notes): each distinct resampled macro set gets its own instrument copy.
  const sigCache = new Map<string, string>(), phaseOf = new Map<string, number>();
  // Exact start phase per copy: 56 Hz ticks fall on exact half frames, which the 1/1000 key rounding moves across the tie.
  const phaseExact = new Map<number, number>();
  const keyPhase = (k: number): number => phaseExact.get(k) ?? 0;
  const MACROS = [[MACRO_VOL, 'vol'], [MACRO_ARP, 'arp'], [MACRO_DUTY, 'duty'], [MACRO_PITCH, 'pitch']] as const;
  const phaseKey = (key: number, fi: number, ph: number): number => {
    if (macroRate === 1) return key;
    ph = notePhase(ph);
    if (stat) stat.uses.set(key, (stat.uses.get(key) ?? 0) + 1);
    if (noPhase.has(key)) return key;
    const phi = Math.round(ph * 1000);
    let sig = sigCache.get(`${fi}|${phi}`);
    if (sig === undefined) {
      const q = new Lossy();
      sig = MACROS.map(([code, kind]) => {
        const mac = m.instruments[fi]?.macros.find((x) => x.code === code && x.length > 0);
        if (!mac) return '';
        // A one-shot envelope holds its last value: trailing repeats of it sound the same at every phase.
        const f = macroFrames(mac, kind, q, undefined, macroRate, m.version, ph);
        if (f.loop < 0 && f.release < 0) while (f.vals.length > 1 && f.vals[f.vals.length - 1] === f.vals[f.vals.length - 2]) f.vals.pop();
        return JSON.stringify(f);
      }).join('|');
      sigCache.set(`${fi}|${phi}`, sig);
    }
    if (!phaseOf.has(`${key}|${sig}`)) phaseOf.set(`${key}|${sig}`, phi);
    const pk = key + KEY_PHASE * (501 + phaseOf.get(`${key}|${sig}`)!);
    if (!phaseExact.has(pk)) phaseExact.set(pk, ph);
    if (stat) stat.copies.set(key, (stat.copies.get(key) ?? new Set<number>()).add(pk));
    return pk;
  };
  // DPCM mappings (sample, pitch, loop, delta) by first use; note byte = 1 + index.
  const dpcmMap = new Map<string, number>();
  const dpcmList: Array<{ sample: number; pitch: number; delta: number }> = [];
  const MODE_START = -2; // dpcmList sample id of the 18xx 1-byte DMC restart (not a song sample)
  let lastDpcmPitch = 0;
  // nes.cpp:516-527: with dpcmMode=false Furnace streams non-NES-type samples as 7-bit PCM through $4011 until an NES-type note switches it to DPCM.
  let pcmMode = /dpcmMode=false/.test(m.chipFlags?.[0] ?? '');
  const dpcmNote = (ins: FurnaceInstrument | undefined, flat: number, fxFreq = -1): number => {
    // Furnace DivInstrumentAmiga defaults to initSample 0 (instrument.h:607); nes.cpp:538-540 pitch = note & 15.
    let sample = ins?.amiga?.initSample ?? 0;
    let pitch = flat & 15;
    let delta = -1;
    let rateNote = flat;
    if (ins?.amiga?.useNoteMap && ins.amiga.noteMap) {
      const e = ins.amiga.noteMap[flat + 60];
      if (e) { sample = e.map; if (ins.type === 4) rateNote = e.freq - 60; } // nes.cpp:547-549: an Amiga-type note map also maps the rate
    }
    // nes.cpp:529-534: with a note map the DPCM rate and delta come from the NE feature (dpcmFreq/dpcmDelta), not the Amiga freq;
    // out of 0..15 keeps the previous rate (lastDPCMFreq).
    const nm = ins?.fm?.nes?.dpcmNoteMap ? ins.fm.nes.dpcmMap?.[flat + 60] : undefined;
    if (nm) {
      if (nm.freq >= 0 && nm.freq <= 15) lastDpcmPitch = nm.freq;
      pitch = lastDpcmPitch;
      if (nm.delta >= 0 && nm.delta <= 63) delta = nm.delta;
    }
    if (sample < 0 || !m.samples[sample]) { lossy.add('DPCM note without a sample'); return -1; }
    if (!ins || ins.type === 34) pcmMode = false;
    else if (pcmMode) lossy.add('DPCM channel in Furnace PCM mode ($4011 stream) played as 1-bit DPCM');
    // nes.cpp:425-456: an Amiga-type instrument writes calcDPCMRate(min(sample rate at the note, 48000)) to $4010.
    if (ins && ins.type !== 34) {
      const c4 = m.samples[sample].c4Rate || 0;
      const hz = Math.min(48000, c4 * 2 ** ((rateNote - 48) / 12));
      const T = [4450, 5000, 5400, 5900, 6650, 7450, 8100, 8800, 10200, 11700, 13300, 15900, 18900, 23500, 29000];
      const b = T.findIndex((t) => hz < t);
      pitch = b < 0 ? 15 : b;
      // nes.cpp DIV_CMD_SAMPLE_FREQ: 20xx on the note's row (effects run before the note) sets nextDPCMFreq, which the
      // key-on writes to $4010 instead of calcDPCMRate; one row only (cleared at tick end). An NES-type note overrides it.
      if (fxFreq >= 0) pitch = fxFreq;
    }
    const key = `${sample}_${pitch}_${delta}`;
    if (!dpcmMap.has(key)) {
      if (dpcmList.length >= 63) { lossy.add('DPCM mappings past 63'); return -1; }
      dpcmMap.set(key, dpcmList.length); dpcmList.push({ sample, pitch, delta });
    }
    return 1 + dpcmMap.get(key)!;
  };

  // Envelope registry (shared by instruments and effect envelopes); streams patch addresses in via envFixups.
  const envKey = new Map<string, number>();
  const envs: number[][] = [];
  const envId = (bytes: number[]): number => {
    const k = bytes.join(',');
    if (!envKey.has(k)) { envKey.set(k, envs.length); envs.push(bytes); }
    return envKey.get(k)!;
  };
  const envFixups: Array<Array<[number, number]>> = [];
  const perTick = romHz / (s.hz > 0 ? s.hz : 60);
  const perFrame = 1 / perTick;

  // Channel streams. Fixups: [offset in stream, target offset in same stream].
  const streams: number[][] = [];
  const fixups: Array<Array<[number, number]>> = [];
  const channelsWithNotes: boolean[] = [];
  const firstNotes: number[] = [];
  const firstNoteFrames: number[] = [];
  const speedFx = new Set([0x09, 0x0f]);
  // forceVol: the channel is converted again with the volume cache unknown at the loop target (see the loop-row check).
  let forceVol = false;
  for (let ch = 0; ch < NCH; ch++) {
    const withLoop = ch < loopChannels; // this channel gets the loop pass
    const chMark = { envs: envs.length, ins: insMap.size, exp: expMap.size, pl: pitchLossy.length, lossy: lossy.save() };
    const out: number[] = [];
    const fx: Array<[number, number]> = [];
    // 2A03 hardware volume state (nes.cpp): 15xx envMode, 16xx length index, volume column = envelope period in envelope modes.
    // brokenOutVol (nes.cpp): a volume command under a running vol macro leaves outVol alone, and a note-on without a vol macro
    // keeps it, so the channel plays the old macro output (oby1_ingame pulse 2 order 21 row 0: vol 5 plays 8). stuck = that output.
    const stuckOk = m.compatFlags?.brokenOutVol === true && (ch === 0 || ch === 1 || ch === 3);
    const saw = vrc6 && ch === 7;
    // vrc6.cpp and mmc5.cpp DIV_CMD_VOLUME write the raw volume to the chip: once the volume macro has ended, nothing scales it again
    // (oby1_ingame saw, order 5 row 51: v33 after a macro that ended on 34 plays 33, not 17).
    // With volMacroLinger an ended macro holds its last value and keeps scaling, as the driver does (one_sided_love frame 21: v5 plays 2).
    const rawVol = (vrc6 || mmc5) && ch >= 5 && m.compatFlags?.volMacroLinger === false;
    /** Channel volume op: $70-$7F, or for the VRC6 saw the patched $55 (0-63 in the top 6 bits of the volume track). */
    const volOp = (v: number): number[] => (saw ? [0x55, Math.min(63, v) << 2] : [0x70 | v]);
    let stuck = -1, volRun: { vol: number; vals: number[]; loop: number; release: number; frame: number } | null = null;
    let envMode = 3, lenIdx = 0x1f, triLin = -1, furVol = saw ? 63 : 15, furRaw = volMax(ch), baked = false, lastSpd = -1;
    let bake: { vol: number; vals: number[]; held: boolean; loop: number; release: number; frame: number } | null = null; // the baked note's channel volume and volume macro frames
    let slideOps: number[] = [];
    let slVol = volMax(ch), slStep = 0, slFrame = 0; // Furnace channel volume under a running 0Axy (volume units), its step per tick
    let loopSlide = ''; // running 0Axy as the first pass enters the loop target
    let volSlid = false, p1Slid = false; // a 0Axy / F3xx / F4xx was sent on this channel (p1Slid: before the first pass enters the loop target)
    let lastIns = -1, lastVol = -1, lastFdsC = 32, empty = 0, hasNotes = false, first = -1, firstFrame = -1;
    let curIns: FurnaceInstrument | undefined;
    let fdsMac: { vals: number[]; loop: number; frame: number } = { vals: [32], loop: -1, frame: 0 }; // FDS note's raw 0-32 volume macro frames ($61 choice)
    // Furnace duty is channel state a duty macro writes (nes.cpp chan.duty); FamiStudio's 0x4f value (famistudio_duty_cycle) is what a note of a duty-macro-less instrument plays.
    let furDuty = 0, fsDuty = 0, dutyMac: { vals: number[]; loop: number; t: number } | null = null;
    let vibPos = 0, vibFrame = 0; // Furnace's vibratoPos (64-step sine) at the row start
    // Furnace's arpStage at the row start. It only moves on ticks with a running 00xy and is never reset unless
    // resetArpPhaseOnNewNote / rowResetsArpPos (playback.cpp), so a new note under a running arp keeps the phase.
    // arpPos: the next stage, arpWait: ticks before it shows (arpTicks - 1), arpSpd: ticks per stage (subsong arpLen, E0xx).
    // shortcut: ignores the portaSpeed pause; upgrade when a song needs it.
    let arpPos = 0, arpFrame = 0, arpWait = 0, arpSpd = Math.max(1, s.arpLen || 1);
    /** [next stage, ticks before it] after `k` more ticks of a running 00xy (playback.cpp: if (--arpTicks<1) { arpTicks=arpSpeed; arpStage++; }). */
    const arpAfter = (k: number): [number, number] => {
      if (k <= arpWait) return [arpPos, arpWait - k];
      const n = Math.ceil((k - arpWait) / arpSpd);
      return [(arpPos + n) % 3, arpWait + n * arpSpd - k];
    };
    const slideCont = new Map<number, number>(); // row index -> next envelope of a slide longer than one envelope
    const vibHold = new Set<number>(); // slide-stop rows a slide + vibrato envelope runs through (no 0x4a there)
    const vibMerged = new Set<number>(); // 04xy rows whose vibrato start is inside the running slide envelope (no 0x49 there)
    let pendCut = -1; // frame of a pending ECxx cut on this channel, -1 none
    let legatoOn = false; // EAxx, read by oneTickCut only
    let dpcmHeld = 0; // DPCM: note byte of the last sample started (0Cxx restarts it), 0 after a note off
    let curInsIdx = -1, curNote = 0, vibXY = 0, vibOn = -1, flatOn = false, slideEnv = -1, envFine = 0, envFp = 0, envCarry = 0, ovr: { vals: number[]; loop: number; rel: boolean; at: number; base: number } | null = null, arpXY = 0, arpOn = -1, arpResumed = new Set<number>(), keyOff = false, noteArp: number[] | null = null, insArp: { vals: number[]; loop: number } | null = null, insArpAt = 0, fineRaw = 128, fineSent = 0, pmAt: { frame: number; ph: number; note: number } | null = null;
    // Furnace 01xx/02xx is channel state (playback.cpp portaSpeed): it keeps sliding every new note until x00, another
    // slide effect, or the slide reaching its target (note 0 / 179, targetResetsSlides).
    let heldSlide: [number, number] | null = null;
    // Where a 01/02 slide stood at the next row, in 1/128 semitone above curNote (curNote is a whole note; a slide cut
    // short by an EDxx delay or an odd span ends between notes). A no-note slide row goes on from there.
    let slideRem = 0;
    /** A 03 slide a note cut short of its target: [note it reached, 03 value]. Furnace slides on from there to the new note. */
    let portaLeft: [number, number] | null = null;
    let fdsGain = 0; // FDS mod sweep gain left by the last instrument with mod depth > 0 (see the note row)
    // Last $60 byte the driver holds: pulse sweep ($4001/$4005, $08 = off) or triangle linearCount (famistudio_tri_lin, $ff).
    let hwSweep = 0x08, hwLin = 0xff;
    const efx: Array<[number, number]> = [];
    // VRC6 pulses and the 5B tones share the 2A03 pulse period (divider 16), the VRC6 saw has 14 (oby1_ingame: its E588 and 0290 were
    // dropped, so the saw played 8/128 semitone flat all song and held the note at frame 2221).
    const tonal = ch < 3 || (!vrc7 && !n163 && !fds && (ch === 5 || ch === 6)) || ((s5b || vrc6) && ch === 7); // VRC7 F-numbers / N163 frequencies are not 2A03 periods, see expWave
    // VRC6 and 5B tones have a 12-bit period; the player gives them their own note tables (retuneNoteTable).
    const tone12 = tonal && ch >= 5 && !mmc5, maxPer = tone12 ? 0xfff : 0x7ff;
    /** Period Furnace computes for note `k` + `u` 1/128 semitone, before the register clamp; perClamped: the value it writes. */
    const per = (k: number, u = 0): number => romPeriod(furnaceTablePeriod(k, u, m.tuning || 440, clock, tone12 ? 0x1000 : 0x800, saw ? 14 : 16, linear), clock, pal) - 1;
    const perClamped = (k: number, u = 0): number => Math.max(0, Math.min(maxPer, per(k, u)));
    /** The note table entry the driver plays. */
    const pulsePeriod = (k: number): number => Math.max(1, perClamped(k));
    // FDS wave channel: 03 / E1xy / E2xy stop on the target (playback.cpp), the same half-unit 0x50 slide as a 2A03 period (FDS
    // pitch shift 0) on the FDS table. Non-linear moves the FDS frequency by the raw value (x*4 for E1/E2) per tick; linear pitch
    // moves 1/128 semitones like the pulses (infinity order 6 row 10: E1 81 on E-3, Furnace 762 -> 807 on the row tick).
    const fdsSlideCh = fds && ch === 5;
    // The FDS wave channel takes 04xy vibrato as a pitch envelope in frequency units (fdsPitchOffset); its slides and fine pitch are not converted yet.
    // N163 waves take 04xy and E5xx the same way in N163 frequency units, linear pitch only; their slides (01/02/03/E1/E2) always
    // go out as a pitch envelope, because one driver unit is 4 x channels table steps and a 0x50 slide has no fraction there.
    // VRC7 channels likewise, in F-number units: 02xx was dropped there (Byte-Sized Bop order 5 row 116, 0202 on four channels held the note).
    const expWave = (!!n163Ch || vrc7) && linear && ch >= 5;
    const vibCh = tonal || (fds && ch === 5) || expWave;
    /** Driver pitch units for `u` 1/128 semitone on note index `kn` of an FDS / N163 wave channel. */
    const expOffset = (kn: number, u: number): number => {
      if (n163Ch && expWave && n163PitchError(kn, u, n163Ch.build) > 3) lossy.add('N163 fine pitch, vibrato or slide between two driver steps: the nearest step is played, more than 3 cents off');
      return expOffsetOf(kn, u);
    };
    const expOffsetOf = (kn: number, u: number): number => (n163Ch && expWave ? n163PitchOffset(kn, u, n163Ch.build) : vrc7 ? vrc7PitchOffset(kn, u, m.tuning || 440) : fdsPitchOffset(kn, u, m.tuning || 440, clock));
    // tk: the Furnace engine tick that runs the row. Under a virtual tempo N/D the row counter steps N/D times per tick
    // (playback.cpp tempoAccum), so the row runs on the first tick whose count passes its start (rowEngTk, run tick by tick),
    // not round(t) (Bop pulse1 order 1 rows 64 -> 72 are 34 ticks apart, round(t) says 35). Per-tick state (vibratoPos) counts tk.
    // Per-note macro / vibrato / slide phase: the row's exact time t past the frame it lands on. A row exactly half a frame
    // early (infinity 200/150 row 13.5 on frame 14) still holds its first tick on that frame: -0.5 made tickAtFrame read the
    // next tick. tk * perTick - frame instead put Byte-Sized Bop (155/112, rows at 4.335...) a whole frame late: pulse1 166 -> 688.
    const rowPhase = (i: number): number => Math.max(seq[i].t - seq[i].frame, -0.5 + 1e-6);
    const seq: Array<{ cell?: FurnacePatternCell; frame: number; t: number; tk: number }> = [];
    for (let o = 0; o < endOrder; o++) for (let r = 0; r < orderLen[o]; r++) seq.push({ cell: cellAt(ch, o, r), frame: rowFrameAt(rowFrameT[o][r], halfDown), t: rowFrameT[o][r], tk: rowEngTk[o][r] });
    // The loop pass (orders loopOrder..end again, after the song end): rows played with the end-of-song state.
    const wholeShift = (d: number): boolean => Math.abs(d - Math.round(d)) < 1e-3;
    const n1 = seq.length, loopRi = orderLen.slice(0, loopOrder).reduce((a, b) => a + b, 0);
    for (let o = loopOrder; o < endOrder; o++) for (let r = 0; r < orderLen[o]; r++) { const t = loopFrameT[o][r]; seq.push({ cell: cellAt(ch, o, r), frame: rowFrameAt(t, halfDown), t, tk: loopEngTk[o][r] }); }
    // An EDxx note delay longer than its row: Furnace counts it on across the next rows (delayBehavior 2), the driver plays the note as
    // soon as the next row starts. Play it from the last empty row before it is due, with the ticks that are left
    // (Byte-Sized Bop order 8 row 96, rows of 4.3 ticks: ED05 and ED07 on VRC7 channels 3 and 4 came 1 and 3 frames early).
    // shortcut: a row with contents before the due tick keeps the old early note; Furnace plays that row first.
    if (ch !== DPCM_CH && Number(m.compatFlags?.delayBehavior ?? 2) === 2) for (let i = 0; i < seq.length; i++) {
      const cell = seq[i].cell, ed = cell?.effects.filter((e) => e.type === 0xed).pop()?.value ?? 0;
      if (!cell || ed <= 0) continue;
      const due = seq[i].tk + ed;
      let j = i;
      while (j + 1 < (i < n1 ? n1 : seq.length) && seq[j + 1].tk <= due && isEmptyCell(seq[j + 1].cell)) j++;
      if (j === i) continue;
      const left = due - seq[j].tk, rest = cell.effects.filter((e) => e.type !== 0xed);
      seq[j].cell = { ...cell, effects: left > 0 ? [...rest, { type: 0xed, value: left }] : rest };
      seq[i].cell = undefined;
      i = j;
    }
    // compat flag arpSpeedGlobal (every song before version 255): an E0xx on any channel sets the arpeggio speed of all of
    // them (playback.cpp 0xe0). Give this channel the E0xx of the row's last channel.
    if (ch !== DPCM_CH && m.compatFlags?.arpSpeedGlobal && seq.some((q) => q.cell?.effects.some((e) => e.type === 0x00 && e.value > 0))) {
      let i = 0;
      for (const from of [0, loopOrder]) for (let o = from; o < endOrder; o++) for (let r = 0; r < orderLen[o]; r++, i++) {
        const e0 = s.orders.flatMap((_, c) => cellAt(c, o, r)?.effects.filter((e) => e.type === 0xe0 && e.value > 0) ?? []).pop();
        if (e0) seq[i].cell = { ...(seq[i].cell ?? { note: -1, octave: 0, instrument: -1, volume: -1, effects: [] }), effects: [...(seq[i].cell?.effects ?? []), e0] };
      }
    }
    /** End of the pass row i belongs to: look-aheads stop there, as the first pass always did. */
    const lim = (i: number): number => (i < n1 ? n1 : seq.length);
    /** Frame of the row after row i; the last row of a pass ends where the song repeats. */
    const nextFrame = (i: number): number => (i + 1 < lim(i) ? seq[i + 1].frame : Math.ceil((i < n1 ? songEndT : loopEndT) - 0.5));
    /** Frames from row i to the next note on this channel (+600 when none follows in i's pass): the span a lossy row excuses. */
    const noteSpan = (i: number): { from: number; to: number } => {
      let j = i + 1;
      while (j < lim(i) && !(seq[j].cell && noteVal(seq[j].cell!) >= 0)) j++;
      return { from: seq[i].frame, to: j < lim(i) ? seq[j].frame : seq[i].frame + 600 };
    };
    /** Frames until the next note or slide effect on this channel (how long a slide runs). */
    const span = (i: number): number => Math.min(240, slideFrames(i));
    /** Frames until the next note or slide effect on this channel, uncapped; Infinity when none follows in this pass. */
    /** The row that ends row i's slide (a note or a slide effect), -1 when none in i's pass. */
    const slideEndRow = (i: number): number => {
      for (let j = i + 1; j < lim(i); j++) {
        const c = seq[j].cell;
        if (c && (noteVal(c) >= 0 || c.effects.some((e) => SLIDE_FX.has(e.type)))) return j;
      }
      return -1;
    };
    const slideFrames = (i: number): number => { const j = slideEndRow(i); return j < 0 ? Infinity : seq[j].frame - seq[i].frame; };
    /** Bytes of a relative pitch envelope (lead byte, one byte per step or 3 for a wide one, held 192, end 0 + loop pointer). */
    const relEnvBytes = (d: number[]): number => 4 + d.reduce((a, v) => a + (clampEnv(v) === v ? 1 : 3), 0);
    /**
     * Cut a slide's relative pitch steps (frame 0 = row i) at later row frames into envelopes of at most 250 bytes (the
     * engine indexes an envelope with an 8-bit pointer). Null when a piece does not fit or an ED delay shifts the frames.
     */
    const splitSlideEnv = (d: number[], i: number, delay: number): Array<{ ri: number; d: number[] }> | null => {
      if (relEnvBytes(d) <= 250) return [{ ri: i, d }];
      if (delay > 0) return null;
      const out: Array<{ ri: number; d: number[] }> = [];
      let at = 0, atRi = i, cut = -1, cutRi = -1;
      for (let j = i + 1; j <= lim(i); j++) {
        const fo = j < lim(i) ? Math.min(d.length, seq[j].frame - seq[i].frame) : d.length;
        if (fo <= at) continue;
        if (relEnvBytes(d.slice(at, fo)) <= 250) { cut = fo; cutRi = j; if (fo >= d.length) break; continue; }
        if (cut <= at) return null;
        out.push({ ri: atRi, d: d.slice(at, cut) }); at = cut; atRi = cutRi; j = cutRi;
        if (cut >= d.length) break;
      }
      if (at < d.length) { if (cut < d.length || relEnvBytes(d.slice(at)) > 250) return null; out.push({ ri: atRi, d: d.slice(at) }); }
      return out;
    };
    /** Frames until the next row that rebuilds the vibrato envelope (a note or a 04xy other than `xy`), capped at 240. */
    const vibSpan = (i: number, xy: number): number => {
      for (let j = i + 1; j < lim(i); j++) {
        const c = seq[j].cell;
        if (c && (noteVal(c) >= 0 || c.effects.some((e) => e.type === 0x04 && Math.max(0, e.value) !== xy))) return Math.min(240, seq[j].frame - seq[i].frame);
      }
      return 240;
    };
    const ev: number[] = []; // stream length after each event (note byte, wait byte, slide): the reference boundaries
    const flush = (): void => { if (empty > 0) { out.push(0x81 | ((empty - 1) << 1)); empty = 0; ev.push(out.length); } };
    // Next matching row per predicate (key), built once per channel: scanning ahead from every row made snap() O(rows^2)
    // (carve_your_own_path, 13 channels: about 6 s per conversion). nx[j] = first row >= j matching in j's pass, else the pass end.
    const nextRow = new Map<string, Int32Array>();
    const nextOf = (key: string, p: (c: FurnacePatternCell) => boolean): Int32Array => {
      let nx = nextRow.get(key);
      if (!nx) {
        nx = new Int32Array(seq.length);
        for (let j = seq.length - 1; j >= 0; j--) { const c = seq[j].cell, e = lim(j); nx[j] = c && p(c) ? j : j + 1 < e ? nx[j + 1] : e; }
        nextRow.set(key, nx);
      }
      return nx;
    };
    /** Whether state left after row i is read again in its pass: the first later row that `kills` it (overwrites it before
     *  any read) or `uses` it decides; the pass end counts as a read (the loop replays it). */
    const liveAfter = (i: number, key: string, use: (c: FurnacePatternCell) => boolean, kill: (c: FurnacePatternCell) => boolean): boolean => {
      const e = lim(i);
      if (i + 1 >= e) return true;
      const k = nextOf(`k:${key}`, kill)[i + 1];
      return k >= e || nextOf(`u:${key}`, use)[i + 1] < k;
    };
    const hasFx = (c: FurnacePatternCell, ...t: number[]): boolean => c.effects.some((e) => t.includes(e.type));
    const isNote = (c: FurnacePatternCell): boolean => { const v = noteVal(c); return v >= 0 && v < 253; };
    // The state after a row that can change later bytes or the driver's state (frames relative to the current row): two
    // rows with equal bytes and equal snapshots convert the rest of the pass alike. A field enters only while a later row
    // can read it; slFrame is the row frame after every row (relative 0), and first/hasNotes do not reach the stream.
    const snap = (): string => {
      const notePorta = (c: FurnacePatternCell): boolean => isNote(c) && hasFx(c, 0x03);
      // curNote: the slide/fine/vibrato source on rows without a note, and the 03xx porta start; a plain note replaces it.
      const noteLive = vibCh && liveAfter(ri, 'note', (c) => notePorta(c) || (!isNote(c) && hasFx(c, 0x00, 0x04, 0xe5, ...SLIDE_FX)), (c) => isNote(c) && !notePorta(c));
      // curIns: read by notes and by 00xy/04xy rebuilds (pitch macro); an instrument column replaces it first.
      const insLive = liveAfter(ri, 'ins', (c) => isNote(c) || hasFx(c, 0x00, 0x04), (c) => c.instrument >= 0);
      // vibratoPos: read by every vibrato rebuild; a note zeroes it (not under continuousVibrato or a keyed-on 03xx).
      const vibLive = vibCh && liveAfter(ri, 'vib', (c) => notePorta(c) || hasFx(c, 0x00, 0x04) || (isNote(c) && !!m.compatFlags?.continuousVibrato), (c) => isNote(c) && !notePorta(c) && !m.compatFlags?.continuousVibrato);
      // keyOff: a later note clears a running 00xy after a note off; a note off sets it again, a note with no arp running clears it.
      const offLive = noteLive || liveAfter(ri, `off${arpXY !== 0}`, (c) => (hasFx(c, 0x00) && !isNote(c)) || (isNote(c) && arpXY !== 0), (c) => { const v = noteVal(c); return v === 253 || v === 254 || (isNote(c) && arpXY === 0); });
      // slVol: the 0Axy slide's start volume; a volume column replaces it first.
      const slLive = slideOps.length > 0 || liveAfter(ri, 'sl', (c) => hasFx(c, 0x0a), (c) => c.volume >= 0);
      // furVol: read by notes (instrument key, bake, volume byte); a volume column replaces it first.
      const furLive = liveAfter(ri, 'fur', (c) => isNote(c) || (ch === 2 && hasFx(c, 0x19)), (c) => c.volume >= 0);
      const triLive = ch === 2 && triLin >= 0 && liveAfter(ri, 'tri', isNote, (c) => hasFx(c, 0x19));
      // bake/baked: read by a volume column on a row with no note; a note re-bakes first.
      const bakeLive = liveAfter(ri, 'bake', (c) => c.volume >= 0, (c) => isNote(c));
      return JSON.stringify([envMode, lenIdx, furLive ? furRaw : null, ch === 0 && !spdOut ? lastSpd : null,
        !bakeLive ? null : baked && bake ? [bake.vol, bake.vals, bake.held, Math.min(seq[ri].frame - bake.frame, bake.vals.length - 1)] : baked,
        slideOps, slLive ? slVol : null, slideOps.length ? slStep : null, lastIns, lastVol, empty,
        vibLive ? [vibPos, (vibXY & 15) > 0 ? seq[ri].tk - vibFrame : 0] : null, insLive ? curInsIdx : null, noteLive ? curNote : null,
        // slideEnv / envCarry stay out of this state: with them in, turtle_byte pulse2 instrument-9 arpeggios played a frame off (637, 9231).
        vibXY, vibOn, flatOn, arpXY, arpXY !== 0 ? arpAfter(seq[ri].tk - arpFrame) : null, arpSpd, arpOn, offLive ? keyOff : null, noteArp, fineRaw, fineSent, heldSlide, triLive ? triLin : null]);
    };
    // Song loop: Furnace keeps the end-of-song state (fine pitch, arp, vibrato, slides, volume) at the loop target, while
    // the stream's 0x42 jump replays first-pass bytes. Each channel converts the loop pass with the end-of-song state;
    // from the first row X of a run of rows whose bytes equal the first pass's, up to a row whose state after it equals
    // the first pass's too (or the song end), the copy is dropped and the loop jumps to the first pass's row X.
    const pass1: Array<{ at: number; sig: string; post: string }> = [];
    const resetLoop = (m.compatFlags?.loopModality ?? 2) !== 2;
    const saveSt = () => ({ envMode, lenIdx, triLin, furVol, furRaw, baked, bake, slideOps, slVol, slStep, slFrame, curIns, fdsMac, furDuty, dutyMac,
      vibPos, vibFrame, arpPos, arpWait, arpSpd, arpFrame, pendCut, dpcmHeld, curInsIdx, curNote, vibXY, slideEnv, envFine, envFp, envCarry, slideRem, ovr: ovr && { ...ovr }, arpXY, keyOff, noteArp, insArp, insArpAt,
      fineRaw, pmAt, heldSlide, portaLeft, fdsGain, hwSweep, hwLin, stuck, volRun, pcmMode });
    let p1St: ReturnType<typeof saveSt> | null = null;
    /** Restore a saveSt() state dF frames / dTk ticks / dT row times later. */
    const loadSt = (b: ReturnType<typeof saveSt>, dF: number, dTk: number, dT: number): void => {
      ({ envMode, lenIdx, triLin, furVol, furRaw, baked, dpcmHeld, slideOps, slVol, slStep, curIns, furDuty, vibPos, arpPos, arpWait, arpSpd, curInsIdx, curNote, vibXY,
        slideEnv, envFine, envFp, envCarry, slideRem, arpXY, keyOff, noteArp, insArp, fineRaw, heldSlide, portaLeft, fdsGain, hwSweep, hwLin, stuck, pcmMode } = b);
      volRun = b.volRun && { ...b.volRun, frame: b.volRun.frame + dF };
      slFrame = b.slFrame + dF; vibFrame = b.vibFrame + dTk; arpFrame = b.arpFrame + dTk; insArpAt = b.insArpAt + dF;
      pendCut = b.pendCut < 0 ? -1 : b.pendCut + dF;
      bake = b.bake && { ...b.bake, frame: b.bake.frame + dF };
      fdsMac = { ...b.fdsMac, frame: b.fdsMac.frame + dF };
      dutyMac = b.dutyMac && { ...b.dutyMac, t: b.dutyMac.t + dT };
      ovr = b.ovr && { ...b.ovr, at: b.ovr.at + dF };
      pmAt = b.pmAt && { ...b.pmAt, frame: b.pmAt.frame + dF };
    };
    type Mark = { at: number; ev: number; efx: number; pl: number; envs: number; ins: number; exp: number; lossy: Map<string, number> };
    /** The channel volume the first pass has at the loop target (row frame `at`), and its running slide. */
    const loopVolOps = (b: ReturnType<typeof saveSt>, at: number): number[] => {
      const top = saw ? 63 : 15, now = b.slVol + (b.slideOps.length ? b.slStep * (at - b.slFrame) / perTick : 0);
      const v = p1Vol >= 0 ? p1Vol : p1Slid ? Math.round(fds && ch === 5 ? now / 2 : now) : top;
      return [...volOp(Math.max(0, Math.min(top, v))), ...b.slideOps];
    };
    let ri = 0, loopTarget = -1, loopPassAt = 0, loopRowsAt = 0, p1Vol = -1, p1FdsC = 32, retry = false, run: (Mark & { to: number }) | null = null;
    const converge = (mk: Mark & { to: number }): void => {
      out.length = mk.at; ev.length = mk.ev; efx.length = mk.efx; pitchLossy.length = mk.pl; empty = 0;
      for (const [k, id] of envKey) if (id >= mk.envs) envKey.delete(k);
      envs.length = mk.envs;
      for (const [k, id] of insMap) if (id >= mk.ins) insMap.delete(k);
      for (const [k, id] of expMap) if (id >= mk.exp) expMap.delete(k);
      lossy.restore(mk.lossy);
      loopTarget = mk.to;
    };
    passes: for (let p = 0; p < (withLoop ? 2 * endOrder - loopOrder : endOrder); p++) {
      const pass2 = p >= endOrder, o = pass2 ? p - endOrder + loopOrder : p;
      // The loop target is entered with the end-of-song instrument, not the first pass's: send the instrument again.
      if (o === loopOrder) {
        // shortcut: a 0Axy running at the loop target on one pass only stays lossy (the loop pass does not compare it).
        if (pass2 && slideOps.join() !== loopSlide) lossy.add('volume slide 0Axy running on one pass of the loop target only');
        flush(); if (pass2 || !withLoop) loopPassAt = out.length; if (!pass2) loopSlide = slideOps.join(); lastIns = -1;
        // The driver enters the loop target from the song start and from the song end. When the volume caches differ
        // there, both passes restart from LAST_VOL_UNKNOWN (the next note or volume column sends 0x70), so they converge.
        // The FDS channel volume ($61, lastFdsC) is a second cache: The East enters order 4 at C 16 from the start, 32 from the end.
        if (!pass2) { p1Vol = lastVol; p1FdsC = lastFdsC; p1Slid = volSlid && lastVol === -1; }
        // lastVol -1 is both "nothing sent yet" and "left to a slide": a song that fades out at its end looped with the faded volume
        // (Rise pulse 1: 0A02 in order 55, its first note after the loop, frame 27073, has no volume column and was silent).
        const restoreVol = pass2 && resetLoop && !forceVol && p1Vol === -1 && (p1Slid || (volSlid && lastVol === -1));
        if (restoreVol) lastVol = p1Vol;
        if (pass2 && !forceVol && (lastVol !== p1Vol || lastFdsC !== p1FdsC)) { retry = true; break passes; }
        if (forceVol) { lastVol = LAST_VOL_UNKNOWN; lastFdsC = -1; }
        // loopModality 0/1: Furnace resets the chip at the song end and replays the song up to the loop target with the
        // register writes skipped (playback.cpp nextTick -> playSub(true), engine.cpp reset()), so the loop pass starts
        // with the first pass's channel state there. The driver keeps its end-of-song 15xx/16xx/13xy/19xx registers: set
        // them back, then convert the loop pass from the first pass's state (times moved by the pass offset).
        if (resetLoop && !pass2) p1St = saveSt();
        else if (resetLoop && p1St) {
          const b = p1St;
          if (ch < DPCM_CH && ch !== 2 && (b.envMode !== envMode || b.lenIdx !== lenIdx)) {
            out.push(0x5f, (b.envMode << 4) | (b.lenIdx !== lenIdx || (ch === NOISE_CH && b.envMode !== envMode) ? 1 : 0), b.lenIdx << 3);
          }
          if (ch < 2 && b.hwSweep !== hwSweep) out.push(0x60, b.hwSweep);
          if (ch === 2 && b.hwLin !== hwLin) out.push(0x60, b.hwLin);
          if (ch === DPCM_CH) out.push(...CHIP_RESET);
          loadSt(b, seq[ri].frame - seq[loopRi].frame, seq[ri].tk - seq[loopRi].tk, seq[ri].t - seq[loopRi].t);
          // A volume op ends the driver's slide, so one that runs at the loop target is sent again.
          if (restoreVol) out.push(...loopVolOps(b, seq[loopRi].frame));
        }
        if (pass2) loopRowsAt = out.length;
      }
      for (let r = 0; r < orderLen[o]; r++, ri++) {
        const q = pass2 ? pass1[ri - n1 + loopRi] : null;
        if (q && q.at >= 0) {
          flush(); // a first-pass row on an event boundary can be jumped to: start the loop-pass copy on one too
          run ??= { at: out.length, ev: ev.length, efx: efx.length, pl: pitchLossy.length, envs: envs.length, ins: insMap.size, exp: expMap.size, lossy: lossy.save(), to: q.at };
        }
        const startEmpty = empty, startAt = out.length, startEfx = efx.length;
        const cell = seq[ri].cell;
        const ops: Array<number | { env: number }> = [];
        const insOps: number[] = [];
        const tail: Array<number | { env: number }> = [];
        let delay = 0, noAttack = false, envTo = 0, landed = 0, pidSlideTo = 0, slide: number[] | null = null, rowByte: number[] | null = null;
        const arpWas = insArpAt, insArpWas: { vals: number[]; loop: number } | null = insArp, insWas = curInsIdx;
        if (saw && o === 0 && r === 0) { ops.push(...volOp(63)); lastVol = 63; } // the player starts the volume track at 15 / 15, 60 for the saw
        if (ch === 0) {
          const sp = (pass2 ? spdByte2 : spdByte)[o][r];
          const sb = spdOut ? spdOut[o][r] : sp !== lastSpd || (o === loopOrder && r === 0) ? sp : -1;
          if (sb >= 0) { ops.push(0x46, Math.min(255, sb)); lastSpd = sp; }
        }
        // Furnace EDxx postpones the channel's whole row (playback.cpp processRow after rowDelay), and the engine's 0x47 stops
        // reading the row until the delay ends, so every op after this point goes behind 0x47 (Bop pulse1 order 4 row 47:
        // a 0x49 before it restarted the old note's vibrato during the delay). Speed / saw shift above are global, kept first.
        const delayAt = ops.length, carriedCut = pendCut;
        // Furnace stops a running 0Axy once the volume passes its maximum or drops below 0 (playback.cpp, unless noVolSlideReset).
        // The volume stays at the limit it reached: left under 0 it hid the end of the next slide, which then faded a later
        // note (Rise order 33 repeats 0A04, order 38 plays at v15).
        if (slideOps.length) {
          slVol += slStep * (seq[ri].frame - slFrame) / perTick;
          if (slVol > volMax(ch) || slVol < 0) {
            slVol = Math.max(0, Math.min(volMax(ch), slVol));
            if (!m.compatFlags?.noVolSlideReset) slideOps = [];
          }
        }
        slFrame = seq[ri].frame;
        if (cell) {
          if (cell.instrument >= 0) { curIns = m.instruments[cell.instrument]; curInsIdx = cell.instrument; }
          // Furnace steps vibratoPos by the rate each tick (a new note zeroes it unless continuousVibrato) while the depth is above 0; the elapsed ticks run with the previous 04xy.
          if ((vibXY & 15) > 0) vibPos = (vibPos + (vibXY >> 4) * (seq[ri].tk - vibFrame)) & 63;
          vibFrame = seq[ri].tk;
          if (arpXY !== 0) [arpPos, arpWait] = arpAfter(seq[ri].tk - arpFrame);
          arpFrame = seq[ri].tk;
          if (m.compatFlags?.rowResetsArpPos) arpPos = 0;
          // The loop target is entered again with the end-of-song state: its effects are sent there even when they match the first pass.
          const atLoop = o === loopOrder && r === 0;
          if (atLoop) { fineSent = NaN; vibOn = -2; arpOn = -2; fsDuty = -1; } // -2 / -1: override state unknown, sent either way (the loop pass enters with the duty the song end left)
          let ovrBefore: number | null = null; // the engine's pitch offset before this row replaced the override
          let lenHere = false, fxChanged = false, fineHere = false, slideFx = 0, slideVal = 0, volSlide: number | null = null, cutTicks = 0, retrig = 0, modeStart = false;
          const envMode0 = envMode;
          let hwHere = false;
          for (const e of cell.effects) {
            if (e.type < 0) continue;
            const t = e.type, v = Math.max(0, e.value); // an effect with no value byte plays as xx = 00 (Furnace playback.cpp)
            if (speedFx.has(t)) continue; // speed rows are written per row on channel 0 from rowSpeed
            else if ((t === 0x15 || t === 0x16) && ch < DPCM_CH && ch !== 2) { hwHere = true; if (t === 0x15) envMode = v & 3; else { lenIdx = v & 0x1f; lenHere = true; } }
            else if (t === 0x12 && ((ch < DPCM_CH && ch !== 2) || (mmc5 && ch >= 5))) { ops.push(0x4f, v & 3); furDuty = fsDuty = v & 3; dutyMac = null; }
            else if (t === 0x0b || t === 0x0d || t === 0xfd || t === 0xfe) continue; // global, handled (or reported) in the row scans
            else if (t === 0x20 && ch === DPCM_CH && noteVal(cell) >= 0 && noteVal(cell) < 253) continue; // 20xx with a note: rate of that note (dpcmNote)
            else if (t === 0x00 && ch !== DPCM_CH) { if (v !== arpXY || atLoop) fxChanged = true; arpXY = v; }
            else if (t === 0xe0 && ch !== DPCM_CH) { if (v > 0 && v !== arpSpd) { arpSpd = v; if (arpXY !== 0) fxChanged = true; } }
            else if (t === 0x04 && vibCh) { if (v !== vibXY || atLoop) fxChanged = true; vibXY = v; }
            else if (SLIDE_FX.has(t) && (tonal || expWave || (fdsSlideCh && t !== 0x01 && t !== 0x02))) { slideFx = t; slideVal = v; }
            else if (SLIDE_FX.has(t) && fds && ch === 5 && v > 0) lossy.add('FDS 01/02 slide not converted');
            else if (t === 0xe5 && (tonal || expWave)) { fineRaw = v; fineHere = true; }
            // volSlide = Furnace chan.volSpeed (1/256 volume per tick, playback.cpp): 0Axy y wins over x; F3xx / F4xx are 64 times finer.
            else if (t === 0x0a && ch !== DPCM_CH && ch !== 2) volSlide = v & 15 ? -(v & 15) * 64 : (v >> 4) * 64;
            else if ((t === 0xf3 || t === 0xf4) && ch !== DPCM_CH && ch !== 2) volSlide = t === 0xf3 ? v : -v;
            else if (t === 0xec) cutTicks = v; // DPCM too: the engine cut stops the sample (famistudio_sample_stop on chn 4)
            else if (t === 0xed && ch !== DPCM_CH) delay = v;
            else if (t === 0x0c) retrig = v;
            // 11xx: nes.cpp:737 DIV_CMD_NES_DMC writes $4011 = xx & 0x7f at once, from any channel (chip-wide register).
            // FamiStudio's delta-counter opcode $52 with bit 7 set writes it the same frame (famistudio_ca65.s @opcode_dmc_counter).
            else if (t === 0x11) ops.push(0x52, 0x80 | (v & 0x7f));
            else if (t === 0x12 && vrc6 && (ch === 5 || ch === 6)) ops.push(0x4f, v & 7); // VRC6 duty 0-7
            // 13xy/14xy pulse sweep -> $4001/$4005 and 19xx triangle linear counter -> $4008: opcode $60 (engine DEViLBOX patch),
            // byte = Furnace's register value (nes.cpp DIV_CMD_NES_SWEEP: 13 = 0x88|xy, 14 = 0x80|xy, xy 0 = 0x08 off).
            else if ((t === 0x13 || t === 0x14) && ch < 2) ops.push(0x60, hwSweep = v === 0 ? 0x08 : (t === 0x13 ? 0x88 : 0x80) | (v & 0x77));
            // nes.cpp:727-735: 19xx writes $4008 = (outVol ? linearCount : 0) and rewrites $400B (reload), so at volume 0 the
            // triangle stops until a note-on writes linearCount again (:607; a note on the 19xx row runs after it and sounds).
            // The engine keeps the triangle at volume 0 (see the volume column), so send $80 (silent: halt, reload 0) and hand
            // the engine the real value on the next note (triLin).
            else if (t === 0x19 && ch === 2) {
              const silent = !isNote(cell) && (cell.volume >= 0 ? cell.volume : furVol) === 0;
              ops.push(0x60, hwLin = silent ? 0x80 : v & 0xff);
              triLin = silent ? v & 0xff : -1;
            }
            // nes.cpp:740 DIV_CMD_SAMPLE_MODE: 18xx sets dpcmMode = xx and restarts the DMC on one byte at $C000, rate 0, no loop,
            // $4011 untouched; the channel stays "playing" until the next note or note off (emitted below as a mapping, MODE_START).
            else if (t === 0x18 && ch === DPCM_CH) { pcmMode = v === 0; modeStart = true; }
            else lossy.add(`effect ${t.toString(16).toUpperCase().padStart(2, '0')}${ch === DPCM_CH ? ' on DPCM' : ch === NOISE_CH ? ' on noise' : ''}`);
          }
          const nv = noteVal(cell);
          let n = 0, nReal = NaN, nBent = false; // nReal: the note before the C-1..B-8 clamp (NaN = not clamped; 0 is a real clamped note)
          // Furnace clears a running 00xy arp when a note follows a note off or release (playback.cpp: keyOffAffectsArp is
          // true for NES and VRC6); a 00xy on the note's own row is applied after that and wins.
          const keyOnBefore = !keyOff && curNote > 0; // Furnace chan.keyOn before this row (note off / release clear it)
          if (nv === 253 || nv === 254) keyOff = true;
          else if (nv >= 0 && ch !== DPCM_CH) {
            if (keyOff && arpXY !== 0 && !cell.effects.some((e) => e.type === 0x00)) { arpXY = 0; fxChanged = true; }
            keyOff = false;
          }
          // nes.cpp NOTE_OFF writes $4015 = $0F in DPCM mode only: with nothing held in PCM mode there is nothing to stop, so the
          // chip reset of the loop keeps its $1F on that row. Songs without the reset can enter the loop target with a sample held.
          if (nv === 253) { if (!(ch === DPCM_CH && resetLoop && pcmMode && dpcmHeld === 0)) rowByte = [0x00]; dpcmHeld = 0; }
          // DPCM release: nes.cpp NOTE_OFF_ENV / ENV_RELEASE only release macros; the sample keeps playing (only NOTE_OFF stops it).
          else if (nv === 254 || nv === 255) {
            if (ch !== DPCM_CH) {
              rowByte = [0x45];
              const mac = curIns?.macros.find((x) => x.code === MACRO_VOL && x.length > 0);
              let j = ri - 1;
              while (j >= 0 && !(seq[j].cell && isNote(seq[j].cell!) && !seq[j].cell!.effects.some((e) => e.type === 0x03))) j--;
              if (mac && j >= 0 && adsrReleaseLost(mac, m.version, Math.round(seq[ri].tk - seq[j].tk))) lossy.add('note release while a volume ADSR is still moving (its release phase is not played from that level)');
            }
          }
          else if (nv >= 0) {
            hasNotes = true;
            if (first < 0) { first = nv; firstFrame = seq[ri].frame; }
            if (ch === DPCM_CH) {
              const fx20 = cell.effects.find((e) => e.type === 0x20);
              const b = dpcmNote(curIns, nv, fx20 ? Math.max(0, fx20.value) & 15 : -1);
              rowByte = b > 0 ? [b] : null;
              dpcmHeld = b > 0 ? b : 0;
              // shortcut: Furnace runs 18xx after the note's key-on (1-byte restart wins); kept as the note. Model it if a song needs it.
              if (modeStart) lossy.add('18xx on a DPCM note row');
            } else {
              // A note under C-0 keeps its true value: Furnace plays it (period clamped to 2047, arp steps from it: B-(-1) + 12 =
              // B-0, measured 1698), the driver has no index under 1, so it goes through the clamp below as lossy.
              n = ch === NOISE_CH ? noiseNote(nv, properNoise) : Math.min(nv, convertFurnaceNoteValue(cell)) - NOTE_OFFSET + (fds && ch === 5 ? FDS_NOTE_SHIFT : 0);
              if (n163Comp && ch >= 5) {
                const shift = n163Shift(curIns);
                n += Math.round(shift);
                if (!Number.isInteger(shift)) lossy.add('N163 wave length not a power of two with length compensation (nearest semitone)');
              }
              if (fds && ch === 5 && n > FDS_TOP_NOTE && n <= 96) lossy.add('FDS note above the 12-bit period range (table index 93)');
              // The driver plays note + arp step (famistudio_ca65.s, unchecked 8-bit add before the note table): a note past B-8
              // whose instrument arp (relative, no delay) brings every step back into the table is kept, not clamped first
              // (The East FDS order 11 row 76: C-6 + 24 = 97, Cool Bass arp -24 -> 73 = 1226; clamped to 96 it played 1157).
              const arpIn = curIns?.macros.find((x) => x.code === MACRO_ARP && x.length > 0);
              const arpLands = ch !== NOISE_CH && n > 96 && n <= 255 && !!arpIn && arpIn.delay === 0
                && arpIn.data.slice(0, arpIn.length).every((v) => !arpIsFixed(v) && n + v >= 1 && n + v <= 96);
              if ((n < 1 || n > 96) && !arpLands) { nReal = n; n = Math.max(1, Math.min(96, n)); }
              // fds.cpp:252-255 writes $4084 = (depth ? 0x80 : 0) | 0x40 | depth: depth 0 keeps the sweep gain the last deeper
              // instrument set (puNES core, default fdsCore 0, never clocks envelopes: no $408A write) and the mod unit runs on
              // speed; the player halts the mod at depth 0, so hand it the held gain with the 0x58 depth override (kept on attack).
              // shortcut: NSFPlay core (fdsCore 1) ramps the gain to 32 instead; exported as the puNES result.
              if (fds && ch === 5 && curIns?.fds) {
                const fm = curIns.fds;
                if (fm.modDepth & 63) fdsGain = fm.modDepth & 63;
                else if (fdsGain && fm.modSpeed & 0xfff) ops.push(0x58, fdsGain);
              }
              rowByte = n >= 13 && n <= 75 ? [n - 12] : [0x40, n];
              if (ch === 2 && triLin >= 0 && !hasFx(cell, 0x19)) { ops.push(0x60, hwLin = triLin); triLin = -1; }
            }
          }
          // 18xx without a note (alone or after the row's note off, which Furnace dispatches before effects): the 1-byte $C000 start.
          if (modeStart && ch === DPCM_CH && !(nv >= 0 && nv < 253)) {
            const key = `${MODE_START}_0_-1`;
            if (!dpcmMap.has(key) && dpcmList.length < 63) { dpcmMap.set(key, dpcmList.length); dpcmList.push({ sample: MODE_START, pitch: 0, delta: -1 }); }
            if (dpcmMap.has(key)) rowByte = [1 + dpcmMap.get(key)!]; else lossy.add('DPCM mappings past 63');
          }
          // 0Cxx retrigger (playback.cpp:1304-1311 arms it, :2299-2307 fires DIV_CMD_NOTE_ON with DIV_NOTE_NULL on the row's
          // tick 0 and every xx ticks, :942-944 clears it at the next row): the held note's macros restart, its pitch stays.
          // Exported as an attack of the held note on this row (infinity pulse2 order 20 row 15: 0C FF before a 03 porta).
          // shortcut: an attack sounds the note's base pitch, so a retrigger during a running slide jumps; repeats inside the row are dropped.
          else if (retrig > 0 && keyOnBefore && nv < 0 && ch !== DPCM_CH) {
            n = curNote;
            rowByte = n >= 13 && n <= 75 ? [n - 12] : [0x40, n];
            if (seq[ri + 1] && retrig < seq[ri + 1].tk - seq[ri].tk) lossy.add('0Cxx retrigger faster than the row (repeats dropped)');
          }
          // DPCM: nes.cpp NOTE_ON with DIV_NOTE_NULL restarts the held sample ($4015 off, $4010/$4012/$4013, $4015 on); the
          // driver's note byte does the same (famistudio_music_sample_play).
          else if (retrig > 0 && nv < 0 && ch === DPCM_CH && dpcmHeld > 0) {
            rowByte = [dpcmHeld];
            if (seq[ri + 1] && retrig < seq[ri + 1].tk - seq[ri].tk) lossy.add('0Cxx retrigger faster than the row on DPCM (repeats dropped)');
          }
          // 15xx/16xx: opcode $5f (engine DEViLBOX patch) sets the channel's envMode (bits 4-5 of $4000/$400C) and length index
          // (bits 3-7 of $4003/$400F). Force bit = nes.cpp: 16xx sets prevFreq=-1 (:720), noise 15xx sets freqChanged (:709).
          if (hwHere) ops.push(0x5f, (envMode << 4) | (lenHere || (ch === NOISE_CH && envMode !== envMode0) ? 1 : 0), lenIdx << 3);
          // On a channel that has played no note yet, 01xx/02xx does not reach the first note: its note is still -1, which has
          // DIV_NOTE_RAW_FLAG set, so Furnace takes a raw target (playback.cpp 0x01/0x02; turtle_byte pulse2 order 1 row 31).
          if (slideFx) heldSlide = (slideFx === 0x01 || slideFx === 0x02) && slideVal > 0 && (n > 0 || curNote > 0) ? [slideFx, slideVal] : null;
          else if (n > 0 && heldSlide && withHeld) [slideFx, slideVal] = heldSlide;
          // A note with no slide effect while a 03 is still short of its target: Furnace keeps the porta and slides from the
          // reached pitch to the new note (carve_your_own_path triangle pattern 1 rows 12-13: B-4 G-5 0308, then A-5).
          const portaFrom = !slideFx && n > 0 && portaLeft ? portaLeft[0] : 0;
          if (portaFrom) [slideFx, slideVal] = [0x03, portaLeft![1]];
          const portaRuns = !!portaLeft;
          if (n > 0 || slideFx) portaLeft = null;
          // A 03 to a new note: Furnace slides without a note-on, so the instrument macros run on from where they are, unless
          // resetMacroOnPorta restarts them (oby1_ingame pulse2 order 10 row 30: duty macro back at step 0), then the slide attacks.
          const portaNote = slideFx === 0x03 && n > 0 && curNote > 0 && n !== (portaFrom || curNote) && slideVal > 0;
          const macRst = portaNote && m.compatFlags?.resetMacroOnPorta === true;
          // A 03 to the note the last slide reached (or rounded to, slideRem units off): Furnace only sets the porta target again
          // (playback.cpp "change the portamento target"), no note-on, so the macros run on (Famitune1 VRC6 pulse 2 order 4 row 12:
          // 0312 to the D#4 half a semitone past 0106; an attack played volume 10 where Furnace holds 7).
          // buggyPortaAfterSlide starts no porta on an unchanged pattern note: kept as an attack.
          const portaHeld = slideFx === 0x03 && n > 0 && n === curNote && slideVal > 0 && keyOnBefore && !portaRuns && Number.isNaN(nReal)
            && curInsIdx === insWas && !m.compatFlags?.resetMacroOnPorta && !m.compatFlags?.buggyPortaAfterSlide;
          const heldLands = portaHeld && Math.abs(slideRem) <= slideVal * slideUnit; // the first porta tick covers the rest
          const src = n > 0 ? n : curNote;
          const rem = n > 0 ? 0 : slideRem; // a note sets the pitch to the note
          if (n > 0 || slideFx) slideRem = 0;
          // Fine pitch (E5xx, 80 = centre): Furnace chan.pitch = xx - 0x80, in 1/128 semitone with linear pitch (calcFreq:
          // round(period at base + pitch) - 1), else raw period units subtracted; sent as the period offset from the note's table entry.
          if ((tonal || expWave) && (fineHere || (n > 0 && fineRaw !== 128) || fineSent !== 0)) { // fineSent NaN: loop target, offset unknown
            const fp = fineRaw - 128, sn = src || 46;
            const fineOf = (f: number): number => clamp8(expWave ? expOffset(sn, f) : linear ? perClamped(sn, f) - pulsePeriod(sn) : -f);
            // A running slide envelope's steps are absolute periods less the fine offset sent when it was built (envelope
            // `base`), so only a fine change moves it, by that change at the reached pitch: re-sending the fine for the
            // reached note on a later no-note row moved the rest of the slide (oby1_ingame pulse1 order 4 row 3: E590, 0280
            // from note 24, fine -7 for note 23 played 863 for Furnace's 864; carve_your_own_path pulse2 frame 11788: a
            // chained slide built on fine -2 got the start note's -1).
            const fine = n === 0 && !slideFx && vibOn >= 0 && vibOn === slideEnv ? clamp8(envFine + fineOf(fp) - fineOf(envFp)) : fineOf(fp);
            if (fine !== fineSent) { ops.push(0x4e, fine & 0xff); fineSent = fine; }
          }
          // Arpeggio: effect 00xy wins; else a per-note override of the instrument arp macro when FamiStudio's relative
          // steps would not land on Furnace's note: fixed-note steps (pinned to the flat note value), and every noise arp
          // (Furnace's noise period comes from noiseNote, not from note & 15 alone).
          if (n > 0 && ch !== DPCM_CH) {
            const arpMac = curIns?.macros.find((x) => x.code === MACRO_ARP && x.length > 0);
            const fixed = !!arpMac && arpMac.data.slice(0, arpMac.length).some(arpIsFixed);
            const target = (v: number): number => (arpIsFixed(v) ? arpFixedNote(v) : nv + v);
            // The driver indexes its 97-entry note table with note + arp unchecked (famistudio_ca65.s "apply arpeggio"):
            // a step past C-1..B-8 reads the MSB table or beyond and plays a garbage high period, so such notes get an
            // override clamped to the table (entries below A-1 hold 2047, Furnace's saturated period).
            // A clamped note (nReal) keeps its own steps: B-(-1) sent as C-1 with arp +12 plays index 12, not 13 (turtle_byte pulse 2 order 20 row 48).
            const nAt = Number.isNaN(nReal) ? n : nReal;
            const inTable = (v: number): number => Math.max(1, Math.min(96, nAt + target(v) - nv)) - n;
            const outside = !!arpMac && ch !== NOISE_CH && arpMac.data.slice(0, arpMac.length).some((v) => inTable(v) !== target(v) - nv);
            if (outside && arpMac.data.slice(0, arpMac.length).some((v) => nAt + target(v) - nv > 96)) lossy.add('arp step above B-8 (clamped)');
            // The override restarts at the note's attack, so it is resampled at the note's own sub-frame phase (like insArp below).
            const arpPh = notePhase(rowPhase(ri) + delay * perTick - Math.round(delay * perTick));
            // The instrument's own arp envelope is resampled at phase 0: a note starting off the frame grid (50 Hz song, ph != 0)
            // shows other ticks per frame, so it gets the override too (turtle_byte triangle kick, ph 0.2: hold at frames 1-2, not 2-3).
            // An instrument that kept its start-phase copies (phaseKey) already plays this note's phase; only one dropped to its
            // phase-0 copy (256-instrument cap) needs the per-note override, which costs stream bytes and splits shared rows.
            const phaseDiffers = !!arpMac && ch === 2 && macroRate !== 1 && arpPh !== 0 && withPhaseArp && noPhase.has(curInsIdx >= 0 ? curInsIdx : 0)
              && JSON.stringify(macroFrames(arpMac, 'arp', new Lossy(), inTable, macroRate, m.version, 0))
                !== JSON.stringify(macroFrames(arpMac, 'arp', new Lossy(), inTable, macroRate, m.version, arpPh));
            // Noise with a pitch macro: Furnace adds pitch2 to the noise position (noiseArpPitchTicks), so the override carries
            // both macros tick by tick (infinity_lp0 Hat, pitch -15/31: period 5/7, not the arp's 6/6). Relative pitch
            // accumulates per tick and is not folded. shortcut: relative-mode noise pitch macros stay dropped; fold them when a song needs it.
            const pitchMac = ch === NOISE_CH ? curIns?.macros.find((x) => x.code === MACRO_PITCH && x.length > 0) : undefined;
            if (pitchMac && (pitchMac.mode & 1) === 1) lossy.add('relative pitch macro on noise (FamiStudio has no noise pitch envelope)');
            const noisePitch = pitchMac && (pitchMac.mode & 1) === 0 ? noiseArpPitchTicks(arpMac, pitchMac, m.version) : null;
            const arpProbe = new Lossy();
            if (arpMac) macroFrames(arpMac, 'arp', arpProbe, undefined, macroRate, m.version, arpPh);
            noteArp = noisePitch
              ? macroEnvelope({ code: MACRO_ARP, type: 0, mode: 0, delay: 0, speed: 1, release: -1, loop: noisePitch.loop, length: noisePitch.vals.length, data: noisePitch.vals.map((_, i) => i) },
                'arp', arpProbe, (i) => noiseNote(target(noisePitch.vals[i][0]) + noisePitch.vals[i][1], properNoise) - n, macroRate, m.version, arpPh)
              : !arpMac || (!fixed && !outside && ch !== NOISE_CH && !phaseDiffers) ? null
              : macroEnvelope(arpMac, 'arp', arpProbe, ch === NOISE_CH ? (v) => noiseNote(target(v), properNoise) - n : inTable, macroRate, m.version, arpPh);
            // The steps the driver plays: the override above (phase 0), else the instrument copy at this note's start phase.
            // FDS too: the driver applies the arp to the note index before the FDS table, so vibrato offsets follow it.
            insArp = arpMac && vibCh ? macroFrames(arpMac, 'arp', new Lossy(), inTable, macroRate, m.version, noteArp ? 0 : arpPh) : null;
            insArpAt = seq[ri].frame + (delay > 0 ? Math.round(delay * perTick) : 0);
            // The driver's arp envelope (instrument or note override) stops 240 frames into the note and holds its last step:
            // mark the rest of the note, up to the next note in this pass (Byte-Sized Bop pulse1 loop pass, 113 notes).
            if (lossy.takeAllBut(arpProbe, ARP_CUT)) {
              let j = ri + 1;
              while (j < lim(ri) && !(seq[j].cell && noteVal(seq[j].cell!) >= 0)) j++;
              pitchLossy.push({ ch, from: insArpAt + 240, to: j < lim(ri) ? seq[j].frame : insArpAt + 840 });
            }
          }
          // 00xy arp frames. Frame-exact: frame f plays step floor(f * ticksPerFrame) % 3, looped over the shortest frame count
          // that holds a whole number of 3-tick cycles (45 frames at 56 Hz); a rounded per-tick frame count drifts a step per cycle.
          // A note plays its own pitch until the next stage is due, so its first frames can differ from the cycle.
          const arp00 = (): { vals: number[]; loop: number } => {
            const steps = [0, arpXY >> 4, arpXY & 15], cyc = 3 * arpSpd;
            let len = 3 * Math.max(1, Math.round(arpSpd * perTick));
            for (let L = 1; L <= 240; L++) if (Math.abs(((L * macroRate) / cyc) - Math.round((L * macroRate) / cyc)) < 1e-6) { len = L; break; }
            // Counted from the row's exact time like the vibrato below: a row off the frame grid (56 Hz) holds its tick on another frame.
            const ph = rowPhase(ri);
            let pre = 0;
            if (n > 0) while (tickAtFrame(pre, macroRate, ph) < arpWait) pre++;
            return { vals: Array.from({ length: pre + len }, (_, f) => f < pre ? 0 : steps[(Math.floor((tickAtFrame(f, macroRate, ph) - arpWait) / arpSpd) + arpPos + 3) % 3]), loop: pre };
          };
          // Vibrato (04xy): looping absolute pitch envelope, a sine over 64/x ticks. Depth y is y/16 semitone in linear
          // pitch (measured with furnace -vgmout), so the amplitude in period units follows the playing note.
          // Without vibrato, a linear-pitch instrument pitch macro (value v = v/128 semitone up) goes through the same
          // override, scaled to the note: FamiStudio pitch envelopes add period units (positive = lower), note-independent.
          // Furnace zeroes vibratoPos only when the note is committed (playback.cpp "commit note on"); a 03xx (xx > 0) on a
          // keyed-on channel clears doNote ("if (chan[i].keyOn) chan[i].doNote=false"), so a porta target keeps the phase.
          // The driver agrees: a 0x43 no-attack note leaves the pitch envelope running (only an attack or 0x49 restarts it).
          const porta03 = slideFx === 0x03 && slideVal > 0;
          if (n > 0 && m.compatFlags?.resetArpPhaseOnNewNote) arpPos = 0;
          if (n > 0 && !m.compatFlags?.continuousVibrato && !(keyOnBefore && porta03)) vibPos = 0;
          // An E5xx on a no-note row under a running instrument arp moves every arp step's fine offset (turtle_byte pulse2
          // order 12 row 1, E578 under arp [0 4 7 12]: 169, Furnace 168): rebuild the arp-step pitch envelope at the arp's phase.
          const fineUnderArp = n === 0 && fineHere && arpXY === 0 && !!insArp && !slideFx && (slideEnv < 0 || vibOn !== slideEnv)
            && !((vibXY >> 4) && (vibXY & 15)) && !curIns?.macros.some((mc) => mc.code === MACRO_PITCH && mc.length > 0);
          /** No pitch effect between row `from` and the next note. */
          const pitchFxFree = (from = ri): boolean => {
            for (let j = from + 1; j < lim(ri); j++) {
              const c = seq[j].cell;
              if (!c) continue;
              if (noteVal(c) >= 0) return true;
              if (c.effects.some((e) => [0x00, 0x01, 0x02, 0x03, 0x04, 0xe1, 0xe2, 0xe5].includes(e.type))) return false;
            }
            return true;
          };
          // 01xx / 02xx under the pitch macro of a VRC7 / N163 instrument: Furnace adds slide and macro in 1/128 semitone and rounds
          // once (calcFreq), so both go in one envelope on the note the driver plays, from the note row or from a later row without a
          // note. A 0x50 slide there replaced the macro and ran at a constant step. The row that ends the slide may be a stop (0100).
          // shortcut: not under an arpeggio, vibrato or note delay, after another slide on the same note, or for a slide over 240 frames
          // (the 0x50 slide stays, listed as lossy); upgrade if a song shows it.
          const macSlide = ((): { to: number; rem: number; atLimit: boolean; u: (f: number) => number } | null => {
            const dir = slideFx === 0x01 ? 1 : slideFx === 0x02 ? -1 : 0;
            if (!expWave || !linear || !dir || slideVal <= 0 || src <= 0 || delay > 0 || arpXY !== 0 || ((vibXY >> 4) && (vibXY & 15)) || insArp?.vals.some((v) => v !== 0)
              || !curIns?.macros.some((mc) => mc.code === MACRO_PITCH && mc.length > 0)) return null;
            if (n === 0 && (noteVal(cell) >= 0 || keyOff || !ovr || vibOn < 0 || pmAt?.note !== curNote || rem !== 0)) return null;
            const end = slideEndRow(ri), stop = end >= 0 && noteVal(seq[end].cell!) < 0;
            if (stop && seq[end].cell!.effects.some((e) => (SLIDE_FX.has(e.type) && (e.type > 0x03 || e.value > 0)) || e.type === 0x00 || e.type === 0x04 || e.type === 0xe5)) return null;
            if (!pitchFxFree(stop ? end : ri)) return null;
            const limSl = m.compatFlags?.limitSlides === true, total = (dir > 0 ? (limSl ? 97 : 120) - src : src - (limSl ? 1 : -59)) * 128;
            const units = slideVal * slideUnit, endTk = end < 0 ? Infinity : seq[end].tk - seq[ri].tk;
            if (total <= 0 || Math.min(slideFrames(ri), total / (units * macroRate)) > 239) return null;
            const reached = Math.min(total, units * endTk), to = Math.max(1, Math.min(96, src + dir * Math.max(1, Math.round(reached / 128))));
            return { to, rem: dir * reached - (to - src) * 128, atLimit: reached >= total, u: (f) => dir * Math.min(total, units * Math.min(tickAtFrame(f, macroRate, rowPhase(ri)) + 1, endTk)) };
          })();
          if (vibCh && (fxChanged || n > 0 || fineUnderArp || macSlide)) {
            // Speed is exact (a snapped speed changes the vibrato rate audibly); identical rounded envelopes share one id.
            const x = vibXY >> 4, y = vibXY & 15;
            let pidBase = 0, pid = -1, vib: number[] | null = null, vibU: number[] = [], vibLen1 = 0, pidEnv: { v: { vals: number[]; loop: number; rel: boolean } | null } = { v: null }; // holder: set inside pitchPid, so TS must not narrow it to null
            const pitchPid = (vals: number[], loop: number, rel = false): number => { pidEnv.v = { vals, loop, rel }; return envId(encodeEnvelope(vals, loop, -1, 'pitch', rel)); };
            if (x > 0 && y > 0) {
              // Furnace steps a 64-entry sine x per tick and has stepped once on the note tick: loop the whole cycle set
              // (64/gcd(x,64) ticks) so a rate like 64/6 does not drift.
              const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
              // Off 60 Hz a cycle is not whole frames (Famitune1 56 Hz: 32 ticks = 34.29 frames; looped at 34 the phase slipped
              // 0.29 frame per loop). Each step is exact from the row's time, so unroll whole cycles up to the next rebuild (note
              // or 04xy): the loop point is never reached. Past 240 frames take the k (k * cycle <= 240) that slips least per frame.
              // Unrolling only as far as the note holds keeps short notes at one cycle (a blanket 240-frame unroll passed the song-data cap).
              const cyc = 64 / gcd(x, 64) * perTick, D = vibSpan(ri, vibXY);
              let k = Math.max(1, Math.ceil(D / cyc - 1e-6));
              if (k * cyc > 240 + 1e-6) {
                const slip = (j: number): number => Math.abs(j * cyc - Math.round(j * cyc)) / (j * cyc);
                k = 1;
                for (let j = 2; j * cyc <= 240 + 1e-6; j++) if (slip(j) < slip(k) - 1e-12) k = j;
              }
              const len = Math.max(2, Math.min(240, Math.round(k * cyc)));
              const len1 = Math.max(2, Math.min(240, Math.round(cyc)));
              // Linear pitch: Furnace offsets the pitch by (round(127 sin) * depth) >> 4 in 1/128 semitone and rounds the
              // unrounded period (measured on Sky Sanctuary: a depth-1 vibrato dips a period only above ~2 units), so offsets
              // are taken against the fractional base period, not the table's rounded one.
              const P0 = pulsePeriod(src || 46);
              // Furnace adds fine pitch (E5xx) and vibrato in 1/128 semitone and rounds once; the engine adds the sent fine
              // offset F to each step, so a step is taken at fine + vibrato minus F (rounding both apart was 1 off, one_sided_love).
              const fp = fineRaw - 128, F = perClamped(src || 46, fp) - P0;
              // Step i shows the Furnace tick its 60 Hz frame holds, counted from the row's exact time (as the macros do):
              // floor(i / perTick) ignored a 56 Hz row firing up to half a frame off its tick and ran a frame late (Famitune1).
              const rowPh = rowPhase(ri);
              // Under an arpeggio (00xy, or the instrument's arp macro) the pitch offset is added to the arp note the driver plays
              // that frame, and a period offset scales with the note: take each frame's offset against its own arp note.
              const arpV = arpXY !== 0 ? [0, arpXY >> 4, arpXY & 15] : null;
              // Without a note (a 04xy change) the arp envelope runs on from the note attack; the vibrato restarts here.
              const arpOff = n > 0 ? 0 : seq[ri].frame + (delay > 0 ? Math.round(delay * perTick) : 0) - insArpAt;
              const arpAt = (i0: number): number => {
                if (arpV) return arpV[tickAtFrame(i0, macroRate, rowPh) % 3];
                const i = i0 + arpOff;
                if (!insArp || !insArp.vals.length) return 0;
                const a = insArp, L = a.vals.length;
                return a.vals[i < L ? i : a.loop >= 0 ? a.loop + ((i - a.loop) % (L - a.loop)) : L - 1];
              };
              vib = Array.from({ length: len }, (_, i) => {
                const kn = n > 0 || arpV || insArp ? Math.max(1, Math.min(96, (src || 46) + arpAt(i))) : (src || 46);
                const P = pulsePeriod(kn);
                const phase = vibPos + x * (tickAtFrame(i, macroRate, rowPh) + 1);
                // shortcut: FDS takes the linear-pitch formula even when the song has linear pitch off; upgrade if such a song shows up.
                if (!tonal) { vibU[i] = vibUnits(y, phase); return expOffset(kn, vibU[i] + fp) - expOffset(src || 46, fp); } // FDS: fp is 0, E5xx is not converted
                // Non-linear: calcFreq subtracts chan.pitch (fine + vibrato) straight from the period, and the engine sets
                // vibratoFine to 4 without linear pitch (engine.cpp reset): depth F swings +-31 (Future_Re-ference pulse2 8083, 04FF).
                if (!linear) return -vibUnits(y, phase, 4);
                const u = vibUnits(y, phase);
                vibU[i] = u;
                return perClamped(kn, u + fp) - P - F;
              });
              vibLen1 = len1;
              // Deep FDS vibrato on high notes passes the absolute envelope's +-63: send per-frame deltas (relative steps go wide).
              const deep = !tonal && vib.some((v) => Math.abs(v) > 63);
              const mg = deep ? mergeVibratoPitch(vib, { vals: [0], loop: -1, relative: false }, lossy, vib.slice(0, len1)) : null;
              pid = mg ? pitchPid(mg.deltas, mg.loop, true) : pitchPid(vib, 0);
            }
            if (!tonal && vib && curIns?.macros.some((mc) => mc.code === MACRO_PITCH && mc.length > 0)) lossy.add(`${chipName} vibrato replaces the instrument pitch macro`);
            // Instrument pitch macro (+ arp, + linear vibrato) as one relative envelope: frame f sends offAt(note the driver plays
            // that frame, macro + vibrato in 1/128 semitone) minus the frame before; null = out of the chip's range, stop there.
            // `cont`: the macro started f0 frames before this row (phase ph) and the driver's running offset is `prev`
            // (a 03 porta note: Furnace keeps the macro running, the 0x49 restarts the envelope, the offset carries).
            const mergedPitchPid = (pm: FurnaceMacro, arpF: { vals: number[]; loop: number } | null, offAt: (kn: number, u: number) => number | null, base = src, slU?: (f: number) => number, cont?: { f0: number; ph: number; prev: number }, maxBytes = Infinity): number => {
              const rel = (pm.mode & 1) === 1, ex = expandProcMacro(pm, m.version);
              const tv = macroFrames(ex !== pm && !rel ? { ...ex, mode: 0 } : pm, 'pitch', new Lossy(), undefined, 1, m.version);
              const idx = (a: { vals: number[]; loop: number }, i: number): number => (i < a.vals.length ? i : a.loop >= 0 ? a.loop + ((i - a.loop) % (a.vals.length - a.loop)) : -1);
              const rowPh = cont ? cont.ph : rowPhase(ri), f0 = cont?.f0 ?? 0, deltas: number[] = [];
              let v = 0, tick = -1, prev = cont?.prev ?? 0;
              for (let f = 0; f < 240; f++) {
                for (const k = tickAtFrame(f + f0, macroRate, rowPh); tick < k;) {
                  const j = idx(tv, ++tick);
                  v = rel ? v + (j >= 0 ? tv.vals[j] : 0) : tv.vals[j >= 0 ? j : tv.vals.length - 1] ?? 0;
                }
                const ja = arpF ? idx(arpF, f) : 0, kn = Math.max(1, Math.min(96, (base || 46) + (arpF?.vals[ja >= 0 ? ja : arpF.vals.length - 1] ?? 0)));
                const o = offAt(kn, v + (vibU[f % vibU.length] ?? 0) + (slU?.(f) ?? 0));
                if (o === null) break;
                deltas.push(o - prev); prev = o;
              }
              const lt = loopPeriodicTail(deltas.length ? deltas : [0]);
              return relEnvBytes(lt.deltas) > maxBytes ? -1 : pitchPid(lt.deltas, lt.loop, true);
            };
            // E1xy / E2xy on a note row under a pitch macro: Furnace adds slide + macro in 1/128 semitone and rounds once
            // (calcFreq, linear pitch). The 0x50 step caps at 127 half-units per frame (infinity FDS frame 979: E1 A2 needs ~67
            // per frame), and the slide envelope path cannot run while the macro holds the override. Invariant: the note the
            // driver plays + this one envelope = Furnace's per-frame pitch, so merge the slide units into the macro envelope and
            // play the start note. Only when no pitch effect or note-less 00 / 04 change runs before the next note (a later
            // recompute would take curNote, the target, as the driver's note); else the 0x50 slide below stays.
            // 03 keeps the 0x50 slide; Furnace does not restart the macro on a porta note, so the FDS envelope below goes on
            // from the attack's phase (infinity FDS frame 3163, order 20 row 18 D-3 032F under Lead 3's LFO: phase 0 played +6 high).
            const sx = slideVal >> 4, sy = slideVal & 15, slTo = Math.max(1, Math.min(96, src + (slideFx === 0xe1 ? sy : -sy)));
            const slideU = linear && n > 0 && (slideFx === 0xe1 || slideFx === 0xe2) && sx > 0 && slTo !== src && pitchFxFree()
              ? (f: number): number => Math.sign(slTo - src) * Math.min(Math.abs(slTo - src) * 128, sx * 4 * slideUnit * (tickAtFrame(f, macroRate, rowPhase(ri)) + 1))
              : undefined;
            // FDS, linear pitch: the macro is 1/128 semitone on the note (fds.cpp pitch2 -> calcFreq) and the driver adds the
            // envelope to the frequency register, so convert per note as vibrato does (fdsPitchOffset). The raw instrument
            // envelope played infinity's Lead E-5 at 1557 for 1553 (table 1545, macro +12 units = +8 register steps).
            // shortcut: under 04xy the vibrato still replaces the macro (lossy note above) and E5xx is not added; merge when a song shows it.
            const porta = slideFx === 0x03 && n > 0 && curNote > 0 && n !== curNote && slideVal > 0 && pmAt && !macRst;
            const cont = (porta || (macSlide && n === 0)) && pmAt ? { f0: seq[ri].frame - pmAt.frame, ph: pmAt.ph, prev: ovr ? overrideValue(ovr, seq[ri].frame + (delay > 0 ? Math.round(delay * perTick) : 0) - ovr.at - 1) : 0 } : undefined;
            // A 03 porta under the macro rides in the same envelope: the driver plays the target note without attack and the
            // envelope adds the 1/128-semitone distance still to go (Furnace calcFreq rounds slide + macro once). A 0x50 step
            // caps at 127 half-units per frame (infinity FDS frame 3319: 03 8F 770 -> 1088 in 2 frames, 0x50 played 832, 895, ...;
            // pulse2 frame 2379: 03 8F under Lead's macro, Furnace 337 -> 260, 0x50 played 273).
            const portaU = cont && !delay && pitchFxFree()
              ? (f: number): number => Math.sign(curNote - n) * Math.max(0, Math.abs(n - curNote) * 128 - slideVal * slideUnit * (tickAtFrame(f, macroRate, rowPhase(ri)) + 1))
              : undefined;
            if (linear && fds && ch === 5 && !vib) {
              const pm = curIns?.macros.find((mc) => mc.code === MACRO_PITCH && mc.length > 0);
              // An E1/E2 row sends a 0x50 slide that plays its target note, and the driver adds the envelope to that note's
              // frequency: take the offset there (infinity FDS frame 959, E1 81 on E-3: Furnace F-3 819 - 12, E-3's offset gave - 11).
              // shortcut: mid-slide frames keep the target's offset (Furnace scales by the sliding pitch), within 1 on short slides.
              const base = !slideU && (slideFx === 0xe1 || slideFx === 0xe2) && sy > 0 && src > 0 ? slTo : src;
              if (pm) {
                pid = mergedPitchPid(pm, n > 0 && !porta && insArp?.vals.some((v) => v !== 0) ? insArp : null, (kn, u) => fdsPitchOffset(kn, u, m.tuning || 440, clock), base, slideU ?? portaU, cont); pidBase = cont?.prev ?? 0;
                if (slideU) pidSlideTo = slTo;
                else if (portaU) { pidSlideTo = n; noAttack = true; tail.push(0x43); }
              }
            }
            // VRC7 / N163 waves the same way: the raw macro went into the frequency register, and a falling drum (-306 per tick, looped) ran past
            // 0 and wrapped to the top (delarosamazapan FM5 frame 5952). The fine pitch F goes out on its own, the envelope holds the rest.
            // shortcut: a slide pitchFxFree or macSlide refuses keeps the slide alone; merge when a song shows it.
            if (expWave && (!slideFx || !slideVal || slideU || portaU || macSlide)) {
              const pm = curIns?.macros.find((mc) => mc.code === MACRO_PITCH && mc.length > 0);
              if (pm) {
                const fp = fineRaw - 128, F = expOffsetOf(src || 46, fp);
                const arpF = arpXY !== 0 ? arp00() : n > 0 && !porta && insArp?.vals.some((v) => v !== 0) ? insArp : null;
                pid = mergedPitchPid(pm, arpF, (kn, u) => expOffsetOf(kn, u + fp) - F, src, slideU ?? portaU ?? macSlide?.u, cont, macSlide ? 250 : Infinity); pidBase = cont?.prev ?? 0;
                if (macSlide && pid >= 0) {
                  pidSlideTo = macSlide.to; slideRem = macSlide.rem;
                  if (macSlide.atLimit && m.compatFlags?.targetResetsSlides !== false) heldSlide = null;
                } else if (macSlide && n === 0) pid = vibOn; // over the engine's 8-bit envelope pointer: leave the macro, the 0x50 slide below takes over
                if (slideU) pidSlideTo = slTo;
                else if (portaU) { pidSlideTo = n; noAttack = true; tail.push(0x43); }
              }
            }
            if (linear && tonal) {
              const pm = curIns?.macros.find((mc) => mc.code === MACRO_PITCH && mc.length > 0);
              if (pm) {
                const sn = src || 46, P = pulsePeriod(sn), fp = fineRaw - 128;
                // Furnace adds fine pitch (E5xx) and the macro in 1/128 semitone and rounds once; the engine adds the sent fine
                // offset F, so an absolute value is taken at fine + v minus F (rounding both apart was 1 off). Without fine pitch
                // the note-period scaling stays as it was.
                const F = perClamped(sn, fp) - P;
                const off = (v: number): number => perClamped(sn, v + fp) - P - F;
                const rel = (pm.mode & 1) === 1;
                // A relative macro: Furnace keeps the running sum in pitch2 and rounds fine + sum once, so each step is
                // off(sum) - off(previous sum) (macroFrames maps the frames in order). With or without fine pitch: a constant
                // per-step period offset is period-linear, Furnace's sum is pitch-linear (turtle_byte triangle kick 221 -> 635
                // played 220 -> 353).
                // shortcut: a looped relative macro repeats its first-pass deltas (the sum keeps growing in Furnace), rounding per
                // step without fine pitch; unroll the loop if a song shows audible drift.
                let relSum = 0;
                const relStep = (v: number): number => { const d = off(relSum + v) - off(relSum); relSum += v; return d; };
                const toPeriod = (v: number): number => { const d = rel ? relStep(v) : off(v); if (!rel && Math.abs(d) > 63) lossy.add('pitch macro step past 63 period units (clamped)'); return d; };
                // An ADSR/LFO pitch macro in absolute mode is a position curve: FamiStudio's +-63 range only holds per-frame
                // steps, so send the differences of the period offsets as a relative envelope.
                const ex = expandProcMacro(pm, m.version);
                const mf = ex !== pm && (pm.mode & 1) === 0
                  ? macroFrames({ ...ex, mode: 0 }, 'pitch', lossy, off, 1, m.version)
                  : macroFrames(pm, 'pitch', lossy, vib && !rel ? off : vib ? (v) => Math.round(P * (2 ** (-v / 1536) - 1)) : toPeriod, macroRate, m.version);
                // A looped relative macro whose loop moves the pitch (a falling kick): Furnace sums it per tick and rounds the
                // period of the sum, so the steps grow (pitch-linear). Unroll it: frame f sends off(sum at the tick that frame
                // shows) - off(sum one frame before), until the period leaves the 11-bit range (240 frames at most). Repeating
                // the first-pass deltas played turtle_byte's triangle kick 221 -> 635 as 220 -> 508 (frames 144-156).
                const tk = rel && !vib ? macroFrames(pm, 'pitch', lossy, undefined, 1, m.version) : null;
                const loopSum = tk && tk.loop >= 0 ? tk.vals.slice(tk.loop).reduce((x, y) => x + y, 0) : 0;
                // Under an arpeggio (00xy, or the instrument's arp on its note) Furnace rounds note + arp + fine + macro once per
                // tick (calcFreq, linear pitch), so the period offset follows each frame's arp note. One merged envelope, each frame
                // against its own arp note, its periodic tail looped (smashtv pulse1 frame 1260: 00xy over a -16 semitone ADSR
                // slide; the base note's offset on the arp frames played 301 for 276).
                // Vibrato (linear) joins in the same units: Furnace rounds vibrato + macro once, separately rounded offsets were 1-3 off.
                const arpF = arpXY !== 0 ? arp00() : n > 0 && insArp?.vals.some((v) => v !== 0) ? insArp : null;
                const portaT = !arpF && !slideU ? portaU : undefined;
                if (arpF || vibU.length || slideU || portaT) {
                  pid = mergedPitchPid(pm, arpF, (kn, u) => {
                    // Furnace clamps the period to 0..2047 (nes.cpp:394-395; 4095 on a 12-bit chip) and keeps summing; ending the envelope there held
                    // the last in-range period (turtle_byte pulse2 frame 1629, order 4 row 63, guitarslide: 2003 for 2047).
                    return Math.max(0, Math.min(maxPer, per(kn, u + fp) - F)) - pulsePeriod(kn);
                  }, src, slideU ?? portaT, portaT && cont);
                  if (slideU) pidSlideTo = slTo;
                  else if (portaT) { pidBase = cont?.prev ?? 0; pidSlideTo = n; noAttack = true; tail.push(0x43); }
                } else if (tk && loopSum !== 0) {
                  const at = (i: number): number => tk.vals[i < tk.vals.length ? i : tk.loop + ((i - tk.loop) % (tk.vals.length - tk.loop))];
                  const rowPh = rowPhase(ri), deltas: number[] = [];
                  let sum = 0, tick = -1, prev = 0;
                  for (let f = 0; f < 240; f++) {
                    for (const k = tickAtFrame(f, macroRate, rowPh); tick < k;) sum += at(++tick);
                    const o = off(sum), raw = per(sn, sum + fp);
                    deltas.push(o - prev); prev = o;
                    if (raw > maxPer || raw < 0) break; // the clamped period holds
                  }
                  pid = pitchPid(deltas.length ? deltas : [0], -1, true);
                } else if (vib || (!mf.relative && ex !== pm)) {
                  // Vibrato on top, or an ADSR/LFO position curve (+-63 only holds per-frame steps): one relative envelope.
                  const mg = mergeVibratoPitch(vib ?? [0], mf, lossy, vib?.slice(0, vibLen1));
                  const lt = !vib && ex !== pm && (mg.loop < 0 || mg.loop >= mg.deltas.length - 1) ? loopPeriodicTail(mg.deltas) : mg;
                  pid = pitchPid(lt.deltas, lt.loop, true);
                } else pid = pitchPid(mf.vals, mf.loop, mf.relative);
              }
            }
            // Fine pitch under an arpeggio: Furnace applies E5xx as 1/128 semitone to the note each arp step gives (calcFreq
            // linear), the engine adds one period offset F taken at the base note. Without vibrato or a pitch macro the
            // per-step difference goes into a pitch envelope stepping with the arp envelope (same frames and loop; both
            // restart on the note attack, and a 00xy change restarts both with 0x4b + 0x49).
            // shortcut: under vibrato the arp steps keep the base note's offset (a pitch macro merges above), upgrade if a song shows it.
            // A 03 porta note does not restart the arp (no attack, 0x43), so the envelope from the last attack runs on; rebuilding it
            // restarted it at step 0 on the landing frame (carve_your_own_path pulse2 frame 11785: 159, Furnace 158).
            // shortcut: the running envelope keeps the old note's step offsets; exact while the arp holds a zero step, upgrade if a song shows a looping one.
            const fp = fineRaw - 128;
            const arpSteps = pid < 0 && linear && (tonal || (expWave && !curIns?.macros.some((mc) => mc.code === MACRO_PITCH && mc.length > 0))) && (fp || fineUnderArp)
              ? (arpXY !== 0 ? arp00() : n > 0 && ((!portaNote && !portaHeld) || macRst) ? insArp : n === 0 && fineUnderArp ? arpFrom(insArp!, seq[ri].frame + (delay > 0 ? Math.round(delay * perTick) : 0) - insArpAt) : null) : null;
            if (arpSteps && arpSteps.vals.some((v) => v !== 0)) {
              const sn = src || 46, fineAt = (k: number): number => expWave ? expOffset(k, fp) : perClamped(k, fp) - pulsePeriod(k);
              const F = fineAt(sn), d = arpSteps.vals.map((v) => fineAt(Math.max(1, Math.min(96, sn + v))) - F);
              if (d.some((v) => v !== 0)) pid = pitchPid(d, arpSteps.loop);
            }
            // A note under C-1 on a 12-bit chip: Furnace plays down to period 4095, the driver has no index under 1, so C-1 is bent to it
            // (oby1_ingame VRC6 saw, order 0 row 32: B-0, 3664 for 4095). On an 11-bit period both are 2047 and nothing is sent.
            // shortcut: not under an arpeggio, a slide, vibrato or a pitch macro (those keep C-1, listed as lossy), upgrade if a song shows it.
            if (pid < 0 && nReal < 1 && linear && tonal && !slideFx && arpXY === 0 && !insArp?.vals.some((v) => v !== 0)) {
              const d = perClamped(nReal, fp) - perClamped(n, fp);
              if (d) pid = pitchPid([d], -1, true);
              nBent = true;
            }
            // An override persists across notes and instrument changes in the engine: send it only when it changes.
            // The engine reads the row before its envelope update, so the frame an op lands on is the row frame plus the ED delay.
            const opFrame = seq[ri].frame + (delay > 0 ? Math.round(delay * perTick) : 0);
            if (vibMerged.has(ri) && vibOn === slideEnv && slideEnv >= 0) { /* this vibrato (or its stop) runs inside the slide envelope */ }
            else if (pid >= 0) { if (vibOn !== pid) { ovrBefore = ovr ? overrideValue(ovr, opFrame - ovr.at - 1) : envCarry; ops.push(0x49, { env: pid }); ovr = pidEnv.v && { ...pidEnv.v, at: opFrame, base: pidBase }; } vibOn = pid; }
            else if (vibOn !== -1) {
              // 0x4a only clears the override flag: the engine keeps reading the vibrato envelope (address and pointer stay)
              // until the next attack, so `ovr` keeps running and a later no-attack 03xx takes its value at the slide frame
              // (Byte-Sized Bop pulse1 order 4 row 100: 0305 0400 slid +4..+7 high; pulse2 frame 3378: 0400 four frames before
              // the slide, the engine went on from +5 to -4).
              // So a 0400 on a row with no note needs a flat zero envelope: Furnace drops to the base period on that tick,
              // 0x4a alone let the vibrato run on to the next row that replaced it (Famitune1 triangle order 4 row 7, 5 frames).
              // The flat override sounds like no override, so vibOn goes back to -1 (slides and carries below key on that);
              // flatOn remembers the engine still holds it, and the next note clears it.
              if (n === 0 && vibOn !== slideEnv && envCarry === 0) {
                ops.push(0x49, { env: envId(encodeEnvelope([0], -1, -1, 'pitch')) }); ovr = null; vibOn = -1; flatOn = true;
              } else {
                if (vibOn === slideEnv) ovr = null;
                ops.push(0x4a); vibOn = -1; lastIns = -1; flatOn = false;
              }
            } else if (flatOn && n > 0) { ops.push(0x4a); lastIns = -1; flatOn = false; }
          }
          if (!Number.isNaN(nReal) && !nBent) { lossy.add('note outside FamiStudio range C-1..B-8 (clamped)'); pitchLossy.push({ ch, ...noteSpan(ri) }); }
          // Furnace's 01/02 set inPorta, and nes.cpp skips the instrument arp macro while it is set; the engine's instrument
          // arp keeps running, so hold a flat arp override until the next note (Rise order 35 row 48 pulse1 sounded an octave up).
          // 03xx and E1xy/E2xy (y > 0) set inPorta too (playback.cpp 0xe1/0xe2 PRE_PORTA): infinity_lp0 pulse2 frame 1755,
          // E2C3 under Lead 2 arp [-1 0] played note 40 on the attack (369, Furnace 348). NEW_ARP_STRAT (linear pitch without
          // oldArpStrategy) runs handleArp regardless of inPorta (nes.cpp:315), so the override is off there.
          // An E1/E2 hands the arp back on the tick it reaches its target (portaResume below).
          // shortcut: under a 03xx the override holds to the next note. Upgrade if a song shows it.
          const newArpStrat = !!m.compatFlags?.linearPitch && !m.compatFlags?.oldArpStrategy;
          // An E1/E2 that reaches its target on the row tick (nes.cpp:665-681 NOTE_PORTA moves baseFreq x*4 periods, then
          // clears inPorta on arrival; playback.cpp:2547 runs it on the first tick) hands the arp back at once: the dispatch
          // tick plays arp step 0 on the target note (infinity_lp0 pulse2 frame 1580, E-3 E181 under arp [-1 0]: 354, 334).
          const oneTickPorta = (v: number, up: boolean): boolean => !linear && !m.compatFlags?.noSlidesOnFirstTick && src > 0
            && Math.abs(pulsePeriod(src) - pulsePeriod(Math.max(1, Math.min(96, src + (up ? 1 : -1) * (v & 15))))) <= (v >> 4) * 4;
          const porta = arpXY === 0 && !!insArp && !newArpStrat && cell.effects.some((e) => ((e.type === 0x01 || e.type === 0x02 || e.type === 0x03) && e.value > 0) || ((e.type === 0xe1 || e.type === 0xe2) && (e.value & 15) > 0 && !oneTickPorta(e.value, e.type === 0xe1)))
            // A held 01/02 on a note row: playback.cpp sends PRE_PORTA with the note, so nes.cpp:324 skips the arp macro there
            // too (Future_Re-ference pulse2 frame 9217: A-4 under a held 02 40 and arp [12 12 0 0] plays 126 + 64, not 63 + 64).
            || (arpXY === 0 && !!insArp && !newArpStrat && n > 0 && !!heldSlide && (slideFx === 0x01 || slideFx === 0x02) && slideVal > 0);
          if (ch !== DPCM_CH && (fxChanged || n > 0 || porta) && !(n === 0 && !porta && arpXY === 0 && arpResumed.has(arpOn))) {
            const a00 = arpXY !== 0 ? arp00() : null;
            const env = a00 ? encodeEnvelope(a00.vals, a00.loop, -1, 'arp') : porta ? encodeEnvelope([0], 0, -1, 'arp') : noteArp;
            if (env) { const id = envId(env); if (arpOn !== id) ops.push(0x4b, { env: id }); arpOn = id; }
            else if (arpOn !== -1) { ops.push(0x4c); arpOn = -1; lastIns = -1; }
          }
          // Furnace ECxx arms chan.cut (playback.cpp:1524-1536) and counts it down every tick across rows; a later note does
          // not clear it (playback.cpp:2562-2563). Strict delayBehavior (0/1) drops a cut at or past the row's speed. The engine
          // drops a pending 0x48 on the next attack, so the cut is sent on the row where it lands (see below).
          if (withCuts && cutTicks > 0) {
            const at = seq[ri].frame + Math.round(cutTicks * perTick);
            if ((m.compatFlags?.delayBehavior ?? 2) === 2 || at < nextFrame(ri)) pendCut = at;
          }
          if (cell.volume >= 0) {
            if (ch === DPCM_CH) lossy.add('volume column on DPCM');
            else if (fdsChanOp && ch === 5) { slVol = cell.volume; furRaw = Math.min(32, cell.volume); furVol = 15; if (lastVol !== 15) { ops.push(0x7f); lastVol = 15; } } // $61 below
            else { const sameVol = cell.volume === furRaw; if (!sameVol) stuck = -1; /* nes.cpp DIV_CMD_VOLUME is a no-op at the same volume */ slVol = cell.volume; furRaw = cell.volume; furVol = fds && ch === 5 ? (cell.volume >= 32 ? 15 : Math.min(14, Math.round(cell.volume / 2))) /* FDS 0-32: 15 plays the raw envelope */ : Math.min(saw ? 63 : 15, cell.volume); if (baked && n === 0 && bake) {
              // The envelope holds bake x macro; Furnace now plays v x macro. Send the FamiStudio channel volume c (table =
              // floor(c * e / 15)) with the least error over the macro frames still to play (after a finished macro: v x L only,
              // L = its last value). Matching L alone while the macro runs silenced a decay to 0 (Future_Re-ference pulse 2).
              // Past the loop start the envelope cycles [loop, release) (a Furnace release step is held there until note release):
              // Future_Re-ference pulse 1 row 4, frame 6 of [15 12 11 10 | 1 3 2] release 3 plays 10, not 2.
              // shortcut: assumes no note-off since the bake, upgrade if a released note takes a volume row.
              const at = seq[ri].frame - bake.frame, vals = bake.vals.length ? bake.vals : [15];
              const rest = bake.loop >= 0 && at >= bake.loop ? vals.slice(bake.loop, bake.release >= 0 ? bake.release : undefined) : vals.slice(Math.min(at, vals.length - 1));
              const envAt = (v: number, L: number): number => (fds && ch === 5 ? fdsVol(v, L, m.compatFlags) : scaleVol(v, L, volFlags(ch))); // FDS: raw 0-32 volumes
              const romAt = (c: number, L: number): number => (fds && ch === 5 ? fdsTrackVol(c, envAt(bake!.vol, L)) : Math.floor((c * envAt(bake!.vol, L)) / 15));
              const furAt = (L: number): number => envAt(fds && ch === 5 ? furRaw : furVol, L);
              const err = (c: number): number => rest.reduce((a, L) => a + Math.abs(romAt(c, L) - furAt(L)), 0);
              const flips = (c: number): boolean => rest.some((L) => (romAt(c, L) === 0) !== (furAt(L) === 0));
              // Least error among the c that keep every step's silence as Furnace has it; all c flip only at a true driver limit.
              const worse = (k: number, c: number): boolean => flips(k) !== flips(c) ? flips(k) : err(k) >= err(c);
              let c = 0;
              for (let k = 1; k <= 15; k++) if (!worse(k, c)) c = k;
              if (bake.held || rest.length > 1 || err(c) > 0) { lossy.add('volume column under a running baked volume macro'); pitchLossy.push({ ch, ...noteSpan(ri), field: 'vol' }); }
              // No c can reach a Furnace step that rounds to 0 next to one that does not (carve_your_own_path pulse 2 frame 10078:
              // volume 1 over envelope [11 10] wants [1 0]; floor(c * e / 15) needs c >= 2 and c <= 1), so the miss shows as silence.
              if (flips(c)) pitchLossy.push({ ch, ...noteSpan(ri), field: 'sounding' });
              if (c !== lastVol) { ops.push(0x70 | c); lastVol = c; } // lastVol stays under 15, so the next baked note sends 15 again
            } else if (ch === 2 && !curIns?.macros.some((x) => x.code === MACRO_VOL && x.length > 0)) {
              // nes.cpp DIV_CMD_VOLUME writes the triangle $4008 as linearCount whatever the volume; only a running vol macro
              // (tick: outVol 0 -> $4008 = 0) mutes it. FamiStudio mutes the triangle at volume 0 (nes_feature_test order 2 row 1).
            } else if (stuckOk && n > 0 && volRun && !curIns?.macros.some((x) => x.code === MACRO_VOL && x.length > 0)) {
              const { vals, loop, release } = volRun, at = Math.max(0, seq[ri].frame - volRun.frame - 1); // the row runs before this tick's macro step
              // macroInt: a finished macro (no loop, no release hold) clears has, so the command sets outVol as usual
              if (at < vals.length - 1 || loop >= 0 || release >= 0) stuck = scaleVol(volRun.vol, vals.length ? vals[at < vals.length ? at : loop >= 0 ? loop + ((at - loop) % (vals.length - loop)) : vals.length - 1] : 15, volFlags(ch));
            } else if (rawVol && n === 0 && !baked && !slideOps.length && volRun && volRun.loop < 0 && volRun.release < 0 && seq[ri].frame - volRun.frame >= volRun.vals.length) {
              // The driver keeps playing floor(c * L / max), L = the last macro value: the c that gives the raw volume.
              const top = volMax(ch), L = volRun.vals[volRun.vals.length - 1] ?? top;
              if (!sameVol) {
                if (furVol > L) lossy.add('volume above the last value of an ended volume macro');
                const c = furVol === 0 ? 0 : L > 0 ? Math.min(top, Math.ceil((furVol * top) / L)) : top;
                if (c !== lastVol) { ops.push(...volOp(c)); lastVol = c; }
              }
            } else if (!(baked && n === 0) && cell.volume !== lastVol) { ops.push(...volOp(furVol)); lastVol = cell.volume; } }
          }
          if (volSlide !== null) {
            // Furnace keeps the slide running across rows until 0A00; FamiStudio's slide stops on a volume set, so it is re-sent after each one.
            // The patched 0x51 takes a 16-bit step in 1/4096 volume per frame (lo, hi) and the target (famistudio_ca65.s @opcode_volume_slide).
            const s = Math.max(-32768, Math.min(32767, Math.round(volSlide * (saw ? 4 : 16) * perFrame)));
            slideOps = s ? [0x51, s & 0xff, (s >> 8) & 0xff, s > 0 ? volMax(ch) === 63 ? 252 : 240 : 0] : [];
            ops.push(...(slideOps.length ? slideOps : [0x51, 0, 0, 0]));
            slStep = volSlide / 256;
            lastVol = -1; volSlid = true;
          }
          if (n > 0) {
            const idx = curInsIdx >= 0 ? curInsIdx : 0;
            const volMac = curIns?.macros.some((x) => x.code === MACRO_VOL && x.length > 0);
            // A running 0Axy changes the channel volume every tick, so it cannot be baked into the envelope: FamiStudio slides it instead.
            // The floored volume table (famistudio_ca65.s, floor(c * e / 15)) already plays Furnace's linear floor scaling from
            // channel volume + raw macro, so only the other scalings bake. A baked v caps later louder volume rows at v
            // (infinity order 6 row 60 pulse 2: G-3 v14 then v15 under macro 13 played 12, Furnace 13).
            const tableExact = (volMax(ch) === 15 || saw) && !(fds && ch === 5) && (table2a03(ch) || floorCh(ch) || !volTablePatch);
            baked = ch !== DPCM_CH && ch !== 2 && !!volMac && !tableExact && (fds && ch === 5 ? !fdsChanOp && furRaw < 32 : furVol < 15) && !slideOps.length;
            if (fds && ch === 5 && !fdsChanOp && !volMac && furRaw < 32 && (furRaw > 28 || furRaw & 1)) lossy.add(FDS_VOL_LOSSY); // channel volume 14 * 2 = 28 is the top below raw 32
            const key0 = idx + (baked ? KEY_BAKE * (1 + (fds && ch === 5 ? furRaw : furVol)) : saw ? KEY_BAKE * (1 + SAW_BAKE) : 0); // FDS: raw 0-32, scaled once in the 32 domain
            // The loop pass gets phase copies like the first pass; it rejoins first-pass bytes only when the loop shifts the song tick phase by a whole frame (else the replay plays first-pass phases).
            const key = pass2 ? phaseKey(key0, idx, (seq[ri].t + delay * perTick) - Math.round(seq[ri].t + delay * perTick)) : phaseKey(key0, idx, seq[ri].t + delay * perTick - seq[ri].frame - Math.round(delay * perTick));
            if (baked) { const f = macroFrames(curIns!.macros.find((x) => x.code === MACRO_VOL && x.length > 0)!, 'vol', lossy, fds && ch === 5 ? undefined : volUnits(volMax(ch)), macroRate, m.version, keyPhase(key)); bake = { vol: fds && ch === 5 ? furRaw : furVol, vals: f.vals, held: f.loop >= 0 || f.release >= 0, loop: f.loop, release: f.release, frame: seq[ri].frame }; }
            if (stuckOk || rawVol) { if (volMac) { stuck = -1; volRun = baked ? bake : { vol: furVol, ...macroFrames(curIns!.macros.find((x) => x.code === MACRO_VOL && x.length > 0)!, 'vol', lossy, volUnits(volMax(ch)), macroRate, m.version, keyPhase(key)), frame: seq[ri].frame }; } else volRun = null; }
            if (key !== lastIns) { insOps.push(...insOp(expTable && ch >= CHANNELS ? expInsNo(key) : insNo(key))); lastIns = key; }
            if ((ch < DPCM_CH && ch !== 2) || (mmc5 && ch >= 5)) {
              const dm = curIns?.macros.find((x) => x.code === MACRO_DUTY && x.length > 0);
              if (dutyMac) { // the duty the previous note's macro left in Furnace's channel state
                // vals are per Furnace tick (rate 1, no phase). The new note's row runs before that tick's macro step (playback.cpp
                // nextTick, then the dispatch tick), so the old macro last played tick n - 1 of the n ticks between the two notes.
                const { vals, loop } = dutyMac, at = Math.max(0, Math.round((seq[ri].t - dutyMac.t) * macroRate) - 1);
                furDuty = vals[at < vals.length ? at : loop >= 0 ? loop + ((at - loop) % (vals.length - loop)) : vals.length - 1] & 3;
              }
              if (dm) { const f = macroFrames(dm, 'duty', lossy); dutyMac = { vals: f.vals, loop: f.loop, t: seq[ri].t }; }
              else { dutyMac = null; if (furDuty !== fsDuty) { ops.push(0x4f, furDuty); fsDuty = furDuty; } }
            }
            const fsVol = baked ? 15 : stuck >= 0 ? stuck : furVol;
            if (baked ? lastVol !== 15 : lastVol !== -1 && lastVol !== fsVol) { ops.push(...volOp(fsVol)); lastVol = fsVol; }
          }
          if (fdsChanOp && ch === 5 && (n > 0 || cell.volume >= 0)) {
            // $61 sets the player's FDS channel volume C (famistudio_ca65.s @chan_scale: floor(C * G / 32)). Send it only when
            // the new C plays a different gain than the player's C for some macro value G still ahead (2 bytes each: infinity.fur
            // overran the 16 KiB music area when every volume row sent one). Loop pass entry resets lastFdsC to unknown (-1).
            if (n > 0) {
              const mac = curIns?.macros.find((x) => x.code === MACRO_VOL && x.length > 0);
              const f = mac ? macroFrames(mac, 'vol', new Lossy(), undefined, macroRate, m.version, keyPhase(lastIns)) : { vals: [32], loop: -1 };
              fdsMac = { vals: f.vals.length ? f.vals : [32], loop: f.loop, frame: seq[ri].frame };
            }
            const at = Math.max(0, seq[ri].frame - fdsMac.frame - 1), len = fdsMac.vals.length; // one frame early: row/macro phase slack
            const ahead = fdsMac.vals.slice(at < len ? at : fdsMac.loop >= 0 ? fdsMac.loop : len - 1);
            if (lastFdsC !== furRaw && (lastFdsC < 0 || ahead.some((g) => Math.floor((lastFdsC * g) / 32) !== Math.floor((furRaw * g) / 32)))) { ops.push(0x61, furRaw); lastFdsC = furRaw; }
          }
          if (volSlide === null && slideOps.length && (cell.volume >= 0 || n > 0)) { ops.push(...slideOps); lastVol = -1; }
          // Slides: 0x50 step,from,to replaces the note byte (it attacks the note); 0x43 first keeps a held note from retriggering.
          if ((tonal || fdsSlideCh || expWave) && src > 0 && slideFx && !pidSlideTo) {
            const pFrom = fdsSlideCh ? (k: number): number => Math.min(4095, furnaceTableFreq(k, 0, m.tuning || 440, clock)) : expWave ? (k: number): number => expOffset(from, (k - from) * 128) : pulsePeriod;
            // Furnace's value `u` 1/128 semitones past `from` (toward `to`): a 2A03 period, or the FDS frequency (rises with pitch).
            // `v`: vibrato in 1/128 semitone; Furnace adds slide, fine pitch and vibrato in pitch units and rounds the period once.
            const furAt = (u: number, v = 0): number => fdsSlideCh ? pFrom(from) + fdsPitchOffset(from, to > from ? u : -u, m.tuning || 440, clock)
              : (expWave ? expOffset : per)(from, (to > from ? u : -u) + rem + v + fineRaw - 128); // N163: driver units above the start note
            let from = src, to = src, mag = 0;
            // FamiStudio step = half-periods per frame. Linear pitch: Furnace moves `semi` semitones per tick, so the
            // FamiStudio step covers the same span in the same time (period-linear, so the curve differs on long slides).
            const linStep = (a: number, b: number, semi: number): number => 2 * Math.max(expWave && a !== b ? 1 : 0, Math.abs(pFrom(a) - pFrom(b))) / Math.max(1, Math.abs(b - a) / semi * perTick);
            if (slideFx === 0x03) {
              if (portaNote) {
                from = portaFrom || curNote; to = n; noAttack = !macRst;
                // shortcut: only a whole-semitone reached pitch carries on (from is a note number); a fraction needs a units offset like slideRem.
                const moved = slideVal * slideUnit * span(ri) * perFrame;
                if (linear && moved < Math.abs(to - from) * 128 && moved % 128 === 0) portaLeft = [from + Math.sign(to - from) * moved / 128, slideVal];
                // A porta note does not restart the instrument's arp macro (Furnace sends no note-on, the driver's 0x43 keeps the envelopes).
                if (!macRst && insArpWas && curInsIdx === insWas) { insArp = insArpWas; insArpAt = arpWas; }
                mag = linear ? linStep(from, to, slideVal * slideUnit / 128) : 2 * slideVal * perFrame;
              } else if (portaHeld) {
                noAttack = true;
                if (insArpWas) { insArp = insArpWas; insArpAt = arpWas; }
              }
            } else if (slideFx === 0x01 || slideFx === 0x02) {
              if (slideVal > 0) {
                const dir = slideFx === 0x01 ? 1 : -1;
                if (linear) {
                  const semi = slideVal * slideUnit / 128;
                  // A slide that moves under half a semitone before the next note still needs a target past `src` to play
                  // (oby1_ingame pulse2 order 4 row 2: 0.37 semitone, rounded to `src` and dropped; Furnace 424 -> 433).
                  // slideRem carries the difference to the reached pitch, as for any rounded target.
                  to = Math.max(1, Math.min(96, src + dir * Math.max(1, Math.round(semi * span(ri) * perFrame))));
                  // Furnace note = FamiStudio note + 59; the slide stops at note 0 (down) or 179 (up), or with limitSlides at
                  // getPortaFloor = 60 (NES keeps the DivDispatch default) and 156 (playback.cpp 0x01/0x02): FamiStudio 1 / 97.
                  const lim = m.compatFlags?.limitSlides === true;
                  if (semi * span(ri) * perFrame >= (dir < 0 ? src - (lim ? 1 : -59) : (lim ? 97 : 120) - src) && m.compatFlags?.targetResetsSlides !== false) heldSlide = null;
                  if (to !== src) mag = linStep(src, to, semi);
                } else {
                  const pn = Math.max(1, pFrom(src) - dir * slideVal * span(ri) * perFrame);
                  to = Math.max(1, Math.min(96, Math.round(46 + 12 * Math.log2((pFrom(46) + 1) / (pn + 1)))));
                  mag = 2 * slideVal * perFrame;
                }
                noAttack = n === 0;
              }
            } else {
              const x = slideVal >> 4, y = slideVal & 15;
              if (y > 0) {
                to = Math.max(1, Math.min(96, src + (slideFx === 0xe1 ? y : -y)));
                mag = linear ? linStep(src, to, x * 4 * slideUnit / 128) : 8 * x * perFrame; // playback.cpp E1/E2: x*4 period units per tick (non-linear multiplier 1), in half-periods
                noAttack = n === 0;
              }
            }
            // A lossy slide is off until the next note on this channel.
            const markPitchLossy = (): void => {
              pitchLossy.push({ ch, ...noteSpan(ri) });
            };
            // Linear pitch: units per tick and whether Furnace stops at the target (03, E1/E2) or slides on (01/02).
            // Non-linear pitch: 01/02 move the period by the raw value per tick (playback.cpp scales by pitchSlideSpeed only
            // under linearPitch) and run on past every note until the 0..2047 clamp (nes.cpp NOTE_PORTA, target note 0 / 179).
            const nonLinSlide = !linear && (slideFx === 0x01 || slideFx === 0x02) && slideVal > 0;
            const units = nonLinSlide ? slideVal : slideFx === 0x03 || slideFx === 0x01 || slideFx === 0x02 ? slideVal * slideUnit : (slideVal >> 4) * 4 * slideUnit;
            // 01/02 run on to Furnace's stop note (playback.cpp 0x01/0x02 portaNote: 179 / 0, or 156 / getPortaFloor 60 with
            // limitSlides; FamiStudio 120 / -59 or 97 / 1) and hold there (nes.cpp NOTE_PORTA clamps baseFreq to it).
            const limSl = m.compatFlags?.limitSlides === true;
            const totalUnits = nonLinSlide ? Infinity : slideFx === 0x01 ? ((limSl ? 97 : 120) - from) * 128
              : slideFx === 0x02 ? (from - (limSl ? 1 : -59)) * 128 : Math.abs(to - from) * 128;
            const [step, curveErr] = to !== from && mag > 0 && linear && !expWave && mag <= 127.5
              ? bestSlideStep({ rawFrom: 0, furAt, fromPeriod: pFrom(from), toPeriod: pFrom(to), unitsPerTick: units, totalUnits, dirUp: to > from, furPitch: fineRaw - 128, fsOffset: fineSent || 0, frames: Math.max(1, span(ri)), perTick, guess: mag })
              : [-Math.sign(pFrom(from) - pFrom(to)) * Math.max(1, Math.min(127, Math.round(expWave ? mag / 2 : mag))), 0];
            // Furnace slides pitch-linear; a FamiStudio 0x50 slide is period-linear with steps of at least half a period per
            // frame, so a long or slow slide overshoots or lags (turtle_byte pulse2 frame 403: 457 -> 469 played 429 -> 496).
            // When no other pitch override runs, play the start note and send Furnace's per-frame periods (row phase as the
            // unrolled pitch macro) as a relative 0x49 envelope; it holds the last offset once the slide reaches its target.
            // shortcut: a 04xy / 00xy change mid-slide without a note sends 0x4a and drops the offset; merge it into the
            // vibrato envelope if a song needs that.
            // A FamiStudio 0x50 slide stops on its target note period; Furnace's non-linear 01/02 does not (Future_Re-ference
            // triangle frame 3026: 02 30 159 -> 303, the 0x50 slide to the nearest note stopped at 301), so it takes the envelope.
            // E1/E2 under an instrument arp: nes.cpp / vrc6.cpp NOTE_PORTA clears inPorta on the target, and the arp macro, which kept
            // counting, sets baseFreq again on that same tick (going_up_a_step_at_time VRC6 pulse 1 frame 1419: Furnace 213, 427 sent).
            const insArpStep = (i: number): number => { const a = insArp!, L = a.vals.length; return a.vals[i < L ? i : a.loop >= 0 ? a.loop + ((i - a.loop) % (L - a.loop)) : L - 1]; };
            const portaArpK = n > 0 ? 0 : seq[ri].frame - insArpAt;
            let portaResume = -1; // frames from the row to the arrival, -1 = no arp to resume
            if (porta && (slideFx === 0xe1 || slideFx === 0xe2) && to !== from && slideVal >> 4 && !(delay > 0) && insArp?.vals.some((v) => v !== 0)) {
              const [perTickU, dist] = linear ? [units, totalUnits] : [(slideVal >> 4) * 4, Math.abs(pFrom(from) - pFrom(to))];
              const ticks = Math.ceil(dist / perTickU - 1e-9) - (m.compatFlags?.noSlidesOnFirstTick ? 0 : 1);
              portaResume = 0;
              while (portaResume < 240 && tickAtFrame(portaResume, macroRate, rowPhase(ri)) < ticks) portaResume++;
            }
            const curveMiss = nonLinSlide || linear && to !== from && mag > 0 && (expWave || Math.abs(to - from) > 2 || mag > 127.5 || curveErr > 0);
            // The engine zeroes a relative pitch envelope's running offset only on a note attack (famistudio_do_note_attack
            // @reset_pitch_env); 0x49, 0x4a and a 0x43 note keep it. envCarry models that running offset: a slide envelope on
            // a no-attack 03 starts with a step that cancels it (turtle_byte pulse1 frame 403: 462 played 739), and a no-attack
            // 0x50 slide after one gets a one-step cancel envelope (Famitune1 triangle frame 1440: 80 played 93).
            if (n > 0 && !noAttack) envCarry = 0;
            // shortcut: a no-attack note row between the 0x4a and this slide reloads the instrument pitch envelope (stale
            // pointer); not modelled, the vibrato is taken as still running.
            // A row whose Furnace tick lands one frame after its row frame (tk > frame, fractional virtual tempo): the old envelope
            // steps once more on the row frame before the slide envelope's first step plays (Byte-Sized Bop pulse1 order 4 row 100,
            // t 2653.316: both Furnace and the ROM hold the old vibrato's 229 on frame 2653; a seed one value early left the whole
            // slide +1 period, frames 2654-2723).
            else if (vibOn === -1 && ovr) envCarry = overrideValue(ovr, seq[ri].frame + (delay > 0 ? Math.round(delay * perTick) : 0) - ovr.at - (seq[ri].tk > seq[ri].frame ? 0 : 1));
            // The envelope path plays the start note; a 00xy / 04xy / E5xx before the next note replaces the envelope with an
            // override that rides on that start note (Famitune1 triangle frame 1260: vibrato around 39, Furnace around 35).
            // An override after the slide has stopped (a later 01/02/03 row ends it, the envelope holds its last offset) still
            // rides on the start note, but the slide itself plays exact: take the envelope and mark only the override's span
            // lossy (Rise pulse2 order 36 row 5: 0204 then 0200, 0444 27 frames before the next note).
            let lateOvr = -1, lateVibs: Array<{ j: number; xy: number }> = [];
            const playsOut = (): boolean => {
              lateOvr = -1; lateVibs = [];
              for (let j = ri + 1; j < lim(ri); j++) {
                const c = seq[j].cell;
                if (!c) continue;
                if (noteVal(c) > 0) return true;
                // A 00 with no value (or 0000) while no arpeggio runs changes nothing (sweatsmile_bossfight pulse2 order 13 row 19).
                const arpSet = (e: { type: number; value: number }): boolean => e.type === 0x00 && (e.value > 0 || arpXY !== 0);
                if (c.effects.some((e) => arpSet(e) || e.type === 0x04 || e.type === 0xe5)) {
                  if (seq[j].frame - seq[ri].frame < slideFrames(ri)) {
                    // A lone 04xy that starts the vibrato mid-slide goes into the slide envelope from its row on (Bop pulse1
                    // order 4 row 100: 0305 over 11 semitones, 0465 at row 114; the 0x50 fallback ran 33..61 cents flat).
                    // So does a 04xy that changes the running vibrato: the 0x50 fallback plays the target note under a vibrato
                    // envelope scaled for the start note (sweatsmile_bossfight pulse2 order 6 row 2: E164 under 0454, 0464 at
                    // row 10; +-7 periods around 380 for Furnace's +-5).
                    // A 04 that stops the vibrato (no value byte = 0400, or depth 0) goes in too: vibAt adds nothing from its
                    // row on (carve_your_own_path triangle order 17 row 37: 04 with no value 3 frames into 0302 under 0488; the
                    // unclamped -1 ran as depth 15, 52 played 54).
                    const v = Math.max(0, c.effects.find((e) => e.type === 0x04)?.value ?? 0);
                    if (!vibOk || ((v & 15) && !(v >> 4)) || c.effects.some((e) => arpSet(e) || e.type === 0xe5)) return false;
                    lateVibs.push({ j, xy: v }); continue;
                  }
                  if (lateVibs.length) return false;
                  lateOvr = j; return true;
                }
              }
              return true;
            };
            // A no-note 01/02 slide plays its start note without attack (0x43), like a no-attack 03 (Byte-Sized Bop triangle 02xx).
            // A 04xy vibrato running through the whole slide span goes into the slide envelope: each frame is Furnace's
            // period at slide + vibrato pitch (vibratoPos runs on from the row), so the vibrato follows the sliding note
            // instead of a period-linear 0x50 under an absolute vibrato envelope (Byte-Sized Bop pulse2 order 5 row 114:
            // 0201 under 0465 ran up to 116 cents flat).
            // shortcut: under a pitch-macro / arpeggio override, an ED delay, an open-ended slide or a 00/04/E5 change before
            // the next note the slide stays a 0x50 (one vibrato start mid-slide excepted, see playsOut).
            // An instrument arp macro that has played out to a held 0 adds nothing on a no-attack row, which does not restart it
            // (carve_your_own_path pulse1 order 34 row 6: 0302 under arp macro [12, 0], 0488 19 frames later; the 0x50 fallback
            // played 151 / 160 for Furnace's 150 / 159).
            const arpRest = noAttack && !!insArp && insArp.loop < 0 && insArp.vals[insArp.vals.length - 1] === 0 && seq[ri].frame - insArpAt >= insArp.vals.length - 1;
            // `porta` (above) holds a flat arp override while Furnace skips the arp macro, so a slide that runs into the next note has
            // no arp under it (Rise VRC6 pulse 2 order 43 row 62: 011C under 0411 and a looping arp, the 0x50 played 345 for 341).
            // shortcut: a slide stopped before the next note stays a 0x50, Furnace resumes the arp there; upgrade if a song shows it.
            const endNote = porta && slideEndRow(ri) >= 0 ? noteVal(seq[slideEndRow(ri)].cell!) : -1;
            const arpHeld = endNote >= 0 && endNote < 253;
            const vibOk = linear && (tonal || expWave) && !nonLinSlide && arpXY === 0
              && !(delay > 0) && slideFrames(ri) !== Infinity && (!insArp?.vals.some((v) => v !== 0) || arpRest || arpHeld)
              && !curIns?.macros.some((mc) => mc.code === MACRO_PITCH && mc.length > 0);
            const vibIn = vibOk && vibOn !== -1 && (vibXY >> 4) > 0 && (vibXY & 15) > 0;
            // The engine keeps one pitch offset: a relative slide envelope sent over an absolute vibrato envelope without an
            // attack starts from the vibrato's last value (Bop pulse1 order 5 row 80: 0320 under 0465 played 4 periods low).
            if (vibIn && noAttack && vibOn !== slideEnv) envCarry = ovrBefore ?? (ovr ? overrideValue(ovr, seq[ri].frame - ovr.at - 1) : envCarry);
            // A slide that lands on its curve still goes into the envelope under a running vibrato: a 0x50 slide plays the target
            // note under the vibrato envelope built for the start note, whose period offsets are scaled for that note's period
            // (Byte-Sized Bop pulse1 order 2 row 5: E1C2 under 0465 from F-4, 145 for Furnace's 144 around G-4).
            // A non-looping override that has played out to a held 0 adds nothing any more, so the slide envelope can replace it
            // (oby1_ingame pulse1 order 5 row 50: 0280 twelve frames after a [3, 0] override; the 0x50 fallback at step 127
            // played 1008 -> 2024 for Furnace's 1191 -> 2047).
            const ovrDone = !vibIn && vibOn !== -1 && vibOn !== slideEnv && !!ovr && ovr.loop < 0 && seq[ri].frame - ovr.at - 1 >= ovr.vals.length - 1
              && overrideValue(ovr, seq[ri].frame - ovr.at - 1) === 0;
            if ((curveMiss || (vibIn && to !== from && mag > 0)) && (n > 0 || noAttack) && (vibOn === -1 || vibOn === slideEnv || vibIn || ovrDone) && playsOut() && !(vibIn && lateOvr >= 0)) {
              if (ovrDone) envCarry = 0;
              // The envelope starts at the attack, so it runs at the note's own phase: an EDxx delay moves the attack by a
              // fractional frame (turtle_byte pulse2 frame 351, 50 Hz ED01: row phase -0.4 + delay 1.2 = attack phase -0.2).
              const rowPh = notePhase(rowPhase(ri) + delay * perTick - Math.round(delay * perTick)), raw = per(nonLinSlide && nReal && from === n ? nReal : from), base = pFrom(from) + (fineSent || 0), d: number[] = [];
              const start = envCarry;
              // No next note or slide in this pass: the envelope must reach the target (it then holds), else it would freeze
              // mid-slide; stop it there, the held last offset covers the rest. A slide longer than one envelope (the engine's
              // pointer is 8-bit) runs on in chained envelopes, cut below (Rise order 35 row 48: 02 04 for 496 frames).
              let full = slideFrames(ri), stopAt = Infinity;
              // Furnace slides on every tick before the row that ends the slide; that row starts up to half a frame after its
              // frame, so its last ticks show on the row's own frame (Byte-Sized Bop order 5 row 127: 0200 after 02 01, triangle
              // 796 and pulse1 200 there, one period short when the envelope froze at the frame before the row).
              const endRi = slideEndRow(ri), endTk = endRi < 0 || delay > 0 ? Infinity : seq[endRi].tk - seq[ri].tk;
              // Furnace's vibrato runs on after a no-note slide stop (01/02/03 with value 0): hold the slide from that row and
              // run the envelope on to the next note or slide (Bop pulse1 order 5 row 127: 0200 froze the vibrato 4 frames).
              // A stop with no value byte is 00 (playback.cpp effectVal -1; Rise VRC6 pulse 2 order 12 row 20, 88 held for 87..90).
              if (vibIn) for (let j = ri + 1; j < lim(ri); j++) {
                const c = seq[j].cell;
                if (!c) continue;
                const sl = c.effects.filter((e) => SLIDE_FX.has(e.type));
                if (noteVal(c) >= 0) break;
                if (!sl.length) continue;
                if (sl.every((e) => e.type >= 0x01 && e.type <= 0x03 && Math.max(0, e.value) === 0) && slideFrames(j) !== Infinity) { stopAt = full; full += slideFrames(j); vibHold.add(j); }
                break;
              }
              const open = full === Infinity;
              let prev = envCarry, u = 0, clamped = false;
              // Vibrato units at slide tick t (1 on the row): the running 04xy, or one that starts at a later row (its tick 1).
              // vibratoPos runs on through a 04xy change (only a note resets it): each piece adds its rate times its ticks.
              const vibAt = (t: number): number => {
                let xy = vibIn ? vibXY : 0, pos = vibPos, at = 0;
                for (const l of lateVibs) {
                  const lt = seq[l.j].tk - seq[ri].tk;
                  if (t <= lt) break;
                  if (xy & 15) pos += (xy >> 4) * (lt - at);
                  xy = l.xy; at = lt;
                }
                return xy & 15 ? vibUnits(xy & 15, pos + (xy >> 4) * (t - at)) : 0;
              };
              // A no-note end row keeps the envelope running, so one more frame carries the end row's own frame (see endTk).
              const endFrame = !open && stopAt === Infinity && !nonLinSlide && endTk !== Infinity && noteVal(seq[endRi].cell!) < 0 ? 1 : 0;
              for (let f = 0; f < Math.max(1, open ? OPEN_SLIDE_FRAMES : full + endFrame); f++) {
                u = Math.min(totalUnits, units * Math.min(tickAtFrame(f, macroRate, rowPh) + 1, endTk));
                // Non-linear: Furnace subtracts the E5xx fine pitch as raw period units (calcFreq), and a note above B-8 plays
                // its own period, so the envelope carries both (Future_Re-ference pulse2 frames 9163-9215: E581..E586 under a
                // held 02 40 were sent as a pitch ratio, under 1 period up there). shortcut: the 01 stop note (179) is taken
                // as the period 0 clamp.
                const o = nonLinSlide
                  ? raw - (fineRaw - 128) + (slideFx === 0x02 ? u : -u) - base
                  // after an E1/E2 arrives, the resumed instrument arp plays through the envelope (the arp override stays flat)
                  : furAt(portaResume >= 0 && f >= portaResume ? u + (to > from ? 128 : -128) * insArpStep(portaArpK + f) : u, vibAt(tickAtFrame(f, macroRate, rowPh) + 1)) - base;
                // Furnace clamps the period to 0..2047 (nes.cpp) and holds it there; the envelope ends on the clamped offset and
                // its held last value plays the rest (Rise triangle frame 1152: 02xx 241 -> 2047; dropping the envelope here
                // played a 0x50 slide, +64 per frame). Steps past +-63 go out wide (encodeEnvelope).
                const oc = expWave ? o : Math.max(-base, Math.min((fdsSlideCh ? 4095 : maxPer) - base, o));
                d.push(oc - prev); prev = oc;
                if (oc !== o) { clamped = true; break; }
                if (open && u >= totalUnits) break;
              }
              if (open && u < totalUnits && !clamped) d.length = 0; // never reached its stop note: too long for an envelope
              while (d.length > 1 && d[d.length - 1] === 0) d.pop(); // the relative envelope holds its last offset
              // Split at row boundaries into envelopes that fit the 8-bit pointer; a 0x49 on a no-note row keeps the running
              // offset (only an attack zeroes it), so the next envelope continues the slide.
              const chunks = splitSlideEnv(d, ri, delay);
              if (!chunks) d.length = 0;
              if (d.length && chunks) {
                slideEnv = envId(encodeEnvelope(chunks[0].d, -1, -1, 'pitch', true));
                for (const c of chunks.slice(1)) slideCont.set(c.ri, envId(encodeEnvelope(c.d, -1, -1, 'pitch', true)));
                // An EDxx note delay attacks (and restarts the envelope) that many frames late, so only the first span - delay
                // steps play before the next row (turtle_byte pulse2 frame 403: ED01 left the engine at 216, not the end 242).
                const played = open ? d.length : Math.max(0, Math.min(d.length, Math.max(1, full) - Math.round(delay * perTick))); // open: trimmed to the target, all steps play
                envCarry = start + d.slice(0, played).reduce((a, b) => a + b, 0); // shortcut: assumes the envelope plays out before the next 0x49 / attack
                // The next no-note slide row starts where this one stood, not on the whole note `to` (turtle_byte pulse2 frame
                // 403: 0220 under ED01 ran 11 of 12 ticks, the 0210 row after it jumped the missing 32 units).
                if (linear && !fdsSlideCh && !open && played > 0 && (slideFx === 0x01 || slideFx === 0x02))
                  slideRem = (to > from ? 1 : -1) * Math.min(totalUnits, units * (played >= slideFrames(ri) && endTk !== Infinity ? endTk : Math.min(endTk, tickAtFrame(played - 1, macroRate, rowPh) + 1))) + rem - (to - from) * 128;
                ops.push(0x49, { env: slideEnv }); vibOn = slideEnv; ovr = null;
                for (const l of lateVibs) vibMerged.add(l.j);
                if (noAttack) tail.push(0x43);
                rowByte = from >= 13 && from <= 75 ? [from - 12] : [0x40, from];
                envTo = to; envFine = fineSent || 0; envFp = fineRaw - 128;
                if (n > 0) hasNotes = true;
                if (lateOvr >= 0) {
                  let j = lateOvr + 1;
                  while (j < lim(ri) && !(seq[j].cell && noteVal(seq[j].cell!) >= 0)) j++;
                  pitchLossy.push({ ch, from: seq[lateOvr].frame, to: j < lim(ri) ? seq[j].frame : seq[lateOvr].frame + 600 });
                  lossy.add('vibrato / arpeggio after a slide stop rides on the slide start note');
                }
              }
            }
            // A no-note 01/02 stop under the porta arp override: Furnace clears inPorta, so the running arp macro rewrites
            // baseFreq on that tick (nes.cpp:324) and the slide offset is gone. Resume the instrument arp at its own frame and
            // cancel the engine's running offset with a one-step envelope (Future_Re-ference pulse2 frames 9218-9219: 63, 126).
            // shortcut: only a slide played as an envelope; a 0x50 slide under the override keeps the flat arp.
            const arpK = seq[ri].frame - insArpAt;
            // The 0x50 slide decays to the target note, so the arp goes on top of it from the arrival frame.
            if (!envTo && portaResume >= 0 && portaResume < slideFrames(ri)) {
              const a = insArp!, L = a.vals.length, k0 = portaArpK + portaResume;
              const pre = Math.max(0, (a.loop >= 0 ? a.loop : L - 1) - k0), cyc = a.loop >= 0 ? L - a.loop : 1;
              if (portaResume + pre + cyc <= 240) {
                ops.push(0x4b, { env: arpOn = envId(encodeEnvelope([...Array<number>(portaResume).fill(0), ...Array.from({ length: pre + cyc }, (_, i) => insArpStep(k0 + i))], portaResume + pre, -1, 'arp')) });
                arpResumed.add(arpOn);
              }
            }
            if (!envTo && vibOn >= 0 && vibOn === slideEnv && !vibHold.has(ri) && n === 0 && (slideFx === 0x01 || slideFx === 0x02) && arpXY === 0
              && insArp && insArp.vals.length > 0 && (insArp.loop >= 0 || arpK < insArp.vals.length) && arpOn === envId(encodeEnvelope([0], 0, -1, 'arp'))) {
              const a = insArp, L = a.vals.length, pre = Math.max(0, (a.loop >= 0 ? a.loop : L - 1) - arpK), cyc = a.loop >= 0 ? L - a.loop : 1;
              const at = (i: number): number => a.vals[i < L ? i : a.loop >= 0 ? a.loop + ((i - a.loop) % (L - a.loop)) : L - 1];
              ops.push(0x4b, { env: arpOn = envId(encodeEnvelope(Array.from({ length: pre + cyc }, (_, i) => at(arpK + i)), pre, -1, 'arp')) });
              if (envCarry !== 0) { ops.push(0x49, { env: slideEnv = vibOn = envId(encodeEnvelope([-envCarry], -1, -1, 'pitch', true)) }); envCarry = 0; }
            }
            else if (!envTo && vibOn >= 0 && vibOn === slideEnv && !vibHold.has(ri)) { ops.push(0x4a); vibOn = -1; lastIns = -1; }
            // Non-linear 03 / E1xy / E2xy faster than the whole distance land on the row tick (nes.cpp:662-683 NOTE_PORTA moves
            // baseFreq by the speed and stops on the target; playback.cpp:2534-2547 runs it on the first tick). A 0x50 step is
            // capped at 127 half-periods, so play the target note (no attack for 03 / no-note E1/E2) instead of a slowed slide
            // (infinity_lp0 pulse2 frame 2379: 03 8F F-3 -> B-3, Furnace 229 on the row, 0x50 step 127 played 264).
            // Linear pitch: the speed is x pitchSlideSpeed in 1/128 semitone (playback.cpp:2546; carve_your_own_path pulse2 03FF,
            // Furnace 211 -> 317 on the row, step 127 played 274 first).
            const portaSpeed = slideFx === 0x03 ? slideVal : slideFx === 0xe1 || slideFx === 0xe2 ? (slideVal >> 4) * 4 : 0;
            const rowTick = !m.compatFlags?.noSlidesOnFirstTick && to !== from && mag > 127.5
              && (linear ? portaSpeed * slideUnit >= Math.abs(to - from) * 128 : portaSpeed >= Math.abs(pFrom(from) - pFrom(to)));
            // A no-attack slide keeps the previous slide envelope's end offset: zero it with a one-step envelope (the
            // next note row's 0x4a hands back the instrument envelope with the offset kept at 0).
            // A relative step holds -64..63 (encodeEnvelope clamps): one [-242] step left the engine at 178 (turtle_byte
            // pulse1 frame 403, measured famistudio_pitch_env_value), so cancel in steps of at most 64.
            const cancelCarry = (): void => {
              if (!noAttack || !envCarry || vibOn !== -1) return;
              const cancel: number[] = [];
              for (let left = -envCarry; left !== 0; left -= cancel[cancel.length - 1]) cancel.push(Math.max(-64, Math.min(63, left)));
              vibOn = envId(encodeEnvelope(cancel, -1, -1, 'pitch', true)); ops.push(0x49, { env: vibOn }); envCarry = 0; ovr = null;
            };
            if (envTo) { /* sent as a pitch envelope above */ } else if (rowTick) {
              if (noAttack) tail.push(0x43);
              rowByte = to >= 13 && to <= 75 ? [to - 12] : [0x40, to];
              landed = to;
              if (n > 0) hasNotes = true;
            } else if (to !== from && mag > 0) {
              if (expWave || (linear && Math.abs(to - from) > 2) || mag > 127.5) markPitchLossy();
              if (expWave) lossy.add(chipName + ' pitch slide too long for an envelope or under another pitch effect: played with a constant step (speed and curve differ)');
              else if (linear && Math.abs(to - from) > 2) lossy.add('pitch slide over 2 semitones: FamiStudio slides period-linear, Furnace linear pitch (curve differs mid-slide)');
              if (mag > (expWave ? 254 : 127.5)) lossy.add('pitch slide faster than FamiStudio step 127 (slowed)');
              // one_sided_love triangle frame 295 (148 -> 132): Furnace steps 3,3,4,3,3 periods, no constant FamiStudio step does.
              if (curveErr > 0 && !(Math.abs(to - from) > 2) && mag <= 127.5) { lossy.add('pitch slide curve not reachable with a constant FamiStudio step'); markPitchLossy(); }
              slide = [step & 0xff, from, to];
              cancelCarry();
              rowByte = null;
              if (n > 0) hasNotes = true;
            } else {
              if (portaHeld) { cancelCarry(); tail.push(0x43); }
              if (slideVal > 0 && !heldLands) { lossy.add('slide shorter than a semitone'); markPitchLossy(); }
            }
          }
          if (pidSlideTo) landed = pidSlideTo; // the slide rides in the pitch-macro envelope (above): Furnace's note is the target
          if (slide || envTo || landed) curNote = slide ? slide[2] : envTo || landed;
          else if (n > 0) curNote = n;
          if (n > 0 && !noAttack) pmAt = { frame: seq[ri].frame, ph: rowPhase(ri), note: n };
          if (n > 0 && !noAttack && !envTo) { envCarry = 0; if (vibOn === -1) ovr = null; else if (ovr) { ovr.at = seq[ri].frame + (delay > 0 ? Math.round(delay * perTick) : 0); ovr.base = 0; } } // an attack zeroes the offset and restarts the envelope
          if (delay > 0) {
            const d = Math.round(delay * perTick) - 1;
            // 0x47 n plays the note n + 1 frames after the row (engine counts n down and plays on the wrap to $FF), so n = 0 is a 1-frame delay.
            if (d >= 0) ops.splice(delayAt, 0, 0x47, Math.min(255, d)); else lossy.add('note delay under 1 frame');
            // A cut armed on an earlier row that lands before the delayed note goes ahead of 0x47, which holds back every op after it.
            if (d >= 0 && carriedCut >= seq[ri].frame && carriedCut <= seq[ri].frame + d && carriedCut < nextFrame(ri)) {
              ops.splice(delayAt, 0, 0x48, carriedCut - seq[ri].frame);
              if (pendCut === carriedCut) pendCut = -1;
            }
          }
        }
        for (const e of cell?.effects ?? []) if (e.type === 0xea) legatoOn = e.value > 0;
        // oneTickCut (FurnaceSequencer.cpp:1467-1500): a row whose next row holds a note cuts this channel one tick before that note,
        // unless a 03xx, 06xy or EAxx there ties the notes or a cut is already pending. EDxx on the next row moves the cut along.
        if (withCuts && m.compatFlags?.oneTickCut && !legatoOn && pendCut < seq[ri].frame) {
          const next = seq[ri + 1 < lim(ri) ? ri + 1 : loopRi].cell;
          let cuts = !!next && noteVal(next) >= 0, late = 0;
          for (const e of (cuts && next?.effects) || []) {
            if ((e.type === 0x03 || e.type === 0x06 || e.type === 0xea) && e.value > 0) { cuts = false; break; }
            if (e.type === 0xed && e.value > 0) { late = e.value; break; }
          }
          const at = seq[ri].frame + Math.round(((pass2 ? loopTk : rowTk)[o][r] - 1 + late) * perTick);
          if (cuts && (late > 0 || at < nextFrame(ri))) pendCut = at;
        }
        // Send the pending cut on the row it lands in (Future_Re-ference triangle EC03 on rows 3 apart at 1.5 frames per row).
        // A cut that runs past the song end lands in the loop pass, which the driver plays on every repeat. With loopModality 0/1
        // Furnace resets the channels there and the cut is gone.
        if (pendCut >= 0 && ri === n1 - 1 && pendCut >= nextFrame(ri) && (resetLoop || !withLoop)) {
          if (!resetLoop) lossy.add('note cut that runs past the song end');
          pendCut = -1;
        }
        if (pendCut >= 0 && pendCut < seq[ri].frame) pendCut = -1;
        else if (pendCut >= 0 && pendCut < nextFrame(ri)) { ops.push(0x48, Math.min(255, pendCut - seq[ri].frame)); pendCut = -1; }
        if (slide) { tail.push(...(noAttack ? [0x43] : []), 0x50, ...slide); }
        const cont = slideCont.get(ri);
        if (cont !== undefined && vibOn === slideEnv && slideEnv >= 0) { tail.push(0x49, { env: cont }); vibOn = slideEnv = cont; }
        const row: Array<number | { env: number }> = [...ops, ...insOps, ...tail];
        // loopModality 0/1: the chip reset at the song end silences the expansion chip and the song starts on fresh channels, while the
        // driver holds the end-of-song note: stop it on row 0 (oby1_ingame VRC6 pulses rang from frame 9601). On the first pass it is silent anyway.
        // shortcut: only a loop to the song start; after a later loop target Furnace may sound a held note again from its macros.
        if (resetLoop && loopOrder === 0 && o === 0 && r === 0 && ch >= 5 && !rowByte && !slide) rowByte = [0x00];
        if (row.length || rowByte) {
          flush();
          for (const b of row) { if (typeof b === 'number') out.push(b); else { efx.push([out.length, b.env]); out.push(0, 0); } }
          // The 0x50 slide opcode plays its target note and ends the row like a note byte (engine @slide_done_pos).
          if (rowByte) { out.push(...rowByte); ev.push(out.length); } else if (!slide) empty = 1; else ev.push(out.length);
        } else { empty++; }
        if (empty === MAX_EMPTY) flush();
        const sig = `${out.slice(startAt).join()}|${efx.slice(startEfx).map(([at, id]) => `${at - startAt}:${id}`).join()}`, post = snap();
        if (!pass2) { pass1.push({ at: startEmpty === 0 ? startAt : -1, sig, post }); continue; }
        if (!q || q.sig !== sig) run = null;
        else if (run && pendCut < 0 && q.post === post && wholeShift(seq[ri].t - seq[ri - n1 + loopRi].t)) { converge(run); break passes; }
      }
    }
    // Bytes equal to the song end: the copy from the run start is the first pass's. Else loop the loop-pass copy itself.
    if (retry) {
      envs.length = chMark.envs;
      for (const [k, id] of envKey) if (id >= chMark.envs) envKey.delete(k);
      for (const [k, id] of insMap) if (id >= chMark.ins) insMap.delete(k);
      for (const [k, id] of expMap) if (id >= chMark.exp) expMap.delete(k);
      pitchLossy.length = chMark.pl; lossy.restore(chMark.lossy);
      forceVol = true; ch--; continue;
    }
    forceVol = false;
    // Single pass: the 0x42 jump replays first-pass bytes, so a 0Axy running at the loop target on one pass only plays wrong on the other (sweatsmile noise order 4).
    if (!withLoop && slideOps.join() !== loopSlide) lossy.add('volume slide 0Axy running on one pass of the loop target only');
    if (loopTarget < 0 && run) converge(run);
    if (loopTarget < 0) loopTarget = loopPassAt;
    // The driver steps envelopes once per console frame (famistudio_ca65.s, famistudio_update @env_process), so off the console's rate a
    // note's steps are resampled for its own sub-frame phase. A loop that is not whole frames long moves that phase on every pass, and the
    // stream holds two passes: from the third on, notes play the second pass's phases (Famitune1, 56 Hz, 6582.86 frames: frame 13176).
    if (macroRate !== 1 && hasNotes && ch !== DPCM_CH && !wholeShift(loopEndT - songEndT) && (!withLoop || out.length > loopRowsAt))
      lossy.add(`tick rate ${s.hz} Hz: macros, arpeggios and vibrato can be one song tick early or late when the song repeats`);
    flush();
    if (resetLoop && !withLoop && ch === DPCM_CH) out.push(...CHIP_RESET);
    else if (resetLoop && !withLoop && p1St && (lastVol !== p1Vol || volSlid)) out.push(...loopVolOps(p1St, seq[loopRi].frame));
    const packed = compressRefs(out, ev, efx, loopTarget);
    out.length = 0; out.push(...packed.out);
    efx.length = 0; efx.push(...packed.efx);
    fx.push(...packed.refs.map((r): [number, number] => [r.at + 2, r.target]));
    out.push(0x42, 0, 0);
    fx.push([out.length - 2, packed.loopAt]);
    streams.push(out); fixups.push(fx); envFixups.push(efx); channelsWithNotes.push(hasNotes); firstNotes.push(first); firstNoteFrames.push(firstFrame);
  }

  // Longest FDS note per instrument in frames (note to the next non-03 note or note off, the last to the song end): the
  // frames a non-global wave synth must be baked for (it restarts on every note).
  const fdsNoteLen = new Map<number, number>();
  if (fds) {
    let ins = -1, at = -1, atIns = -1;
    const close = (f: number): void => { if (at >= 0) fdsNoteLen.set(atIns, Math.max(fdsNoteLen.get(atIns) ?? 0, f - at)); at = -1; };
    for (let o = 0; o < endOrder; o++) for (let r = 0; r < orderLen[o]; r++) {
      const c = cellAt(5, o, r);
      if (!c) continue;
      if (c.instrument >= 0) ins = c.instrument;
      const v = noteVal(c);
      if (v === 253 || (v >= 0 && v < 253 && !c.effects.some((e) => e.type === 0x03))) { close(rowFrame[o][r]); if (v !== 253) { at = rowFrame[o][r]; atIns = ins; } }
    }
    close(Math.ceil(songEndT));
  }

  // Instrument envelopes.
  const insEnvs: number[][] = [];
  // 5B expansion records (famistudio_ca65.s famistudio_set_s5b_instrument): vol, arp, pitch, mixer, noise envelope pointers,
  // envelope shape, auto-period octave, period lo / hi, 2 pad bytes. Shape 0 = no hardware envelope (Furnace's is lossy).
  // N163 records also carry `waves`: envelope-pool ids of the packed wave data, laid out as the record's wave pointer table.
  const expRecs: Array<{ envs: number[]; tail: number[]; waves?: number[]; waveAt?: number; mod?: number }> = [];
  const insEntry = (pkey: number, exp: boolean): void => {
    const key = pkey % KEY_PHASE, ph = keyPhase(pkey);
    const bakeNo = Math.floor(key / KEY_BAKE) - 1, sawIns = bakeNo === SAW_BAKE, bake = sawIns ? -1 : bakeNo, rest = key % KEY_BAKE;
    const fi = rest % 65536;
    const ins = m.instruments[fi];
    const pick = (code: number): FurnaceMacro | undefined => ins?.macros.find((x) => x.code === code && x.length > 0);
    const slot = (code: number, kind: 'vol' | 'arp' | 'duty' | 'pitch', step?: (v: number) => number): number => {
      const mac = pick(code);
      // The arp cut is marked per note where the notes play (ARP_CUT).
      const probe = new Lossy(), env = mac ? macroEnvelope(mac, kind, probe, step, macroRate, m.version, ph) : DEFAULT_ENV[kind];
      lossy.takeAllBut(probe, ARP_CUT);
      return envId(env);
    };
    const volStep = sawIns ? volUnits(63) : ins?.type === VRC6_SAW_INS ? (v: number): number => Math.min(15, v) : volUnits(fds && exp ? 32 : 15);
    const bakedVol = (): number => {
      const fdsBake = fds && exp;
      const f = macroFrames(pick(MACRO_VOL)!, 'vol', lossy, fdsBake ? undefined : volStep, macroRate, m.version, ph);
      return envId(encodeEnvelope(f.vals.map((v) => (fdsBake ? fdsVol(bake, v, m.compatFlags) : scaleVol(bake, v, m.compatFlags))), f.loop, f.release, 'vol'));
    };
    const vol = bake >= 0 ? bakedVol() : fds && exp && !pick(MACRO_VOL) ? envId(encodeEnvelope([32], -1, -1, 'vol')) : sawIns && !pick(MACRO_VOL) ? envId(encodeEnvelope([63], -1, -1, 'vol')) : slot(MACRO_VOL, 'vol', volStep); // FDS: no macro = fds.cpp gain 32; saw: 63
    if (!exp) {
      // Non-linear pitch: Furnace plays period = base - pitch2 (engine.cpp calcFreq), FamiStudio adds the envelope to the
      // period, so the macro goes out negated (Future_Re-ference triangle tom -21 played 85 for 127). Linear pitch is
      // converted per note above.
      insEnvs.push([vol, slot(MACRO_ARP, 'arp'), slot(MACRO_DUTY, 'duty'), slot(MACRO_PITCH, 'pitch', linear ? undefined : (v) => -v)]);
      for (const mac of ins?.macros ?? []) if (mac.length > 0 && ![MACRO_VOL, MACRO_ARP, MACRO_DUTY, MACRO_PITCH].includes(mac.code)) lossy.add(`macro code ${mac.code}`);
      return;
    }
    if (vrc7) {
      // famistudio_set_vrc7_instrument: vol, arp, pitch envelope pointers, sustain byte (ORed into $2x), patch byte
      // (patch << 4, ORed into $3x with the volume), then 8 custom-patch registers $00-$07 when the patch is 0.
      const fm = ins?.fm, preset = fm?.opllPreset ?? 0;
      if (preset === 16) lossy.add('VRC7 drum instrument (OPLL rhythm mode; VRC7 has no drums)');
      const patch = preset > 0 && preset < 16 ? preset : 0;
      const [mod, car] = fm?.operators ?? [];
      // opll.cpp commitState: the custom patch register packing, byte for byte.
      const regs = patch || !mod || !car || !fm ? [0, 0, 0, 0, 0, 0, 0, 0] : [
        (+!!mod.am << 7) | (+!!mod.vib << 6) | (((mod.ssg ?? 0) & 8) << 2) | (+!!mod.ksr << 4) | (mod.mult & 15),
        (+!!car.am << 7) | (+!!car.vib << 6) | (((car.ssg ?? 0) & 8) << 2) | (+!!car.ksr << 4) | (car.mult & 15),
        (((mod.ksl ?? 0) & 3) << 6) | (mod.tl & 63),
        (((car.ksl ?? 0) & 3) << 6) | (((fm.fms ?? 0) & 1) << 4) | (((fm.ams ?? 0) & 1) << 3) | (fm.feedback & 7),
        ((mod.ar & 15) << 4) | (mod.dr & 15),
        ((car.ar & 15) << 4) | (car.dr & 15),
        ((mod.sl & 15) << 4) | (mod.rr & 15),
        ((car.sl & 15) << 4) | (car.rr & 15),
      ];
      if (!patch) vrc7Custom.add(regs.join(','));
      // opll.cpp tick: $3x volume = 15 - VOL_SCALE_LOG_BROKEN(outVol, 15 - carrier TL, 15); the engine has no carrier level.
      if ((car?.tl ?? 0) > 0) lossy.add('VRC7 carrier level (volume scale) not played');
      expRecs.push({ envs: [vol, slot(MACRO_ARP, 'arp'), slot(MACRO_PITCH, 'pitch')], tail: [fm?.algorithm ? 0x20 : 0, patch << 4, ...regs] }); // opll.cpp: alg = channel sustain bit 0x20
      for (const mac of ins?.macros ?? []) if (mac.length > 0 && ![MACRO_VOL, MACRO_ARP, MACRO_PITCH].includes(mac.code)) lossy.add(`VRC7 macro code ${mac.code} (FM / patch macros not played)`);
      return;
    }
    // shortcut: fds records come with their chip pass.
    // Mixer value per frame = register 7 bits of this channel: tone disable (1) | noise disable (8); Furnace wave macro = psgMode.
    const env = (code: number, map: (v: number) => number, dflt: number[], kind: 'duty' | 'wave' = 'duty'): number => {
      const mac = pick(code);
      if (!mac) return envId(dflt);
      const f = macroFrames(mac, 'duty', lossy, undefined, macroRate, m.version, ph);
      return envId(encodeEnvelope(f.vals.map(map), f.loop, f.release, kind));
    };
    if (fds) {
      // famistudio_set_fds_instrument: vol, arp, pitch, wave-index envelope pointers; (mod depth << 2) | master volume;
      // pointer to a table of 64-byte wave pointers (indexed by the wave envelope); pointer to the 32-entry mod table
      // ($4088); mod speed lo, hi; mod delay. Furnace fds.cpp plays every wave macro step (ws.changeWave1, 64 x 0-63).
      const f = ins?.fds, wmac = pick(MACRO_WAVE);
      if (f?.initModTableWithFirstWave) lossy.add('FDS mod table from the first wave (instrument mod table used)');
      // waveSynth.cpp (fds.cpp ws.tick): a wave synth morphs the wave every frame; the player only steps the wave macro.
      const ws = (ins?.fm as { ws?: FurnaceWaveSynth & { enabled?: boolean } } | undefined)?.ws;
      const used = wmac ? [...new Set(wmac.data.slice(0, wmac.length))] : [0];
      const waveBytes = (wi: number): number[] => {
        const wt = m.wavetables[wi];
        if (!wt) lossy.add(`FDS wave ${wi} missing (silent)`);
        return Array.from({ length: 64 }, (_, i) => (!wt || wt.height < 1 || wt.width < 1 ? 0 : Math.max(0, Math.min(63, Math.floor(wt.data[Math.floor(i * wt.width / 64)] * 63 / wt.height)))));
      };
      let waveEnv = wmac ? env(MACRO_WAVE, (v) => used.indexOf(v), encodeEnvelope([0], -1, -1, 'wave'), 'wave') : envId(encodeEnvelope([0], -1, -1, 'wave'));
      let waves = used.map((wi) => envId(waveBytes(wi)));
      // waveSynth.cpp (fds.cpp ws.tick): the wave synth rewrites the wave every frame; bake each note's frames into the wave envelope (<= 64 waves, clampEnv).
      if (ws?.enabled) {
        const wm = wmac ? macroFrames(wmac, 'duty', lossy, undefined, macroRate, m.version, ph) : undefined;
        const need = Math.max(1, fdsNoteLen.get(fi) ?? 0);
        const sim = ws.global ? undefined : fdsWaveSynthFrames(ws, waveBytes, wm, Math.max(1024, need));
        let uniq = sim ? [...new Set(sim.frames.map((w) => w.join()))] : [];
        // A non-global synth restarts on every note (ws.init): an endless or over-64-wave morph bakes the frames of the
        // instrument's longest FDS note (fdsNoteLen) and holds the last (infinity Lead / Lead 3: effect 2 add, 585 waves
        // before repeating); the wave envelope indexes at most 64 waves, so past that the wave holds (lossy).
        if (sim && (sim.loop === undefined || uniq.length > 64)) {
          let k = 0;
          const keep = new Set<string>();
          while (k < Math.min(need, sim.frames.length) && (keep.size < 64 || keep.has(sim.frames[k].join()))) keep.add(sim.frames[k++].join());
          if (k < need) lossy.add(`FDS wave synth over 64 waves within a note (64 waves baked, then held)`);
          sim.frames = sim.frames.slice(0, k); sim.loop = k - 1; uniq = [...keep];
        }
        // shortcut: one synth tick per frame (macroRate 1, tickMult 1); other tick rates stay lossy until a song needs them.
        if (!sim || sim.loop === undefined || macroRate !== 1 || (wm?.release ?? -1) >= 0) lossy.add('FDS wave synth (global or tick rate other than 1: macro waves only)');
        else {
          waveEnv = envId(encodeEnvelope(sim.frames.map((w) => uniq.indexOf(w.join())), sim.loop, -1, 'wave'));
          waves = uniq.map((k) => envId(k.split(',').map(Number)));
        }
      }
      const depth = (f?.modDepth ?? 0) & 63, speed = (f?.modSpeed ?? 0) & 0xfff;
      const mod = envId(Array.from({ length: 32 }, (_, i) => (f?.modTable[i] ?? 0) & 7)); // fds.cpp: modTable[i] & 7 to $4088
      expRecs.push({ envs: [vol, slot(MACRO_ARP, 'arp'), slot(MACRO_PITCH, 'pitch'), waveEnv], tail: [depth << 2, 0, 0, 0, 0, speed & 0xff, speed >> 8, 0], waves, waveAt: 9, mod });
      for (const mac of ins?.macros ?? []) if (mac.length > 0 && ![MACRO_VOL, MACRO_ARP, MACRO_WAVE, MACRO_PITCH].includes(mac.code)) lossy.add(`FDS macro code ${mac.code} (mod depth / speed macros not played)`);
      return;
    }
    if (n163) {
      // famistudio_set_n163_instrument / famistudio_update_n163_wave: vol, arp, pitch, wave-index envelope pointers, wave
      // position (samples), wave length (samples), pointer to a table of wave pointers (indexed by the wave envelope), 4 pad.
      const n = ins?.n163, len = (n?.waveLen ?? 32) & 0xfc; // n163.cpp updateWave: len &= 0xfc
      if (n?.perChanPos) lossy.add('N163 per-channel wave position (instrument position used)');
      const wmac = pick(MACRO_WAVE);
      // n163.cpp: without wave mode the wave is uploaded once at note on (the first wave macro value), never on a macro step.
      if (wmac && !n?.waveMode && new Set(wmac.data.slice(0, wmac.length)).size > 1) lossy.add('N163 wave macro without wave mode (Furnace uploads only the first wave)');
      const first = wmac ? wmac.data[0] : Math.max(0, n?.wave ?? 0);
      const used = wmac && n?.waveMode ? [...new Set(wmac.data.slice(0, wmac.length))] : [first];
      // waveSynth.cpp changeWave1: sample i = data[i * wave len / len] * 15 / wave max, clamped 0..15; two samples a byte, low nibble first (n163.cpp updateWave).
      const waveBytes = (wi: number): number[] => {
        const wt = m.wavetables[wi], smp = (i: number): number => (!wt || wt.height < 1 || wt.width < 1 ? 0 : Math.max(0, Math.min(15, Math.floor(wt.data[Math.floor(i * wt.width / len)] * 15 / wt.height))));
        if (!wt) lossy.add(`N163 wave ${wi} missing (silent)`);
        return Array.from({ length: len >> 1 }, (_, k) => smp(2 * k) | (smp(2 * k + 1) << 4));
      };
      const waveEnv = wmac && n?.waveMode ? env(MACRO_WAVE, (v) => used.indexOf(v), encodeEnvelope([0], -1, -1, 'wave'), 'wave') : envId(encodeEnvelope([0], -1, -1, 'wave'));
      expRecs.push({ envs: [vol, slot(MACRO_ARP, 'arp'), slot(MACRO_PITCH, 'pitch'), waveEnv], tail: [n?.wavePos ?? 0, len, 0, 0, 0, 0, 0, 0], waves: used.map((wi) => envId(waveBytes(wi))) });
      for (const mac of ins?.macros ?? []) if (mac.length > 0 && ![MACRO_VOL, MACRO_ARP, MACRO_WAVE, MACRO_PITCH].includes(mac.code)) lossy.add(`N163 macro code ${mac.code} (wave position / length macros not played)`);
      return;
    }
    const wave = pick(MACRO_WAVE);
    if (wave && wave.data.slice(0, wave.length).some((v) => v & 4)) lossy.add('5B hardware envelope (wave macro envelope bit; envelope not played)');
    const mixer = env(MACRO_WAVE, (v) => ((v & 2) ? 0 : 8) | ((v & 1) ? 0 : 1), encodeEnvelope([8], -1, -1, 'duty'));
    const noise = env(MACRO_DUTY, (v) => Math.max(0, Math.min(31, 31 - v)), DEFAULT_ENV.duty); // ay.cpp: rWrite(0x06, 31 - duty)
    // AY is a period chip in Furnace (ay.cpp:1113, pitchTable.cpp:75 base-pitch), the driver adds raw: negate like 2A03
    expRecs.push({ envs: [vol, slot(MACRO_ARP, 'arp'), slot(MACRO_PITCH, 'pitch', linear ? undefined : (v) => -v), mixer, noise], tail: [0, 0, 0, 0, 0, 0] });
    for (const mac of ins?.macros ?? []) if (mac.length > 0 && ![MACRO_VOL, MACRO_ARP, MACRO_DUTY, MACRO_WAVE, MACRO_PITCH].includes(mac.code)) lossy.add(`5B macro code ${mac.code} (envelope / timer macros not played)`);
  };
  for (const [pkey] of [...insMap].sort((a, b) => a[1] - b[1])) insEntry(pkey, false);
  const vrc7Custom = new Set<string>();
  for (const [pkey] of [...expMap].sort((a, b) => a[1] - b[1])) insEntry(pkey, true);
  // VRC7 has one custom patch slot: the engine rewrites it on every instrument change, so channels with different custom patches fight.
  if (vrc7Custom.size > 1) lossy.add(`VRC7 custom patches: ${vrc7Custom.size} different (one custom slot; channels overwrite each other)`);
  if (insEnvs.length === 0) insEnvs.push([envId(DEFAULT_ENV.vol), envId(DEFAULT_ENV.arp), envId(DEFAULT_ENV.duty), envId(DEFAULT_ENV.pitch)]);

  // DPCM sample data, 64-byte aligned, length 16n+1.
  const dpcm: number[] = [];
  const sampleAt = new Map<number, { off: number; len: number; loop: boolean }>();
  for (const { sample } of dpcmList) {
    if (sampleAt.has(sample)) continue;
    if (sample === MODE_START) { sampleAt.set(sample, { off: 0, len: 1, loop: false }); continue; } // first byte of the DPCM area ($C000)
    const smp = m.samples[sample];
    let bytes: number[];
    if (smp.depth === 1) bytes = [...smp.data].slice(0, Math.ceil(smp.length / 8)).map((b) => b & 0xff);
    else {
      // No resampling: Furnace converts at one DPCM bit per sample point and plays it at the note's DPCM rate. Level = (u16 sample) >> 9.
      const src = [...smp.data].slice(0, smp.length);
      const lv = src.map((v) => (smp.depth === 16 ? (v + 32768) >> 9 : smp.data instanceof Uint8Array ? v >> 1 : (v + 128) >> 1));
      bytes = pcmToDpcm(lv);
    }
    if (bytes.length > 4081) { lossy.add('DPCM sample longer than 4081 bytes (cut)'); bytes = bytes.slice(0, 4081); }
    // Pad to 16n+1 with 0xAA, as Furnace sample.cpp initInternal (lengthDPCM = 1 + roundup16(bytes), memset 0xaa): $4013 = len >> 4 plays the pad.
    while (bytes.length % 16 !== 1) bytes.push(0xaa);
    while (dpcm.length % 64) dpcm.push(0x55);
    // Bank-switching builds: a sample never crosses an 8 KB bank (the DMC reads it through the one $C000 window).
    if (dpcmBanks.length && Math.floor(dpcm.length / dpcmCap) !== Math.floor((dpcm.length + bytes.length - 1) / dpcmCap)) while (dpcm.length % dpcmCap) dpcm.push(0x55);
    if (dpcm.length + bytes.length > dpcmCap * Math.max(1, dpcmBanks.length)) { lossy.add(DPCM_DROPPED); sampleAt.set(sample, { off: -1, len: 0, loop: false }); continue; }
    // Loop bit only for a loopable sample, as Furnace isLoopable(): loop on and 0 <= loopStart < loopEnd <= length.
    sampleAt.set(sample, { off: dpcm.length, len: bytes.length, loop: smp.loop && smp.loopStart >= 0 && smp.loopStart < smp.loopEnd && smp.loopEnd <= smp.length });
    dpcm.push(...bytes);
  }

  // Assemble: header, song header, instruments, sample table, envelopes, streams.
  // Song header: flags, instrument pointer, [expansion instrument pointer: EXP_TABLE_CHIPS], sample table pointer, NCH streams, 2 tempo words.
  const hx = expTable ? 2 : 0;
  const headerLen = 1 + 2 + hx + 2 + NCH * 2 + 4;
  const insOff = headerLen;
  const expOff = insOff + insEnvs.length * 8;
  const smpOff = expOff + expRecs.length * 16;
  const smpLen = dpcmBanks.length ? 5 : 4; // FAMISTUDIO_USE_DPCM_BANKSWITCHING: byte 4 = PRG bank
  const envOff = smpOff + dpcmList.length * smpLen;
  // Envelopes are addressed by start pointer and read relative to it (loop/release bytes are offsets from the start),
  // so one may start inside another or on another's tail when the bytes match: pack them as a common superstring.
  const envAddr: number[] = new Array(envs.length);
  const envStr = envs.map((e) => String.fromCharCode(...e));
  let blob = '';
  for (const i of envs.map((_, i) => i).sort((a, b) => envs[b].length - envs[a].length || a - b)) {
    const e = envStr[i];
    let at = blob.indexOf(e);
    if (at < 0) {
      let k = Math.min(e.length - 1, blob.length);
      while (k > 0 && !blob.endsWith(e.slice(0, k))) k--;
      at = blob.length - k; blob += e.slice(k);
    }
    envAddr[i] = base + envOff + at;
  }
  const envBlob = Array.from(blob, (c) => c.charCodeAt(0));
  let p = envOff + envBlob.length;
  const waveTbl = expRecs.map((r) => { const at = p; p += (r.waves?.length ?? 0) * 2; return at; }); // N163 wave pointer tables
  const envEnd = p;
  const streamAddr: number[] = [];
  // Banked (player-n163-<n>w, player-mmc5w, player-vrc7w): largest streams first, each into the rest of the 8 KB $8000 window, else the first $A000 bank
  // with room. A stream past 8 KB (or with no bank left) stays in the window, so the music-area size check refuses the song.
  const chnBank: number[] = streams.map(() => 0xff), bankUse: number[] = [];
  if (banked) for (const c of streams.map((_, c) => c).sort((x, y) => streams[y].length - streams[x].length)) {
    const n = streams[c].length;
    if (p + n <= 0x2000) { streamAddr[c] = base + p; p += n; continue; }
    let k = bankUse.findIndex((u) => u + n <= 0x2000);
    if (k < 0 && bankUse.length < STREAM_BANKS && n <= 0x2000) k = bankUse.push(0) - 1;
    if (k < 0) { streamAddr[c] = base + p; p += n; continue; }
    chnBank[c] = k; streamAddr[c] = 0xa000 + bankUse[k]; bankUse[k] += n;
  }
  else for (const st of streams) { streamAddr.push(base + p); p += st.length; }
  const music = new Uint8Array(p);
  const banks = bankUse.map((u) => new Uint8Array(u));
  const w16 = (at: number, v: number): void => { music[at] = v & 0xff; music[at + 1] = (v >> 8) & 0xff; };
  music[0] = 1;
  w16(1, base + insOff);
  if (expTable) w16(3, base + expOff);
  w16(3 + hx, base + smpOff - smpLen);
  for (let c = 0; c < NCH; c++) w16(5 + hx + c * 2, streamAddr[c]);
  const hz = s.hz > 0 ? s.hz : 60;
  if (Math.abs(hz - romHz) > 0.5) lossy.add(`tick rate ${hz} Hz approximated with FamiTracker tempo`);
  // FamiTracker tempo: frames per row = speed x 150 / tempo, so virtual tempo N/D scales tempo by N/D (engine range 32..255).
  // The engine takes any 16-bit step; it only has to keep the 8-bit accumulator below 256 (speed x q - 1 + step / 256).
  const tempoRaw = tempoBase * spdMul;
  const stepNtsc = Math.round(256 * tempoRaw / stepDiv); // the ROM's step per frame (PAL player: the PAL word below)
  const tempo = stepFits(spdMul) ? Math.max(32, tempoRaw) : stepDiv * (256 - maxSpd * spdMul) - 1;
  if (tempo !== tempoRaw) lossy.add(`virtual tempo ${s.virtualTempo}/${s.virtualTempoD} outside the FamiStudio tempo step range (clamped)`);
  w16(5 + hx + NCH * 2, Math.round(256 * tempo / (50 * 60 / 24)));
  w16(7 + hx + NCH * 2, Math.round(256 * tempo / (60 * 60 / 24)));
  // Furnace adds N to its tempo accumulator before the first tick (playback.cpp), so with N > D its first frame already
  // holds part of the next tick: the player starts the accumulator at 6 x 256 - 256 q + step (6 x 256 when N = D), which
  // puts every row on Furnace's frame. At another tick rate a row's Furnace time falls between 60 Hz frames: a start of
  // 6 x 256 + step / 2 (just under) fires each row on the nearest frame, where 6 x 256 fired it on the next one
  // (Famitune1, 56 Hz: speeds x 15 make the step whole, so every row sat up to a frame late). A start of 6 x 256 + step / 2
  // fires a row that lands exactly half way on the earlier frame: Furnace's sample-quantised tick time sits a hair under the
  // half (Super cool and awesome samurai, 128 Hz speed 6: row 8 at 22.5 frames, Furnace frame 22, every channel one late).
  // shortcut: N != D off 60 Hz keeps 6 x 256; combine both phases if such a song shows up.
  const tempoAcc = halfDown ? 0x600 + (stepNtsc >> 1)
    : tempo !== tempoRaw || Math.abs(hz - romHz) > 0.5 ? 0x600
    : 0x600 - 256 * spdMul + stepNtsc;
  insEnvs.forEach((ids, i) => ids.forEach((id, k) => w16(insOff + i * 8 + k * 2, envAddr[id])));
  expRecs.forEach((r, i) => {
    r.envs.forEach((id, k) => w16(expOff + i * 16 + k * 2, envAddr[id]));
    music.set(r.tail, expOff + i * 16 + r.envs.length * 2);
    if (r.mod !== undefined) w16(expOff + i * 16 + 11, envAddr[r.mod]);
    if (r.waves) { w16(expOff + i * 16 + (r.waveAt ?? 10), base + waveTbl[i]); r.waves.forEach((id, k) => w16(waveTbl[i] + k * 2, envAddr[id])); }
  });
  dpcmList.forEach((d, i) => {
    const at = sampleAt.get(d.sample)!;
    const smpLoop = at.loop ? 1 : 0;
    // Byte 3 = initial DMC counter; $80 (bit 7) tells the player to leave $4011 alone: Furnace writes it only for a note-map delta,
    // a forced 64 on every start jumped the DAC (Byte-Sized Bop: 388 $4011 writes the reference never makes).
    const off = Math.max(0, at.off);
    music.set([at.off < 0 ? 0 : (off % dpcmCap) >> 6, at.off < 0 ? 0 : (at.len - 1) >> 4, d.pitch | (smpLoop << 6), d.delta < 0 ? 0x80 : d.delta, ...(dpcmBanks.length ? [dpcmBanks[Math.floor(off / dpcmCap)]] : [])], smpOff + i * smpLen);
  });
  music.set(envBlob, envOff);
  streams.forEach((st, c) => {
    const bank = chnBank[c] === 0xff ? undefined : banks[chnBank[c]];
    const at = bank ? streamAddr[c] - 0xa000 : streamAddr[c] - base;
    const out = bank ?? music;
    const put = (o: number, v: number): void => { out[o] = v & 0xff; out[o + 1] = (v >> 8) & 0xff; };
    out.set(st, at);
    for (const [off, target] of fixups[c]) put(at + off, streamAddr[c] + target);
    for (const [off, id] of envFixups[c]) put(at + off, envAddr[id]);
  });
  return { music, ...(banked ? { banks, chnBank } : {}), dpcm: Uint8Array.from(dpcm), sizes: { header: smpOff, samples: envOff - smpOff, envelopes: envEnd - envOff, streams: streams.map((st) => st.length) }, lossy: lossy.list(), pitchLossy, tempoAcc, rowFrames: rowFrameT, twoPassFrames: loopEndT, channelsWithNotes, firstNotes, firstNoteFrames, tuning: m.tuning, clock, pal: pal || undefined, chip, n163Channels: n163Ch?.build, ...(volTablePatch && !fds ? { volScaling: { newVolumeScaling: m.compatFlags?.newVolumeScaling !== false, ceilVolumeScaling: !!m.compatFlags?.ceilVolumeScaling } } : {}) };
}

/** Player image for the song (public/nes/famistudio/<name>.nes / .json): VRC6 on mapper 24, MMC5 on mapper 5, one build per
 *  table chip (player-s5b, player-vrc7, player-n163-<1|2|4|8>, player-fds), music at $6000 on the 24 KB builds. */
export const famistudioPlayerName = (song: Pick<FamistudioSong, 'chip' | 'fme7' | 'n163Channels' | 'pal'>): string => {
  switch (song.chip) {
    case 'mmc5': case 'vrc7': return `player-${song.chip}${song.fme7 ? 'w' : ''}${song.pal ? '-pal' : ''}`;
    case 'vrc6': return (song.fme7 ? 'player-vrc6w' : 'player-vrc6') + (song.pal ? '-pal' : '');
    case 's5b': case 'fds': return `player-${song.chip}`;
    case 'n163': return `player-n163-${song.n163Channels ?? 8}${song.fme7 ? 'w' : ''}`;
    default: return (song.fme7 ? 'player-fme7' : 'player') + (song.pal ? '-pal' : '');
  }
};

/** The expansion chip the converter plays: Furnace system 2 (after the 2A03). AY-3-8910 counts as 5B only with chipType=2
 *  (ay.cpp setFlags: case 2 = sunsoft_5b_sound_device; fur.cpp maps old flag 0x08 to it); a plain AY stays lossy. */
function chipOf(m: FurnaceModule): FamistudioChip | undefined {
  const sys = m.systems[1];
  if (sys === VRC6_SYSTEM) return 'vrc6';
  if (sys === MMC5_SYSTEM) return 'mmc5';
  if (sys === VRC7_SYSTEM) return 'vrc7';
  if (sys === N163_SYSTEM) return 'n163';
  if (sys === FDS_SYSTEM) return 'fds';
  if (sys === AY_SYSTEM && Number(/chipType=(\d+)/.exec(m.chipFlags?.[1] ?? '')?.[1] ?? 0) === 2) return 's5b';
  return undefined;
}

/** N163 channels Furnace plays (n163.cpp setFlags: chanMax = flags channels (default 7) & 7, chanMax + 1 channels) and the
 *  player build that holds them (player-n163-<1|2|4|8>: FAMISTUDIO_EXP_N163_CHN_CNT). */
export const n163ChannelsOf = (m: Pick<FurnaceModule, 'chipFlags'>): { furnace: number; build: number } => {
  const furnace = (Number(/channels=(\d+)/.exec(m.chipFlags?.[1] ?? '')?.[1] ?? 7) & 7) + 1;
  return { furnace, build: [1, 2, 4, 8].find((n) => n >= furnace)! };
};

/** On-screen text slot: uppercase ASCII 0x20-0x5F (the player font), space padded to `len`. */
export function famistudioText(s: string, len: number): Uint8Array {
  const out = new Uint8Array(len).fill(0x20);
  const t = s.toUpperCase();
  for (let i = 0; i < Math.min(len, t.length); i++) { const c = t.charCodeAt(i); out[i] = c >= 0x20 && c <= 0x5f ? c : 0x3f; }
  return out;
}

/** Patch the converted song (and optional on-screen title/author) into the player image (public/nes/famistudio/player*.nes). */
export function buildFamistudioRom(player: Uint8Array, meta: FamistudioMeta, song: FamistudioSong, text: { title?: string } & NesScreenInfo = {}, subsongCount = 1): Uint8Array {
  if (musicArea(song).musicAddr !== meta.musicAddr) throw new Error(`song assembled for another player than musicAddr ${meta.musicAddr}`);
  const room = musicRoom(meta, song.dpcm.length);
  if (song.music.length > room) throw new Error(`song data ${song.music.length} bytes > ${room}`);
  const dpcmBanks = meta.dpcmBanks ?? [];
  if (song.dpcm.length > meta.dpcmCap * Math.max(1, dpcmBanks.length)) throw new Error(`DPCM ${song.dpcm.length} bytes > ${meta.dpcmCap} x ${Math.max(1, dpcmBanks.length)} banks`);
  const rom = new Uint8Array(player); // copy: Buffer.slice() is a view, retuneNoteTable would write into the caller's player
  rom.set(song.music, meta.prgOffset + meta.musicAddr - 0x8000);
  if (song.banks?.length || song.chnBank) {
    if (meta.bankAddr === undefined || 16 + song.banks!.length * 0x2000 > meta.prgOffset) throw new Error(`${song.banks!.length} music banks do not fit the player (bankAddr ${meta.bankAddr})`);
    song.banks!.forEach((b, k) => rom.set(b, 16 + k * 0x2000)); // PRG bank k = file offset 16 + k x 8 KB (fs-n163w.cfg)
    rom.set(song.chnBank!, meta.prgOffset + meta.bankAddr - 0x8000);
  }
  if (song.dpcm.length <= meta.dpcmCap) rom.set(song.dpcm, meta.prgOffset + meta.dpcmAddr - 0x8000);
  // Banked DPCM: 8 KB bank k goes to PRG bank dpcmBanks[k] (file offset of bank b = 16-byte iNES header + b x 8 KB).
  else for (let k = 0; k * meta.dpcmCap < song.dpcm.length; k++) rom.set(song.dpcm.subarray(k * meta.dpcmCap, (k + 1) * meta.dpcmCap), 16 + dpcmBanks[k] * 0x2000);
  if (text.title) rom.set(famistudioText(text.title, meta.textLen), meta.prgOffset + meta.titleAddr - 0x8000);
  if (text.author) rom.set(famistudioText(text.author, meta.textLen), meta.prgOffset + meta.authorAddr - 0x8000);
  const at = (a: number) => meta.prgOffset + a - 0x8000;
  if (text.chipName) rom.set(nesScreenText(text.chipName, meta.chipLen), at(meta.chipAddr));
  if (text.title || text.author || text.comments) rom.set(nesScrollText(text.title ?? '', text, meta.scrollLen), at(meta.scrollAddr));
  rom[at(meta.nsubAddr)] = subsongCount;
  if (meta.taccAddr !== undefined && song.tempoAcc !== undefined) { rom[at(meta.taccAddr)] = song.tempoAcc & 0xff; rom[at(meta.taccAddr) + 1] = song.tempoAcc >> 8; }
  // Always rewrite: also saturates notes below A-1 at 2047 like Furnace (nes.cpp: if (freq>2047) freq=2047), where the
  // stock table's 12-bit periods wrap in $4003/$400B and sound high.
  retuneNoteTable(rom, song.tuning || 440, song.clock ?? NES_NTSC, !!song.pal, song.chip);
  if (song.volScaling) rescaleVolumeTable2a03(rom, song.volScaling);
  if (song.chip === 'vrc7') retuneVrc7NoteTable(rom, song.tuning || 440);
  if (song.chip === 'fds') retuneFdsNoteTable(rom, song.tuning || 440, song.clock ?? NES_NTSC);
  return rom;
}

/** Rewrite famistudio_volume_table_2a03 (256 bytes, index channel volume << 4 | envelope, stock floor(c * e / 15)) to the song's
 *  Furnace scaling (scaleVol). The player places it right after the floor famistudio_volume_table, so it is the second half of
 *  the only run of two stock tables in a row. */
function rescaleVolumeTable2a03(rom: Uint8Array, flags: NonNullable<FamistudioSong['volScaling']>): void {
  const ref = Uint8Array.from({ length: 512 }, (_, i) => Math.floor((((i >> 4) & 15) * (i & 15)) / 15));
  let at = -1;
  for (let i = 0; i + ref.length <= rom.length && at < 0; i++) if (rom[i] === 0 && ref.every((b, k) => rom[i + k] === b)) at = i + 256;
  if (at < 0) throw new Error('FamiStudio 2A03 volume table not found in the player ROM: cannot apply the song volume scaling');
  for (let i = 0; i < 256; i++) rom[at + i] = scaleVol(i >> 4, i & 15, flags);
}

/** Rewrite famistudio_fds_note_table (97 LSBs, then 97 MSBs) for the song's A-4 as Furnace's own table plays it (furnaceTableFreq). */
function retuneFdsNoteTable(rom: Uint8Array, a4: number, clock: number): void {
  const N = 97;
  const stock = (n: number): number => (n === 0 ? 0 : Math.round((440 * 2 ** ((n - 70) / 12) * 4194304) / NES_NTSC)); // the player's own table: exact frequency, rounded
  const ref = Uint8Array.from({ length: 2 * N }, (_, i) => (i < N ? stock(i) & 0xff : stock(i - N) >> 8));
  let at = -1;
  for (let i = 0; i + ref.length <= rom.length && at < 0; i++) if (ref.every((b, k) => rom[i + k] === b)) at = i;
  if (at < 0) throw new Error('FamiStudio FDS note table not found in the player: cannot apply the song tuning');
  // The stock table's top 3 entries pass 4095 (12-bit $4082/$4083); Furnace clamps freq to 4095 (fds.cpp).
  for (let i = 0; i < N; i++) { const v = i === 0 ? 0 : Math.min(4095, furnaceTableFreq(i, 0, a4, clock)); rom[at + i] = v & 0xff; rom[at + N + i] = v >> 8; }
}

/** famistudio_vrc7_note_table entry n (index 58 = 440 Hz) at A-4 = `a4`: F-number << block on the VRC7's own 3579545 Hz crystal. */
const vrc7Freq = (n: number, a4: number): number => (a4 * 2 ** ((n - 58) / 12) * 524288 * 72) / 3579545;

/** The value Furnace writes for table entry n (opll.cpp toFreq): the block starts at F-number 343, the F-number is cut off, not
 *  rounded. The stock table rounds, so it plays 2928 where Furnace plays 2912 (Byte-Sized Bop, up to 10 cents sharp). */
export const vrc7NoteTableFreq = (n: number, a4: number): number => {
  if (n === 0) return 0;
  const f = Math.floor(vrc7Freq(n, a4)), block = Math.min(7, 32 - Math.clz32(Math.floor(f / 343)));
  return Math.min(0x1ff, f >> block) << block;
};

/** VRC7 pitch offset in driver units for `u` 1/128 semitone on table index `idx`: the driver shifts pitch envelopes, fine pitch and
 *  slides left by FAMISTUDIO_VRC7_PITCH_SHIFT (3), so a unit is one F-number step in block 3 and exact there and above. */
export const vrc7PitchOffset = (idx: number, u: number, a4: number): number =>
  Math.round((vrc7NoteTableFreq(idx + u / 128, a4) - vrc7NoteTableFreq(idx, a4)) / 8);

/** Rewrite famistudio_vrc7_note_table (97 LSBs, then 97 MSBs) for the song's A-4 and Furnace's F-numbers. */
function retuneVrc7NoteTable(rom: Uint8Array, a4: number): void {
  const N = 97;
  // Stock table: the lowest octave (entries 1-12) rounded, every higher octave doubled from it.
  const stock = (i: number): number => (i === 0 ? 0 : Math.round(vrc7Freq(((i - 1) % 12) + 1, 440)) << Math.floor((i - 1) / 12));
  const ref = Uint8Array.from({ length: 2 * N }, (_, i) => (i < N ? stock(i) & 0xff : stock(i - N) >> 8));
  let at = -1;
  for (let i = 0; i + ref.length <= rom.length && at < 0; i++) if (ref.every((b, k) => rom[i + k] === b)) at = i;
  if (at < 0) throw new Error('FamiStudio VRC7 note table not found in the player: cannot apply the song tuning');
  for (let i = 0; i < N; i++) { const v = vrc7NoteTableFreq(i, a4); rom[at + i] = v & 0xff; rom[at + N + i] = v >> 8; }
}

/** A Furnace period on `clock` as the ROM plays it: unchanged on the PAL player, else the NTSC period of the same pitch. */
const romPeriod = (p: number, clock: number, pal: boolean): number => (pal || clock === NES_NTSC ? p : Math.round(p * NES_NTSC / clock));

/** Note table entry n (index 46 = A-4 at `a4` Hz) as the ROM needs it to play Furnace's period (furnaceTablePeriod).
 *  pal: the PAL player's table, periods on the PAL clock itself. max / divider: see furnaceTablePeriod (VRC6 saw: 0x1000, 14). */
export const noteTablePeriod = (n: number, a4: number, clock = NES_NTSC, pal = false, max = 0x800, divider = 16): number =>
  (n === 0 ? 0 : romPeriod(furnaceTablePeriod(n, 0, a4, clock, max, divider), clock, pal) - 1);

/** FamiStudio has no song tuning: the engine plays A-440 tables (97 LSBs, then 97 MSBs) with exactly rounded periods. Furnace's
 *  A-4 tuning (song.tuning, e.g. 433 or 392) moves every note and its table rounds differently, so rewrite the tables in the ROM:
 *  the 2A03 / MMC5 one, and on VRC6 and 5B players the second copy for 12-bit tone periods and the VRC6 saw table (divider 14). */
function retuneNoteTable(rom: Uint8Array, a4: number, clock: number, pal: boolean, chip?: FamistudioSong['chip']): void {
  const N = 97;
  const rewrite = (divider: number, max: number, from: number): number => {
    const stock = (i: number): number => (i === 0 ? 0 : Math.round(periodRawAt(i, 440) * (16 / divider) * (pal ? NES_CLOCKS[1] / NES_NTSC : 1)) - 1);
    const ref = Uint8Array.from({ length: 2 * N }, (_, i) => (i < N ? stock(i) & 0xff : stock(i - N) >> 8));
    let at = -1;
    for (let i = from; i + ref.length <= rom.length && at < 0; i++) if (ref.every((b, k) => rom[i + k] === b)) at = i;
    if (at < 0) throw new Error('FamiStudio note table not found in the player ROM: cannot apply the song tuning');
    // Furnace clamps the period to the chip's register: 11 bits on the 2A03 (the APU drops bits above it), 12 on VRC6 and 5B.
    for (let i = 0; i < N; i++) { const p = Math.min(max - 1, noteTablePeriod(i, a4, clock, pal, max, divider)); rom[at + i] = p & 0xff; rom[at + N + i] = p >> 8; }
    return at + 2 * N;
  };
  const next = rewrite(16, 0x800, 0);
  if (chip === 'vrc6' || chip === 's5b') rewrite(16, 0x1000, next);
  if (chip === 'vrc6') rewrite(14, 0x1000, next);
}
