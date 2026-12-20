/**
 * Test oracle: runs the real-mode x86 code of a resident Ad Lib driver and logs its OPL writes.
 * Only the instructions such a driver uses are here; anything else throws, it is never skipped.
 * One 64K segment holds code, data and stack (CS = DS = SS), as the driver sets DS from CS.
 */
const CF = 1, ZF = 2, SF = 4, OF = 8;
const AX = 0, CX = 1, DX = 2, BX = 3, SP = 4, BP = 5, SI = 6, DI = 7;
const RETURN_TO = 0xfffe;

export class X86DriverOracle {
  readonly memory = new Uint8Array(0x10000);
  writes: Array<[number, number]> = [];
  private r = new Uint16Array(8);
  private ip = 0;
  private flags = 0;
  private oplRegister = 0;

  constructor(image: Uint8Array) {
    this.memory.set(image);
  }

  /** A far call with word arguments, pushed left to right. Returns the OPL writes it made. */
  call(address: number, ...args: number[]): Array<[number, number]> {
    this.writes = [];
    this.r[SP] = 0xff00;
    for (const a of args) this.push(a);
    this.push(0);
    this.push(RETURN_TO);
    this.ip = address;
    for (let n = 0; this.ip !== RETURN_TO; n++) {
      if (n > 2_000_000) throw new Error(`x86 oracle: no return from ${address.toString(16)}`);
      this.step();
    }
    return this.writes;
  }

  private rd(a: number, wide: boolean): number {
    const m = this.memory;
    return wide ? m[a & 0xffff] | (m[(a + 1) & 0xffff] << 8) : m[a & 0xffff];
  }
  private wr(a: number, v: number, wide: boolean): void {
    this.memory[a & 0xffff] = v;
    if (wide) this.memory[(a + 1) & 0xffff] = v >> 8;
  }
  private push(v: number): void {
    this.r[SP] -= 2;
    this.wr(this.r[SP], v, true);
  }
  private pop(): number {
    const v = this.rd(this.r[SP], true);
    this.r[SP] += 2;
    return v;
  }
  private fetch(wide: boolean): number {
    const v = this.rd(this.ip, wide);
    this.ip = (this.ip + (wide ? 2 : 1)) & 0xffff;
    return v;
  }
  private rel8(): number {
    return (this.fetch(false) << 24) >> 24;
  }
  private getReg(i: number, wide: boolean): number {
    return wide ? this.r[i] : (this.r[i & 3] >> (i & 4 ? 8 : 0)) & 0xff;
  }
  private setReg(i: number, v: number, wide: boolean): void {
    if (wide) this.r[i] = v;
    else if (i & 4) this.r[i & 3] = (this.r[i & 3] & 0xff) | ((v & 0xff) << 8);
    else this.r[i & 3] = (this.r[i & 3] & 0xff00) | (v & 0xff);
  }
  private modrm(wide: boolean): { reg: number; get: () => number; set: (v: number) => void } {
    const b = this.fetch(false);
    const mod = b >> 6, reg = (b >> 3) & 7, rm = b & 7;
    if (mod === 3) return { reg, get: () => this.getReg(rm, wide), set: (v) => this.setReg(rm, v, wide) };
    const r = this.r;
    let a = [r[BX] + r[SI], r[BX] + r[DI], r[BP] + r[SI], r[BP] + r[DI], r[SI], r[DI], r[BP], r[BX]][rm];
    if (mod === 0 && rm === 6) a = this.fetch(true);
    else if (mod === 1) a += this.rel8();
    else if (mod === 2) a += this.fetch(true);
    return { reg, get: () => this.rd(a, wide), set: (v) => this.wr(a, v, wide) };
  }
  private setFlags(v: number, wide: boolean, carry: boolean, overflow: boolean): void {
    this.flags = (carry ? CF : 0) | (overflow ? OF : 0) |
      ((v & (wide ? 0xffff : 0xff)) === 0 ? ZF : 0) | (v & (wide ? 0x8000 : 0x80) ? SF : 0);
  }
  /** add or adc sbb and sub xor cmp, in encoding order. */
  private alu(op: number, a: number, b: number, wide: boolean): number {
    const mask = wide ? 0xffff : 0xff, sign = wide ? 0x8000 : 0x80;
    const carry = op === 2 || op === 3 ? this.flags & CF : 0;
    let v: number, c = false, o = false;
    if (op === 1) v = a | b;
    else if (op === 4) v = a & b;
    else if (op === 6) v = a ^ b;
    else if (op === 0 || op === 2) {
      v = a + b + carry;
      c = v > mask;
      o = (~(a ^ b) & (a ^ v) & sign) !== 0;
    } else {
      v = a - b - carry;
      c = v < 0;
      o = ((a ^ b) & (a ^ v) & sign) !== 0;
    }
    this.setFlags(v, wide, c, o);
    return v & mask;
  }
  private incDec(v: number, d: number, wide: boolean): number {
    const carry = this.flags & CF;
    const out = this.alu(d > 0 ? 0 : 5, v, 1, wide);
    this.flags = (this.flags & ~CF) | carry;
    return out;
  }
  private condition(n: number): boolean {
    const f = this.flags;
    const less = ((f & SF) !== 0) !== ((f & OF) !== 0);
    const tests = [(f & OF) !== 0, (f & CF) !== 0, (f & ZF) !== 0, (f & (CF | ZF)) !== 0, (f & SF) !== 0, null, less,
      less || (f & ZF) !== 0];
    const t = tests[n >> 1];
    if (t === null) throw new Error('x86 oracle: parity condition');
    return (n & 1) === 1 ? !t : t;
  }

