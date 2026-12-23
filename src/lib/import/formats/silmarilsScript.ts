/**
 * silmarilsScript.ts - the instrument slots of a Silmarils (.mok) song.
 *
 * A song names its samples in a small script the player runs before it plays. This is a port of that interpreter
 * (third-party/nuade/players/silmarils/sil_script.c), of the block reader and unpacker (sil_module.c) and of the start
 * sequence (silmarils.c run_first_script + start_subsong). It reads data only; playback stays in the player.
 */

export interface SilmarilsSlot {
  pcm: Uint8Array;
  /** Bytes; both 0 when the sample plays once. */
  loopStart: number;
  loopEnd: number;
  /** Added to the note byte before the period table (the slot's play-time transpose). */
  noteBase: number;
}

export const SIL_SLOTS = 32;
const SAMPLE_HEADER = 0x10;
const VARIABLES = 0x24;
const FLAG_VARIABLE = 0x0C;
const CALL_DEPTH = 2;
const MAX_NESTING = 64;
const MAX_STEPS = 100_000;
/** Up to this many sample blocks the player takes its samples from a separate main file. */
const MAIN_FILE_SAMPLES = 2;
const DELTAS = [0xDE, 0xEB, 0xF3, 0xF8, 0xFB, 0xFD, 0xFE, 0xFF, 0x01, 0x02, 0x03, 0x05, 0x08, 0x0D, 0x15, 0x22];

const s8 = (v: number) => (v << 24) >> 24;
const s16 = (v: number) => (v << 16) >> 16;

class Refused extends Error {}

/** A bounded big-endian view: the player refuses a song that reads outside its memory. */
class Memory {
  readonly data: Uint8Array;
  constructor(data: Uint8Array) { this.data = data; }
  u8(at: number): number {
    if (at < 0 || at >= this.data.length) throw new Refused();
    return this.data[at];
  }
  u16(at: number): number { return (this.u8(at) << 8) | this.u8(at + 1); }
  u32(at: number): number { return ((this.u16(at) << 16) | this.u16(at + 2)) >>> 0; }
}

/** Block types 1 and 2 are samples, 0 and 3 music. */
const isSample = (type: number) => type === 1 || type === 2;

/** sil_image_unpack: the table is found from the first byte of the file, not from the base. */
function unpackBlocks(m: Memory): void {
  const header = m.u32(0x0E);
  const table = header + m.u32(header + 0x0C);
  const count = m.u16(header + 0x10);
  for (let i = 0; i < count; i++) {
    const block = table + 4 * i + m.u32(table + 4 * i);
    if (!isSample(m.u8(block)) || m.u8(block + 6) !== 1) continue;
    const size = m.u32(block + 2);
    if (size < SAMPLE_HEADER + 4 || block + size > m.data.length) throw new Refused();
    const at = block + SAMPLE_HEADER;
    const source = m.data.slice(at, at + ((size - SAMPLE_HEADER) >> 1));
    let value = source[0];
    let out = at;
    m.data[out++] = value;
    for (let k = 1; k < source.length; k++) {
      m.data[out++] = value = (value + DELTAS[source[k] >> 4]) & 0xFF;
      m.data[out++] = value = (value + DELTAS[source[k] & 15]) & 0xFF;
    }
    m.data[out - 2] = 0;
    m.data[out - 1] = 0;
    new DataView(m.data.buffer).setUint32(block + 2, size - 2);
  }
}

/** The script state the player keeps between runs: the slots. `blocks` are the file offsets of the block table's blocks. */
class Script {
  readonly slots: Array<{ sample: number; noteBase: number }> = Array.from({ length: SIL_SLOTS }, () => ({ sample: 0, noteBase: 0 }));
  private readonly variables = new DataView(new ArrayBuffer(VARIABLES));
  private pc = 0;
  private value = 0;
  private left = 0;
  private nesting = 0;
  private calls: number[] = [];

  private readonly m: Memory;
  private readonly base: number;
  private readonly blocks: readonly number[];

