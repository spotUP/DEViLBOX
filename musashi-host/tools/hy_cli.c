/*
 * hy_cli.c - call routines of a 68k binary on the Musashi Amiga host
 *
 *   hy_cli <ram in> <ram out> <entry>,<a0>,...,<a4>[,<d0>,<d1>,<d2>] ...   (hex)
 *
 * Loads a memory image at address 0, makes the calls in order, prints
 * d0-d7/a0-a6 after each and writes the memory back. $400 and the top 4 KB are
 * the host's (return address, stack). d0-d7, a5 and a6 start with a pattern so
 * the caller can see which registers a routine keeps.
 */
#include <stdio.h>
#include <string.h>

#include "amiga_host.h"
#include "m68k.h"

#define RETURN_ADDR 0x400u
#define STACK_TOP (AH_RAM_SIZE - 16)

int main(int argc, char **argv) {
  if (argc < 4) {
    fprintf(stderr, "usage: hy_cli <ram in> <ram out> <entry>,<a0>,...,<a4>[,<d0>,<d1>,<d2>] ...\n");
    return 2;
  }
  ah_reset(44100);
  FILE *f = fopen(argv[1], "rb");
  if (!f) { perror(argv[1]); return 1; }
  fread(ah_ram, 1, AH_RAM_SIZE, f);
  fclose(f);
  ah_wr16(RETURN_ADDR, 0x60FE); /* bra.s * */

  for (int i = 3; i < argc; i++) {
    uint32_t d[8], a[7], entry;
    for (int r = 0; r < 8; r++) d[r] = 0xD0D0D000u + r;
    for (int r = 0; r < 7; r++) a[r] = 0xA0A0A000u + r;
    if (sscanf(argv[i], "%x,%x,%x,%x,%x,%x,%x,%x,%x", &entry, &a[0], &a[1], &a[2], &a[3], &a[4],
               &d[0], &d[1], &d[2]) < 6) {
      fprintf(stderr, "bad call %s\n", argv[i]);
      return 2;
    }
    m68k_set_reg(M68K_REG_SP, STACK_TOP);
    if (ah_call(entry, d, a, RETURN_ADDR, 1000000, NULL) != 0) {
      fprintf(stderr, "call %s did not return, pc %x\n", argv[i], m68k_get_reg(NULL, M68K_REG_PC));
      return 1;
    }
    for (int r = 0; r < 15; r++)
      printf("%x%c", m68k_get_reg(NULL, (m68k_register_t)(M68K_REG_D0 + r)), r == 14 ? '\n' : ' ');
  }

  f = fopen(argv[2], "wb");
  if (!f || fwrite(ah_ram, 1, AH_RAM_SIZE, f) != AH_RAM_SIZE || fclose(f)) { perror(argv[2]); return 1; }
  return 0;
}
