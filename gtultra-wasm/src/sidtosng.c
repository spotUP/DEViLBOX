/*
 * sidtosng.c - .sid to GoatTracker .sng conversion inside gtultra-wasm.
 *
 * Stage 1 (this file so far): the 6502 trace of a PSID/RSID tune, a 1:1 port of
 * src/lib/import/cpu/Cpu6502.ts and runSIDEmulation/traceSid in
 * src/lib/import/formats/SIDParser.ts. The TypeScript is the reference: every
 * quirk (unmasked PC, indexed address carry into the next page masked only at
 * the bus, BRK eating the cycle budget, no decimal mode) is kept so the trace
 * is byte-identical.
 *
 * Stage 2 (pending): the note decoder and GoatTracker builder ported from
 * sidTraceDecode.ts and sidTraceToGoatTracker.ts. Those carry ideas from
 * SidTranscriber (MagSID), licensed GPL-2.0-or-later.
 */
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#else
#define EMSCRIPTEN_KEEPALIVE
#endif

/* ---------- 6502 core (Cpu6502.ts) ---------- */

static uint8_t *g_ram;
static uint8_t g_sidRegs[0x20 * 3];
static int g_chipBases[3];
static int g_chips;
static int g_ciaTimerA, g_ciaTimerACycles;

static int chipOf(int addr) {
  for (int c = 0; c < g_chips; c++) if (addr >= g_chipBases[c] && addr < g_chipBases[c] + 0x20) return c;
  return -1;
}

static int memRead(int addr) {
  addr &= 0xFFFF;
  if ((addr >= 0xD400 && addr < 0xD800) || addr >= 0xDE00) { int c = chipOf(addr); if (c >= 0) return g_sidRegs[c * 0x20 + addr - g_chipBases[c]]; }
  if (addr == 0xDC04) return g_ciaTimerA & 0xFF;
  if (addr == 0xDC05) return (g_ciaTimerA >> 8) & 0xFF;
  if (addr == 0xDC0D) return 0x01;
  if (addr == 0xD012) return (g_ciaTimerACycles >> 6) & 0xFF;
  if (addr == 0xD011) return 0x1B;
  return g_ram[addr];
}

static void memWrite(int addr, int val) {
  addr &= 0xFFFF;
  g_ram[addr] = (uint8_t)val;
  if ((addr >= 0xD400 && addr < 0xD800) || addr >= 0xDE00) { int c = chipOf(addr); if (c >= 0) g_sidRegs[c * 0x20 + addr - g_chipBases[c]] = (uint8_t)val; }
  if (addr == 0xDC04) g_ciaTimerA = (g_ciaTimerA & 0xFF00) | val;
  if (addr == 0xDC05) g_ciaTimerA = (g_ciaTimerA & 0x00FF) | (val << 8);
}

static int A, X, Y, SP, PC;
static int fN, fV, fB, fD, fI, fZ, fC;

static int rd(int a) { return memRead(a & 0xFFFF) & 0xFF; }
static void wr(int a, int v) { memWrite(a & 0xFFFF, v & 0xFF); }
static int rd16wrap(int a) { return rd(a) | (rd((a & 0xFF00) | ((a + 1) & 0xFF)) << 8); }
static int fetch(void) { return rd(PC++); }
static int fetch16(void) { int lo = fetch(); int hi = fetch(); return lo | (hi << 8); }
static void push(int v) { wr(0x0100 | SP, v); SP = (SP - 1) & 0xFF; }
static int pop(void) { SP = (SP + 1) & 0xFF; return rd(0x0100 | SP); }
static int getP(void) { return (fN << 7) | (fV << 6) | (1 << 5) | (fB << 4) | (fD << 3) | (fI << 2) | (fZ << 1) | fC; }
static void setP(int v) { fN = (v >> 7) & 1; fV = (v >> 6) & 1; fB = (v >> 4) & 1; fD = (v >> 3) & 1; fI = (v >> 2) & 1; fZ = (v >> 1) & 1; fC = v & 1; }
static void nz(int v) { fN = (v >> 7) & 1; fZ = v == 0 ? 1 : 0; }
static void adc(int val) {
  int r = A + val + fC;
  fV = (~(A ^ val) & (A ^ r) & 0x80) ? 1 : 0;
  fC = r > 0xFF ? 1 : 0;
  A = r & 0xFF; nz(A);
}
static void sbc(int val) { adc(val ^ 0xFF); }
static void cmp(int a, int b) { int r = a - b; fN = (r >> 7) & 1; fZ = (r & 0xFF) == 0 ? 1 : 0; fC = a >= b ? 1 : 0; }
static void branch(int cond) { int off = fetch(); if (cond) PC = (PC + (off < 0x80 ? off : off - 0x100)) & 0xFFFF; }
static int asl_(int v) { fC = (v >> 7) & 1; v = (v << 1) & 0xFF; nz(v); return v; }
static int lsr_(int v) { fC = v & 1; v = v >> 1; nz(v); return v; }
static int rol_(int v) { int c = fC; fC = (v >> 7) & 1; v = ((v << 1) | c) & 0xFF; nz(v); return v; }
static int ror_(int v) { int c = fC; fC = v & 1; v = (v >> 1) | (c << 7); nz(v); return v; }

