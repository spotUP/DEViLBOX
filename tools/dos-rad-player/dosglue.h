// DOS glue shared by the DEViLBOX AdLib players (radplay.cpp, a2mplay.cpp): AdLib port writes, PIT timer + INT 8 hook,
// 80x25 player screen (player-screens.html layout), key loop. The including player defines playerTick() and sets
// `divisor` (PIT counts per tick; the ISR reprograms the PIT when it changes). A tick longer than `maxPeriod` waits over
// several timer interrupts whose periods add up to it exactly.
#pragma once
#include <stdint.h>

static inline void outb(uint16_t port, uint8_t v) { asm volatile("outb %0, %1" : : "a"(v), "Nd"(port)); }
static inline uint8_t inb(uint16_t port) { uint8_t v; asm volatile("inb %1, %0" : "=a"(v) : "Nd"(port)); return v; }

static volatile uint32_t ticks;
static volatile uint16_t seconds;
static uint32_t secAcc, chainAcc, frameAcc, divisor;
static uint32_t maxPeriod = 65536; // the longest period the PIT can count
static volatile uint32_t frames;   // 50 Hz screen motion, whatever the song's tick rate
static volatile uint8_t level[9];
static uint8_t keyOn[18];
static bool usesOpl3; // the song switched the card to OPL3 mode

// Real AdLib timing: 3.3 us after the address write, 23 us after the data write (6 and 35 status reads).
static void oplWrite(void *, uint16_t reg, uint8_t val) {
  uint16_t base = (reg & 0x100) ? 0x38A : 0x388;
  outb(base, (uint8_t)reg);
  for (int i = 0; i < 6; i++) inb(base);
  outb(base + 1, val);
  for (int i = 0; i < 35; i++) inb(base);
  if (reg == 0x105 && (val & 1)) usesOpl3 = true;
  uint8_t r = (uint8_t)reg;
  if (r >= 0xB0 && r <= 0xB8) {
    int ch = r - 0xB0, k = ch + ((reg & 0x100) ? 9 : 0);
    if ((val & 0x20) && !keyOn[k]) level[ch] = 60;
    keyOn[k] = val & 0x20;
  }
}

// After the last tick: no sound from any channel, and the card as a program finds it after a reset (OPL2 mode, no rhythm).
// Going up from 40h, the level (3Fh) and the fastest release (FFh) are in place before the key-off at B0h and the
// rhythm bits at BDh, so a long release cannot ring on. The second bank exists only in OPL3 mode, so that ends last.
static void silenceChip() {
  for (uint16_t reg = 0x40; reg < 0xF6; reg++) {
    uint8_t val = reg < 0x60 ? 0x3F : reg < 0xA0 ? 0xFF : 0;
    oplWrite(0, reg, val);
    if (usesOpl3) oplWrite(0, reg | 0x100, val);
  }
  oplWrite(0, 0x08, 0);
  oplWrite(0, 0x01, 0);
  if (usesOpl3) { oplWrite(0, 0x104, 0); oplWrite(0, 0x105, 0); }
}

