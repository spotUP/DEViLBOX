/**
 * gsf_wasm.c - plays GSF rips (.gsf / .minigsf + .gsflib, Game Boy Advance) through mGBA.
 *
 * psflib reads the PSF container and follows its _lib chain, mGBA (third-party/mgba) runs the
 * program with its own BIOS replacement, and only the sound comes out: no picture, no input.
 *
 * Input is either a plain PSF file or the bundle the app makes of a song and its libraries
 * (src/lib/import/formats/GsfParser.ts packGsf): "GSFB", then per file u32le name length,
 * u32le data length, name, data. The first file is the song.
 */

#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>

#include "psflib.h"

#include <mgba/core/blip_buf.h>
#include <mgba/core/core.h>
#include <mgba/core/log.h>
#include <mgba/gba/core.h>
#include <mgba/internal/gba/gba.h>
#include <mgba/internal/gba/renderers/video-software.h>
#include <mgba-util/vfs.h>

#define GSF_VERSION 0x22
#define MAX_ROM 0x2000000u  /* 32 MB, the largest cartridge */
#define MAX_WRAM 0x40000u   /* 256 KB work RAM, for a multiboot program */
#define MAX_FILES 32
#define AUDIO_BUFFER 2048   /* samples mGBA may hold; must stay above one render call */

typedef struct { const char* name; uint32_t name_len; const uint8_t* data; uint32_t size; } PackedFile;
typedef struct { const uint8_t* data; int64_t size, pos; } MemFile;
typedef struct { PackedFile files[MAX_FILES]; int count; } FileSet;

static struct {
    struct mCore* core;
    uint8_t* rom;
    uint32_t rom_size;
    int multiboot;
    int has_program;
    uint32_t length_ms, fade_ms;
    uint32_t rate;
    uint64_t position;
} g;

static uint32_t g_mute_mask = 0xffffffffu; /* bit N set = channel N audible; outlives the song */
static char g_error[320];

static uint32_t le32(const uint8_t* p) {
    return p[0] | (uint32_t) p[1] << 8 | (uint32_t) p[2] << 16 | (uint32_t) p[3] << 24;
}

/* mGBA's core always sets up its software picture renderer, and uses it only when the front end
 * gives it a picture buffer. This player never does, so the renderer is left out. */
void GBAVideoSoftwareRendererCreate(struct GBAVideoSoftwareRenderer* renderer) { (void) renderer; }

static void quiet_log(struct mLogger* l, int category, enum mLogLevel level, const char* format, va_list args) {
    (void) l; (void) category; (void) level; (void) format; (void) args;
}
static struct mLogger g_logger = { .log = quiet_log };

/* ---- files in memory ---- */

static const char* base_name(const char* path) {
    const char* base = path;
    for (; *path; ++path) if (*path == '/' || *path == '\\') base = path + 1;
    return base;
}

static void* mem_open(void* context, const char* path) {
    const FileSet* set = context;
    const char* name = base_name(path);
    size_t len = strlen(name);
    for (int i = 0; i < set->count; ++i) {
        const PackedFile* f = &set->files[i];
        if (f->name_len != len || strncasecmp(f->name, name, len)) continue;
        MemFile* m = malloc(sizeof(*m));
        if (m) { m->data = f->data; m->size = f->size; m->pos = 0; }
        return m;
    }
    snprintf(g_error, sizeof(g_error), "Missing library file: %.200s", name);
    return NULL;
}

static size_t mem_read(void* buffer, size_t size, size_t count, void* handle) {
    MemFile* m = handle;
    if (!size) return 0;
    size_t items = (size_t) (m->size - m->pos) / size;
    if (items > count) items = count;
    memcpy(buffer, m->data + m->pos, items * size);
    m->pos += (int64_t) (items * size);
    return items;
}

static int mem_seek(void* handle, int64_t offset, int whence) {
    MemFile* m = handle;
    int64_t to = offset + (whence == SEEK_CUR ? m->pos : whence == SEEK_END ? m->size : 0);
    if (to < 0 || to > m->size) return -1;
    m->pos = to;
    return 0;
}

