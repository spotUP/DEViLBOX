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
 * Stage 2: the note decoder and GoatTracker builder, a 1:1 port of
 * sidTraceDecode.ts, sidTraceToGoatTracker.ts and writeGoatTrackerSng
 * (GoatTrackerSid.ts); export sid_to_sng. Those carry ideas from
 * SidTranscriber (MagSID), licensed GPL-2.0-or-later. Byte parity with the
 * TypeScript is checked over public/data/songs/sid.
 */
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <stdio.h>
#include <math.h>
#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#else
#define EMSCRIPTEN_KEEPALIVE
#endif

#include "c64_basic_rom.h"

int32_t *sid_jch_decode(const uint8_t *sid, int len, int subsong, int frames, int *outLen); /* sid_jch.c */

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
  /* BASIC ROM over $A000-$BFFF when LORAM and HIRAM are set (abaddon reads tables at $B600 under it). */
  if (addr >= 0xA000 && addr < 0xC000 && (g_ram[1] & 3) == 3) return c64BasicRom[addr - 0xA000];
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
  uint8_t *regs; /* [frame][chip * 32 + reg]: raw register windows; NULL for trace_* inputs */
} SidTrace;

static int isChipAddress(int b) { return (b & 1) == 0 && ((b >= 0x42 && b <= 0x7E) || (b >= 0xE0 && b <= 0xFE)); }
static int be16(const uint8_t *b, int o) { return (b[o] << 8) | b[o + 1]; }

static void freeTrace(SidTrace *t) {
  for (int v = 0; v < t->voices; v++) free(t->voice[v]);
  free(t->regs);
  memset(t, 0, sizeof(*t));
}

/* Returns 0 when the file is not a PSID/RSID, has no init/play code, or traces no frames. */
static int traceSid(const uint8_t *buf, int len, int subsong, int maxFrames, SidTrace *out) {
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

  const int FRAMES = maxFrames > 0 ? maxFrames : 18000, MAX_TOTAL_CYCLES = 80000000;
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
  /* PSID bank register by init address (PSID spec, JSIDPlay2): $37 below $A000, $36 to $CFFF, $34 for I/O, $35 above. */
  g_ram[1] = initAddr < 0xA000 ? 0x37 : initAddr < 0xD000 ? 0x36 : initAddr < 0xE000 ? 0x34 : 0x35;

  cpuReset(initAddr);
  A = subsong >= 0 ? subsong : 0;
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
  out->regs = (uint8_t *)malloc((size_t)FRAMES * (size_t)g_chips * 32);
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
    memcpy(out->regs + (size_t)frames * (size_t)g_chips * 32, g_sidRegs, (size_t)g_chips * 32);
    frames++;
  }
  free(g_ram); g_ram = NULL;
  out->frames = frames;
  out->clock = isNTSC ? 1022727 : 985248;
  if (frames == 0) { freeTrace(out); return 0; }
  return 1;
}

/*
 * The register trace: header int32 LE [frames, voices, clock, chips] then
 * frames * voices records of 10 bytes (freq lo/hi, pulse lo/hi, control, ad,
 * sr, cutoff, resRoute, modeVol), frame-major, then frames * chips * 32 raw
 * register bytes. Null when traceSid returns null.
 * Free the result with free().
 */
EMSCRIPTEN_KEEPALIVE uint8_t *sid_trace_dump(const uint8_t *sid, int len, int *outLen) {
  SidTrace t;
  *outLen = 0;
  if (!traceSid(sid, len, -1, 0, &t)) return NULL;
  int chips = t.voices / 3, n = 16 + t.frames * t.voices * 10 + t.frames * chips * 32;
  uint8_t *o = (uint8_t *)malloc(n);
  int hdr[4] = { t.frames, t.voices, t.clock, chips };
  memcpy(o, hdr, 16);
  uint8_t *p = o + 16;
  for (int f = 0; f < t.frames; f++)
    for (int v = 0; v < t.voices; v++) {
      VoiceFrame *fr = &t.voice[v][f];
      *p++ = fr->freq & 0xFF; *p++ = fr->freq >> 8; *p++ = fr->pulse & 0xFF; *p++ = fr->pulse >> 8;
      *p++ = fr->control; *p++ = fr->ad; *p++ = fr->sr; *p++ = fr->cutoff; *p++ = fr->resRoute; *p++ = fr->modeVol;
    }
  memcpy(p, t.regs, (size_t)t.frames * (size_t)chips * 32);
  freeTrace(&t);
  *outLen = n;
  return o;
}

/* ======================================================================
 * Stage 2: trace -> GoatTracker GTS5 .sng. A 1:1 port of
 * src/lib/import/formats/sidTraceDecode.ts, sidTraceToGoatTracker.ts and
 * writeGoatTrackerSng (GoatTrackerSid.ts). Output bytes match the TS.
 * ==================================================================== */

/* bump arena: everything of one conversion lives here, freed at the end */
typedef struct ArenaChunk { struct ArenaChunk *next; size_t used, cap; } ArenaChunk;
typedef struct { ArenaChunk *c; size_t used; } ArenaMark;
static ArenaChunk *arenaHead = NULL;
#define ARENA_HDR ((sizeof(ArenaChunk) + 15) & ~(size_t)15)
static void *amalloc(size_t n) {
  n = (n + 15) & ~(size_t)15;
  if (!arenaHead || arenaHead->used + n > arenaHead->cap) {
    size_t cap = n > ((size_t)1 << 20) ? n : ((size_t)1 << 20);
    ArenaChunk *c = (ArenaChunk *)malloc(ARENA_HDR + cap);
    if (!c) abort();
    c->next = arenaHead; c->used = 0; c->cap = cap; arenaHead = c;
  }
  void *p = (uint8_t *)arenaHead + ARENA_HDR + arenaHead->used;
  arenaHead->used += n;
  return p;
}
static ArenaMark amark(void) { ArenaMark m; m.c = arenaHead; m.used = arenaHead ? arenaHead->used : 0; return m; }
static void arelease(ArenaMark m) {
  while (arenaHead && arenaHead != m.c) { ArenaChunk *n = arenaHead->next; free(arenaHead); arenaHead = n; }
  if (arenaHead) arenaHead->used = m.used;
}

static double jsround(double x) { return floor(x + 0.5); }

typedef struct { int (*r)[2]; int n, cap; } Rows;
static void rpush(Rows *v, int l, int r) {
  if (v->n == v->cap) {
    int nc = v->cap ? v->cap * 2 : 16;
    int (*nr)[2] = (int (*)[2])amalloc(sizeof(int[2]) * (size_t)nc);
    if (v->n) memcpy(nr, v->r, sizeof(int[2]) * (size_t)v->n);
    v->r = nr; v->cap = nc;
  }
  v->r[v->n][0] = l; v->r[v->n][1] = r; v->n++;
}
static int rowsEq(const Rows *a, const Rows *b) {
  return a->n == b->n && (a->n == 0 || !memcmp(a->r, b->r, sizeof(int[2]) * (size_t)a->n));
}

/* ---------------- sidTraceDecode.ts ---------------- */

typedef struct { int off, on; } Regate;
typedef struct {
  int voice, start, end, note, instrument, restrike;
  const VoiceFrame *frame;
  int waves[8], nwaves, ringSync, pulseMoves, pulseStart, toFilter, filterMode;
  Regate *reg; int nreg, capreg;
} Note;
typedef struct { Note *a; int n, cap; } NoteVec;
static Note *npush(NoteVec *v) {
  if (v->n == v->cap) {
    int nc = v->cap ? v->cap * 2 : 64;
    Note *na = (Note *)amalloc(sizeof(Note) * (size_t)nc);
    if (v->n) memcpy(na, v->a, sizeof(Note) * (size_t)v->n);
    v->a = na; v->cap = nc;
  }
  Note *x = &v->a[v->n++];
  memset(x, 0, sizeof *x);
  return x;
}
static void regPush(Note *n, int off, int on) {
  if (n->nreg == n->capreg) {
    int nc = n->capreg ? n->capreg * 2 : 4;
    Regate *nr = (Regate *)amalloc(sizeof(Regate) * (size_t)nc);
    if (n->nreg) memcpy(nr, n->reg, sizeof(Regate) * (size_t)n->nreg);
    n->reg = nr; n->capreg = nc;
  }
  n->reg[n->nreg].off = off; n->reg[n->nreg].on = on; n->nreg++;
}

static int noteFromFreq(int freq, int clock, double tuning) {
  if (freq == 0) return 0;
  double hz = (double)freq * clock / 16777216.0;
  if (hz < 20 || hz > 20000) return 0;
  int note = (int)jsround(12 * log2(hz / 440) + 69 - tuning);
  return note >= 1 && note <= 96 ? note : 0;
}
static int tonalControl(int c) { return (c & 0x70) != 0 && (c & 0x88) == 0; }
static int silentControl(int c) { return (c & 0x08) != 0 || (c & 0xf0) == 0; }

