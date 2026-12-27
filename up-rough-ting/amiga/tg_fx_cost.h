/* tg_fx_cost.h - Musashi for tg_fx_cost.c: as the host's, and every instruction is counted. */
#include "m68kconf_host.h"
#undef M68K_INSTRUCTION_HOOK
#undef M68K_INSTRUCTION_CALLBACK
#define M68K_INSTRUCTION_HOOK M68K_OPT_SPECIFY_HANDLER
void cost_hook(unsigned pc);
#define M68K_INSTRUCTION_CALLBACK(pc) cost_hook(pc)
