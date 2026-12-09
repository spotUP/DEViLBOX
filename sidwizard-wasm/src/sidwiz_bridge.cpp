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
#include <cstdio>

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

/* ---------------------------------------------------------------------------
 * Native decode / cell edit / re-encode of a .swm (SWMconvert.c ProcessSWMver1
 * and GenerateSWM, SWM-spec.src). The file is split into the part before the
 * patterns (load address, header, sequences), the patterns (unpacked, one byte
 * vector per row) and the part after them (instruments, chords, tempo tables,
 * subtune tempos), which pass through unchanged. Unedited rows keep their own
 * bytes, so swm_encode() of an unedited song returns the input byte for byte.
 * ------------------------------------------------------------------------- */
#include <vector>
#include <string>

static const int SWM_SEQAMOPOS = 12, SWM_PTAMOUPOS = 13, SWM_INSTAMPOS = 14, SWM_CHRDLEPOS = 15, SWM_TMPLENPOS = 16;
static const int SWM_INSTNAMELEN = 8, SWM_PACKEDMIN = 0x70, SWM_PACKEDMAX = 0x77, SWM_MAXPTNLEN = 249;

struct SwmPattern { int rowCount; std::vector<std::vector<uint8_t>> rows; };
static std::vector<uint8_t> g_head, g_tail;
static std::vector<SwmPattern> g_pats;          /* index 0 = pattern 1 */
static std::vector<std::vector<uint8_t>> g_seqs;
static std::vector<std::string> g_insNames;

static void setResult(const uint8_t *d, size_t n) {
    free(g_out);
    g_out = (uint8_t *)malloc(n ? n : 1);
    memcpy(g_out, d, n);
    g_outLen = (int)n;
}

/* One row: note byte; bit 7 -> instrument byte; its bit 7 -> fx byte; fx < $20 -> value byte. */
static bool splitRows(const std::vector<uint8_t> &u, SwmPattern &p) {
    size_t i = 0;
    while (i < u.size() && u[i] != 0xFF) {
        size_t s = i++;
        if (u[s] & 0x80) {
            if (i >= u.size()) return false;
            uint8_t ins = u[i++];
            if (ins & 0x80) {
                if (i >= u.size()) return false;
                uint8_t fx = u[i++];
                if (fx < 0x20) { if (i >= u.size()) return false; i++; }
            }
        }
        p.rows.emplace_back(u.begin() + s, u.begin() + i);
    }
    return i < u.size();
}

extern "C" int swm_decode(const uint8_t *buf, int len) {
    g_head.clear(); g_tail.clear(); g_pats.clear(); g_seqs.clear(); g_insNames.clear();
    if (len < 2 + 0x40 || memcmp(buf + 2, "SWM1", 4) != 0) return -1;
    const uint8_t *hdr = buf + 2;
    int seqAmount = hdr[SWM_SEQAMOPOS], patAmount = hdr[SWM_PTAMOUPOS];
    int insAmount = hdr[SWM_INSTAMPOS], chordLen = hdr[SWM_CHRDLEPOS];
    int subtunes = seqAmount ? ((seqAmount - 1) / 3) + 1 : 1;
    int idx = len - 1;
    idx -= 2 * subtunes;
    idx -= hdr[SWM_TMPLENPOS];
    idx -= chordLen;
    std::vector<std::string> names(insAmount);
    for (int i = insAmount; i > 0; i--) {
        idx -= SWM_INSTNAMELEN;
        if (idx < 0) return -2;
        int size = buf[idx];
        std::string n;
        for (int j = 0; j < SWM_INSTNAMELEN && idx + j + 1 < len; j++) n += (char)buf[idx + j + 1];
        names[i - 1] = n;
        idx -= size + 1;
    }
    int tailStart = idx + 1;
    std::vector<std::vector<uint8_t>> unpacked(patAmount);
    std::vector<int> lengths(patAmount);
    for (int i = patAmount; i > 0; i--) {
        if (idx < 1) return -3;
        lengths[i - 1] = buf[idx--];
        int size = buf[idx--];
        if (size < 1) return -3;
        std::vector<uint8_t> u(size, 0);
        u[size - 1] = 0xFF;
        for (int j = size - 2; j >= 0; j--) {
            if (idx < 1) return -3;
            uint8_t d = buf[idx], prev = buf[idx - 1];
            if (d >= SWM_PACKEDMIN && d <= SWM_PACKEDMAX && (prev == 0 || (prev >= SWM_PACKEDMIN && prev <= SWM_PACKEDMAX)))
                j -= d - SWM_PACKEDMIN + 1;   /* packed NOP: zeros already in place */
            else
                u[j] = d;
            idx--;
        }
        unpacked[i - 1] = u;
    }
    int patStart = idx + 1;
    g_seqs.assign(seqAmount, {});
    for (int i = seqAmount - 1; i >= 0; i--) {
        if (idx < 0) return -4;
        int size = buf[idx--];
        if (idx - size + 1 < 2 + 0x40) return -4;
        g_seqs[i].assign(buf + idx - size + 1, buf + idx + 1);
        idx -= size;
    }
    for (int i = 0; i < patAmount; i++) {
        SwmPattern p;
        p.rowCount = lengths[i];
        if (!splitRows(unpacked[i], p)) return -5;
        g_pats.push_back(p);
    }
    g_head.assign(buf, buf + patStart);
    g_tail.assign(buf + tailStart, buf + len);
    g_insNames = names;

    /* JSON: subtune 0 orderlists (pattern, transpose), patterns, instrument names */
    std::string j = "{\"orders\":[";
    for (int c = 0; c < 3; c++) {
        if (c) j += ",";
        j += "[";
        int tr = 0; bool first = true;
        if (c < (int)g_seqs.size()) {
            for (uint8_t b : g_seqs[c]) {
                if (b == 0xFE || b == 0xFF) break;
                if (b < 0x80) { j += (first ? "" : ","); j += "[" + std::to_string(b) + "," + std::to_string(tr) + "]"; first = false; }
                else if (b >= 0x90 && b < 0xA0) tr = (int)b - 0x90;
            }
        }
        j += "]";
    }
    j += "],\"patterns\":[";
    for (size_t i = 0; i < g_pats.size(); i++) {
        if (i) j += ",";
        j += "{\"rows\":" + std::to_string(g_pats[i].rowCount) + ",\"cells\":[";
        for (size_t r = 0; r < g_pats[i].rows.size(); r++) {
            const std::vector<uint8_t> &w = g_pats[i].rows[r];
            int note = w[0] & 0x7F, ins = -1, fx = -1, val = -1;
            if (w.size() > 1) ins = w[1] & 0x7F;
            if (w.size() > 2) fx = w[2];
            if (w.size() > 3) val = w[3];
            j += (r ? ",[" : "[") + std::to_string(note) + "," + std::to_string(ins) + "," + std::to_string(fx) + "," + std::to_string(val) + "]";
        }
        j += "]}";
    }
    j += "],\"instruments\":[";
    for (size_t i = 0; i < g_insNames.size(); i++) {
        j += i ? ",\"" : "\"";
        for (unsigned char ch : g_insNames[i]) {
            if (ch < 0x20 || ch >= 0x7F || ch == '"' || ch == '\\') { char e[8]; snprintf(e, sizeof e, "\\u%04x", ch); j += e; }
            else j += (char)ch;
        }
        j += "\"";
    }
    /* subtune 0 funktempo pair and frame speed (SWM-spec: subtune funktempos at the file end) */
    j += "],\"tempo\":[" + std::to_string(buf[len - 2 * subtunes]) + "," + std::to_string(buf[len - 2 * subtunes + 1]) + "]";
    j += ",\"frameSpeed\":" + std::to_string(hdr[SWM_FSPEEDPOS]) + "}";
    setResult((const uint8_t *)j.data(), j.size());
    return g_outLen;
}