static void cpuReset(int pc) { PC = pc; SP = 0xFD; A = X = Y = 0; fN = 0; fV = 0; fB = 1; fD = 0; fI = 1; fZ = 1; fC = 0; }

/* Addressing helpers: return an address (unmasked, as in the TS). */
#define ZP()   (fetch())
#define ZPX()  ((fetch() + X) & 0xFF)
#define ZPY()  ((fetch() + Y) & 0xFF)
#define ABS()  (fetch16())
#define ABX()  (fetch16() + X)
#define ABY()  (fetch16() + Y)
#define IZX()  (rd16wrap((fetch() + X) & 0xFF))
#define IZY()  (rd16wrap(fetch()) + Y)

#define LD(R, v, c) { int t_ = (v); R = t_; nz(t_); return c; }
#define RMW(addrExpr, fn, c) { int a_ = addrExpr; wr(a_, fn(rd(a_))); return c; }
#define INCM(addrExpr, d, c) { int a_ = addrExpr; int v_ = (rd(a_) + (d)) & 0xFF; wr(a_, v_); nz(v_); return c; }
#define DCP(addrExpr, c) { int a_ = addrExpr; int v_ = (rd(a_) - 1) & 0xFF; wr(a_, v_); cmp(A, v_); return c; }
#define ISB(addrExpr, c) { int a_ = addrExpr; int v_ = (rd(a_) + 1) & 0xFF; wr(a_, v_); sbc(v_); return c; }
#define SLO(addrExpr, c) { int a_ = addrExpr; int v_ = asl_(rd(a_)); wr(a_, v_); A |= v_; nz(A); return c; }
#define RLA(addrExpr, c) { int a_ = addrExpr; int v_ = rol_(rd(a_)); wr(a_, v_); A &= v_; nz(A); return c; }
#define SRE(addrExpr, c) { int a_ = addrExpr; int v_ = lsr_(rd(a_)); wr(a_, v_); A ^= v_; nz(A); return c; }
#define RRA(addrExpr, c) { int a_ = addrExpr; int v_ = ror_(rd(a_)); wr(a_, v_); adc(v_); return c; }

