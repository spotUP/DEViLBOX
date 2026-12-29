/* z80_core.c - the Z80 of the DMX.
 *
 * The instruction set is Ian Collier's xz80 core as aylet carries it (GPL-2.0-or-later): z80ops.c, cbops.c and edops.c
 * are included unchanged from third-party/aylet-0.5. This file replaces its z80.c: the register file is static, the loop
 * runs for a number of clock cycles, memory is the 16 KB of the DMX (dmx.cpp memory_map: A14 and A15 are not connected,
 * 0x0000-0x1fff ROM, 0x2000-0x3fff RAM), and an interrupt request stays until the CPU takes it, as the flip-flop U23B
 * holds it. The parity table is computed.
 *
 * A module holds one machine, so one register file is enough.
 */
#include "z80_core.h"

unsigned char dmx_mem[0x4000];

static unsigned char partable[256];
#define parity(a) (partable[a])

#define fetch(x) (dmx_mem[(x) & 0x3fff])
#define fetch2(x) ((fetch((x) + 1) << 8) | fetch(x))
static inline void store(unsigned short at, unsigned char v) { if (at & 0x2000) dmx_mem[at & 0x3fff] = v; }
static inline void store2b(unsigned short at, unsigned char hi, unsigned char lo) { store(at, lo); store((unsigned short)(at + 1), hi); }
#define store2(x, y) store2b((x), (y) >> 8, (y) & 255)
#define bc ((b << 8) | c)
#define de ((d << 8) | e)
#define hl ((h << 8) | l)
#define in(h, l) dmx_port_in(l)
#define out(h, l, v) dmx_port_out((l), (v))

static unsigned char a, f, b, c, d, e, h, l, r, a1, f1, b1, c1, d1, e1, h1, l1, i, iff1, iff2, im;
static unsigned short pc, ix, iy, sp;
static unsigned int radjust, ixoriy, new_ixoriy, intsample;
static int request, halted;

void z80_reset(void)
{
  for (int n = 0; n < 256; n++) {
    int bits = 0;
    for (int k = 0; k < 8; k++) bits += (n >> k) & 1;
    partable[n] = bits & 1 ? 0 : 4;
  }
  a = f = 0xff;
  b = c = d = e = h = l = a1 = f1 = b1 = c1 = d1 = e1 = h1 = l1 = i = r = iff1 = iff2 = im = 0;
  pc = ix = iy = 0;
  sp = 0xffff;
  radjust = ixoriy = new_ixoriy = 0;
  request = halted = 0;
}

void z80_request_interrupt(void) { request = 1; }

int z80_step(void)
{
  unsigned long tstates = 0;
  unsigned char op;

  /* A prefix (DD, FD) is a pass of its own through the switch: an interrupt waits until the instruction is whole */
  do {
    ixoriy = new_ixoriy;
    new_ixoriy = 0;
    intsample = 1;
    op = fetch(pc);
    pc++;
    radjust++;
    halted = op == 0x76;
    switch (op) {
#include "z80ops.c"
    }
  } while (new_ixoriy);

  if (request && intsample && iff1) {
    request = 0;
    if (halted) pc++;
    halted = 0;
    iff1 = iff2 = 0;
    if (im == 3) { /* IM 2; nothing drives the data bus, so the vector is 0xff */
      const unsigned short vector = fetch2((unsigned short)((i << 8) | 0xff));
      push2(pc);
      pc = vector;
      tstates += 19;
    } else { /* IM 1, and IM 0 with 0xff (RST 38h) on the bus */
      push2(pc);
      pc = 0x38;
      tstates += 13;
    }
  }
  return (int)tstates;
}