static int rootPick(const VoiceFrame *fr, int start, int stop, int clock, double tuning, int want) {
  int count[97];
  memset(count, 0, sizeof count);
  for (int f = start; f < stop; f++) {
    int c = fr[f].control;
    int okc = want == 0 ? ((c & 1) != 0 && tonalControl(c)) : want == 1 ? !silentControl(c) : 1;
    if (!okc) continue;
    int n = noteFromFreq(fr[f].freq, clock, tuning);
    if (n > 0) count[n]++;
  }
  int best = 0, bestN = 0;
  for (int n = 1; n <= 96; n++) if (count[n] > bestN) { best = n; bestN = count[n]; }
  return best;
}
static int rootNote(const VoiceFrame *fr, int len, int start, int end, int clock, double tuning) {
  int stop = start + 32, m = start + 1 > end ? start + 1 : end;
  if (len < stop) stop = len;
  if (m < stop) stop = m;
  int r = rootPick(fr, start, stop, clock, tuning, 0);
  if (!r) r = rootPick(fr, start, stop, clock, tuning, 1);
  if (!r) r = rootPick(fr, start, stop, clock, tuning, 2);
  return r;
}
static double recoverTuning(const SidTrace *t) {
  double s = 0, c = 0; int count = 0;
  for (int v = 0; v < t->voices; v++) {
    const VoiceFrame *fr = t->voice[v];
    for (int f = 1; f < t->frames; f++) {
      if ((fr[f].control & 1) && fr[f].freq >= 0x100 && fr[f].freq == fr[f - 1].freq) {
        double semis = 12 * log2((double)fr[f].freq * t->clock / 16777216.0 / 440);
        double angle = 2 * M_PI * (semis - jsround(semis));
        s += sin(angle); c += cos(angle); count++;
      }
    }
  }
  if (count < 16 || sqrt(s * s + c * c) < count * 0.5) return 0;
  return atan2(s, c) / (2 * M_PI);
}
static void decodeProgram(Note *n, const VoiceFrame *fr, int start, int end) {
  const VoiceFrame *first = &fr[start];
  int stop = end < start + 32 ? end : start + 32;
  n->nwaves = 0; n->ringSync = 0; n->pulseMoves = 0;
  for (int f = start; f < stop; f++) {
    int wave = fr[f].control >> 4;
    if (wave != 0 && (n->nwaves == 0 || n->waves[n->nwaves - 1] != wave) && n->nwaves < 8) n->waves[n->nwaves++] = wave;
    n->ringSync |= fr[f].control & 0x06;
    if (fr[f].pulse != first->pulse) n->pulseMoves = 1;
  }
  n->pulseStart = first->pulse;
  n->toFilter = 0;
  n->filterMode = (first->modeVol >> 4) & 7;
}
static int continuesAcrossGate(const VoiceFrame *fr, int off, int on) {
  const VoiceFrame *at = &fr[on];
  if (off < 1 || on - off < 1 || (at->control & 0x08) != 0) return 0;
  if ((at->control >> 4) != (fr[on - 1].control >> 4) || at->freq == 0) return 0;
  for (int f = off - 1; f < on; f++) if (fr[f].ad != at->ad || fr[f].sr != at->sr) return 0;
  int from = on - 4 > 1 ? on - 4 : 1;
  int freqStep = 0, pulseStep = 0;
  for (int f = from; f < on; f++) {
    int a = abs(fr[f].freq - fr[f - 1].freq), b = abs(fr[f].pulse - fr[f - 1].pulse);
    if (a > freqStep) freqStep = a;
    if (b > pulseStep) pulseStep = b;
  }
  if (freqStep == 0 && pulseStep == 0) return 0;
  return abs(at->freq - fr[on - 1].freq) <= freqStep && abs(at->pulse - fr[on - 1].pulse) <= pulseStep;
}
static int programControl(const Note *n, const VoiceFrame *fr, int f) {
  int c = fr[f].control;
  for (int i = 0; i < n->nreg; i++) if (f >= n->reg[i].off && f < n->reg[i].on) return c | 1;
  return c;
}
static void segmentVoice(const VoiceFrame *fr, int len, int voice, int clock, double tuning, int restrikes, NoteVec *out) {
  int open = -1, last = -1, heardNote = 0, rises = 0;
  for (int f = 1; f < len; f++) if ((fr[f].control & 1) && !(fr[f - 1].control & 1)) rises++;
  int gateHeldStyle = restrikes && rises * 300 <= len;
  for (int f = 0; f < len; f++) {
    int gate = (fr[f].control & 1) != 0;
    int prevGate = f > 0 && (fr[f - 1].control & 1) != 0;
    if (gate && !prevGate) {
      if (open >= 0) out->a[open].end = f;
      if (open < 0 && last >= 0 && out->a[last].end >= 0 && continuesAcrossGate(fr, out->a[last].end, f)) {
        regPush(&out->a[last], out->a[last].end, f);
        out->a[last].end = -1;
        open = last;
        continue;
      }
      int settle = f;
      while (settle < f + 3 && settle < len - 1 && fr[settle].freq == 0) settle++;
      int note = noteFromFreq(fr[settle].freq, clock, tuning);
      Note *n = npush(out);
      n->voice = voice; n->start = f; n->end = -1; n->note = note; n->frame = &fr[settle];
      open = last = out->n - 1;
      heardNote = note;
    } else if (gateHeldStyle && gate && open >= 0 && f >= out->a[open].start + 10) {
      int fq = fr[f].freq;
      int held = fq != 0 && fr[f - 10].freq != fq;
      for (int k = 1; held && k < 10; k++) held = fr[f - k].freq == fq;
      int nn = held ? noteFromFreq(fq, clock, tuning) : 0;
      if (nn > 0 && nn != heardNote) {
        int start = f - 10 + 1;
        out->a[open].end = start;
        Note *n = npush(out);
        n->voice = voice; n->start = start; n->end = -1; n->note = nn; n->frame = &fr[f]; n->restrike = 1;
        open = last = out->n - 1;
        heardNote = nn;
      }
    } else if (!gate && prevGate && open >= 0) {
      out->a[open].end = f;
      open = -1;
    }
  }
}
static NoteVec segmentNotes(const SidTrace *t) {
  double tuning = recoverTuning(t);
  NoteVec all = {0};
  for (int v = 0; v < t->voices; v++) {
    const VoiceFrame *fr = t->voice[v];
    NoteVec plain = {0};
    segmentVoice(fr, t->frames, v, t->clock, tuning, 1, &plain);
    int split = 0;
    for (int i = 0; i < plain.n; i++) split += plain.a[i].restrike;
    NoteVec use = plain;
    if (split * 400 > t->frames) { NoteVec s = {0}; segmentVoice(fr, t->frames, v, t->clock, tuning, 0, &s); use = s; }
    for (int i = 0; i < use.n; i++) *npush(&all) = use.a[i];
  }
  NoteVec res = {0};
  for (int i = 0; i < all.n; i++) {
    Note *n = &all.a[i];
    const VoiceFrame *fr = t->voice[n->voice];
    int end = n->end >= 0 ? n->end : t->frames;
    decodeProgram(n, fr, n->start, end);
    if (!n->restrike) n->note = rootNote(fr, t->frames, n->start, end, t->clock, tuning);
    n->toFilter = (n->frame->resRoute & (1 << (n->voice % 3))) != 0;
    if (n->note > 0) *npush(&res) = *n;
  }
  return res;
}
static void signatureOf(const Note *n, int level, char *buf) {
  int p = sprintf(buf, "%d.%d.%d", n->frame->ad, n->frame->sr, n->nwaves ? n->waves[0] : 0);
  if (level == 2) return;
  p += sprintf(buf + p, ".");
  for (int i = 0; i < n->nwaves; i++) p += sprintf(buf + p, "%d", n->waves[i]);
  p += sprintf(buf + p, ".%d.%d%d", n->ringSync, n->toFilter ? 1 : 0, n->toFilter ? n->filterMode : 0);
  if (level == 1) sprintf(buf + p, ".%s", n->pulseMoves ? "m" : "s");
  else if (n->pulseMoves) sprintf(buf + p, ".m");
  else sprintf(buf + p, ".%d", n->pulseStart >> 8);
}
static void inferInstruments(NoteVec *nv) {
  char (*keys)[64] = (char (*)[64])amalloc(64 * (size_t)(nv->n + 1));
  char buf[64];
  for (int level = 0; level < 3; level++) {
    int reps = 0;
    for (int i = 0; i < nv->n; i++) {
      signatureOf(&nv->a[i], level, buf);
      int k = 0;
      while (k < reps && strcmp(keys[k], buf)) k++;
      if (k == reps) { strcpy(keys[reps], buf); reps++; }
      nv->a[i].instrument = k + 1;
    }
    if (reps <= 63) return;
  }
}
static int cmpInt(const void *a, const void *b) { int x = *(const int *)a, y = *(const int *)b; return x < y ? -1 : x > y; }
static void fitGrid(const NoteVec *nv, int *fprOut, int *originOut) {
  int rises = 0;
  for (int i = 0; i < nv->n; i++) rises += !nv->a[i].restrike;
  int *starts = (int *)amalloc(sizeof(int) * (size_t)(nv->n + 1));
  int ns = 0;
  for (int i = 0; i < nv->n; i++) if (rises < 20 || !nv->a[i].restrike) starts[ns++] = nv->a[i].start;
  qsort(starts, (size_t)ns, sizeof(int), cmpInt);
  if (ns == 0) { *fprOut = 6; *originOut = 0; return; }
  for (int a = 16; a >= 2; a--) {
    int counts[16];
    memset(counts, 0, sizeof counts);
    for (int i = 0; i < ns; i++) counts[starts[i] % a]++;
    int tolerant = a >= 4;
#define NEAR(p) (tolerant ? counts[(p) % a] + counts[((p) + 1) % a] + counts[((p) + a - 1) % a] : counts[(p) % a])
    int best = 0;
    for (int p = 1; p < a; p++) if (NEAR(p) > NEAR(best) || (NEAR(p) == NEAR(best) && counts[p] > counts[best])) best = p;
    int aligned = NEAR(best);
#undef NEAR
    if (aligned >= ns * 0.9) {
      int origin = best;
      while (origin + a <= starts[0]) origin += a;
      *fprOut = a; *originOut = origin; return;
    }
  }
  *fprOut = 1; *originOut = 0;
}
static int rowOfFrame(int fpr, int origin, int frame) {
  int tol = fpr >= 4 ? 1 : 0;
  int r = (int)floor((double)(frame - origin + tol) / fpr);
  return r > 0 ? r : 0;
}

/* ---------------- sidTraceToGoatTracker.ts ---------------- */

#define TABLE_LIMIT 255
#define GT_KEYOFF 0xbe
#define GT_KEYON 0xbf
#define GT_REST 0xbd
#define GT_FIRSTNOTE 0x60
#define MAX_PATTERNS 208
#define MAX_ORDERLIST 254

