/* tk_host.c - the check of tk_build.py runs FPU code, and musashi-host/src/amiga_host.c asks Musashi for a 68020, which has none
 * there. tk_build.py compiles that file with its m68k_set_cpu_type named tk_cpu, so the host is the same one with a 68040. */
#include "m68k.h"

void tk_cpu(unsigned int type) {
  (void)type;
  m68k_set_cpu_type(M68K_CPU_TYPE_68040);
}