static int step(void) {
  int op = fetch();
  switch (op) {
    /* LDA */
    case 0xA9: LD(A, fetch(), 2)
    case 0xA5: LD(A, rd(ZP()), 3)
    case 0xB5: LD(A, rd(ZPX()), 4)
    case 0xAD: LD(A, rd(ABS()), 4)
    case 0xBD: LD(A, rd(ABX()), 4)
    case 0xB9: LD(A, rd(ABY()), 4)
    case 0xA1: LD(A, rd(IZX()), 6)
    case 0xB1: LD(A, rd(IZY()), 5)
    /* LDX */
    case 0xA2: LD(X, fetch(), 2)
    case 0xA6: LD(X, rd(ZP()), 3)
    case 0xB6: LD(X, rd(ZPY()), 4)
    case 0xAE: LD(X, rd(ABS()), 4)
    case 0xBE: LD(X, rd(ABY()), 4)
    /* LDY */
    case 0xA0: LD(Y, fetch(), 2)
    case 0xA4: LD(Y, rd(ZP()), 3)
    case 0xB4: LD(Y, rd(ZPX()), 4)
    case 0xAC: LD(Y, rd(ABS()), 4)
    case 0xBC: LD(Y, rd(ABX()), 4)
    /* STA / STX / STY */
    case 0x85: wr(ZP(), A); return 3;
    case 0x95: wr(ZPX(), A); return 4;
    case 0x8D: wr(ABS(), A); return 4;
    case 0x9D: wr(ABX(), A); return 5;
    case 0x99: wr(ABY(), A); return 5;
    case 0x81: wr(IZX(), A); return 6;
    case 0x91: wr(IZY(), A); return 6;
    case 0x86: wr(ZP(), X); return 3;
    case 0x96: wr(ZPY(), X); return 4;
    case 0x8E: wr(ABS(), X); return 4;
    case 0x84: wr(ZP(), Y); return 3;
    case 0x94: wr(ZPX(), Y); return 4;
    case 0x8C: wr(ABS(), Y); return 4;
    /* Transfers */
    case 0xAA: X = A; nz(X); return 2;
    case 0xA8: Y = A; nz(Y); return 2;
    case 0x8A: A = X; nz(A); return 2;
    case 0x98: A = Y; nz(A); return 2;
    case 0xBA: X = SP; nz(X); return 2;
    case 0x9A: SP = X; return 2;
    /* Stack */
    case 0x48: push(A); return 3;
    case 0x68: A = pop(); nz(A); return 4;
    case 0x08: push(getP() | 0x10); return 3;
    case 0x28: setP(pop()); return 4;
    /* ADC */
    case 0x69: adc(fetch()); return 2;
    case 0x65: adc(rd(ZP())); return 3;
    case 0x75: adc(rd(ZPX())); return 4;
    case 0x6D: adc(rd(ABS())); return 4;
    case 0x7D: adc(rd(ABX())); return 4;
    case 0x79: adc(rd(ABY())); return 4;
    case 0x61: adc(rd(IZX())); return 6;
    case 0x71: adc(rd(IZY())); return 5;
    /* SBC */
    case 0xE9: sbc(fetch()); return 2;
    case 0xE5: sbc(rd(ZP())); return 3;
    case 0xF5: sbc(rd(ZPX())); return 4;
    case 0xED: sbc(rd(ABS())); return 4;
    case 0xFD: sbc(rd(ABX())); return 4;
    case 0xF9: sbc(rd(ABY())); return 4;
    case 0xE1: sbc(rd(IZX())); return 6;
    case 0xF1: sbc(rd(IZY())); return 5;
    /* AND */
    case 0x29: A &= fetch(); nz(A); return 2;
    case 0x25: A &= rd(ZP()); nz(A); return 3;
    case 0x35: A &= rd(ZPX()); nz(A); return 4;
    case 0x2D: A &= rd(ABS()); nz(A); return 4;
    case 0x3D: A &= rd(ABX()); nz(A); return 4;
    case 0x39: A &= rd(ABY()); nz(A); return 4;
    case 0x21: A &= rd(IZX()); nz(A); return 6;
    case 0x31: A &= rd(IZY()); nz(A); return 5;
    /* ORA */
    case 0x09: A |= fetch(); nz(A); return 2;
    case 0x05: A |= rd(ZP()); nz(A); return 3;
    case 0x15: A |= rd(ZPX()); nz(A); return 4;
    case 0x0D: A |= rd(ABS()); nz(A); return 4;
    case 0x1D: A |= rd(ABX()); nz(A); return 4;
    case 0x19: A |= rd(ABY()); nz(A); return 4;
    case 0x01: A |= rd(IZX()); nz(A); return 6;
    case 0x11: A |= rd(IZY()); nz(A); return 5;
    /* EOR */
    case 0x49: A ^= fetch(); nz(A); return 2;
    case 0x45: A ^= rd(ZP()); nz(A); return 3;
    case 0x55: A ^= rd(ZPX()); nz(A); return 4;
    case 0x4D: A ^= rd(ABS()); nz(A); return 4;
    case 0x5D: A ^= rd(ABX()); nz(A); return 4;
    case 0x59: A ^= rd(ABY()); nz(A); return 4;
    case 0x41: A ^= rd(IZX()); nz(A); return 6;
    case 0x51: A ^= rd(IZY()); nz(A); return 5;
    /* CMP / CPX / CPY */
    case 0xC9: cmp(A, fetch()); return 2;
    case 0xC5: cmp(A, rd(ZP())); return 3;
    case 0xD5: cmp(A, rd(ZPX())); return 4;
    case 0xCD: cmp(A, rd(ABS())); return 4;
    case 0xDD: cmp(A, rd(ABX())); return 4;
    case 0xD9: cmp(A, rd(ABY())); return 4;
    case 0xC1: cmp(A, rd(IZX())); return 6;
    case 0xD1: cmp(A, rd(IZY())); return 5;
    case 0xE0: cmp(X, fetch()); return 2;
    case 0xE4: cmp(X, rd(ZP())); return 3;
    case 0xEC: cmp(X, rd(ABS())); return 4;
    case 0xC0: cmp(Y, fetch()); return 2;
    case 0xC4: cmp(Y, rd(ZP())); return 3;
    case 0xCC: cmp(Y, rd(ABS())); return 4;
    /* BIT */
    case 0x24: { int v = rd(ZP()); fZ = (A & v) ? 0 : 1; fN = (v >> 7) & 1; fV = (v >> 6) & 1; return 3; }
    case 0x2C: { int v = rd(ABS()); fZ = (A & v) ? 0 : 1; fN = (v >> 7) & 1; fV = (v >> 6) & 1; return 4; }
    /* INC / DEC */
    case 0xE6: INCM(ZP(), 1, 5)
    case 0xF6: INCM(ZPX(), 1, 6)
    case 0xEE: INCM(ABS(), 1, 6)
    case 0xFE: INCM(ABX(), 1, 7)
    case 0xC6: INCM(ZP(), -1, 5)
    case 0xD6: INCM(ZPX(), -1, 6)
    case 0xCE: INCM(ABS(), -1, 6)
    case 0xDE: INCM(ABX(), -1, 7)
    case 0xE8: X = (X + 1) & 0xFF; nz(X); return 2;
    case 0xCA: X = (X - 1) & 0xFF; nz(X); return 2;
    case 0xC8: Y = (Y + 1) & 0xFF; nz(Y); return 2;
    case 0x88: Y = (Y - 1) & 0xFF; nz(Y); return 2;
    /* Shifts */
    case 0x0A: A = asl_(A); return 2;
    case 0x06: RMW(ZP(), asl_, 5)
    case 0x16: RMW(ZPX(), asl_, 6)
    case 0x0E: RMW(ABS(), asl_, 6)
    case 0x1E: RMW(ABX(), asl_, 7)
    case 0x4A: A = lsr_(A); return 2;
    case 0x46: RMW(ZP(), lsr_, 5)
    case 0x56: RMW(ZPX(), lsr_, 6)
    case 0x4E: RMW(ABS(), lsr_, 6)
    case 0x5E: RMW(ABX(), lsr_, 7)
    case 0x2A: A = rol_(A); return 2;
    case 0x26: RMW(ZP(), rol_, 5)
    case 0x36: RMW(ZPX(), rol_, 6)
    case 0x2E: RMW(ABS(), rol_, 6)
    case 0x3E: RMW(ABX(), rol_, 7)
    case 0x6A: A = ror_(A); return 2;
    case 0x66: RMW(ZP(), ror_, 5)
    case 0x76: RMW(ZPX(), ror_, 6)
    case 0x6E: RMW(ABS(), ror_, 6)
    case 0x7E: RMW(ABX(), ror_, 7)
    /* JMP / JSR / RTS / RTI */
    case 0x4C: PC = fetch16(); return 3;
    case 0x6C: PC = rd16wrap(fetch16()); return 5;
    case 0x20: { int addr = fetch16(); int ret = PC - 1; push((ret >> 8) & 0xFF); push(ret & 0xFF); PC = addr; return 6; }
    case 0x60: { int lo = pop(); int hi = pop(); PC = (lo | (hi << 8)) + 1; return 6; }
    case 0x40: { setP(pop()); int lo = pop(); int hi = pop(); PC = lo | (hi << 8); return 6; }
    /* Branches */
    case 0x90: branch(fC == 0); return 2;
    case 0xB0: branch(fC == 1); return 2;
    case 0xF0: branch(fZ == 1); return 2;
    case 0xD0: branch(fZ == 0); return 2;
    case 0x30: branch(fN == 1); return 2;
    case 0x10: branch(fN == 0); return 2;
    case 0x70: branch(fV == 1); return 2;
    case 0x50: branch(fV == 0); return 2;
    /* Flags */
    case 0x18: fC = 0; return 2;
    case 0x38: fC = 1; return 2;
    case 0x58: fI = 0; return 2;
    case 0x78: fI = 1; return 2;
    case 0xD8: fD = 0; return 2;
    case 0xF8: fD = 1; return 2;
    case 0xB8: fV = 0; return 2;
    /* NOPs */
    case 0xEA: return 2;
    case 0x1A: case 0x3A: case 0x5A: case 0x7A: case 0xDA: case 0xFA: return 2;
    case 0x80: case 0x82: case 0x89: case 0xC2: case 0xE2: fetch(); return 2;
    case 0x04: case 0x44: case 0x64: fetch(); return 3;
    case 0x0C: fetch16(); return 4;
    case 0x14: case 0x34: case 0x54: case 0x74: case 0xD4: case 0xF4: fetch(); return 4;
    case 0x1C: case 0x3C: case 0x5C: case 0x7C: case 0xDC: case 0xFC: fetch16(); return 4;
    /* LAX */
    case 0xA7: { int v = rd(ZP()); A = v; X = v; nz(v); return 3; }
    case 0xB7: { int v = rd(ZPY()); A = v; X = v; nz(v); return 4; }
    case 0xAF: { int v = rd(ABS()); A = v; X = v; nz(v); return 4; }
    case 0xBF: { int v = rd(ABY()); A = v; X = v; nz(v); return 4; }
    case 0xA3: { int v = rd(IZX()); A = v; X = v; nz(v); return 6; }
    case 0xB3: { int v = rd(IZY()); A = v; X = v; nz(v); return 5; }
    /* SAX */
    case 0x87: wr(ZP(), A & X); return 3;
    case 0x97: wr(ZPY(), A & X); return 4;
    case 0x8F: wr(ABS(), A & X); return 4;
    case 0x83: wr(IZX(), A & X); return 6;
    /* DCP */
    case 0xC7: DCP(ZP(), 5)
    case 0xD7: DCP(ZPX(), 6)
    case 0xCF: DCP(ABS(), 6)
    case 0xDF: DCP(ABX(), 7)
    case 0xDB: DCP(ABY(), 7)
    case 0xC3: DCP(IZX(), 8)
    case 0xD3: DCP(IZY(), 8)
    /* ISB */
    case 0xE7: ISB(ZP(), 5)
    case 0xF7: ISB(ZPX(), 6)
    case 0xEF: ISB(ABS(), 6)
    case 0xFF: ISB(ABX(), 7)
    case 0xFB: ISB(ABY(), 7)
    case 0xE3: ISB(IZX(), 8)
    case 0xF3: ISB(IZY(), 8)
    /* SLO */
    case 0x07: SLO(ZP(), 5)
    case 0x17: SLO(ZPX(), 6)
    case 0x0F: SLO(ABS(), 6)
    case 0x1F: SLO(ABX(), 7)
    case 0x1B: SLO(ABY(), 7)
    case 0x03: SLO(IZX(), 8)
    case 0x13: SLO(IZY(), 8)
    /* RLA */
    case 0x27: RLA(ZP(), 5)
    case 0x37: RLA(ZPX(), 6)
    case 0x2F: RLA(ABS(), 6)
    case 0x3F: RLA(ABX(), 7)
    case 0x3B: RLA(ABY(), 7)
    case 0x23: RLA(IZX(), 8)
    case 0x33: RLA(IZY(), 8)
    /* SRE */
    case 0x47: SRE(ZP(), 5)
    case 0x57: SRE(ZPX(), 6)
    case 0x4F: SRE(ABS(), 6)
    case 0x5F: SRE(ABX(), 7)
    case 0x5B: SRE(ABY(), 7)
    case 0x43: SRE(IZX(), 8)
    case 0x53: SRE(IZY(), 8)
    /* RRA */
    case 0x67: RRA(ZP(), 5)
    case 0x77: RRA(ZPX(), 6)
    case 0x6F: RRA(ABS(), 6)
    case 0x7F: RRA(ABX(), 7)
    case 0x7B: RRA(ABY(), 7)
    case 0x63: RRA(IZX(), 8)
    case 0x73: RRA(IZY(), 8)
    /* ANC / ALR / ARR / AXS */
    case 0x0B: case 0x2B: A &= fetch(); nz(A); fC = fN; return 2;
    case 0x4B: A &= fetch(); A = lsr_(A); return 2;
    case 0x6B: A &= fetch(); A = ror_(A); fC = (A >> 6) & 1; fV = ((A >> 6) ^ (A >> 5)) & 1; return 2;
    case 0xCB: { int v = fetch(); int r = (A & X) - v; X = r & 0xFF; fC = r >= 0 ? 1 : 0; nz(X); return 2; }
    case 0x00: fetch(); return 200000; /* BRK: exhaust the call's cycle budget */
    default: return 2;
  }
}

