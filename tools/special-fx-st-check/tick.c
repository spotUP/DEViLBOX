/* Per-tick YM comparison of a Special FX ST song: the original .doda at the address it was ripped from against the
 * exported .prg, relocated through its own GEMDOS table to another address. Musashi 68000, no TOS, no sound.
 * usage: tick <doda> <gameBase> <init> <play> <exit> <enable> <a6Relative> <prg> <runnerLength> <song 1-based> <ticks>
 * Both sides: init, <ticks> x play at 50 Hz with Timer A interrupts from the driver's own MFP settings, exit. Every YM
 * register write (play and interrupt) is compared, tick by tick. Any access outside program, stack, $134, MFP, YM and
 * palette is a stray. The original has some of its own (a null table pointer read on a first note), so the counts must be
 * equal: a missed relocation shows as extra strays. */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "m68k.h"

#define RAM 0x100000
#define STACK_TOP 0xf0000
#define STACK_LOW 0xef000
#define RETURN_TO 0xf0100 /* stop #$2700 lives here */
#ifndef LOAD
#define LOAD 0xa0000
#endif

typedef struct { int tick; unsigned char reg, val; } Write;
typedef struct { Write *w; int n, cap, strays, irqs, colours; unsigned firstStray, strayPc; } Run;

static unsigned char ram[RAM];
static Run *run;
static unsigned progLo, progHi, vectorA, sel, tacr, tadr, iera, imra;
static int tick;
static unsigned char ym[256];

static int device(unsigned a) { return a >= 0xff8000; }
static void stray(unsigned a) {
  if (!run) return;
  if ((a >= progLo && a < progHi) || (a >= STACK_LOW && a < STACK_TOP) || (a >= RETURN_TO && a < RETURN_TO + 8)) return;
  if (!run->strays++) { run->firstStray = a; run->strayPc = m68k_get_reg(NULL, M68K_REG_PPC); }
}
static void devWrite(unsigned a, unsigned v) {
  a &= 0xffffff; v &= 0xff;
  if (a >= 0xff8800 && a < 0xff8900) {
    if (!(a & 2)) { if (!(a & 1)) sel = v & 15; }
    else if (!(a & 1)) {
      ym[sel] = v;
      if (run->n == run->cap) run->w = realloc(run->w, (run->cap = run->cap ? run->cap * 2 : 4096) * sizeof(Write));
      run->w[run->n++] = (Write){tick, (unsigned char)sel, (unsigned char)v};
    }
  } else if (a == 0xfffa19) tacr = v;
  else if (a == 0xfffa1f) tadr = v;
  else if (a == 0xfffa07) iera = v;
  else if (a == 0xfffa13) imra = v;
  else if (a == 0xff8240 || a == 0xff8241) run->colours++;
}
static unsigned devRead(unsigned a) {
  a &= 0xffffff;
  if (a == 0xff8800) return ym[sel];
  if (a == 0xfffa19) return tacr;
  if (a == 0xfffa07) return iera;
  if (a == 0xfffa13) return imra;
  return 0;
}
unsigned m68k_read_memory_8(unsigned a) { a &= 0xffffff; if (device(a)) return devRead(a); stray(a); return a < RAM ? ram[a] : 0; }
unsigned m68k_read_memory_16(unsigned a) { return m68k_read_memory_8(a) << 8 | m68k_read_memory_8(a + 1); }
unsigned m68k_read_memory_32(unsigned a) { return m68k_read_memory_16(a) << 16 | m68k_read_memory_16(a + 2); }
void m68k_write_memory_8(unsigned a, unsigned v) { a &= 0xffffff; if (device(a)) { devWrite(a, v); return; } stray(a); if (a < RAM) ram[a] = v; }
void m68k_write_memory_16(unsigned a, unsigned v) { m68k_write_memory_8(a, v >> 8); m68k_write_memory_8(a + 1, v); }
/* The driver sets the Timer A vector with one long write; kept apart because Voyager's game base is 0. */
void m68k_write_memory_32(unsigned a, unsigned v) {
  if ((a & 0xffffff) == 0x134) { vectorA = v; return; }
  m68k_write_memory_16(a, v >> 16); m68k_write_memory_16(a + 2, v);
}
unsigned m68k_read_disassembler_8(unsigned a) { return ram[a & (RAM - 1)]; }
unsigned m68k_read_disassembler_16(unsigned a) { return m68k_read_disassembler_8(a) << 8 | m68k_read_disassembler_8(a + 1); }
unsigned m68k_read_disassembler_32(unsigned a) { return m68k_read_disassembler_16(a) << 16 | m68k_read_disassembler_16(a + 2); }