  private step(): void {
    const at = this.ip;
    const op = this.fetch(false);
    const wide = (op & 1) === 1;
    const r = this.r;
    if (op < 0x40 && (op & 7) < 6) {
      const kind = op >> 3;
      if ((op & 7) < 4) {
        const m = this.modrm(wide);
        const toReg = (op & 2) !== 0;
        const a = m.get(), b = this.getReg(m.reg, wide);
        const v = toReg ? this.alu(kind, b, a, wide) : this.alu(kind, a, b, wide);
        if (kind !== 7) (toReg ? (x: number) => this.setReg(m.reg, x, wide) : m.set)(v);
      } else {
        const v = this.alu(kind, this.getReg(AX, wide), this.fetch(wide), wide);
        if (kind !== 7) this.setReg(AX, v, wide);
      }
    } else if (op >= 0x40 && op < 0x50) r[op & 7] = this.incDec(r[op & 7], op < 0x48 ? 1 : -1, true);
    else if (op >= 0x50 && op < 0x58) this.push(r[op & 7]);
    else if (op >= 0x58 && op < 0x60) { const v = this.pop(); r[op & 7] = v; }
    else if (op >= 0x70 && op < 0x80) {
      const d = this.rel8();
      if (this.condition(op & 15)) this.ip = (this.ip + d) & 0xffff;
    } else if (op >= 0xb0 && op < 0xc0) this.setReg(op & 7, this.fetch(op >= 0xb8), op >= 0xb8);
    else if (op > 0x90 && op < 0x98) { const v = r[AX]; r[AX] = r[op & 7]; r[op & 7] = v; }
    else switch (op) {
      // Segment registers all name the one segment: they move over the stack and nothing else.
      case 0x06: case 0x0e: case 0x16: case 0x1e: this.push(0); break;
      case 0x07: case 0x17: case 0x1f: this.pop(); break;
      case 0x8c: this.modrm(true).set(0); break;
      case 0x8e: this.modrm(true).get(); break;
      case 0x2e: case 0x3e: case 0x26: case 0x90: case 0xfa: case 0xfb: case 0xfc: break;
      case 0x9c: this.push(this.flags); break;
      case 0x9d: this.flags = this.pop(); break;
      case 0x80: case 0x81: case 0x83: {
        const m = this.modrm(wide);
        const b = op === 0x83 ? this.rel8() & 0xffff : this.fetch(wide);
        const v = this.alu(m.reg, m.get(), b, wide);
        if (m.reg !== 7) m.set(v);
        break;
      }
      case 0x86: case 0x87: {
        const m = this.modrm(wide);
        const v = m.get();
        m.set(this.getReg(m.reg, wide));
        this.setReg(m.reg, v, wide);
        break;
      }
      case 0x88: case 0x89: { const m = this.modrm(wide); m.set(this.getReg(m.reg, wide)); break; }
      case 0x8a: case 0x8b: { const m = this.modrm(wide); this.setReg(m.reg, m.get(), wide); break; }
      case 0xa0: case 0xa1: this.setReg(AX, this.rd(this.fetch(true), wide), wide); break;
      case 0xa2: case 0xa3: this.wr(this.fetch(true), this.getReg(AX, wide), wide); break;
      case 0xaa: case 0xab: this.wr(r[DI], this.getReg(AX, wide), wide); r[DI] += wide ? 2 : 1; break;
      case 0xac: case 0xad: this.setReg(AX, this.rd(r[SI], wide), wide); r[SI] += wide ? 2 : 1; break;
      case 0xf2: case 0xf3: {  // rep stos: the processor takes either prefix
        const next = this.fetch(false);
        if (next !== 0xaa && next !== 0xab) throw new Error(`x86 oracle: rep ${next.toString(16)}`);
        for (; r[CX]; r[CX]--) { this.wr(r[DI], r[AX], next === 0xab); r[DI] += next === 0xab ? 2 : 1; }
        break;
      }
      case 0xc6: case 0xc7: { const m = this.modrm(wide); m.set(this.fetch(wide)); break; }
      case 0xd0: case 0xd1: case 0xd2: case 0xd3: {
        const m = this.modrm(wide);
        const bits = wide ? 16 : 8, mask = wide ? 0xffff : 0xff;
        let v = m.get(), c = (this.flags & CF) !== 0;
        for (let n = op & 2 ? r[CX] & 0xff : 1; n > 0; n--) {
          if (m.reg === 4) { c = (v >> (bits - 1)) === 1; v = (v << 1) & mask; }
          else if (m.reg === 5) { c = (v & 1) === 1; v >>= 1; }
          else if (m.reg === 1) { c = (v & 1) === 1; v = (v >> 1) | (c ? 1 << (bits - 1) : 0); }
          else throw new Error(`x86 oracle: shift ${m.reg} at ${at.toString(16)}`);
        }
        this.setFlags(v, wide, c, false);
        m.set(v);
        break;
      }
      case 0xe2: { const d = this.rel8(); if (--r[CX]) this.ip = (this.ip + d) & 0xffff; break; }
      case 0xe8: { const d = this.fetch(true); this.push(this.ip); this.ip = (this.ip + d) & 0xffff; break; }
      case 0xe9: { const d = this.fetch(true); this.ip = (this.ip + d) & 0xffff; break; }
      case 0xeb: { const d = this.rel8(); this.ip = (this.ip + d) & 0xffff; break; }
      case 0xc3: this.ip = this.pop(); break;
      case 0xcb: this.ip = this.pop(); this.pop(); break;
      case 0xec: this.setReg(AX, 0, false); break;
      case 0xe4: case 0xe6: {  // the PC speaker gate, the only fixed port
        const port = this.fetch(false);
        if (port !== 0x61) throw new Error(`x86 oracle: port ${port.toString(16)}`);
        if (op === 0xe4) this.setReg(AX, 0, false);
        break;
      }
      case 0xee: {
        const al = r[AX] & 0xff;
        if (r[DX] === 0x388) this.oplRegister = al;
        else if (r[DX] === 0x389) this.writes.push([this.oplRegister, al]);
        else throw new Error(`x86 oracle: out to port ${r[DX].toString(16)}`);
        break;
      }
      case 0xf6: case 0xf7: {
        const m = this.modrm(wide);
        if (m.reg === 2) m.set(~m.get());
        else if (m.reg === 3) m.set(this.alu(5, 0, m.get(), wide));
        else if (m.reg === 6 && !wide) {
          const d = m.get(), q = Math.floor(r[AX] / d);
          if (!d || q > 0xff) throw new Error('x86 oracle: divide overflow');
          r[AX] = q | ((r[AX] % d) << 8);
        } else throw new Error(`x86 oracle: f6/${m.reg} at ${at.toString(16)}`);
        break;
      }
      case 0xfe: case 0xff: {
        const m = this.modrm(wide);
        if (m.reg < 2) m.set(this.incDec(m.get(), m.reg ? -1 : 1, wide));
        else if (wide && m.reg === 2) { const to = m.get(); this.push(this.ip); this.ip = to; }
        else if (wide && m.reg === 4) this.ip = m.get();
        else throw new Error(`x86 oracle: fe/${m.reg} at ${at.toString(16)}`);
        break;
      }
      default: throw new Error(`x86 oracle: opcode ${op.toString(16)} at ${at.toString(16)}`);
    }
  }
}
