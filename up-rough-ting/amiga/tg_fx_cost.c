/* tg_fx_cost.c - host side of tools/up-rough-ting-fx-check.py: tg_fx_cost <memory image>, then lines "entry d0 d1 d2" (hex) on
 * the input; prints for each call the calculated cycles and d0. The count of the cost reports: 1 for an instruction, 2 for a
 * multiply, 38 for a divide. No pairing, no cache, no memory waits: not what a real 68060 takes. */
#include <stdio.h>
#include <stdlib.h>
#include "amiga_host.h"
#include "m68k.h"
#define RET 0x400u
static unsigned long long cost;
void cost_hook(unsigned pc) {
  unsigned op, c = 1;
  if (pc - RET < 6 || pc >= AH_RAM_SIZE) return;
  op = (unsigned)ah_ram[pc] << 8 | ah_ram[pc + 1];
  if ((op & 0xF0C0) == 0xC0C0 || (op & 0xFFC0) == 0x4C00) c = 2;
  else if ((op & 0xF0C0) == 0x80C0 || (op & 0xFFC0) == 0x4C40) c = 38;
  cost += c;
}
int main(int argc, char **argv) {
  char line[200];
  FILE *f = argc > 1 ? fopen(argv[1], "rb") : NULL;
  if (!f) return 2;
  ah_reset(44100);
  if (!fread(ah_ram, 1, AH_RAM_SIZE, f)) return 2;
  fclose(f);
  ah_wr16(RET, 0x60FE);
  while (fgets(line, sizeof line, stdin)) {
    uint32_t d[8] = {0}, a[7] = {0}, e = 0, d0 = 0;
    sscanf(line, "%x %x %x %x", &e, d, d + 1, d + 2);
    m68k_set_reg(M68K_REG_SP, AH_RAM_SIZE - 16);
    cost = 0;
    if (ah_call(e, d, a, RET, 4000000, &d0)) { printf("stuck\n"); return 1; }
    printf("%llu %x\n", cost, d0);
  }
  return 0;
}