// Timer interrupt body. Returns 1 when the BIOS 18.2 Hz handler is due (the asm stub chains to it).
static void playerTick();
static uint32_t pitDivisor;
static void pitCount(uint32_t d) { outb(0x40, (uint8_t)d); outb(0x40, (uint8_t)(d >> 8)); } // 65536 is written as 0
static void setPit(uint32_t d) {
  outb(0x43, 0x36); pitCount(d);
  pitDivisor = d;
}
// Song clock: PIT channel 2 runs freely (gate on, speaker off) from startClock, so restarting channel 0 loses no time.
static uint8_t oldPort61;
static void startClock() {
  oldPort61 = inb(0x61);
  outb(0x61, (uint8_t)((oldPort61 & ~2) | 1));
  outb(0x43, 0xB4); outb(0x42, 0); outb(0x42, 0);
}
static uint16_t clockNow() {
  outb(0x43, 0x80);
  uint8_t lo = inb(0x42);
  return (uint16_t)-(lo | inb(0x42) << 8); // it counts down
}
static bool timerPending() { outb(0x20, 0x0A); return inb(0x20) & 1; }
static uint32_t waitLeft, waitParts;
static uint16_t due;     // song clock time of the running tick
static bool skipPending; // the old period ran out during the tick: its interrupt still comes and is not a tick
enum { kShortest = 600 }; // 0.5 ms, longer than the rest of the interrupt takes
// Start the next timer period: the whole tick, or an even part of a long one. The tick itself took time (30 us for each
// OPL write), so a period of another length is started shorter by that much: the next tick is due `d` after this one was.
static void nextPeriod() {
  if (!waitLeft) { waitLeft = divisor; waitParts = (divisor + maxPeriod - 1) / maxPeriod; }
  uint32_t d = waitLeft / waitParts--;
  waitLeft -= d;
  int32_t late = (int16_t)(clockNow() - due);
  if (late < 0) late = 0;
  due += (uint16_t)d;
  if (d == pitDivisor && (uint32_t)late < d) return; // the timer reloads itself on time
  uint32_t first = d > (uint32_t)late + kShortest ? d - late : kShortest; // still late after that: the next tick catches up
  // Mode 2: a count written without a control word starts when the running period ends (mode 3 may restart at once).
  outb(0x43, 0x34); pitCount(first);
  skipPending = timerPending();
  if (first != d) pitCount(d);
  pitDivisor = d;
}
extern "C" int radTick() {
  if (skipPending) { skipPending = false; return 0; }
  if (!waitLeft) playerTick();
  nextPeriod();
  ticks++;
  frameAcc += pitDivisor;
  while (frameAcc >= 23864) {
    frameAcc -= 23864; frames++;
    for (int i = 0; i < 9; i++) if (level[i] > 1) level[i] -= 2; else level[i] = 0;
  }
  secAcc += pitDivisor;
  while (secAcc >= 1193182) { secAcc -= 1193182; seconds++; }
  chainAcc += pitDivisor;
  if (chainAcc >= 65536) { chainAcc -= 65536; return 1; }
  return 0;
}

extern "C" {
uint8_t isrStack[1024]; // SP is 16-bit: isr8 loads it with a 16-bit address, which keeps it below 64 KB
uint32_t oldIsr8;
uint16_t savedSs;
uint32_t savedEsp;
extern uint8_t _end[];
}

asm(R"(
  .section .text.dosentry,"ax"
  .globl _start
_start:
  movl $0xFFFC, %esp
  calll radMain
  movw $0x4C00, %ax
  int $0x21

  .text
  .globl isr8
isr8:
  pushal
  pushw %ds
  pushw %es
  movw %cs, %ax
  movw %ax, %ds
  movw %ax, %es
  movw %ss, savedSs
  movl %esp, savedEsp
  movw %ax, %ss
  xorl %esp, %esp
  movw $isrStack+1024, %sp
  calll radTick
  movw savedSs, %ss
  movl savedEsp, %esp
  testl %eax, %eax
  jz 1f
  pushfw
  lcallw *oldIsr8
  jmp 2f
1:
  movb $0x20, %al
  outb %al, $0x20
2:
  popw %es
  popw %ds
  popal
  iretw
)");
extern "C" void isr8();

// ---- Text-mode screen (80x25, B800h through FS so the compiler's DS/ES stay ours) ----
enum { kText = 0x0F, kDim = 0x07, kBar = 0x0B, kTime = 0x0E, kLogo = 0x0D };
static void vput(int x, int y, uint8_t ch, uint8_t attr) {
  uint16_t off = (uint16_t)((y * 80 + x) * 2), cell = (uint16_t)(ch | (attr << 8));
  asm volatile("movw %0, %%fs:(%1)" : : "r"(cell), "b"(off) : "memory");
}
static void vtext(int x, int y, const char *s, uint8_t attr, int max) {
  for (int i = 0; i < max && s[i]; i++) vput(x + i, y, (uint8_t)s[i], attr);
}
static int slen(const char *s) { int n = 0; while (s[n]) n++; return n; }

static const char *title, *author, *message;
static char msgBuf[256];

static void drawStatic(bool opl3) {
  for (int y = 0; y < 25; y++) for (int x = 0; x < 80; x++) vput(x, y, ' ', kDim);
  const int mx = 2, T = 1, B = 24;
  vtext(mx, T, "DEViLBOX", kLogo, 8);
  vtext(mx + 9, T, title, kText, 80 - 2 * mx - 9);
  vtext(mx, T + 1, "BY ", kDim, 3);
  vtext(mx + 3, T + 1, author, kDim, 80 - 2 * mx - 3);
  vtext(mx, T + 2, opl3 ? "YMF262" : "YM3812", kBar, 6);
  vtext(80 - mx - 6, T + 2, "MS-DOS", kDim, 6);
  for (int x = mx; x < 80 - mx; x++) { vput(x, T + 3, 0xC4, kDim); vput(x, B - 2, 0xC4, kDim); }
  for (int i = 0; i < 9; i++) vput(22 + i * 4 + 2, B - 4, (uint8_t)('1' + i), kDim);
  vtext(80 - mx - 8, B - 3, "SONG 1/1", kText, 8);
}