  constructor(m: Memory, base: number, blocks: readonly number[]) {
    this.m = m;
    this.base = base;
    this.blocks = blocks;
  }

  /** sil_script_run_song: throws where the player refuses the song. */
  run(flag: number): void {
    for (let i = 0; i < VARIABLES; i++) this.variables.setUint8(i, 0);
    this.variables.setInt16(FLAG_VARIABLE, flag);
    this.pc = this.base + 0x18;
    if (this.m.u16(this.pc) === 0xA142) this.pc += 2;
    this.calls = [];
    this.value = 0;
    for (let steps = 0; steps < MAX_STEPS; steps++) {
      this.nesting = 0;
      if (!this.statement()) return;
    }
    throw new Refused();
  }

  private fetch8(): number { return this.m.u8(this.pc++); }
  private fetch16(): number { return (this.fetch8() << 8) | this.fetch8(); }
  private fetch24(): number { return ((((this.fetch8() << 8) | this.fetch8()) << 8 | this.fetch8()) << 8) >> 8; }
  private align(): void { this.pc += this.pc & 1; }

  private variable(index: number, width: 1 | 2): number {
    if (index + width > VARIABLES) throw new Refused();
    return width === 1 ? this.variables.getInt8(index) : this.variables.getInt16(index);
  }

  private setVariable(index: number, width: 1 | 2, value: number): void {
    if (index + width > VARIABLES) throw new Refused();
    if (width === 1) this.variables.setInt8(index, value); else this.variables.setInt16(index, value);
  }

  private operand(): void {
    this.left = this.value;
    this.evaluate();
  }

  private evaluate(): void {
    if (this.nesting >= MAX_NESTING) throw new Refused();
    this.nesting++;
    switch (this.fetch8()) {
      case 0x00: this.value = s8(this.fetch8()); break;
      case 0x02: this.value = s16(this.fetch16()); break;
      case 0x12: this.value = this.variable(this.fetch8(), 1); break;
      case 0x14: this.value = this.variable(this.fetch8(), 2); break;
      case 0x1E: this.value = s8(this.m.u8(this.base + s16(this.fetch16()))); break;
      case 0x38:
        while (this.m.u8(this.pc) !== 0x3A) this.evaluate();
        this.pc++;
        break;
      case 0x4A: this.operand(); this.value = this.left === this.value ? -1 : 0; break;
      case 0x4E: this.operand(); this.value = this.left <= this.value ? -1 : 0; break;
      case 0x56: this.operand(); this.value = s16(this.left + this.value); break;
      // The subtraction leaves its result in the left operand too.
      case 0x58: this.operand(); this.left = this.value = s16(this.left - this.value); break;
      default: throw new Refused();
    }
    this.nesting--;
  }

  private assign(): void {
    const target = this.fetch8();
    if (target === 0x12) this.setVariable(this.fetch8(), 1, this.value);
    else if (target === 0x14) this.setVariable(this.fetch8(), 2, this.value);
    else if (target === 0x1E) {
      const at = this.base + s16(this.fetch16());
      this.m.u8(at);
      this.m.data[at] = this.value & 0xFF;
    } else throw new Refused();
  }

  private call(displacement: number): void {
    if (this.calls.length >= CALL_DEPTH) throw new Refused();
    this.calls.push(this.pc);
    this.pc += displacement;
  }

  /** Read the operand first: the displacement counts from the byte behind it. */
  private jump(displacement: number, taken = true): void {
    if (taken) this.pc += displacement;
  }

  private search(): void {
    this.evaluate();
    let left = this.fetch8();
    this.align();
    for (;;) {
      const entry = s16(this.fetch16());
      if (this.value === entry) { this.jump(s16(this.fetch16())); return; }
      this.pc += 2;
      if (this.value < entry) { this.pc += 4 * left; return; }
      if (--left < 0) return;
    }
  }