typedef struct { int (*rows)[2]; int n, loop, ptr; } TEnt;
typedef struct { int left[256], right[256]; int len, nent; TEnt ent[256]; } Table;
static Table *newTable(void) { Table *t = (Table *)amalloc(sizeof(Table)); t->len = 0; t->nent = 0; return t; }
static Table *cloneTable(const Table *s) { Table *t = (Table *)amalloc(sizeof(Table)); memcpy(t, s, sizeof(Table)); return t; }
static int tFind(const Table *t, int (*rows)[2], int n, int loop) {
  for (int i = 0; i < t->nent; i++) {
    const TEnt *e = &t->ent[i];
    if (e->n == n && e->loop == loop && !memcmp(e->rows, rows, sizeof(int[2]) * (size_t)n)) return i;
  }
  return -1;
}
static int addRows(Table *t, int (*rows)[2], int n, int loop) {
  if (n == 0) return 0;
  if (loop < 0) loop = -1;
  int k = tFind(t, rows, n, loop);
  if (k >= 0) return t->ent[k].ptr;
  if (t->len + n > TABLE_LIMIT) return -1;
  int ptr = t->len + 1;
  for (int i = 0; i < n; i++) { t->left[t->len] = rows[i][0]; t->right[t->len] = rows[i][1]; t->len++; }
  if (loop >= 0) t->right[t->len - 1] = ptr + loop;
  TEnt *e = &t->ent[t->nent++];
  e->rows = (int (*)[2])amalloc(sizeof(int[2]) * (size_t)n);
  memcpy(e->rows, rows, sizeof(int[2]) * (size_t)n);
  e->n = n; e->loop = loop; e->ptr = ptr;
  return ptr;
}
static int addRow1(Table *t, int l, int r) { int row[1][2]; row[0][0] = l; row[0][1] = r; return addRows(t, row, 1, -1); }
typedef struct { Table *t; int ptr, fresh, before; } Undo;
static Undo addRowsUndoable(Table *t, const Rows *rows, int loop) {
  Undo u; u.t = t; u.before = t->len;
  u.fresh = rows->n == 0 || tFind(t, rows->r, rows->n, loop < 0 ? -1 : loop) < 0;
  u.ptr = addRows(t, rows->r, rows->n, loop);
  return u;
}
static void undoRows(const Undo *u) { if (!u->fresh || u->ptr <= 0) return; u->t->len = u->before; u->t->nent--; }

static int periodicLoop(const int *s, int len, int maxSpan, int *start, int *period) {
  int found = 0, bs = 0, bp = 0, be = 0;
  for (int p = 1; p <= maxSpan && 2 * p <= len; p++) {
    int i = 0;
    while (i + p < len) {
      if (s[i] != s[i + p]) { i++; continue; }
      int a = i;
      while (i + p < len && s[i] == s[i + p]) i++;
      int e = i + p;
      if (a + p > maxSpan || e - a < 2 * p || e <= maxSpan) continue;
      if (!found || e > be || (e == be && a + p < bs + bp)) { found = 1; bs = a; bp = p; be = e; }
    }
  }
  *start = bs; *period = bp;
  return found;
}
static int waveLeft(int c) { if (c < 0x10) return 0xe0 | c; if (c >= 0xe0) return 0xd0 | (c & 0x0f); return c; }
static const uint8_t GT_FREQ_LO[96] = {
  0x17, 0x27, 0x39, 0x4b, 0x5f, 0x74, 0x8a, 0xa1, 0xba, 0xd4, 0xf0, 0x0e,
  0x2d, 0x4e, 0x71, 0x96, 0xbe, 0xe8, 0x14, 0x43, 0x74, 0xa9, 0xe1, 0x1c,
  0x5a, 0x9c, 0xe2, 0x2d, 0x7c, 0xcf, 0x28, 0x85, 0xe8, 0x52, 0xc1, 0x37,
  0xb4, 0x39, 0xc5, 0x5a, 0xf7, 0x9e, 0x4f, 0x0a, 0xd1, 0xa3, 0x82, 0x6e,
  0x68, 0x71, 0x8a, 0xb3, 0xee, 0x3c, 0x9e, 0x15, 0xa2, 0x46, 0x04, 0xdc,
  0xd0, 0xe2, 0x14, 0x67, 0xdd, 0x79, 0x3c, 0x29, 0x44, 0x8d, 0x08, 0xb8,
  0xa1, 0xc5, 0x28, 0xcd, 0xba, 0xf1, 0x78, 0x53, 0x87, 0x1a, 0x10, 0x71,
  0x42, 0x89, 0x4f, 0x9b, 0x74, 0xe2, 0xf0, 0xa6, 0x0e, 0x33, 0x20, 0xff,
};
static const uint8_t GT_FREQ_HI[96] = {
  0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x02,
  0x02, 0x02, 0x02, 0x02, 0x02, 0x02, 0x03, 0x03, 0x03, 0x03, 0x03, 0x04,
  0x04, 0x04, 0x04, 0x05, 0x05, 0x05, 0x06, 0x06, 0x06, 0x07, 0x07, 0x08,
  0x08, 0x09, 0x09, 0x0a, 0x0a, 0x0b, 0x0c, 0x0d, 0x0d, 0x0e, 0x0f, 0x10,
  0x11, 0x12, 0x13, 0x14, 0x15, 0x17, 0x18, 0x1a, 0x1b, 0x1d, 0x1f, 0x20,
  0x22, 0x24, 0x27, 0x29, 0x2b, 0x2e, 0x31, 0x34, 0x37, 0x3a, 0x3e, 0x41,
  0x45, 0x49, 0x4e, 0x52, 0x57, 0x5c, 0x62, 0x68, 0x6e, 0x75, 0x7c, 0x83,
  0x8b, 0x93, 0x9c, 0xa5, 0xaf, 0xb9, 0xc4, 0xd0, 0xdd, 0xea, 0xf8, 0xff,
};
static int gtFreq(int i) { return GT_FREQ_LO[i] | (GT_FREQ_HI[i] << 8); }

typedef struct { int has, cmp, speed, delay, ptr, steps; } Vib;
typedef struct { Rows wave, pulse; int waveLoop, pulseLoop, firstwave; Vib vib; } Prog;

