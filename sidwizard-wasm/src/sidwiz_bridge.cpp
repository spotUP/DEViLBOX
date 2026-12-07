/*
 * SID-Wizard .swm -> PSID, by running SID-Wizard's own SID-Maker (sources/exporter.asm,
 * assembled by third-party/sid-wizard/build-sidmaker.sh) on the shared 6502 core.
 * The exporter's 6502 routines do the depack, pointer tables and player patching
 * verbatim; this file only replays the user choices of its menus and writes the file
 * exactly as its SID save path does (exporter.asm ExpoSID / SaveDat).
 */
#include <cstdint>
#include <cstring>
#include <cstdlib>

extern "C" {
#include "cpu6502.h"
}
#include "sidmaker_image.h"

static const int MAX_CYCLES = 50 * 1000 * 1000;
static const int SWM_FSPEEDPOS = 4;          /* SWM-spec.src, offsets from "SWM1" */
static const int SWM_DRIVERTYPE_POS = 19;
static const int NUM_PLAYER_TYPES = 6;       /* normal, medium, light, extra, bare, demo */

static CPU6502 g_cpu;
static uint8_t *g_out = nullptr;
static int g_outLen = 0;

static int run(uint16_t addr) {
    g_cpu.sp = 0xFF;
    cpu_jsr(&g_cpu, addr, MAX_CYCLES);
    return (g_cpu.pc == 0xFFFF && !g_cpu.jam) ? 0 : -1;
}

/* Returns PSID length (>0) or a negative error code. Result via swm_result_ptr(). */
extern "C" int swm_to_sid(const uint8_t *swm, int len) {
    free(g_out);
    g_out = nullptr;
    g_outLen = 0;
    if (len < 2 + 0x40 || memcmp(swm + 2, "SWM1", 4) != 0) return -1;
    const uint8_t *hdr = swm + 2;
    if (hdr[SWM_DRIVERTYPE_POS] >= NUM_PLAYER_TYPES) return -2;
    int dataLen = len - 2;
    if (SM_MUSICDATA + dataLen > 0xA100) return -3; /* MUSICDATA_END in exporter.asm */

    memset(&g_cpu, 0, sizeof g_cpu);
    uint16_t load = sidmaker_prg[0] | (sidmaker_prg[1] << 8);
    memcpy(g_cpu.ram + load, sidmaker_prg + 2, sidmaker_prg_len - 2);

    /* exporter.asm import: KERNAL.LOAD to MUSICDATA (load address ignored), compzptr = end */
    memcpy(g_cpu.ram + SM_MUSICDATA, hdr, dataLen);
    uint16_t end = SM_MUSICDATA + dataLen;
    g_cpu.ram[SM_compzptr] = end & 0xFF;
    g_cpu.ram[SM_compzptr + 1] = end >> 8;

    /* setexport1 / setexport2 choices: SID output, file's own player type and tuning,
       PAL machine, no relocation, 8580 model (dispMod with X=1, as the
       machine that made the reference exports detected) */
    g_cpu.ram[SM_outputformat] = 3;
    g_cpu.ram[SM_PALNTSC] = 1;
    g_cpu.ram[SM_relocaddr] = SM_PLAYERADDR >> 8;

    if (run(SM_setEXEdetails)) return -10;
    if (run(SM_preparetunedata)) return -11;
    if (run(SM_setplayer)) return -12;
    if (run(SM_SetSIDply)) return -13;
    if (run(SM_SetSIDt)) return -14;
    g_cpu.ram[SM_SIDflags + 1] = (g_cpu.ram[SM_SIDflags + 1] & 0xCF) | 0x20;

    int expoEnd = g_cpu.ram[SM_expoendadd] | (g_cpu.ram[SM_expoendadd + 1] << 8);
    /* SaveDat: framespeed 1 skips the CIA starter: header, load address, then player+data */
    if (hdr[SWM_FSPEEDPOS] == 1) {
        int body = expoEnd - SM_PLAYERADDR;
        if (body <= 0) return -20;
        g_outLen = SM_SIDHEADERSIZE + 2 + body;
        g_out = (uint8_t *)malloc(g_outLen);
        memcpy(g_out, g_cpu.ram + SM_SIDHEADER, SM_SIDHEADERSIZE);
        g_out[SM_SIDHEADERSIZE] = SM_PLAYERADDR & 0xFF;
        g_out[SM_SIDHEADERSIZE + 1] = SM_PLAYERADDR >> 8;
        memcpy(g_out + SM_SIDHEADERSIZE + 2, g_cpu.ram + SM_PLAYERADDR, body);
    } else {
        g_outLen = expoEnd - SM_SIDHEADER;
        if (g_outLen <= SM_SIDHEADERSIZE) return -20;
        g_out = (uint8_t *)malloc(g_outLen);
        memcpy(g_out, g_cpu.ram + SM_SIDHEADER, g_outLen);
    }
    return g_outLen;
}

extern "C" const uint8_t *swm_result_ptr(void) { return g_out; }

#ifdef SIDWIZ_NATIVE_TEST
#include <cstdio>
int main(int argc, char **argv) {
    if (argc < 3) { fprintf(stderr, "usage: %s in.swm out.sid\n", argv[0]); return 2; }
    FILE *f = fopen(argv[1], "rb");
    static uint8_t buf[65536];
    int n = (int)fread(buf, 1, sizeof buf, f);
    fclose(f);
    int r = swm_to_sid(buf, n);
    if (r <= 0) { fprintf(stderr, "error %d (pc=%04x)\n", r, g_cpu.pc); return 1; }
    f = fopen(argv[2], "wb");
    fwrite(g_out, 1, r, f);
    fclose(f);
    return 0;
}
#endif