static int mem_close(void* handle) { free(handle); return 0; }
static long mem_tell(void* handle) { return (long) ((MemFile*) handle)->pos; }

static int unpack(const uint8_t* data, uint32_t size, FileSet* set) {
    set->count = 0;
    if (size < 4) return 0;
    if (memcmp(data, "GSFB", 4)) {
        set->files[set->count++] = (PackedFile) { "song", 4, data, size };
        return 1;
    }
    uint32_t pos = 4;
    while (pos < size && set->count < MAX_FILES) {
        if (size - pos < 8) return 0;
        uint32_t name_len = le32(data + pos), len = le32(data + pos + 4);
        pos += 8;
        if (name_len > size - pos || len > size - pos - name_len) return 0;
        set->files[set->count++] = (PackedFile) { (const char*) data + pos, name_len, data + pos + name_len, len };
        pos += name_len + len;
    }
    return set->count > 0 && pos == size;
}

/* ---- PSF callbacks ---- */

/* One program section: entry address, load address, size (12 bytes), then the bytes. Libraries
 * come first, so the song's own few bytes land on top of the game's data. */
static int on_program(void* context, const uint8_t* exe, size_t exe_size, const uint8_t* reserved, size_t reserved_size) {
    (void) context; (void) reserved; (void) reserved_size;
    if (!exe_size) return 0; /* a file with tags only */
    if (exe_size < 12) return -1;
    uint32_t entry = le32(exe), load = le32(exe + 4), size = le32(exe + 8);
    if (size > exe_size - 12) size = (uint32_t) (exe_size - 12);
    if (!g.has_program) { g.multiboot = (entry >> 24) == 2; g.has_program = 1; }
    uint32_t limit = g.multiboot ? MAX_WRAM : MAX_ROM;
    uint32_t offset = load & (limit - 1);
    if (size > limit - offset) return -1;
    uint32_t end = offset + size;
    if (end > g.rom_size) {
        uint8_t* rom = realloc(g.rom, (end + 3) & ~3u);
        if (!rom) return -1;
        memset(rom + g.rom_size, 0, ((end + 3) & ~3u) - g.rom_size);
        g.rom = rom;
        g.rom_size = (end + 3) & ~3u;
    }
    memcpy(g.rom + offset, exe + 12, size);
    return 0;
}

/* PSF time: "seconds", "minutes:seconds" or "hours:minutes:seconds", with decimals after '.' or ','. */
static uint32_t parse_time(const char* s) {
    double total = 0, part = 0, scale = 0;
    for (; *s; ++s) {
        if (*s == ':') { total = (total + part) * 60; part = 0; scale = 0; }
        else if (*s == '.' || *s == ',') scale = 0.1;
        else if (*s >= '0' && *s <= '9') {
            if (scale) { part += (*s - '0') * scale; scale /= 10; }
            else part = part * 10 + (*s - '0');
        }
    }
    total = (total + part) * 1000 + 0.5;
    return total < 86400000.0 ? (uint32_t) total : 0;
}

static int on_tag(void* context, const char* name, const char* value) {
    (void) context;
    if (!strcasecmp(name, "length")) g.length_ms = parse_time(value);
    else if (!strcasecmp(name, "fade")) g.fade_ms = parse_time(value);
    return 0;
}

/* ---- player ---- */

static void apply_mute_mask(void) {
    if (!g.core) return;
    for (int ch = 0; ch < 6; ++ch) g.core->enableAudioChannel(g.core, ch, (g_mute_mask >> ch) & 1);
}

void gsf_set_mute_mask(uint32_t mask) { g_mute_mask = mask; apply_mute_mask(); }

void gsf_close(void) {
    if (g.core) {
        g.core->unloadROM(g.core);
        mCoreConfigDeinit(&g.core->config);
        g.core->deinit(g.core);
    }
    free(g.rom);
    memset(&g, 0, sizeof(g));
}