static Rows waveRows(const SidTrace *tr, const Note *n, int last, Table *stbl, int relative, int trim, const Vib *vib) {
  const VoiceFrame *fr = tr->voice[n->voice];
  int base = n->frame->freq, gtNote = n->note - 12;
  Rows rows = {0};
  int cur = 0, model = gtFreq(gtNote), lastnote = gtNote, wave = fr[n->start].control;
  double scale = base > 0 ? (double)gtFreq(gtNote) / base : 1;
  for (int f = n->start + 1; f < last; f++) {
    int freq = fr[f].freq;
    int control = programControl(n, fr, f);
    int right = 0x80, off = cur;
    if (freq > 0 && base > 0) {
      double semis = 12 * log2((double)freq / base);
      double r = jsround(semis);
      if (fabs(semis - r) < 0.3 && (int)r != cur && r >= 0 && gtNote + (int)r <= 95) { right = (int)r; off = (int)r; }
    }
    if (relative && f == n->start + 1 && right == 0x80) right = cur;
    if (vib && vib->has) { rpush(&rows, waveLeft(control), f == n->start + 1 ? 0 : 0x80); continue; }
    int noteFreq = right == 0x80 ? model : gtFreq(gtNote + right);
    if (stbl && !relative && control == wave && freq != noteFreq) {
      int d = (freq - model) & 0xffff, up = d < 0x8000;
      int speed = up ? d : 0x10000 - d;
      int idx = speed > 0 && speed < 0x8000 ? addRow1(stbl, speed >> 8, speed & 0xff) : -1;
      if (idx > 0) { rpush(&rows, up ? 0xf1 : 0xf2, idx); model = freq; continue; }
    }
    if (stbl && relative && right == 0x80 && control == wave && freq > 0 && lastnote < 95) {
      int target = (int)jsround(freq * scale);
      int step = gtFreq(lastnote + 1) - gtFreq(lastnote);
      int best = abs(target - model), bestShift = -1, bestUp = 1;
      for (int sh = 0; sh <= 8; sh++) {
        int sp = step >> sh;
        if (sp == 0) break;
        for (int up = 1; up >= 0; up--) {
          int err = abs(target - (up ? model + sp : model - sp));
          if (err < best) { best = err; bestShift = sh; bestUp = up; }
        }
      }
      int idx = bestShift >= 0 ? addRow1(stbl, 0x80, bestShift) : -1;
      if (idx > 0) {
        rpush(&rows, bestUp ? 0xf1 : 0xf2, idx);
        model = (model + (bestUp ? 1 : -1) * (step >> bestShift)) & 0xffff;
        continue;
      }
    }
    if (right != 0x80) { cur = off; model = noteFreq; lastnote = gtNote + right; }
    wave = control;
    rpush(&rows, waveLeft(control), right);
  }
  while (trim && rows.n > 1) {
    int *a = rows.r[rows.n - 1], *b = rows.r[rows.n - 2];
    if (a[0] < 0xf0 && a[0] == b[0] && a[1] == 0x80) rows.n--; else break;
  }
  return rows;
}
static Vib vibratoOf(const SidTrace *tr, const Note *n, int end, int fpr, Table *stbl) {
  Vib none = {0};
  if (!stbl) return none;
  const VoiceFrame *fr = tr->voice[n->voice];
  int last = end < tr->frames ? end : tr->frames;
  int s1 = n->start + 1;
  if (last - s1 < 3 || fr[s1].freq == 0) return none;
  int base = fr[s1].freq, gtNote = n->note - 12;
#define LIVE(f) (((f) - n->start) % fpr != 0)
  int a0 = -1, eligible = 0;
  for (int f = s1 + 1; f < last; f++) {
    if (LIVE(f)) eligible++;
    if (fr[f].freq != fr[f - 1].freq) { a0 = f; break; }
  }
  if (a0 < 0 || !LIVE(a0) || eligible > 0xff) return none;
  int d = fr[a0].freq - fr[a0 - 1].freq;
  if (d <= 0) return none;
  int up = 0;
  for (int f = a0; f < last && up < 0x40; f++) {
    if (!LIVE(f)) continue;
    if (fr[f].freq - fr[f - 1].freq == d) up++; else break;
  }
  int sl[24], sr[24], ns = 0;
  for (int ci = 0; ci < 2; ci++) {
    int cmp = 2 * (up - 1) + ci;
    if (cmp < 0 || cmp > 0x7f) continue;
    if (d <= 0xff) { sl[ns] = cmp; sr[ns] = d; ns++; }
    if (gtNote >= 0 && gtNote < 95 && base == gtFreq(gtNote)) {
      int step = gtFreq(gtNote + 1) - gtFreq(gtNote);
      for (int sh = 0; sh <= 8; sh++) if ((step >> sh) == d) { sl[ns] = 0x80 | cmp; sr[ns] = sh; ns++; }
    }
  }
  for (int i = 0; i < ns; i++) {
    int cmp = sl[i] & 0x7f;
    int freq = base, vibtime = 0, delay = eligible, steps = 0, ok = 1;
    for (int f = s1 + 1; f < last && ok; f++) {
      if (LIVE(f)) {
        if (delay > 1) delay--;
        else {
          int t = vibtime;
          if (t < 0x80 && t > cmp) t ^= 0xff;
          t = (t + 2) & 0xff;
          vibtime = t;
          freq = (freq + (t & 1 ? -1 : 1) * d) & 0xffff;
          steps++;
        }
      }
      ok = fr[f].freq == freq;
    }
    if (!ok || steps < 4) continue;
    int ptr = addRow1(stbl, sl[i], sr[i]);
    if (ptr < 0) return none;
    Vib v; v.has = 1; v.cmp = sl[i]; v.speed = sr[i]; v.delay = eligible; v.ptr = ptr; v.steps = steps;
    return v;
  }
#undef LIVE
  return none;
}
static int pulseDelta(const int *p, int i) { return ((p[i + 1] - p[i] + 0x800) & 0xfff) - 0x800; }
static void pushPulseSteps(Rows *rows, const int *p, int from, int to) {
  int i = from;
  while (i < to) {
    int d = pulseDelta(p, i);
    if (d < -128 || d > 127) { rpush(rows, 0x80 | (p[i + 1] >> 8), p[i + 1] & 0xff); i++; continue; }
    int run = 1;
    while (i + run < to && run < 0x7f && pulseDelta(p, i + run) == d) run++;
    rpush(rows, run, d & 0xff);
    i += run;
  }
}
static int *pulseValues(const SidTrace *tr, const Note *n, int last, int *count) {
  const VoiceFrame *fr = tr->voice[n->voice];
  int c = last - (n->start + 1);
  if (c < 0) c = 0;
  int *p = (int *)amalloc(sizeof(int) * (size_t)(c + 1));
  for (int i = 0; i < c; i++) p[i] = fr[n->start + 1 + i].pulse & 0xfff;
  *count = c;
  return p;
}
static Rows pulseRows(const SidTrace *tr, const Note *n, int last) {
  int len; int *p = pulseValues(tr, n, last, &len);
  Rows rows = {0};
  if (len == 0) { rpush(&rows, 0xff, 0); return rows; }
  int end = len;
  while (end > 1 && p[end - 1] == p[end - 2]) end--;
  rpush(&rows, 0x80 | (p[0] >> 8), p[0] & 0xff);
  pushPulseSteps(&rows, p, 0, end - 1);
  rpush(&rows, 0xff, 0);
  return rows;
}
static int pulseLoopRows(const SidTrace *tr, const Note *n, int scanEnd, int maxLen, Rows *out, int *loop) {
  int len; int *p = pulseValues(tr, n, scanEnd, &len);
  if (len < 3) return 0;
  int *steps = (int *)amalloc(sizeof(int) * (size_t)len);
  for (int i = 0; i < len - 1; i++) steps[i] = pulseDelta(p, i);
  int ts, tp;
  if (!periodicLoop(steps, len - 1, maxLen - 1, &ts, &tp)) return 0;
  int allZero = 1, wide = 0;
  for (int i = ts; i < ts + tp; i++) { if (steps[i] != 0) allZero = 0; if (steps[i] < -128 || steps[i] > 127) wide = 1; }
  if (allZero || wide) return 0;
  Rows rows = {0};
  rpush(&rows, 0x80 | (p[0] >> 8), p[0] & 0xff);
  pushPulseSteps(&rows, p, 0, ts);
  *loop = rows.n;
  pushPulseSteps(&rows, p, ts, ts + tp);
  rpush(&rows, 0xff, 0);
  *out = rows;
  return 1;
}
static int waveLoopRows(const SidTrace *tr, const Note *n, int scanEnd, int maxLen, Table *stbl, int relative, const Vib *vib, Rows *out, int *loop) {
  Rows scan = waveRows(tr, n, scanEnd, stbl ? cloneTable(stbl) : NULL, relative, 0, vib);
  int *keys = (int *)amalloc(sizeof(int) * (size_t)(scan.n + 1));
  for (int i = 0; i < scan.n; i++) keys[i] = scan.r[i][0] * 4096 + scan.r[i][1];
  int ts, tp;
  if (!periodicLoop(keys, scan.n, maxLen, &ts, &tp)) return 0;
  int still = 1;
  for (int i = ts; i < ts + tp; i++) {
    if (!(scan.r[i][0] < 0xf0 && scan.r[i][1] == 0x80 && scan.r[i][0] == scan.r[ts][0])) { still = 0; break; }
  }
  if (still) return 0;
  Rows rows = waveRows(tr, n, n->start + 1 + ts + tp, stbl, relative, 0, vib);
  rpush(&rows, 0xff, 0);
  *out = rows; *loop = ts;
  return 1;
}
static Prog programOf(const SidTrace *tr, const Note *n, int nextStart, int maxLen, int fpr, Table *stbl, int relative) {
  Prog g;
  memset(&g, 0, sizeof g);
  int last = nextStart;
  if (tr->frames < last) last = tr->frames;
  if (n->start + maxLen < last) last = n->start + maxLen;
  if (last <= n->start) last = n->start + 1;
  int scanEnd = nextStart;
  if (tr->frames < scanEnd) scanEnd = tr->frames;
  if (n->start + 1 + 512 < scanEnd) scanEnd = n->start + 1 + 512;
  g.firstwave = tr->voice[n->voice][n->start].control;
  g.vib = vibratoOf(tr, n, nextStart, fpr, stbl);
  int wl = waveLoopRows(tr, n, scanEnd, maxLen, stbl, relative, &g.vib, &g.wave, &g.waveLoop);
  int pl = pulseLoopRows(tr, n, scanEnd, maxLen, &g.pulse, &g.pulseLoop);
  if (!wl) { g.wave = waveRows(tr, n, last, stbl, relative, 1, &g.vib); rpush(&g.wave, 0xff, 0); g.waveLoop = -1; }
  if (!pl) { g.pulse = pulseRows(tr, n, last); g.pulseLoop = -1; }
  return g;
}
static int vibEq(const Vib *a, const Vib *b) {
  if (!a->has || !b->has) return !a->has && !b->has;
  return a->ptr == b->ptr && a->delay == b->delay;
}
static int progEq(const Note *sa, const Prog *a, const Note *sb, const Prog *b) {
  return sa->frame->ad == sb->frame->ad && sa->frame->sr == sb->frame->sr && a->firstwave == b->firstwave
    && a->waveLoop == b->waveLoop && a->pulseLoop == b->pulseLoop
    && rowsEq(&a->wave, &b->wave) && rowsEq(&a->pulse, &b->pulse) && vibEq(&a->vib, &b->vib);
}
static uint32_t progHash(const Note *s, const Prog *a) {
  uint32_t h = 2166136261u;
#define MIX(x) (h = (h ^ (uint32_t)(x)) * 16777619u)
  MIX(s->frame->ad); MIX(s->frame->sr); MIX(a->firstwave); MIX(a->waveLoop); MIX(a->pulseLoop);
  for (int i = 0; i < a->wave.n; i++) { MIX(a->wave.r[i][0]); MIX(a->wave.r[i][1]); }
  for (int i = 0; i < a->pulse.n; i++) { MIX(a->pulse.r[i][0]); MIX(a->pulse.r[i][1]); }
  MIX(a->vib.has); if (a->vib.has) { MIX(a->vib.ptr); MIX(a->vib.delay); }
#undef MIX
  return h;
}
static int rowChanges(const Rows *rows, int i, int pulse) {
  const int *r = rows->r[i];
  if (r[0] == 0xff) return 0;
  if (pulse) return r[0] > 0 && r[0] < 0x80 ? (r[1] == 0 ? 0 : r[0]) : 1;
  if (r[0] >= 0xf0) return 1;
  return i == 0 || rows->r[i - 1][0] != r[0] || rows->r[i - 1][1] != r[1] ? 1 : 0;
}
static int agreedChanges(const Rows *a, const Rows *b, int pulse) {
  int n = 0;
  for (int i = 0; i < a->n && i < b->n; i++) {
    if (a->r[i][0] != b->r[i][0] || a->r[i][1] != b->r[i][1]) break;
    n += rowChanges(a, i, pulse);
  }
  return n;
}
static int programAgreement(const Note *so, const Prog *own, const Note *sb, const Prog *other) {
  if (so->frame->ad != sb->frame->ad || so->frame->sr != sb->frame->sr || own->firstwave != other->firstwave) return 0;
  int vib = own->vib.has && vibEq(&own->vib, &other->vib) ? own->vib.steps : 0;
  return vib + agreedChanges(&own->wave, &other->wave, 0) + agreedChanges(&own->pulse, &other->pulse, 1);
}

typedef struct { int src; Prog prog; int *nl; int nn, cap; int instrument, pid; uint32_t h; } Cluster;
typedef struct { int pid, fp, gate, count; } UsedEnt;
typedef struct { UsedEnt *e; int n, size; } Used;
static void usedAdd(Used *u, int pid, int fp, int gate, int delta) {
  int i = 0;
  while (i < u->n && !(u->e[i].pid == pid && u->e[i].fp == fp && u->e[i].gate == gate)) i++;
  if (i == u->n) { u->e[i].pid = pid; u->e[i].fp = fp; u->e[i].gate = gate; u->e[i].count = 0; u->n++; }
  int before = u->e[i].count;
  u->e[i].count += delta;
  if (before == 0 && u->e[i].count > 0) u->size++;
  if (before > 0 && u->e[i].count == 0) u->size--;
}
/* fills playSrc/playProg per note; 0 when the fallback programs do not fit. fpOf is each note's filter pointer, in and out:
 * with fpWant, a note's wanted filter pointer competes with the wave/pulse programs for the
 * 63 instruments, by the register changes each keeps (fpGain vs cluster gain). */