/* Set the note column (and instrument, when ins >= 0) of one row; fx and value stay.
   pattern is 1-based as in the orderlist. 0 = done, < 0 = refused. */
extern "C" int swm_set_cell(int pattern, int row, int note, int ins) {
    if (pattern < 1 || pattern > (int)g_pats.size()) return -1;
    SwmPattern &p = g_pats[pattern - 1];
    if (row < 0 || row >= (int)p.rows.size() || note < 0 || note > 0x7F || ins > 0x7F) return -2;
    std::vector<uint8_t> &w = p.rows[row];
    std::vector<uint8_t> old = w;
    int keepIns = w.size() > 1 ? (w[1] & 0x7F) : 0;
    bool hasFx = w.size() > 2;
    int newIns = ins >= 0 ? ins : keepIns;
    std::vector<uint8_t> n;
    bool more = newIns || hasFx || (ins < 0 && w.size() > 1);
    n.push_back((uint8_t)(note | (more ? 0x80 : 0)));
    if (more) {
        n.push_back((uint8_t)(newIns | (hasFx ? 0x80 : 0)));
        n.insert(n.end(), w.begin() + (hasFx ? 2 : w.size()), w.end());
    }
    w = n;
    size_t total = 1;
    for (const std::vector<uint8_t> &r : p.rows) total += r.size();
    if (total > (size_t)SWM_MAXPTNLEN) { w = old; return -3; }
    return 0;
}

/* GenerateSWM pattern packer: the first zero of a run is literal, the rest pack into $70..$77. */
static void packPattern(const std::vector<uint8_t> &u, std::vector<uint8_t> &o) {
    size_t n = u.size();
    auto at = [&](size_t k) -> uint8_t { return k < n ? u[k] : 0; };
    for (size_t j = 0; j < n; j++) {
        uint8_t d = u[j];
        if (d != 0 || j == 0 || u[j - 1] != 0) { o.push_back(d); continue; }
        int cnt = SWM_PACKEDMIN - 1;
        while (at(j + 1) == 0) { cnt++; j++; if (cnt >= SWM_PACKEDMAX) break; }
        o.push_back(cnt == SWM_PACKEDMIN - 1 ? 0 : (uint8_t)cnt);
    }
    o.pop_back();                                    /* the $FF delimiter becomes the size byte */
    o.push_back((uint8_t)n);
}

extern "C" int swm_encode(void) {
    if (g_head.empty()) return -1;
    std::vector<uint8_t> o = g_head;
    for (const SwmPattern &p : g_pats) {
        std::vector<uint8_t> u;
        for (const std::vector<uint8_t> &r : p.rows) u.insert(u.end(), r.begin(), r.end());
        u.push_back(0xFF);
        packPattern(u, o);
        o.push_back((uint8_t)p.rowCount);
    }
    o.insert(o.end(), g_tail.begin(), g_tail.end());
    setResult(o.data(), o.size());
    return g_outLen;
}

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