static void drawLive() {
  const int mx = 2, B = 24, top = 5, rows = 15;
  for (int i = 0; i < 9; i++) {
    int h = (level[i] * rows + 59) / 60;
    for (int r = 0; r < rows; r++)
      for (int w = 0; w < 3; w++) vput(22 + i * 4 + w + 1, top + rows - 1 - r, r < h ? 0xDB : ' ', kBar);
  }
  uint16_t s = seconds;
  char t[8] = { 0x10, ' ', (char)('0' + (s / 600) % 10), (char)('0' + (s / 60) % 10), ':', (char)('0' + (s % 60) / 10), (char)('0' + s % 10), 0 };
  vtext(mx, B - 3, t, kTime, 7);
  int n = slen(message), w = 80 - 2 * mx;
  uint32_t off = frames / 4;
  for (int x = 0; x < w; x++) vput(mx + x, B - 1, n ? (uint8_t)message[(off + x) % n] : ' ', kText);
}

static void setVector(uint32_t farptr) {
  uint16_t off = (uint16_t)farptr, seg = (uint16_t)(farptr >> 16);
  asm volatile("pushw %%ds; movw %1, %%ds; int $0x21; popw %%ds" : : "a"(0x2508), "r"(seg), "d"(off) : "memory");
}

// Reads the exporter's tail after the image: "DBXR" title\0 author\0 message\0; returns the tune, or 0.
static const uint8_t *readTail() {
  asm volatile("movw $0xB800, %%ax; movw %%ax, %%fs" : : : "ax");
  // A 32-bit immediate: a plain _end reference may get a 16-bit address, which breaks past 64 KB (a2mplay.exe).
  uintptr_t endAddr;
  asm("movl $_end, %0" : "=r"(endAddr));
  const char *p = (const char *)endAddr;
  if (p[0] != 'D' || p[1] != 'B' || p[2] != 'X' || p[3] != 'R') return 0;
  p += 4;
  title = p; p += slen(p) + 1;
  author = p; p += slen(p) + 1;
  message = p; p += slen(p) + 1;
  if (!*message) {
    // No message: scroll the title and author, as the design's scroller falls back to.
    int k = 0;
    for (const char *q = title; *q && k < 200; q++) msgBuf[k++] = *q;
    const char *by = " BY ";
    for (const char *q = by; *q; q++) msgBuf[k++] = *q;
    for (const char *q = author; *q && k < 250; q++) msgBuf[k++] = *q;
    msgBuf[k++] = ' '; msgBuf[k++] = '*'; msgBuf[k++] = ' ';
    msgBuf[k] = 0;
    message = msgBuf;
  }

  return (const uint8_t *)p;
}

// Hook INT 8 at `divisor`, draw until a key, unhook, silence the card. The player is running from the first tick.
static void runUntilKey(bool opl3) {
  asm volatile("movw $0x0003, %%ax; int $0x10" : : : "ax");
  asm volatile("movb $0x01, %%ch; movb $0x20, %%cl; movb $0x01, %%ah; int $0x10" : : : "ax", "cx"); // hide cursor
  drawStatic(opl3);

  uint16_t oseg, ooff;
  asm volatile("pushw %%es; int $0x21; movw %%es, %0; popw %%es" : "=r"(oseg), "=b"(ooff) : "a"(0x3508));
  oldIsr8 = ((uint32_t)oseg << 16) | ooff;
  uint16_t cs;
  asm volatile("movw %%cs, %0" : "=r"(cs));
  asm volatile("cli");
  setVector(((uint32_t)cs << 16) | (uint16_t)(uintptr_t)&isr8);
  startClock();
  due = clockNow();
  nextPeriod();
  asm volatile("sti");

  uint32_t shown = ~0u;
  for (;;) {
    if (ticks != shown) { shown = ticks; drawLive(); }
    uint16_t zf;
    asm volatile("movb $0x01, %%ah; int $0x16; pushfw; popw %0" : "=r"(zf) : : "ax");
    if (!(zf & 0x40)) { asm volatile("xorw %%ax, %%ax; int $0x16" : : : "ax"); break; }
  }

  asm volatile("cli");
  setPit(65536);
  outb(0x61, oldPort61);
  setVector(oldIsr8);
  asm volatile("sti");
  silenceChip();
}