static int clusterPrograms(const SidTrace *tr, const NoteVec *nv, const int *nextStart, int maxLen, int fpr,
                           Table *wtbl, Table *ptbl, Table *stbl, int *fpOf, const int *fpWant, const int *fpGain,
                           const int *gateOf, const Note **playSrc, const Prog **playProg) {
  int N = nv->n;
  Cluster *cl = (Cluster *)amalloc(sizeof(Cluster) * (size_t)(N + 1));
  int nc = 0;
  int *clusterOf = (int *)amalloc(sizeof(int) * (size_t)(N + 1));
  int maxInst = 0;
  for (int i = 0; i < N; i++) {
    const Note *n = &nv->a[i];
    if (n->instrument > maxInst) maxInst = n->instrument;
    Prog prog = programOf(tr, n, nextStart[i], maxLen, fpr, stbl, 1);
    uint32_t h = progHash(n, &prog);
    int k = 0;
    while (k < nc && !(cl[k].h == h && cl[k].instrument == n->instrument && progEq(&nv->a[cl[k].src], &cl[k].prog, n, &prog))) k++;
    if (k == nc) {
      memset(&cl[k], 0, sizeof(Cluster));
      cl[k].src = i; cl[k].prog = prog; cl[k].instrument = n->instrument; cl[k].h = h;
      int j = 0;
      while (j < k && !(cl[j].h == h && progEq(&nv->a[cl[j].src], &cl[j].prog, n, &prog))) j++;
      cl[k].pid = j < k ? cl[j].pid : k;
      nc++;
    }
    Cluster *c = &cl[k];
    if (c->nn == c->cap) {
      int ncap = c->cap ? c->cap * 2 : 8;
      int *nl = (int *)amalloc(sizeof(int) * (size_t)ncap);
      if (c->nn) memcpy(nl, c->nl, sizeof(int) * (size_t)c->nn);
      c->nl = nl; c->cap = ncap;
    }
    c->nl[c->nn++] = i;
    clusterOf[i] = k;
  }
#define SRC(k) (&nv->a[cl[k].src])
  int *fallbackOf = (int *)amalloc(sizeof(int) * (size_t)(maxInst + 1));
  for (int i = 0; i <= maxInst; i++) fallbackOf[i] = -1;
  int *instOrder = (int *)amalloc(sizeof(int) * (size_t)(nc + 1)), ninst = 0;
  int *seen = (int *)amalloc(sizeof(int) * (size_t)(maxInst + 1));
  memset(seen, 0, sizeof(int) * (size_t)(maxInst + 1));
  for (int k = 0; k < nc; k++) if (!seen[cl[k].instrument]) { seen[cl[k].instrument] = 1; instOrder[ninst++] = cl[k].instrument; }
  int *keys = (int *)amalloc(sizeof(int) * (size_t)(nc + 1));
  int *cand = (int *)amalloc(sizeof(int) * (size_t)(nc + 1));
  for (int ii = 0; ii < ninst; ii++) {
    int inst = instOrder[ii], nk = 0;
    for (int k = 0; k < nc; k++) if (cl[k].instrument == inst) keys[nk++] = k;
    memcpy(cand, keys, sizeof(int) * (size_t)nk);
    for (int a = 1; a < nk; a++) {
      int x = cand[a], b = a - 1;
      while (b >= 0 && cl[cand[b]].nn < cl[x].nn) { cand[b + 1] = cand[b]; b--; }
      cand[b + 1] = x;
    }
    int ncand = nk < 16 ? nk : 16;
    int best = cand[0], bestFrames = -1;
    for (int ci = 0; ci < ncand; ci++) {
      int frames = 0;
      for (int j = 0; j < nk; j++) frames += cl[keys[j]].nn * programAgreement(SRC(keys[j]), &cl[keys[j]].prog, SRC(cand[ci]), &cl[cand[ci]].prog);
      if (frames > bestFrames) { bestFrames = frames; best = cand[ci]; }
    }
    fallbackOf[inst] = best;
  }
  Used used; used.e = (UsedEnt *)amalloc(sizeof(UsedEnt) * (size_t)(N + 1)); used.n = 0; used.size = 0;
#define MOVE(i, from, to) do { if ((from) >= 0) usedAdd(&used, cl[from].pid, fpOf[i], gateOf[i], -1); \
    usedAdd(&used, cl[to].pid, fpOf[i], gateOf[i], 1); } while (0)
  int *playing = (int *)amalloc(sizeof(int) * (size_t)(N + 1));
  for (int ii = 0; ii < ninst; ii++) {
    int k = fallbackOf[instOrder[ii]];
    Undo w = addRowsUndoable(wtbl, &cl[k].prog.wave, cl[k].prog.waveLoop);
    Undo p = addRowsUndoable(ptbl, &cl[k].prog.pulse, cl[k].prog.pulseLoop);
    if (w.ptr < 0 || p.ptr < 0) { undoRows(&p); undoRows(&w); return 0; }
  }
  for (int i = 0; i < N; i++) { int f = fallbackOf[nv->a[i].instrument]; playing[i] = f; MOVE(i, -1, f); }
  if (used.size > 63) return 0;
  int *rest = (int *)amalloc(sizeof(int) * (size_t)(nc + 1)), *gain = (int *)amalloc(sizeof(int) * (size_t)(nc + 1)), nr = 0;
  for (int k = 0; k < nc; k++) {
    int fb = fallbackOf[cl[k].instrument];
    if (fb == k) continue;
    gain[k] = cl[k].nn * (programAgreement(SRC(k), &cl[k].prog, SRC(k), &cl[k].prog) - programAgreement(SRC(k), &cl[k].prog, SRC(fb), &cl[fb].prog));
    rest[nr++] = k;
  }
  for (int a = 1; a < nr; a++) {
    int x = rest[a], b = a - 1;
    while (b >= 0 && gain[rest[b]] < gain[x]) { rest[b + 1] = rest[b]; b--; }
    rest[b + 1] = x;
  }
  /* filter items: notes whose wanted pointer differs, by fpGain; a tie goes to the wave program */
  int *fit = (int *)amalloc(sizeof(int) * (size_t)(N + 1)), nf = 0;
  for (int i = 0; fpWant && i < N; i++) if (fpWant[i] != fpOf[i] && fpGain[i] > 0) fit[nf++] = i;
  for (int a = 1; a < nf; a++) {
    int x = fit[a], b = a - 1;
    while (b >= 0 && fpGain[fit[b]] < fpGain[x]) { fit[b + 1] = fit[b]; b--; }
    fit[b + 1] = x;
  }
  for (int ri = 0, fi = 0; ri < nr || fi < nf;) {
    if (fi < nf && (ri == nr || fpGain[fit[fi]] > gain[rest[ri]])) {
      int i = fit[fi++], pid = cl[playing[i]].pid;
      usedAdd(&used, pid, fpOf[i], gateOf[i], -1); usedAdd(&used, pid, fpWant[i], gateOf[i], 1);
      if (used.size <= 63) fpOf[i] = fpWant[i];
      else { usedAdd(&used, pid, fpWant[i], gateOf[i], -1); usedAdd(&used, pid, fpOf[i], gateOf[i], 1); }
      continue;
    }
    int k = rest[ri++];
    Cluster *c = &cl[k];
    for (int j = 0; j < c->nn; j++) MOVE(c->nl[j], playing[c->nl[j]], k);
    int fits = 0;
    if (used.size <= 63) {
      Undo w = addRowsUndoable(wtbl, &c->prog.wave, c->prog.waveLoop);
      Undo p = addRowsUndoable(ptbl, &c->prog.pulse, c->prog.pulseLoop);
      if (w.ptr < 0 || p.ptr < 0) { undoRows(&p); undoRows(&w); } else fits = 1;
    }
    if (!fits) { for (int j = 0; j < c->nn; j++) MOVE(c->nl[j], k, playing[c->nl[j]]); continue; }
    for (int j = 0; j < c->nn; j++) playing[c->nl[j]] = k;
  }
  for (int i = 0; i < N; i++) { playSrc[i] = SRC(playing[i]); playProg[i] = &cl[playing[i]].prog; }
  (void)clusterOf;
#undef MOVE
#undef SRC
  return 1;
}
/* The whole-song filter program from the first routed frame, owned by the note that starts
 * there. Returns the first frame it does not cover (it stops at the table limit), 0 for none. */
static int filterProgram(const SidTrace *tr, const NoteVec *nv, Rows *out, int *owner) {
  if (tr->voices < 1) return 0;
  const VoiceFrame *v = tr->voice[0];
  int len = tr->frames, fs = -1;
  for (int f = 0; f < len; f++) if ((v[f].resRoute & 7) != 0) { fs = f; break; }
  if (fs < 0) return 0;
  int ow = -1;
  for (int i = 0; i < nv->n; i++) {
    const Note *n = &nv->a[i];
    if (n->voice >= 3 || n->start + 1 > fs || (v[fs].resRoute & (1 << n->voice)) == 0) continue;
    if (ow < 0 || n->start > nv->a[ow].start) ow = i;
  }
  if (ow < 0 || fs - nv->a[ow].start > 8) return 0;
  Rows rows = {0};
  int lead = fs - (nv->a[ow].start + 1);
  while (lead > 0) { int k = lead < 0x7f ? lead : 0x7f; rpush(&rows, k, 0); lead -= k; }
  int curType = -1, curCtrl = -1, cutoff = 0, f = fs;
#define SAME(g) ((v[g].modeVol & 0x70) == curType && v[g].resRoute == curCtrl)
  while (f < len && rows.n < TABLE_LIMIT - 3) {
    if (!SAME(f)) {
      curType = v[f].modeVol & 0x70; curCtrl = v[f].resRoute; cutoff = v[f].cutoff;
      rpush(&rows, 0x80 | curType, curCtrl); rpush(&rows, 0, cutoff);
      f++;
      continue;
    }
    int d = (v[f].cutoff - cutoff) & 0xff, k = 1;
    while (f + k < len && k < 0x7f && SAME(f + k) && ((v[f + k].cutoff - v[f + k - 1].cutoff) & 0xff) == d) k++;
    rpush(&rows, k, d);
    cutoff = v[f + k - 1].cutoff;
    f += k;
  }
#undef SAME
  while (rows.n > 0 && rows.r[rows.n - 1][1] == 0 && rows.r[rows.n - 1][0] > 0 && rows.r[rows.n - 1][0] < 0x80) rows.n--;
  rpush(&rows, 0xff, 0);
  *out = rows; *owner = ow;
  return f;
}
/* One filter program per owner note. GT's filter is global: an instrument with a filter
 * pointer restarts it, an instrument without one leaves it running. Chip-0 note starts cut
 * the song into segments; a segment whose filter state moves (or differs from the state the
 * previous program froze) gets its note as owner, with a program covering frames
 * [start + 1, next start + 1) that ends in a stop row. Programs are deduped by content;
 * one that does not fit the table leaves its owner without a filter pointer. */
