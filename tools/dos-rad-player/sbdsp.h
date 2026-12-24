// Sound Blaster samples for adlplay8.exe: 8-bit single-cycle DMA (DSP commands 40h and 14h), one voice, started from the timer
// interrupt. The end-of-block interrupt is not used: it stays masked at the PIC and is acknowledged before the next start.
// The samples lie in one 64 KB page of conventional memory, because the DMA chip cannot cross a page.
#pragma once
#include "dosglue.h"

static uint16_t sbBase; // 0: no card, the music plays without samples
static uint8_t sbIrq, sbDma, sbOldMask;
static uint32_t sbPage; // linear address of the samples

static bool dspWrite(uint8_t v) {
  for (int i = 0; i < 0x10000; i++) if (!(inb(sbBase + 0xC) & 0x80)) { outb(sbBase + 0xC, v); return true; }
  return false;
}
static bool dspReset() {
  outb(sbBase + 6, 1);
  for (int i = 0; i < 10; i++) inb(0x388); // at least 3 us
  outb(sbBase + 6, 0);
  for (int i = 0; i < 0x1000; i++) if (inb(sbBase + 0xE) & 0x80) return inb(sbBase + 0xA) == 0xAA;
  return false;
}
static uint16_t picPort() { return sbIrq < 8 ? 0x21 : 0xA1; }

static void sbOff() {
  if (!sbBase) return;
  dspWrite(0xD0);
  outb(0x0A, 4 | sbDma);
  inb(sbBase + 0xE);
}
// `tc` is the time constant of the song's sample table: the card plays 1000000 / (256 - tc) samples a second.
static void sbStart(int start, int length, int tc) {
  if (!sbBase) return;
  sbOff();
  static const uint8_t pagePort[4] = {0x87, 0x83, 0x81, 0x82};
  const uint16_t count = (uint16_t)(length - 1);
  outb(0x0C, 0);
  outb(0x0B, 0x48 | sbDma); // single transfer, memory to card
  outb(sbDma * 2, (uint8_t)start); outb(sbDma * 2, (uint8_t)(start >> 8));
  outb(pagePort[sbDma], (uint8_t)(sbPage >> 16));
  outb(sbDma * 2 + 1, (uint8_t)count); outb(sbDma * 2 + 1, (uint8_t)(count >> 8));
  outb(0x0A, sbDma);
  dspWrite(0x40); dspWrite((uint8_t)tc);
  dspWrite(0x14); dspWrite((uint8_t)count); dspWrite((uint8_t)(count >> 8));
}

// Finds the card named by the BLASTER variable (A220 I5 D1 without one) and copies the samples behind the program.
// `end` is the first free byte after the song. False: no card, or no room.
static bool sbOpen(const uint8_t *samples, uint32_t size, const uint8_t *end) {
  uint16_t cs;
  asm volatile("movw %%cs, %0" : "=r"(cs));
  const uint32_t here = (uint32_t)cs << 4;
  const volatile uint16_t *psp = (const volatile uint16_t *)(here - here); // offset 0 of our segment
  asm("" : "+r"(psp));
  const uint16_t memTop = psp[1], envSeg = psp[0x16];
  uint16_t base = 0x220;
  sbIrq = 5; sbDma = 1;
  if (envSeg) for (const char *e = (const char *)(((uint32_t)envSeg << 4) - here); *e; e += strlen(e) + 1) {
    if (strncmp(e, "BLASTER=", 8)) continue;
    for (const char *p = e + 8; *p; p++) {
      if (p[-1] != ' ' && p[-1] != '=') continue;
      const char key = *p & ~32;
      int v = 0;
      while (p[1] >= '0' && p[1] <= '9') v = v * (key == 'A' ? 16 : 10) + *++p - '0';
      if (key == 'A') base = (uint16_t)v; else if (key == 'I') sbIrq = (uint8_t)v; else if (key == 'D') sbDma = (uint8_t)v;
    }
  }
  sbPage = (here + (uint32_t)(uintptr_t)end + 0xFFFF) & ~0xFFFFu;
  if (sbDma > 3 || sbDma == 2 || sbIrq > 15 || sbPage + size > (uint32_t)memTop << 4) return false;
  sbBase = base;
  if (!dspReset()) { sbBase = 0; return false; }
  memcpy((void *)(uintptr_t)(sbPage - here), samples, size);
  sbOldMask = inb(picPort());
  outb(picPort(), sbOldMask | 1 << (sbIrq & 7));
  dspWrite(0xD1); // speaker on
  return true;
}
static void sbClose() {
  if (!sbBase) return;
  sbOff();
  dspWrite(0xD3);
  dspReset();
  inb(sbBase + 0xE);
  outb(picPort(), sbOldMask);
}