static void callSubroutine(int addr, int maxCycles) {
  int targetSP = SP;
  push(0xFF); push(0xFE);
  PC = addr;
  int cycles = 0;
  while (cycles < maxCycles) {
    cycles += step();
    if (SP >= targetSP) break;
  }
}

/* ---------- Trace (SIDParser.ts traceSid / runSIDEmulation) ---------- */

typedef struct {
  uint16_t freq, pulse;
  uint8_t control, ad, sr, cutoff, resRoute, modeVol;
} VoiceFrame;

typedef struct {
  VoiceFrame *voice[9]; /* [voice][frame] */
  int voices, frames, clock;
} SidTrace;

static int isChipAddress(int b) { return (b & 1) == 0 && ((b >= 0x42 && b <= 0x7E) || (b >= 0xE0 && b <= 0xFE)); }
static int be16(const uint8_t *b, int o) { return (b[o] << 8) | b[o + 1]; }

static void freeTrace(SidTrace *t) {
  for (int v = 0; v < t->voices; v++) free(t->voice[v]);
  memset(t, 0, sizeof(*t));
}

/* Returns 0 when the file is not a PSID/RSID, has no init/play code, or traces no frames. */
static int traceSid(const uint8_t *buf, int len, SidTrace *out) {
  memset(out, 0, sizeof(*out));
  if (len < 4 || !((buf[0] == 'P' || buf[0] == 'R') && buf[1] == 'S' && buf[2] == 'I' && buf[3] == 'D')) return 0;
  if (len < 14) return 0;
  int dataOffset = be16(buf, 6), loadAddrField = be16(buf, 8), initAddr = be16(buf, 10), playAddr = be16(buf, 12);
  /* parseSIDHeader: null below 0x76 bytes; flags from v2 with >= 0x7C bytes. */
  int isNTSC = 0, secondSID = 0, thirdSID = 0;
  if (len >= 0x76) {
    int version = be16(buf, 4);
    if (version >= 2 && len >= 0x7C) {
      int flags = be16(buf, 0x76);
      isNTSC = ((flags >> 2) & 3) == 2;
      if (version >= 3) { secondSID = isChipAddress(buf[0x7A]); if (version >= 4) thirdSID = isChipAddress(buf[0x7B]); }
    }
  }
  g_chips = 0;
  g_chipBases[g_chips++] = 0xD400;
  if (secondSID) g_chipBases[g_chips++] = 0xD000 + buf[0x7A] * 16;
  if (thirdSID) g_chipBases[g_chips++] = 0xD000 + buf[0x7B] * 16;
  int loadAddr = loadAddrField;
  if (loadAddr == 0 && len > dataOffset + 1) loadAddr = buf[dataOffset] | (buf[dataOffset + 1] << 8);
  int codeOffset = loadAddrField == 0 ? dataOffset + 2 : dataOffset;
  if (!(loadAddr > 0 && initAddr > 0)) return 0;

  const int FRAMES = 18000, MAX_TOTAL_CYCLES = 80000000;
  g_ram = (uint8_t *)calloc(0x10000, 1);
  int codeAvail = len - codeOffset; if (codeAvail < 0) codeAvail = 0;
  int codeLen = codeAvail < 0x10000 - loadAddr ? codeAvail : 0x10000 - loadAddr;
  if (codeLen > 0) memcpy(g_ram + loadAddr, buf + codeOffset, codeLen);
  memset(g_sidRegs, 0, sizeof(g_sidRegs));
  g_ciaTimerA = 0x4025; g_ciaTimerACycles = 0;
  static const int stubs[] = { 0xEA31, 0xEA81, 0xFE47, 0xFF48, 0xFF81, 0xFF84, 0xFF87,
    0xFFE1, 0xFFE4, 0xFFD2, 0xFFCF, 0xFFC0, 0xFFC3, 0xFFC6, 0xFFC9, 0xFFCC };
  for (unsigned i = 0; i < sizeof(stubs) / sizeof(stubs[0]); i++) g_ram[stubs[i]] = 0x60;
  g_ram[0xFFFA] = 0x48; g_ram[0xFFFB] = 0xFF;
  g_ram[0xFFFC] = 0x00; g_ram[0xFFFD] = 0x00;
  g_ram[0xFFFE] = 0x47; g_ram[0xFFFF] = 0xFE;
  g_ram[0x0314] = 0x31; g_ram[0x0315] = 0xEA;
  g_ram[0x0316] = 0x66; g_ram[0x0317] = 0xFE;
  g_ram[0x0318] = 0x47; g_ram[0x0319] = 0xFE;

  cpuReset(initAddr);
  A = 0;
  callSubroutine(initAddr, 200000);

  int play = playAddr;
  if (play == 0) {
    int irq = g_ram[0x0314] | (g_ram[0x0315] << 8);
    if (irq != 0xEA31 && irq >= loadAddr && irq < loadAddr + codeLen) play = irq;
  }
  if (play == 0) { free(g_ram); g_ram = NULL; return 0; }

  int voices = g_chips * 3;
  for (int v = 0; v < voices; v++) out->voice[v] = (VoiceFrame *)malloc(sizeof(VoiceFrame) * FRAMES);
  out->voices = voices;
  int frames = 0;
  long long totalCycles = 0;
  for (int f = 0; f < FRAMES && totalCycles < MAX_TOTAL_CYCLES; f++) {
    g_ciaTimerACycles += 20000;
    callSubroutine(play, 200000);
    totalCycles += 5000;
    for (int v = 0; v < voices; v++) {
      int chip = (v / 3) * 0x20, base = chip + (v % 3) * 7;
      VoiceFrame *fr = &out->voice[v][frames];
      fr->freq = (uint16_t)((g_sidRegs[base + 1] << 8) | g_sidRegs[base]);
      fr->pulse = (uint16_t)(((g_sidRegs[base + 3] & 0x0F) << 8) | g_sidRegs[base + 2]);
      fr->control = g_sidRegs[base + 4];
      fr->ad = g_sidRegs[base + 5];
      fr->sr = g_sidRegs[base + 6];
      fr->cutoff = g_sidRegs[chip + 22];
      fr->resRoute = g_sidRegs[chip + 23];
      fr->modeVol = g_sidRegs[chip + 24];
    }
    frames++;
  }
  free(g_ram); g_ram = NULL;
  out->frames = frames;
  out->clock = isNTSC ? 1022727 : 985248;
  if (frames == 0) { freeTrace(out); return 0; }
  return 1;
}