static int filterPrograms(const SidTrace *tr, const NoteVec *nv, Table *ft, int *fpOf, int from) {
  int N = nv->n, owners = 0;
  if (tr->voices < 1) return 0;
  const VoiceFrame *v = tr->voice[0];
  int len = tr->frames;
  int *ord = (int *)amalloc(sizeof(int) * (size_t)(N + 1)), no = 0;
  for (int i = 0; i < N; i++) if (nv->a[i].voice < 3 && nv->a[i].start + 1 < len && nv->a[i].start + 1 >= from) ord[no++] = i;
  for (int i = 1; i < no; i++) { /* insertion sort by start; same start: routed voice first */
    int x = ord[i], j = i - 1;
    while (j >= 0) {
      const Note *a = &nv->a[ord[j]], *b = &nv->a[x];
      int ra = (v[a->start + 1].resRoute >> a->voice) & 1, rb = (v[b->start + 1].resRoute >> b->voice) & 1;
      if (a->start < b->start || (a->start == b->start && ra >= rb)) break;
      ord[j + 1] = ord[j]; j--;
    }
    ord[j + 1] = x;
  }
#define ST(g) (((v[g].modeVol & 0x70) << 16) | (v[g].resRoute << 8) | v[g].cutoff)
#define SAME(g) ((v[g].modeVol & 0x70) == curType && v[g].resRoute == curCtrl)
  int frozen = ST(from > 0 ? from - 1 : 0), routedEver = 0;
  for (int f = 0; f < len; f++) if (v[f].resRoute & 7) { routedEver = 1; break; }
  if (!routedEver) return 0;
  for (int k = 0; k < no; k++) {
    const Note *n = &nv->a[ord[k]];
    if (k > 0 && nv->a[ord[k - 1]].start == n->start) continue;
    int a = n->start + 1, b = len;
    for (int j = k + 1; j < no; j++) if (nv->a[ord[j]].start != n->start) { b = nv->a[ord[j]].start + 1; break; }
    if (b > len) b = len;
    int moves = 0;
    for (int f = a; f < b && !moves; f++) if (ST(f) != frozen) moves = 1;
    if (!moves) continue;
    Rows rows = {0};
    int curType = -1, curCtrl = -1, cutoff = 0, f = a;
    while (f < b) {
      if (!SAME(f) || f == a) {
        curType = v[f].modeVol & 0x70; curCtrl = v[f].resRoute; cutoff = v[f].cutoff;
        rpush(&rows, 0x80 | curType, curCtrl); rpush(&rows, 0, cutoff);
        f++;
        continue;
      }
      int d = (v[f].cutoff - cutoff) & 0xff, c = 1;
      while (f + c < b && c < 0x7f && SAME(f + c) && ((v[f + c].cutoff - v[f + c - 1].cutoff) & 0xff) == d) c++;
      rpush(&rows, c, d);
      cutoff = v[f + c - 1].cutoff;
      f += c;
    }
    while (rows.n > 0 && rows.r[rows.n - 1][1] == 0 && rows.r[rows.n - 1][0] > 0 && rows.r[rows.n - 1][0] < 0x80) rows.n--;
    rpush(&rows, 0xff, 0);
    int ptr = addRows(ft, rows.r, rows.n, -1);
    if (ptr > 0) { fpOf[ord[k]] = ptr; owners++; frozen = ST(b - 1); }
  }
#undef SAME
#undef ST
  return owners;
}
static void hardRestartOf(const SidTrace *tr, const Note *n, int maxFrames, int *frames, int *adsr, int *gateOn) {
  const VoiceFrame *v = tr->voice[n->voice];
  *frames = 0; *adsr = -1; *gateOn = 0;
  if (n->start == 0) return;
  const VoiceFrame *prev = &v[n->start - 1];
  if (prev->control & 1) { *gateOn = 1; return; }
  int a = (prev->ad << 8) | prev->sr, k = 0;
  while (k < maxFrames && n->start - 1 - k >= 0) {
    const VoiceFrame *fr = &v[n->start - 1 - k];
    if ((fr->control & 1) || ((fr->ad << 8) | fr->sr) != a) break;
    k++;
  }
  int written = n->start - 1 - k >= 0 && ((v[n->start - 1 - k].ad << 8) | v[n->start - 1 - k].sr) != a;
  if (written) { *frames = k; *adsr = a; }
}
static int mostCommon(const int *x, int n, int fallback) {
  if (n == 0) return fallback;
  int best = 0, bestN = 0;
  for (int i = 0; i < n; i++) {
    int c = 0;
    for (int j = 0; j <= i; j++) c += x[j] == x[i];
    if (c > bestN) { bestN = c; best = x[i]; }
  }
  return best;
}
typedef struct { int **pat; int npat, rows; int *ord[9]; int nord[9]; int overflow; } Packed;
static void packPatterns(int **grids, int channels, int totalRows, int rows, Packed *pk) {
  pk->pat = (int **)amalloc(sizeof(int *) * MAX_PATTERNS);
  pk->npat = 0; pk->rows = rows; pk->overflow = 0;
  size_t bytes = sizeof(int) * 4 * (size_t)rows;
  for (int c = 0; c < channels; c++) {
    int *order = (int *)amalloc(sizeof(int) * MAX_ORDERLIST);
    int no = 0;
    for (int r = 0; r < totalRows; r += rows) {
      int *chunk = (int *)amalloc(bytes);
      for (int i = 0; i < rows; i++) {
        if (r + i < totalRows) memcpy(chunk + 4 * i, grids[c] + 4 * (r + i), sizeof(int) * 4);
        else { chunk[4 * i] = GT_REST; chunk[4 * i + 1] = chunk[4 * i + 2] = chunk[4 * i + 3] = 0; }
      }
      int idx = 0;
      while (idx < pk->npat && memcmp(pk->pat[idx], chunk, bytes)) idx++;
      if (idx == pk->npat) {
        if (pk->npat >= MAX_PATTERNS) { if (!pk->overflow) pk->overflow = 1; break; }
        pk->pat[pk->npat++] = chunk;
      }
      if (no >= MAX_ORDERLIST - 2) { if (!pk->overflow) pk->overflow = 2; break; }
      order[no++] = idx;
    }
    pk->ord[c] = order; pk->nord[c] = no;
  }
}
typedef struct { int ad, sr, ptr[4], vibdelay, gatetimer, firstwave; int kfw, kvhas, kvptr, kvdelay; } GtIns;
typedef struct { uint8_t *b; int n, cap; } Bytes;
static void bpush(Bytes *o, int v) {
  if (o->n == o->cap) { o->cap = o->cap ? o->cap * 2 : 4096; o->b = (uint8_t *)realloc(o->b, (size_t)o->cap); if (!o->b) abort(); }
  o->b[o->n++] = (uint8_t)(v & 0xff);
}
static void bText(Bytes *o, const char *s, int len) {
  int sl = (int)strlen(s);
  for (int i = 0; i < len; i++) bpush(o, i < sl ? (uint8_t)s[i] : 0);
}

/* Facts of the last conversion, read by sid_to_sng_info: framesPerRow, frameOffset
 * (trace frame of GT replay frame 0), rows, noteCount, instrumentCount,
 * programFrames, sharedPrograms, ntsc. */
static int gInfo[8];

/* The composer's instrument per note from an exact song-data decode (sid_jch.c layout: header
 * of 4 ints, 15 ints per note: voice, start, ..., instrument at +4). A trace note takes the
 * instrument of the decoded note on its voice starting within 2 frames; its instrument becomes
 * the pair (composer instrument, inferred sound), so two composer instruments with the same
 * inferred sound keep their own programs (cmp-dns: 14 inferred, 16 pairs, heard .3339; the
 * composer instrument alone gives .2751). When the pairs split nothing (every inferred sound
 * has one composer instrument: Coops_Ups, 18 inferred = 18 pairs) or exceed 63, the composer
 * instrument alone groups the notes: Coops_Ups heard .1122 -> .1301.
 * comp is the composer instrument + 1; 0 marks a note with no decoded match.
 * Returns the number of instruments, 0 past 63. */