  private indexJump(): void {
    this.evaluate();
    const last = this.fetch8();
    this.align();
    this.value = s16(this.value + s16(this.fetch16()));
    if (this.value < 0 || this.value > last) { this.pc += 2 * last + 2; return; }
    this.pc += 2 * this.value;
    this.jump(s16(this.fetch16()));
  }

  private block(index: number): number {
    if (index < 0 || index >= this.blocks.length) throw new Refused();
    return this.blocks[index];
  }

  private defineSample(): void {
    this.evaluate();
    const slot = this.value & (SIL_SLOTS - 1);
    this.evaluate();
    const index = this.value;
    this.evaluate();
    if (index < 0) { this.slots[slot] = { sample: 0, noteBase: 0 }; return; }
    const block = this.block(index);
    if (isSample(this.m.u8(block))) this.slots[slot] = { sample: block, noteBase: this.value & 0xFFFF };
  }

  /** Returns false when the script has ended. */
  private statement(): boolean {
    switch (this.fetch8()) {
      case 0x05: this.call(s8(this.fetch8())); break;
      case 0x06: this.call(s16(this.fetch16())); break;
      case 0x07: this.call(this.fetch24()); break;
      case 0x0A: this.jump(this.fetch24()); break;
      case 0x11: {
        const back = this.calls.pop();
        if (back === undefined) throw new Refused();
        this.pc = back;
        break;
      }
      case 0x14: this.jump(this.fetch24(), this.value === 0); break;
      case 0x15: this.jump(s8(this.fetch8()), this.value !== 0); break;
      case 0x1E: this.operand(); this.assign(); break;
      case 0x1F: this.operand(); break;
      case 0x20: {
        this.operand();
        if (this.fetch8() !== 0x14) throw new Refused();
        const index = this.fetch8();
        this.setVariable(index, 2, this.variable(index, 2) + this.value);
        break;
      }
      case 0x2E: this.search(); break;
      case 0x2F: this.indexJump(); break;
      case 0x3F: case 0x42: return false;
      case 0x40: this.fetch16(); this.value = -1; this.assign(); break;
      // Music: the block, then five values (the tempo is the second). The grid shows every music block, so none is kept.
      case 0x95:
        this.evaluate();
        this.block(this.value);
        for (let i = 0; i < 5; i++) this.evaluate();
        break;
      case 0x97: case 0xD5: this.evaluate(); break;
      case 0xA1: break;
      case 0xCD: this.defineSample(); break;
      default: throw new Refused();
    }
    return true;
  }
}

/**
 * The slots the song's script fills, by slot number. `base` is where the song starts in the file (0 or 6), `blocks` the file
 * offsets of its blocks. Null when they are not in this file (they come from a separate main file) or the player refuses the song.
 * shortcut: the slots of the first subsong; read them per subsong if a song turns up that swaps samples between subsongs.
 */
export function readSilmarilsSlots(file: Uint8Array, base: number, blocks: readonly number[]): Map<number, SilmarilsSlot> | null {
  const m = new Memory(file.slice());
  try {
    if (blocks.filter((at) => m.u16(at + 6) !== 0xFF02).length <= MAIN_FILE_SAMPLES) return null;
    unpackBlocks(m);
    const script = new Script(m, base, blocks);
    script.run(0);
    const startsWithSample = m.u16(0x18) === 0xCD00;
    // The second run is InitPlayer's with the flag set; the player's own start of the subsong repeats the last run.
    if (startsWithSample || script.slots.every((s) => s.sample === script.slots[0].sample)) script.run(1);
    const slots = new Map<number, SilmarilsSlot>();
    script.slots.forEach(({ sample, noteBase }, slot) => {
      if (sample === 0) return;
      const data = sample + SAMPLE_HEADER;
      const pcm = m.data.slice(data, sample + m.u32(sample + 2));
      const loopStart = m.u32(sample + 8);
      const loopEnd = loopStart === 0 ? 0 : m.u32(sample + 12) || pcm.length;
      slots.set(slot, { pcm, loopStart, loopEnd, noteBase });
    });
    return slots;
  } catch (e) {
    if (e instanceof Refused) return null;
    throw e;
  }
}