static int fail(const char* why) {
    if (!g_error[0]) strncpy(g_error, why, sizeof(g_error) - 1);
    gsf_close();
    return 0;
}

/** Load a song; 1 = ready to render, 0 = failed (gsf_error says why). */
int gsf_open(const uint8_t* data, uint32_t size, uint32_t sample_rate) {
    static FileSet set;
    gsf_close();
    memset(g_error, 0, sizeof(g_error));
    mLogSetDefaultLogger(&g_logger);
    if (!sample_rate || !unpack(data, size, &set)) return fail("Damaged GSF file");

    char song[256];
    uint32_t n = set.files[0].name_len < sizeof(song) ? set.files[0].name_len : sizeof(song) - 1;
    memcpy(song, set.files[0].name, n);
    song[n] = 0;
    set.files[0].name_len = n;

    psf_file_callbacks io = { "/\\", &set, mem_open, mem_read, mem_seek, mem_close, mem_tell };
    if (psf_load(song, &io, GSF_VERSION, on_program, NULL, on_tag, NULL, 0, NULL, NULL) != GSF_VERSION)
        return fail("Damaged GSF file");
    if (!g.rom_size) return fail("The GSF file holds no program");

    struct mCore* core = GBACoreCreate();
    if (!core) return fail("Out of memory");
    if (!core->init(core)) { free(core); return fail("Out of memory"); }
    g.core = core;
    mCoreInitConfig(core, NULL);
    struct mCoreOptions opts = { .skipBios = true, .volume = 0x100 };
    mCoreConfigLoadDefaults(&core->config, &opts);
    mCoreLoadConfig(core);
    core->setAudioBufferSize(core, AUDIO_BUFFER);

    struct VFile* vf = VFileFromMemory(g.rom, g.rom_size);
    if (!vf || !(g.multiboot ? GBALoadMB(core->board, vf) : GBALoadROM(core->board, vf)))
        return fail("The Game Boy Advance core refused the program");
    core->reset(core);
    for (int ch = 0; ch < 2; ++ch)
        blip_set_rates(core->getAudioChannel(core, ch), core->frequency(core), sample_rate);
    g.rate = sample_rate;
    apply_mute_mask();
    return 1;
}

const char* gsf_error(void) { return g_error; }
uint32_t gsf_length_ms(void) { return g.length_ms; }
uint32_t gsf_fade_ms(void) { return g.fade_ms; }

/** Stereo interleaved floats. Fewer frames than asked for = the song's length and fade are over;
 *  a song without a length tag never ends by itself. */
int gsf_render(float* out, int frames) {
    if (!g.core) return 0;
    uint64_t body = (uint64_t) g.length_ms * g.rate / 1000;
    uint64_t fade = (uint64_t) g.fade_ms * g.rate / 1000;
    int done = 0;
    while (done < frames) {
        int want = frames - done > AUDIO_BUFFER / 2 ? AUDIO_BUFFER / 2 : frames - done;
        if (g.length_ms) {
            if (g.position >= body + fade) break;
            if ((uint64_t) want > body + fade - g.position) want = (int) (body + fade - g.position);
        }
        blip_t* left = g.core->getAudioChannel(g.core, 0);
        blip_t* right = g.core->getAudioChannel(g.core, 1);
        while (blip_samples_avail(left) < want) g.core->runLoop(g.core);
        short pcm[AUDIO_BUFFER];
        blip_read_samples(left, pcm, want, 1);
        blip_read_samples(right, pcm + 1, want, 1);
        for (int i = 0; i < want; ++i, ++g.position) {
            float gain = 1.0f / 32768.0f;
            if (g.length_ms && g.position >= body) gain *= 1.0f - (float) (g.position - body) / (float) fade;
            out[2 * (done + i)] = pcm[2 * i] * gain;
            out[2 * (done + i) + 1] = pcm[2 * i + 1] * gain;
        }
        done += want;
    }
    return done;
}