static int keyDecoded(const NoteVec *nv, const int *comp, int pairs, int *key) {
  int ids[64], nid = 0;
  for (int i = 0; i < nv->n; i++) {
    int kv = comp[i] * 4096 + (pairs ? nv->a[i].instrument : 0), j = 0;
    while (j < nid && ids[j] != kv) j++;
    if (j == nid) { if (nid == 63) return 0; ids[nid++] = kv; }
    key[i] = j + 1;
  }
  return nid;
}
static void decodedInstruments(NoteVec *nv, const int32_t *dec) {
  if (!dec || dec[3] <= 0) return;
  int *comp = (int *)amalloc(sizeof(int) * (size_t)(nv->n + 1));
  int *key = (int *)amalloc(sizeof(int) * (size_t)(nv->n + 1));
  for (int i = 0; i < nv->n; i++) {
    const Note *n = &nv->a[i];
    int best = 0, bd = 3;
    for (int k = 0; k < dec[3]; k++) {
      const int32_t *d = dec + 4 + k * 15;
      int dist = abs(d[1] - n->start);
      if (d[0] == n->voice && dist < bd) { bd = dist; best = d[4] + 1; }
    }
    comp[i] = best;
  }
  int inferred = 0;
  for (int i = 0; i < nv->n; i++) if (nv->a[i].instrument > inferred) inferred = nv->a[i].instrument;
  int pairs = keyDecoded(nv, comp, 1, key);
  if ((!pairs || pairs == inferred) && !keyDecoded(nv, comp, 0, key)) return;
  for (int i = 0; i < nv->n; i++) nv->a[i].instrument = key[i];
}
static uint8_t *convertTrace(const SidTrace *tr, const char *name, const int32_t *dec, int *outLen) {
  memset(gInfo, 0, sizeof gInfo);
  NoteVec raw = segmentNotes(tr);
  NoteVec nv = {0};
  for (int i = 0; i < raw.n; i++) if (raw.a[i].note - 12 >= 0 && raw.a[i].note - 12 <= 95) *npush(&nv) = raw.a[i];
  int N = nv.n;
  if (N == 0) return NULL;
  inferInstruments(&nv);
  decodedInstruments(&nv, dec);
  int fpr, origin;
  fitGrid(&nv, &fpr, &origin);
  if (fpr < 3) fpr = 3;
  int *hrF = (int *)amalloc(sizeof(int) * (size_t)N), *hrA = (int *)amalloc(sizeof(int) * (size_t)N), *hrG = (int *)amalloc(sizeof(int) * (size_t)N);
  int *tmp = (int *)amalloc(sizeof(int) * (size_t)N), nt = 0;
  for (int i = 0; i < N; i++) hardRestartOf(tr, &nv.a[i], fpr - 1 > 1 ? fpr - 1 : 1, &hrF[i], &hrA[i], &hrG[i]);
  for (int i = 0; i < N; i++) if (hrF[i] > 0) tmp[nt++] = hrF[i];
  int gateFrames = mostCommon(tmp, nt, 1);
  nt = 0;
  for (int i = 0; i < N; i++) if (hrF[i] > 0 && hrF[i] == gateFrames) tmp[nt++] = hrA[i];
  int adparam = mostCommon(tmp, nt, 0x0f00);
  int *gateOf = (int *)amalloc(sizeof(int) * (size_t)N), *fpOf = (int *)amalloc(sizeof(int) * (size_t)N), *nextStart = (int *)amalloc(sizeof(int) * (size_t)N);
  for (int i = 0; i < N; i++) {
    gateOf[i] = hrG[i] ? (0x40 | gateFrames) : ((hrF[i] > 0 && hrA[i] == adparam ? 0 : 0x80) | gateFrames);
    nextStart[i] = i + 1 < N && nv.a[i + 1].voice == nv.a[i].voice ? nv.a[i + 1].start : tr->frames;
  }
  Table *ftab = newTable();
  int *fpAll = (int *)amalloc(sizeof(int) * (size_t)N), fpUse[256] = { 0 };
  Rows frows = {0};
  int owner = -1;
  /* The whole-song program covers the song up to the table limit; per-note programs take
   * over where it stops. */
  int gEnd = filterProgram(tr, &nv, &frows, &owner);
  for (int i = 0; i < N; i++) fpAll[i] = 0;
  if (gEnd > 0 && addRows(ftab, frows.r, frows.n, -1) == 1) fpAll[owner] = 1;
  else gEnd = 0;
  if (gEnd < tr->frames) filterPrograms(tr, &nv, ftab, fpAll, gEnd);
  for (int i = 0; i < N; i++) fpUse[fpAll[i] & 0xff]++;
  if (gEnd > 0) fpUse[1] = N + 1; /* the whole-song program is the last one dropped */

  static const int MAXLENS[7] = { 64, 32, 16, 8, 4, 2, 1 };
  int built = 0;
  Table *T[4] = { 0 };
  GtIns ins[64];
  int nins = 0;
  int *assign = (int *)amalloc(sizeof(int) * (size_t)N);
  const Note **playSrc = (const Note **)amalloc(sizeof(void *) * (size_t)N);
  const Prog **playProg = (const Prog **)amalloc(sizeof(void *) * (size_t)N);
  /* Filter pointers split instruments. When no build fits 63 instruments, keep only the
   * filter programs used by the most notes: all, then 32, 16, 8, 4, 2, 1, none. Program
   * length and sharing come first; the filter budget is tried inside each of them. */
  int *fpRank = (int *)amalloc(sizeof(int) * (size_t)N);
  for (int i = 0; i < N; i++) {
    int fp = fpAll[i], rank = 0;
    if (fp) for (int q = 1; q < 256; q++) rank += fpUse[q] > fpUse[fp] || (fpUse[q] == fpUse[fp] && q < fp);
    fpRank[i] = rank;
  }
  /* Shared clustering with only the whole-song filter program is the baseline (it carries
   * eco-fog and proton; dropping it costs more than merges). fpGain: register changes a note's filter
   * program plays (counted like pulse rows), what dropping its pointer loses. */
  int *noFp = (int *)amalloc(sizeof(int) * (size_t)N), *fpGain = (int *)amalloc(sizeof(int) * (size_t)N);
  for (int i = 0; i < N; i++) {
    noFp[i] = gEnd > 0 && fpAll[i] == 1 ? 1 : 0;
    fpGain[i] = 0;
    for (int e = 0; fpAll[i] && e < ftab->nent; e++) {
      if (ftab->ent[e].ptr != fpAll[i]) continue;
      Rows fr = { ftab->ent[e].rows, ftab->ent[e].n, ftab->ent[e].n };
      for (int j = 0; j < fr.n; j++) fpGain[i] += rowChanges(&fr, j, 1);
    }
  }
  for (int mi = 0; mi < 7 && !built; mi++) {
    for (int shared = 0; shared < 2 && !built; shared++) {
    /* Filter pointers split instruments, so under the 63-instrument budget shared clustering
     * merges more wave programs when they are kept (tel-fc lost heard notes that way). When
     * the baseline fits, each per-note filter pointer competes with the wave/pulse programs
     * inside the clustering, by the register changes it keeps; fl 7 (none) is the fallback. */
    int baseOk = 0;
    if (shared) {
      ArenaMark bm = amark();
      Table *bw = newTable(), *bp = newTable(), *bs = newTable();
      memcpy(fpOf, noFp, sizeof(int) * (size_t)N);
      baseOk = clusterPrograms(tr, &nv, nextStart, MAXLENS[mi], fpr, bw, bp, bs, fpOf, NULL, NULL, gateOf, playSrc, playProg);
      arelease(bm);
    }
    for (int fl = shared && !baseOk ? 7 : 0; fl < 8 && !built; fl++) {
      int joint = shared && baseOk && fl == 0;
      if (shared && baseOk && fl > 0 && fl < 7) continue;
      int keep = fl == 0 ? 256 : fl == 7 ? 0 : 64 >> fl;
      for (int i = 0; i < N; i++) fpOf[i] = joint ? noFp[i] : fpAll[i] && fpRank[i] < keep ? fpAll[i] : 0;
      int maxLen = MAXLENS[mi];
      ArenaMark m = amark();
      Table *w = newTable(), *p = newTable(), *ft = ftab, *st = newTable();
      memset(ins, 0, sizeof ins);
      nins = 1;
      int ok = 1;
      int clustered = 0;
      if (ok && shared) { clustered = clusterPrograms(tr, &nv, nextStart, maxLen, fpr, w, p, st, fpOf, joint ? fpAll : NULL, fpGain, gateOf, playSrc, playProg); if (!clustered) ok = 0; }
      for (int i = 0; ok && i < N; i++) {
        const Note *src; const Prog *prog; Prog local;
        if (clustered) { src = playSrc[i]; prog = playProg[i]; }
        else { local = programOf(tr, &nv.a[i], nextStart[i], maxLen, fpr, st, 0); src = &nv.a[i]; prog = &local; }
        int wp = addRows(w, prog->wave.r, prog->wave.n, prog->waveLoop), pp = addRows(p, prog->pulse.r, prog->pulse.n, prog->pulseLoop);
        if (wp < 0 || pp < 0) { ok = 0; break; }
        int fp = fpOf[i], gate = gateOf[i];
        int idx = 1;
        for (; idx < nins; idx++) {
          const GtIns *g = &ins[idx];
          if (g->ad == src->frame->ad && g->sr == src->frame->sr && g->kfw == prog->firstwave && g->ptr[0] == wp && g->ptr[1] == pp
              && g->ptr[2] == fp && g->gatetimer == gate && g->kvhas == prog->vib.has
              && (!g->kvhas || (g->kvptr == prog->vib.ptr && g->kvdelay == prog->vib.delay))) break;
        }
        if (idx == nins) {
          if (idx > 63) { ok = 0; break; }
          GtIns *g = &ins[nins++];
          g->ad = src->frame->ad; g->sr = src->frame->sr;
          g->ptr[0] = wp; g->ptr[1] = pp; g->ptr[2] = fp; g->ptr[3] = prog->vib.has ? prog->vib.ptr : 0;
          g->vibdelay = prog->vib.has ? prog->vib.delay : 0;
          g->gatetimer = gate;
          g->firstwave = prog->firstwave >= 0xfe ? 0x09 : prog->firstwave;
          g->kfw = prog->firstwave; g->kvhas = prog->vib.has; g->kvptr = prog->vib.ptr; g->kvdelay = prog->vib.delay;
        }
        assign[i] = idx;
      }
      if (ok) { built = 1; T[0] = w; T[1] = p; T[2] = ft; T[3] = st; gInfo[5] = maxLen; gInfo[6] = shared; }
      else arelease(m);
    }
  }
  }
  if (!built) return NULL;

  int channels = tr->voices;
  int x = tr->frames - origin;
  int totalRows = x > 0 ? (x + fpr - 1) / fpr : 1;
  if (totalRows < 1) totalRows = 1;
  gInfo[0] = fpr; gInfo[1] = origin - 5; gInfo[2] = totalRows; gInfo[3] = N;
  gInfo[7] = tr->clock > 1000000;
  for (int i = 0; i < nins; i++) if (ins[i].ad || ins[i].sr || ins[i].ptr[0] || ins[i].ptr[1] || ins[i].ptr[2] || ins[i].ptr[3]) gInfo[4]++;
  int *grids[9];
  for (int c = 0; c < channels; c++) {
    grids[c] = (int *)amalloc(sizeof(int) * 4 * (size_t)totalRows);
    for (int r = 0; r < totalRows; r++) { grids[c][4 * r] = GT_REST; grids[c][4 * r + 1] = grids[c][4 * r + 2] = grids[c][4 * r + 3] = 0; }
  }
#define CELL(c, r) (grids[c] + 4 * (r))
#define ROW(fr) rowOfFrame(fpr, origin, (fr))
#define CLAMP(r) ((r) < totalRows - 1 ? (r) : totalRows - 1)
  for (int i = 0; i < N; i++) {
    const Note *n = &nv.a[i];
    int *cell = CELL(n->voice, CLAMP(ROW(n->start)));
    cell[0] = GT_FIRSTNOTE + n->note - 12; cell[1] = assign[i]; cell[2] = 0; cell[3] = 0;
  }
  for (int i = 0; i < N; i++) {
    const Note *n = &nv.a[i];
    if (n->end < 0 || n->end >= nextStart[i] - gateFrames) continue;
    int row = CLAMP(ROW(n->end + gateFrames));
    if (row > ROW(n->start) && CELL(n->voice, row)[0] == GT_REST) CELL(n->voice, row)[0] = GT_KEYOFF;
  }
  for (int i = 0; i < N; i++) {
    const Note *n = &nv.a[i];
    for (int j = 0; j < n->nreg; j++) {
      int offRow = CLAMP(ROW(n->reg[j].off + gateFrames)), onRow = CLAMP(ROW(n->reg[j].on + gateFrames));
      if (offRow <= ROW(n->start) || onRow <= offRow) continue;
      if (CELL(n->voice, offRow)[0] != GT_REST || CELL(n->voice, onRow)[0] != GT_REST) continue;
      CELL(n->voice, offRow)[0] = GT_KEYOFF;
      CELL(n->voice, onRow)[0] = GT_KEYON;
    }
  }
#undef CELL
#undef ROW
#undef CLAMP
  grids[0][2] = 0x0f; grids[0][3] = fpr;
  static const int CANDIDATES[4] = { 32, 16, 64, 8 };
  Packed packed, trial;
  packPatterns(grids, channels, totalRows, CANDIDATES[0], &packed);
  for (int ci = 0; ci < 4; ci++) {
    if (ci == 0) { if (!packed.overflow) break; continue; }
    packPatterns(grids, channels, totalRows, CANDIDATES[ci], &trial);
    if (!trial.overflow) { packed = trial; break; }
  }

  /* writeGoatTrackerSng */
  Bytes o = { 0 };
  bpush(&o, 'G'); bpush(&o, 'T'); bpush(&o, 'S'); bpush(&o, '5');
  char nm[32];
  strncpy(nm, name, 31); nm[31] = 0;
  bText(&o, nm, 32); bText(&o, "", 32); bText(&o, "", 32);
  bpush(&o, 1);
  for (int c = 0; c < channels; c++) {
    bpush(&o, packed.nord[c] + 2 - 1);
    for (int i = 0; i < packed.nord[c]; i++) bpush(&o, packed.ord[c][i]);
    bpush(&o, 0xff); bpush(&o, 0);
  }
  int highest = 0;
  for (int i = 1; i < nins; i++) {
    const GtIns *g = &ins[i];
    if (g->ad || g->sr || g->ptr[0] || g->ptr[1] || g->ptr[2] || g->ptr[3] || g->vibdelay) highest = i;
  }
  bpush(&o, highest);
  for (int i = 1; i <= highest; i++) {
    const GtIns *g = &ins[i];
    char iname[17];
    bpush(&o, g->ad); bpush(&o, g->sr);
    for (int k = 0; k < 4; k++) bpush(&o, g->ptr[k]);
    bpush(&o, g->vibdelay); bpush(&o, g->gatetimer); bpush(&o, g->firstwave);
    snprintf(iname, sizeof iname, "SID %d", i);
    bText(&o, iname, 16);
  }
  for (int t = 0; t < 4; t++) {
    bpush(&o, T[t]->len);
    for (int i = 0; i < T[t]->len; i++) bpush(&o, T[t]->left[i]);
    for (int i = 0; i < T[t]->len; i++) bpush(&o, T[t]->right[i]);
  }
  bpush(&o, packed.npat);
  for (int pi = 0; pi < packed.npat; pi++) {
    bpush(&o, packed.rows + 1);
    for (int i = 0; i < 4 * packed.rows; i++) bpush(&o, packed.pat[pi][i]);
    bpush(&o, 0xff); bpush(&o, 0); bpush(&o, 0); bpush(&o, 0);
  }
  int settings[10] = { 0x1f, 0, 0, 1, tr->clock > 1000000 ? 1 : 0, 0, 0, 0, 0, 0 };
  for (int i = 0; i < 6; i++) bpush(&o, settings[i]);
  bpush(&o, adparam); bpush(&o, adparam >> 8); bpush(&o, adparam >> 16); bpush(&o, adparam >> 24);
  bpush(&o, 1); bpush(&o, 0); bpush(&o, 0); bpush(&o, 0);
  bpush(&o, 3); bpush(&o, 0); bpush(&o, 0); bpush(&o, 0);
  bpush(&o, 0);
  *outLen = o.n;
  return o.b;
}