static void push32(unsigned *sp, unsigned v) { *sp -= 4; ram[*sp] = v >> 24; ram[*sp + 1] = v >> 16; ram[*sp + 2] = v >> 8; ram[*sp + 3] = v; }
static void go(unsigned pc, unsigned sp) {
  m68k_set_reg(M68K_REG_SP, sp); m68k_set_reg(M68K_REG_PC, pc);
  for (int i = 0; i < 400; i++) { m68k_execute(1000); if (m68k_get_reg(NULL, M68K_REG_PC) == RETURN_TO + 4) return; }
  fprintf(stderr, "hang: %s side, tick %d, entry %x, pc %x\n", progLo == LOAD ? "prg" : "original", tick, pc, m68k_get_reg(NULL, M68K_REG_PC)); exit(2);
}
/* Leaves the stopped state of the last call; its vector reads at 0 are not the driver's. */
static void wake(void) { Run *was = run; run = NULL; m68k_pulse_reset(); run = was; }
static void call(unsigned pc, unsigned d0) {
  unsigned sp = STACK_TOP - 256;
  push32(&sp, RETURN_TO);
  wake();
  m68k_set_reg(M68K_REG_SR, 0x2700); m68k_set_reg(M68K_REG_D0, d0); m68k_set_reg(M68K_REG_A6, 0);
  go(pc, sp);
}
static void interrupt(void) {
  unsigned sp = STACK_TOP - 512;
  push32(&sp, RETURN_TO); sp -= 2; ram[sp] = 0x27; ram[sp + 1] = 0; /* 68000 frame: sr, pc */
  wake(); m68k_set_reg(M68K_REG_SR, 0x2700);
  go(vectorA, sp);
  run->irqs++;
}
static void song(Run *r, unsigned init, unsigned play, unsigned quit, unsigned d0, int ticks) {
  static const int div[8] = {0, 4, 10, 16, 50, 64, 100, 200};
  double phase = 0;
  run = r; memset(ym, 0, sizeof ym); sel = tacr = tadr = vectorA = 0;
  tick = -1; call(init, d0);
  for (tick = 0; tick < ticks; tick++) {
    call(play, 0);
    for (phase += 0.02; (tacr & 7) && (iera & imra & 0x20);) {
      double period = div[tacr & 7] * (tadr ? tadr : 256) / 2457600.0;
      if (phase < period) break;
      phase -= period; interrupt();
    }
    if (!(tacr & 7)) phase = 0;
  }
  call(quit, 0);
}
static unsigned char *load(const char *p, long *n) {
  FILE *f = fopen(p, "rb"); if (!f) { perror(p); exit(2); }
  fseek(f, 0, SEEK_END); *n = ftell(f); rewind(f);
  unsigned char *b = malloc(*n); if (fread(b, 1, *n, f) != (size_t)*n) exit(2);
  fclose(f); return b;
}
static unsigned be32(const unsigned char *p) { return (unsigned)p[0] << 24 | p[1] << 16 | p[2] << 8 | p[3]; }
static void fresh(void) {
  memset(ram, 0, RAM);
  static const unsigned char stop[] = {0x4e, 0x72, 0x27, 0x00}; memcpy(ram + RETURN_TO, stop, 4);
}

int main(int c, char **v) {
  if (c != 12) { fprintf(stderr, "see the head of tick.c\n"); return 2; }
  long dn, pn; unsigned char *doda = load(v[1], &dn), *prg = load(v[8], &pn);
#define N(i) ((unsigned)strtoul(v[i], NULL, 0))
  unsigned base = N(2), song1 = N(10); int ticks = (int)N(11);
  Run ref = {0}, out = {0};
  m68k_init(); m68k_set_cpu_type(M68K_CPU_TYPE_68000);

  progLo = base; progHi = base + dn;
  fresh(); memcpy(ram + base, doda, dn); ram[base + N(6)] |= 1;
  iera = imra = 0; /* as the runner leaves them: no rip holds the sampled drums */
  song(&ref, base + N(3), base + N(4), base + N(5), song1, ticks);

  fresh(); unsigned text = be32(prg + 2);
  memcpy(ram + LOAD, prg + 28, text);
  const unsigned char *t = prg + 28 + text; unsigned at = be32(t); int fixed = 0; t += 4;
  if (at) for (;;) {
    unsigned x = be32(ram + LOAD + at) + LOAD;
    ram[LOAD + at] = x >> 24; ram[LOAD + at + 1] = x >> 16; ram[LOAD + at + 2] = x >> 8; ram[LOAD + at + 3] = x; fixed++;
    while (*t == 1) { at += 254; t++; }
    if (!*t) break;
    at += *t++;
  }
  progLo = LOAD; progHi = LOAD + text; iera = imra = 0;
  unsigned drv = LOAD + N(9);
  song(&out, drv, drv + 8, drv + 4, song1, ticks);

  int bad = -1, n = ref.n < out.n ? ref.n : out.n;
  for (int i = 0; i < n && bad < 0; i++) if (memcmp(&ref.w[i], &out.w[i], sizeof(Write))) bad = i;
  if (bad < 0 && ref.n != out.n) bad = n;
  if (bad >= 0 && bad < n) fprintf(stderr, "tick %d write %d: reg %d original %02x prg %02x\n", ref.w[bad].tick, bad, ref.w[bad].reg, ref.w[bad].val, out.w[bad].val);
  int notes = 0; for (int i = 0; i < ref.n; i++) notes += ref.w[i].reg >= 8 && ref.w[i].reg <= 10 && ref.w[i].val;
  printf("{\"writes\":%d,\"prgWrites\":%d,\"firstDiffTick\":%d,\"volumeWrites\":%d,\"timerA\":%d,\"prgTimerA\":%d,\"strays\":%d,\"prgStrays\":%d,\"firstStray\":%u,\"strayPc\":%u,\"fixups\":%d,\"prgColours\":%d,\"mfpOff\":%s}\n",
    ref.n, out.n, bad < 0 ? -1 : (bad < ref.n ? ref.w[bad].tick : out.w[bad].tick), notes, ref.irqs, out.irqs, ref.strays, out.strays,
    out.firstStray, out.strays ? out.strayPc - drv : 0, fixed, out.colours, !(iera & 0x20) && !(imra & 0x20) && !(tacr & 7) ? "true" : "false");
  return bad >= 0 || out.strays != ref.strays || !notes;
}