/*
 * Debug export for the trace parity check: header int32 LE [frames, voices, clock]
 * then frames * voices records of 10 bytes (freq lo/hi, pulse lo/hi, control, ad,
 * sr, cutoff, resRoute, modeVol), frame-major. Null when traceSid returns null.
 * Free the result with free().
 */
EMSCRIPTEN_KEEPALIVE uint8_t *sid_trace_dump(const uint8_t *sid, int len, int *outLen) {
  SidTrace t;
  *outLen = 0;
  if (!traceSid(sid, len, &t)) return NULL;
  int n = 12 + t.frames * t.voices * 10;
  uint8_t *o = (uint8_t *)malloc(n);
  int hdr[3] = { t.frames, t.voices, t.clock };
  memcpy(o, hdr, 12);
  uint8_t *p = o + 12;
  for (int f = 0; f < t.frames; f++)
    for (int v = 0; v < t.voices; v++) {
      VoiceFrame *fr = &t.voice[v][f];
      *p++ = fr->freq & 0xFF; *p++ = fr->freq >> 8; *p++ = fr->pulse & 0xFF; *p++ = fr->pulse >> 8;
      *p++ = fr->control; *p++ = fr->ad; *p++ = fr->sr; *p++ = fr->cutoff; *p++ = fr->resRoute; *p++ = fr->modeVol;
    }
  freeTrace(&t);
  *outLen = n;
  return o;
}