/* Convert a PSID/RSID to a GoatTracker GTS5 .sng. subsong<0 / frames<=0 pick
 * the defaults. name NULL means "Imported SID". Caller free()s the result.
 * NULL when the trace fails, no notes decode, or no program length fits. */
EMSCRIPTEN_KEEPALIVE uint8_t *sid_to_sng(const uint8_t *sid, int len, int subsong, int frames, const char *name, int *outLen) {
  SidTrace t;
  *outLen = 0;
  if (!traceSid(sid, len, subsong, frames, &t)) return NULL;
  int decLen = 0;
  int32_t *dec = sid_jch_decode(sid, len, subsong, t.frames, &decLen);
  uint8_t *out = convertTrace(&t, name ? name : "Imported SID", dec, outLen);
  free(dec);
  freeTrace(&t);
  arelease((ArenaMark){ NULL, 0 });
  return out;
}

/* Convert a register trace (the TS SidTrace voices) instead of a .sid: frames
 * is [voice][frame] of 10 bytes (freq lo/hi, pulse lo/hi, control, ad, sr,
 * cutoff, resRoute, modeVol). Same result contract as sid_to_sng. */
static int unpackTrace(const uint8_t *frames, int voices, int nframes, int clock, SidTrace *out) {
  SidTrace t = { { 0 }, voices, nframes, clock, NULL };
  if (voices < 1 || voices > 9 || nframes < 1) return 0;
  for (int v = 0; v < voices; v++) {
    t.voice[v] = (VoiceFrame *)malloc(sizeof(VoiceFrame) * (size_t)nframes);
    for (int f = 0; f < nframes; f++) {
      const uint8_t *b = frames + ((size_t)v * (size_t)nframes + (size_t)f) * 10;
      VoiceFrame *o = &t.voice[v][f];
      o->freq = (uint16_t)(b[0] | b[1] << 8); o->pulse = (uint16_t)(b[2] | b[3] << 8);
      o->control = b[4]; o->ad = b[5]; o->sr = b[6]; o->cutoff = b[7]; o->resRoute = b[8]; o->modeVol = b[9];
    }
  }
  *out = t;
  return 1;
}
EMSCRIPTEN_KEEPALIVE uint8_t *trace_to_sng(const uint8_t *frames, int voices, int nframes, int clock, const char *name, int *outLen) {
  SidTrace t;
  *outLen = 0;
  if (!unpackTrace(frames, voices, nframes, clock, &t)) return NULL;
  uint8_t *out = convertTrace(&t, name ? name : "Imported SID", NULL, outLen);
  freeTrace(&t);
  arelease((ArenaMark){ NULL, 0 });
  return out;
}

/*
 * Decoded notes for the pattern grid (SIDParser.ts): int32 LE header
 * [framesPerRow, origin, frames, notes] then 15 ints per note: voice, start,
 * end (-1 = held to the trace end), note, instrument, ad, sr, wave mask (OR of
 * the program's waveform nibbles), ringSync, pulseStart, toFilter, filterMode,
 * resonance, cutoff, restrike. Same decoder as sid_to_sng, before its GT
 * note-range filter. NULL when the trace fails. Caller free()s.
 */
static int32_t *decodeNotes(const SidTrace *tp, int *outLen) {
  const SidTrace t = *tp;
  NoteVec nv = segmentNotes(&t);
  inferInstruments(&nv);
  int fpr, origin;
  fitGrid(&nv, &fpr, &origin);
  int n = 4 + nv.n * 15;
  int32_t *o = (int32_t *)malloc(sizeof(int32_t) * (size_t)n), *p = o + 4;
  o[0] = fpr; o[1] = origin; o[2] = t.frames; o[3] = nv.n;
  for (int i = 0; i < nv.n; i++) {
    const Note *x = &nv.a[i];
    int mask = 0;
    for (int w = 0; w < x->nwaves; w++) mask |= x->waves[w];
    *p++ = x->voice; *p++ = x->start; *p++ = x->end; *p++ = x->note; *p++ = x->instrument;
    *p++ = x->frame->ad; *p++ = x->frame->sr; *p++ = mask; *p++ = x->ringSync; *p++ = x->pulseStart;
    *p++ = x->toFilter; *p++ = x->filterMode; *p++ = t.voice[x->voice][x->start].resRoute >> 4;
    *p++ = x->frame->cutoff; *p++ = x->restrike;
  }
  arelease((ArenaMark){ NULL, 0 });
  *outLen = n * 4;
  return o;
}
EMSCRIPTEN_KEEPALIVE int32_t *sid_decode_notes(const uint8_t *sid, int len, int *outLen) {
  SidTrace t;
  *outLen = 0;
  if (!traceSid(sid, len, -1, 0, &t)) return NULL;
  int32_t *o = decodeNotes(&t, outLen);
  freeTrace(&t);
  return o;
}

/* sid_decode_notes for a register trace (trace_to_sng input layout). */
EMSCRIPTEN_KEEPALIVE int32_t *trace_decode_notes(const uint8_t *frames, int voices, int nframes, int clock, int *outLen) {
  SidTrace t;
  *outLen = 0;
  if (!unpackTrace(frames, voices, nframes, clock, &t)) return NULL;
  int32_t *o = decodeNotes(&t, outLen);
  freeTrace(&t);
  return o;
}

/* The 8 ints of gInfo for the last sid_to_sng / trace_to_sng call. */
EMSCRIPTEN_KEEPALIVE const int *sid_to_sng_info(void) { return gInfo; }

#ifdef SIDTOSNG_TEST
int main(int argc, char **argv) {
  if (argc < 3) return 2;
  FILE *f = fopen(argv[1], "rb");
  if (!f) return 2;
  static uint8_t buf[1 << 20];
  int len = (int)fread(buf, 1, sizeof buf, f);
  fclose(f);
  int n = 0;
  if (argc > 3) { /* argv[3] given: write sid_decode_notes instead */
    int32_t *notes = sid_decode_notes(buf, len, &n);
    if (!notes) return 1;
    f = fopen(argv[2], "wb");
    fwrite(notes, 1, (size_t)n, f);
    fclose(f);
    free(notes);
    return 0;
  }
  uint8_t *out = sid_to_sng(buf, len, -1, 0, NULL, &n);
  if (!out) { fprintf(stderr, "null\n"); return 1; }
  f = fopen(argv[2], "wb");
  fwrite(out, 1, (size_t)n, f);
  fclose(f);
  free(out);
  return 0;
}
#endif
