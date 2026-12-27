/*
 * KlysWrapper.c - WASM binding layer for klystron (klystrack) replayer
 *
 * Provides EMSCRIPTEN_KEEPALIVE exports for song playback and data query.
 * The replayer produces interleaved stereo int16; this wrapper converts
 * to float32 separate L/R channels for the AudioWorklet.
 */

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "cyd.h"
#include "music.h"
#include "pack.h"
#include "freqs.h"
#include "cydrvb.h"
#include "cydfx.h"

#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#else
#define EMSCRIPTEN_KEEPALIVE
#endif

/* ---- State ---- */
static CydEngine g_cyd;
static MusEngine g_mus;
static MusSong g_song;
static int g_initialized = 0;
static int g_song_loaded = 0;
static int g_playing = 0;
static int g_song_attached = 0; /* the sequencer is bound to g_song (load binds it, stop and free unbind it) */
static int g_song_ended = 0;
/* 1 while the audition note on the spare channel is sounding with the song stopped */
static int g_preview = 0;
#define KLYS_PREVIEW_CHANNEL (CYD_MAX_CHANNELS - 1)
static Uint32 g_sample_rate = 44100;
/* The song row a start in the middle is on its way to, -1: none (klys_set_song_position). */
static int g_seek = -1;
/* The song's own speeds: its effects write the live ones. */
static Uint8 g_start_speed, g_start_speed2, g_start_rate;

/* Interleaved stereo int16 mix buffer */
static Sint16 *g_mixBuf = NULL;
static Uint32 g_mixBufSamples = 0; /* in stereo frames */

/*
 * Per-channel output (cyd.c's tap): g_tapRaw is channel-major, one Sint32 per
 * frame of the last klys_decode; g_tapOut holds the same frames as floats on
 * the master output's scale (the channel scopes read it through
 * klys_get_channel_tap); g_levels[c] is channel c's peak over that decode
 * (the channel meters read it through klys_get_channel_levels).
 */
extern Sint32 *cyd_tap_buf;
extern int cyd_tap_stride;
extern int cyd_tap_channels;
static Sint32 *g_tapRaw = NULL;
static float *g_tapOut = NULL;
static Uint32 g_tapCapacity = 0; /* frames per channel */
static Uint32 g_tapFrames = 0;   /* frames in the last decode */
static float g_levels[MUS_MAX_CHANNELS];

/* ---- Memory RWops ---- */

typedef struct {
    RWops base;
    const Uint8 *data;
    Uint32 pos;
    Uint32 len;
} MemRWops;

static int mem_read(struct RWops *context, void *ptr, int size, int maxnum)
{
    MemRWops *m = (MemRWops *)context;
    int total = size * maxnum;
    int avail = (int)(m->len - m->pos);
    if (total > avail) total = avail;
    if (total <= 0) return 0;
    memcpy(ptr, m->data + m->pos, total);
    m->pos += total;
    return total / size;
}

static int mem_close(struct RWops *context)
{
    free(context);
    return 0;
}

static RWops *RWFromMem(const void *data, Uint32 len)
{
    MemRWops *m = calloc(1, sizeof(MemRWops));
    m->base.read = mem_read;
    m->base.close = mem_close;
    m->data = (const Uint8 *)data;
    m->pos = 0;
    m->len = len;
    return (RWops *)m;
}

/* ---- Helpers ---- */

static void ensure_mix_buffer(Uint32 samples)
{
    if (samples > g_mixBufSamples) {
        free(g_mixBuf);
        g_mixBuf = (Sint16 *)malloc(samples * 2 * sizeof(Sint16)); /* stereo */
        g_mixBufSamples = samples;
    }
}

/* ---- Playback API ---- */

extern Uint32 g_mus_note_starts[];

static void keep_start_speed(void)
{
    g_start_speed = g_song.song_speed;
    g_start_speed2 = g_song.song_speed2;
    g_start_rate = g_song.song_rate;
}

/* Work in one klys_decode while the song runs to the start row, in steps of cyd_skip_tick (some 10 ns each). */
#define SEEK_WORK 60000

/*
 * Run the song unheard towards g_seek, a share in each klys_decode so the audio thread never stalls.
 * A row the song itself never plays (jumped over by a skip-pattern effect) starts with silent channels.
 * shortcut: echo and reverb tails from before the start row are not made; render the last rows in full if they are missed.
 */
static void run_to_seek(void)
{
    Uint32 starts[MUS_MAX_CHANNELS]; /* unheard notes must not flash the meters */
    memcpy(starts, g_mus_note_starts, sizeof(starts));
    for (int work = 0; work < SEEK_WORK && g_seek >= 0;) {
        const int before = g_mus.song_position;
        const int did = cyd_skip_tick(&g_cyd);
        work += did;
        if (!did || g_mus.song_position < before || g_mus.song_position > g_seek) {
            mus_set_song(&g_mus, &g_song, (Uint16)g_seek);
            g_seek = -1;
        } else if (g_mus.song_position == g_seek) {
            g_seek = -1;
        }
    }
    memcpy(g_mus_note_starts, starts, sizeof(starts));
}

EMSCRIPTEN_KEEPALIVE
void klys_init(Uint32 sampleRate)
{
    if (g_initialized) {
        cyd_deinit(&g_cyd);
    }
    g_sample_rate = sampleRate;
    memset(&g_cyd, 0, sizeof(g_cyd));
    memset(&g_mus, 0, sizeof(g_mus));
    memset(&g_song, 0, sizeof(g_song));
    memset(g_mus_note_starts, 0, sizeof(Uint32) * MUS_MAX_CHANNELS);

    cyd_init(&g_cyd, sampleRate, CYD_MAX_CHANNELS);
    // cyd_init takes the rate as a Uint16: 96000 arrives as 30464. Set the real one again.
    if (g_cyd.sample_rate != sampleRate) {
        g_cyd.sample_rate = sampleRate;
        for (int i = 0; i < CYD_MAX_FX_CHANNELS; i++) {
            cydfx_deinit(&g_cyd.fx[i]);
            cydfx_init(&g_cyd.fx[i], sampleRate);
        }
    }
    g_cyd.flags |= CYD_SINGLE_THREAD;
    mus_init_engine(&g_mus, &g_cyd);

    g_initialized = 1;
    g_song_loaded = 0;
    g_playing = 0;
    g_preview = 0;
    g_song_ended = 0;
    g_seek = -1;
}

EMSCRIPTEN_KEEPALIVE
int klys_load_song(const void *buf, Uint32 len)
{
    if (!g_initialized) return 0;
    g_seek = -1;

    if (g_song_loaded) {
        mus_set_song(&g_mus, NULL, 0);
        g_song_attached = 0;
        mus_free_song(&g_song);
        g_song_loaded = 0;
        g_playing = 0;
        g_preview = 0;
    }

    memset(&g_song, 0, sizeof(g_song));

    RWops *rw = RWFromMem(buf, len);
    int result = mus_load_song_RW(rw, &g_song, g_cyd.wavetable_entries);
    rw->close(rw);

    if (result) {
        g_song_loaded = 1;
        g_song_ended = 0;
        /* Set up the callback chain: cyd calls mus_advance_tick at song_rate Hz */
        cyd_set_callback(&g_cyd, mus_advance_tick, &g_mus, g_song.song_rate);
        keep_start_speed();
        mus_set_song(&g_mus, &g_song, 0);
        g_song_attached = 1;
        g_playing = 1;
    }

    return result;
}

EMSCRIPTEN_KEEPALIVE
void klys_free_song(void)
{
    g_seek = -1;
    if (g_song_loaded) {
        mus_set_song(&g_mus, NULL, 0);
        g_song_attached = 0;
        mus_free_song(&g_song);
        g_song_loaded = 0;
        g_playing = 0;
        g_preview = 0;
    }
}

EMSCRIPTEN_KEEPALIVE
int klys_decode(float *outL, float *outR, Uint32 numSamples)
{
    if (!g_initialized || !g_song_loaded || (!g_playing && !g_preview)) return 0;

    ensure_mix_buffer(numSamples);
    memset(g_mixBuf, 0, numSamples * 2 * sizeof(Sint16));

    /* cyd_output_buffer_stereo fills interleaved Sint16 stereo.
     * len parameter is in BYTES. */
    int nch = g_song.num_channels;
    if (nch > MUS_MAX_CHANNELS) nch = MUS_MAX_CHANNELS;
    if (numSamples > g_tapCapacity) {
        free(g_tapRaw);
        free(g_tapOut);
        g_tapRaw = (Sint32 *)malloc(numSamples * MUS_MAX_CHANNELS * sizeof(Sint32));
        g_tapOut = (float *)malloc(numSamples * MUS_MAX_CHANNELS * sizeof(float));
        g_tapCapacity = numSamples;
    }
    memset(g_tapRaw, 0, numSamples * nch * sizeof(Sint32));
    cyd_tap_buf = g_tapRaw;
    cyd_tap_stride = (int)numSamples;
    cyd_tap_channels = nch;

    Uint32 lenBytes = numSamples * 2 * sizeof(Sint16);
    if (g_seek >= 0 && g_mus.song) run_to_seek();
    if (g_seek < 0 || !g_mus.song) cyd_output_buffer_stereo(&g_cyd, (Uint8 *)g_mixBuf, lenBytes);
    cyd_tap_buf = NULL;

    /* Convert interleaved Sint16 → separate float32 L/R.
     * The CYD engine divides output by PRE_GAIN_DIVISOR (4) for multi-channel
     * headroom, resulting in quiet output. Boost by 2x for normal levels. */
    const float scale = 2.0f / 32768.0f;
    for (Uint32 i = 0; i < numSamples; i++) {
        outL[i] = g_mixBuf[i * 2] * scale;
        outR[i] = g_mixBuf[i * 2 + 1] * scale;
    }

    /* The channel taps on the same scale as the output (cyd mixes each
     * channel in at PRE_GAIN / PRE_GAIN_DIVISOR), and each channel's peak. */
    const float tapScale = scale * (float)PRE_GAIN / (float)PRE_GAIN_DIVISOR;
    for (int c = 0; c < nch; c++) {
        float peak = 0.0f;
        for (Uint32 i = 0; i < numSamples; i++) {
            float v = g_tapRaw[c * numSamples + i] * tapScale;
            g_tapOut[c * numSamples + i] = v;
            float a = v < 0 ? -v : v;
            if (a > peak) peak = a;
        }
        g_levels[c] = peak > 1.0f ? 1.0f : peak;
    }
    for (int c = nch; c < MUS_MAX_CHANNELS; c++) g_levels[c] = 0.0f;
    g_tapFrames = numSamples;

    /* With the song stopped, the audition runs only until its note has died. */
    if (g_preview && !g_playing) {
        CydChannel *pc = &g_cyd.channel[KLYS_PREVIEW_CHANNEL];
        if (!(pc->flags & CYD_CHN_ENABLE_GATE) && pc->adsr.envelope_state == DONE)
            g_preview = 0;
    }

    return (int)numSamples;
}

EMSCRIPTEN_KEEPALIVE
void klys_pause(int pause)
{
    if (!g_initialized) return;
    if (pause)
        g_cyd.flags |= CYD_PAUSED;
    else
        g_cyd.flags &= ~CYD_PAUSED;
}

EMSCRIPTEN_KEEPALIVE
void klys_stop(void)
{
    if (!g_initialized) return;
    g_seek = -1;
    mus_set_song(&g_mus, NULL, 0);
    g_song_attached = 0;
    g_playing = 0;
    g_preview = 0;
}

/* ---- Query API ---- */

EMSCRIPTEN_KEEPALIVE
int klys_get_song_position(void)
{
    return g_seek >= 0 ? g_seek : g_mus.song_position;
}

EMSCRIPTEN_KEEPALIVE
int klys_get_pattern_position(void)
{
    /* Return the step position within the current pattern for channel 0 */
    if (!g_song_loaded) return 0;
    if (g_seek >= 0) {
        int step = 0;
        for (int s = 0; s < g_song.num_sequences[0] && g_song.sequence[0][s].position <= g_seek; s++)
            step = g_seek - g_song.sequence[0][s].position;
        return step;
    }
    return g_mus.song_track[0].pattern_step;
}

EMSCRIPTEN_KEEPALIVE
int klys_get_song_speed(void)
{
    if (!g_song_loaded) return 0;
    return g_song.song_speed;
}

EMSCRIPTEN_KEEPALIVE
int klys_get_song_speed2(void)
{
    if (!g_song_loaded) return 0;
    return g_song.song_speed2;
}

EMSCRIPTEN_KEEPALIVE
int klys_get_song_rate(void)
{
    if (!g_song_loaded) return 0;
    return g_song.song_rate;
}

EMSCRIPTEN_KEEPALIVE
int klys_get_num_channels(void)
{
    if (!g_song_loaded) return 0;
    return g_song.num_channels;
}

/* out[i] = cumulative note starts of channel i since the song loaded. */
EMSCRIPTEN_KEEPALIVE
void klys_get_note_start_counts(Uint32 *out, int maxCh)
{
    for (int i = 0; i < maxCh; i++) out[i] = (i < MUS_MAX_CHANNELS) ? g_mus_note_starts[i] : 0;
}

/*
 * out[c] = channel c's peak output over the last klys_decode, 0..1 on the
 * master output's scale (cyd.c's per-channel tap, the same audio the
 * channel scopes show).
 */
EMSCRIPTEN_KEEPALIVE
void klys_get_channel_levels(float *out, int maxCh)
{
    for (int i = 0; i < maxCh; i++)
        out[i] = (g_initialized && g_song_loaded && i < MUS_MAX_CHANNELS) ? g_levels[i] : 0.0f;
}

/*
 * The per-channel output of the last klys_decode: channel-major floats,
 * klys_get_channel_tap_frames() frames per channel (0 before any decode).
 */
EMSCRIPTEN_KEEPALIVE
float *klys_get_channel_tap(void)
{
    return g_tapOut;
}

EMSCRIPTEN_KEEPALIVE
int klys_get_channel_tap_frames(void)
{
    return (int)g_tapFrames;
}

EMSCRIPTEN_KEEPALIVE
int klys_get_song_length(void)
{
    if (!g_song_loaded) return 0;
    return g_song.song_length;
}

EMSCRIPTEN_KEEPALIVE
int klys_get_num_instruments(void)
{
    if (!g_song_loaded) return 0;
    return g_song.num_instruments;
}

EMSCRIPTEN_KEEPALIVE
int klys_get_num_patterns(void)
{
    if (!g_song_loaded) return 0;
    return g_song.num_patterns;
}

EMSCRIPTEN_KEEPALIVE
int klys_get_pattern_length(int patIdx)
{
    if (!g_song_loaded || patIdx < 0 || patIdx >= g_song.num_patterns) return 0;
    return g_song.pattern[patIdx].num_steps;
}

EMSCRIPTEN_KEEPALIVE
const char *klys_get_title(void)
{
    if (!g_song_loaded) return "";
    return g_song.title;
}

EMSCRIPTEN_KEEPALIVE
const char *klys_get_instrument_name(int idx)
{
    if (!g_song_loaded || idx < 0 || idx >= g_song.num_instruments) return "";
    return g_song.instrument[idx].name;
}

EMSCRIPTEN_KEEPALIVE
int klys_get_loop_point(void)
{
    if (!g_song_loaded) return 0;
    return g_song.loop_point;
}

EMSCRIPTEN_KEEPALIVE
int klys_get_master_volume(void)
{
    if (!g_song_loaded) return 128;
    return g_song.master_volume;
}

EMSCRIPTEN_KEEPALIVE
int klys_get_flags(void)
{
    if (!g_song_loaded) return 0;
    return (int)g_song.flags;
}

/*
 * Get pattern step data as packed binary:
 *   Per step: note(1) + instrument(1) + ctrl(1) + volume(1) + command(2) = 6 bytes
 * Returns number of steps written.
 */
EMSCRIPTEN_KEEPALIVE
int klys_get_pattern_data(int patIdx, void *outBuf, int maxSteps)
{
    if (!g_song_loaded || patIdx < 0 || patIdx >= g_song.num_patterns) return 0;

    MusPattern *pat = &g_song.pattern[patIdx];
    int n = pat->num_steps;
    if (n > maxSteps) n = maxSteps;

    Uint8 *out = (Uint8 *)outBuf;
    for (int i = 0; i < n; i++) {
        MusStep *s = &pat->step[i];
        out[0] = s->note;
        out[1] = s->instrument;
        out[2] = s->ctrl;
        out[3] = s->volume;
        out[4] = (Uint8)(s->command & 0xFF);
        out[5] = (Uint8)((s->command >> 8) & 0xFF);
        out += 6;
    }

    return n;
}

/*
 * Get sequence data for a channel as packed binary:
 *   Per entry: position(2LE) + pattern(2LE) + note_offset(1) = 5 bytes
 * Returns number of entries written.
 */
EMSCRIPTEN_KEEPALIVE
int klys_get_sequence_data(int chan, void *outBuf, int maxEntries)
{
    if (!g_song_loaded || chan < 0 || chan >= g_song.num_channels) return 0;

    int n = g_song.num_sequences[chan];
    if (n > maxEntries) n = maxEntries;

    Uint8 *out = (Uint8 *)outBuf;
    for (int i = 0; i < n; i++) {
        MusSeqPattern *seq = &g_song.sequence[chan][i];
        out[0] = (Uint8)(seq->position & 0xFF);
        out[1] = (Uint8)((seq->position >> 8) & 0xFF);
        out[2] = (Uint8)(seq->pattern & 0xFF);
        out[3] = (Uint8)((seq->pattern >> 8) & 0xFF);
        out[4] = (Uint8)seq->note_offset;
        out += 5;
    }

    return n;
}

/*
 * Get instrument data as packed binary for JS side.
 * Layout: see comments inline. Returns bytes written.
 */
EMSCRIPTEN_KEEPALIVE
int klys_get_instrument_data(int idx, void *outBuf, int maxBytes)
{
    if (!g_song_loaded || idx < 0 || idx >= g_song.num_instruments) return 0;
    if (maxBytes < 160) return 0; /* maximized layout needs ~150 bytes for fields + program + name */

    MusInstrument *inst = &g_song.instrument[idx];
    Uint8 *out = (Uint8 *)outBuf;
    int pos = 0;

    /* MAXIMIZED layout — every MusInstrument field, version 2.
     * Layout (little-endian, packed):
     *   ADSR(4) flags(4) cydflags(4) baseNote(1) finetune(1) slideSpeed(1)
     *   pw(2) volume(1) progPeriod(1)
     *   vibSpeed(1) vibDepth(1) pwmSpeed(1) pwmDepth(1)
     *   cutoff(2) resonance(1) flttype(1)
     *   ymEnvShape(1) buzzOffset(2)
     *   fxBus(1) vibShape(1) vibDelay(1) pwmShape(1)
     *   lfsrType(1) wavetableEntry(1) ringMod(1) syncSource(1)
     *   fmFlags(4) fmMod(1) fmFeedback(1) fmWave(1) fmHarmonic(1)
     *   fmAdsr(4) fmAttackStart(1)
     *   program(64) name(33)
     */

    /* ADSR (4 bytes) */
    out[pos++] = inst->adsr.a;
    out[pos++] = inst->adsr.d;
    out[pos++] = inst->adsr.s;
    out[pos++] = inst->adsr.r;

    /* Flags (4 bytes LE) */
    Uint32 flags = inst->flags;
    out[pos++] = (Uint8)(flags & 0xFF);
    out[pos++] = (Uint8)((flags >> 8) & 0xFF);
    out[pos++] = (Uint8)((flags >> 16) & 0xFF);
    out[pos++] = (Uint8)((flags >> 24) & 0xFF);

    /* CydFlags (4 bytes LE) — was 1 byte, now full width */
    Uint32 cydf = inst->cydflags;
    out[pos++] = (Uint8)(cydf & 0xFF);
    out[pos++] = (Uint8)((cydf >> 8) & 0xFF);
    out[pos++] = (Uint8)((cydf >> 16) & 0xFF);
    out[pos++] = (Uint8)((cydf >> 24) & 0xFF);

    /* Base note (1 byte) */
    out[pos++] = inst->base_note;

    /* Finetune (1 byte) */
    out[pos++] = inst->finetune;

    /* Slide speed (1 byte) */
    out[pos++] = inst->slide_speed;

    /* Pulse width (2 bytes LE) */
    out[pos++] = (Uint8)(inst->pw & 0xFF);
    out[pos++] = (Uint8)((inst->pw >> 8) & 0xFF);

    /* Volume (1 byte) */
    out[pos++] = inst->volume;

    /* Program period (1 byte) */
    out[pos++] = inst->prog_period;

    /* Vibrato speed (1 byte) */
    out[pos++] = inst->vibrato_speed;

    /* Vibrato depth (1 byte) */
    out[pos++] = inst->vibrato_depth;

    /* PWM speed (1 byte) */
    out[pos++] = inst->pwm_speed;

    /* PWM depth (1 byte) */
    out[pos++] = inst->pwm_depth;

    /* Filter cutoff (2 bytes LE) */
    out[pos++] = (Uint8)(inst->cutoff & 0xFF);
    out[pos++] = (Uint8)((inst->cutoff >> 8) & 0xFF);

    /* Filter resonance (1 byte) */
    out[pos++] = inst->resonance;

    /* Filter type (1 byte) */
    out[pos++] = inst->flttype;

    /* YM env shape (1 byte) */
    out[pos++] = inst->ym_env_shape;

    /* Buzz offset (2 bytes LE, signed) */
    out[pos++] = (Uint8)(inst->buzz_offset & 0xFF);
    out[pos++] = (Uint8)((inst->buzz_offset >> 8) & 0xFF);

    /* FX bus (1 byte) */
    out[pos++] = inst->fx_bus;

    /* Vib shape (1 byte) */
    out[pos++] = inst->vib_shape;

    /* Vib delay (1 byte) */
    out[pos++] = inst->vib_delay;

    /* PWM shape (1 byte) */
    out[pos++] = inst->pwm_shape;

    /* LFSR type (1 byte) */
    out[pos++] = inst->lfsr_type;

    /* Wavetable entry (1 byte) */
    out[pos++] = inst->wavetable_entry;

    /* Ring mod source (1 byte) */
    out[pos++] = inst->ring_mod;

    /* Hard sync source (1 byte) */
    out[pos++] = inst->sync_source;

    /* FM flags (4 bytes LE) */
    Uint32 fmf = inst->fm_flags;
    out[pos++] = (Uint8)(fmf & 0xFF);
    out[pos++] = (Uint8)((fmf >> 8) & 0xFF);
    out[pos++] = (Uint8)((fmf >> 16) & 0xFF);
    out[pos++] = (Uint8)((fmf >> 24) & 0xFF);

    /* FM operator params */
    out[pos++] = inst->fm_modulation;
    out[pos++] = inst->fm_feedback;
    out[pos++] = inst->fm_wave;
    out[pos++] = inst->fm_harmonic;

    /* FM ADSR (4 bytes) */
    out[pos++] = inst->fm_adsr.a;
    out[pos++] = inst->fm_adsr.d;
    out[pos++] = inst->fm_adsr.s;
    out[pos++] = inst->fm_adsr.r;

    /* FM attack start (1 byte) */
    out[pos++] = inst->fm_attack_start;

    /* Program (32 steps, 2 bytes each = 64 bytes) */
    for (int i = 0; i < MUS_PROG_LEN && pos + 2 <= maxBytes; i++) {
        Uint16 p = inst->program[i];
        out[pos++] = (Uint8)(p & 0xFF);
        out[pos++] = (Uint8)((p >> 8) & 0xFF);
    }

    /* Name (32 bytes, null-terminated) */
    int nameLen = 32;
    if (pos + nameLen <= maxBytes) {
        memcpy(out + pos, inst->name, nameLen);
        pos += nameLen;
    }

    return pos;
}

/*
 * Get per-channel track status: current sequence pos, pattern index, pattern step.
 * Layout per channel: seqPos(2LE) + patIdx(2LE) + patStep(2LE) = 6 bytes
 */
EMSCRIPTEN_KEEPALIVE
int klys_get_track_status(void *outBuf, int maxChannels)
{
    if (!g_initialized || !g_song_loaded) return 0;

    int n = g_song.num_channels;
    if (n > maxChannels) n = maxChannels;

    Uint8 *out = (Uint8 *)outBuf;
    for (int i = 0; i < n; i++) {
        MusTrackStatus *ts = &g_mus.song_track[i];
        int seqPos = ts->sequence_position;
        int patIdx = ts->pattern ? (int)(ts->pattern - g_song.pattern) : 0;
        int patStep = ts->pattern_step;

        out[0] = (Uint8)(seqPos & 0xFF);
        out[1] = (Uint8)((seqPos >> 8) & 0xFF);
        out[2] = (Uint8)(patIdx & 0xFF);
        out[3] = (Uint8)((patIdx >> 8) & 0xFF);
        out[4] = (Uint8)(patStep & 0xFF);
        out[5] = (Uint8)((patStep >> 8) & 0xFF);
        out += 6;
    }

    return n;
}

EMSCRIPTEN_KEEPALIVE
int klys_is_playing(void)
{
    return g_playing;
}

/* ---- Buffer-writer helpers for save ---- */

typedef struct {
    Uint8 *buf;
    Uint32 pos;
    Uint32 cap;
} BufWriter;

static void bw_write(BufWriter *w, const void *data, Uint32 bytes)
{
    if (w->pos + bytes <= w->cap) {
        memcpy(w->buf + w->pos, data, bytes);
    }
    w->pos += bytes;
}

static void bw_u8(BufWriter *w, Uint8 v) { bw_write(w, &v, 1); }
static void bw_s8(BufWriter *w, Sint8 v) { bw_write(w, &v, 1); }
static void bw_u16(BufWriter *w, Uint16 v) { bw_write(w, &v, 2); }
static void bw_s16(BufWriter *w, Sint16 v) { bw_write(w, &v, 2); }
static void bw_u32(BufWriter *w, Uint32 v) { bw_write(w, &v, 4); }

static void save_wavetable_entry(BufWriter *w, const CydWavetableEntry *e)
{
    Uint32 flags_to_write = e->flags;

    if (e->samples > 0 && e->data) {
        /* Pre-compute compression to know which flags to set */
        int pack_flags = 0;
        Uint32 packed_bits = 0;
        Uint8 *packed = bitpack_best(e->data, e->samples, &packed_bits, &pack_flags);

        /* Set compression flag bits (bits 3-4) based on pack flags */
        flags_to_write = (e->flags & ~(Uint32)((CYD_WAVE_COMPRESSED_DELTA | CYD_WAVE_COMPRESSED_GRAY)));
        if (pack_flags & BITPACK_OPT_DELTA) flags_to_write |= CYD_WAVE_COMPRESSED_DELTA;
        if (pack_flags & BITPACK_OPT_GRAY) flags_to_write |= CYD_WAVE_COMPRESSED_GRAY;

        bw_u32(w, flags_to_write);
        bw_u32(w, e->sample_rate);
        bw_u32(w, e->samples);
        bw_u32(w, e->loop_begin);
        bw_u32(w, e->loop_end);
        bw_u16(w, e->base_note);

        bw_u32(w, packed_bits);
        Uint32 packed_bytes = (packed_bits + 7) / 8;
        /* bitpack leaves the bits after the last one as malloc returned them: two saves of one song differed. */
        if (packed_bits & 7) packed[packed_bytes - 1] &= (Uint8)((1u << (packed_bits & 7)) - 1);
        bw_write(w, packed, packed_bytes);
        free(packed);
    } else {
        bw_u32(w, flags_to_write);
        bw_u32(w, e->sample_rate);
        bw_u32(w, e->samples);
        bw_u32(w, e->loop_begin);
        bw_u32(w, e->loop_end);
        bw_u16(w, e->base_note);
    }
}

static void save_fx(BufWriter *w, const CydFxSerialized *fx)
{
    Uint8 name_len = (Uint8)strlen(fx->name);
    bw_u8(w, name_len);
    if (name_len) bw_write(w, fx->name, name_len);

    bw_u32(w, fx->flags);
    bw_u8(w, fx->crush.bit_drop);
    bw_u8(w, fx->chr.rate);
    bw_u8(w, fx->chr.min_delay);
    bw_u8(w, fx->chr.max_delay);
    bw_u8(w, fx->chr.sep);
    /* v27: no spread byte, full 16 taps with panning+flags */
    for (int i = 0; i < CYDRVB_TAPS; ++i) {
        bw_u16(w, fx->rvb.tap[i].delay);
        bw_s16(w, fx->rvb.tap[i].gain);
        bw_u8(w, fx->rvb.tap[i].panning);
        bw_u8(w, fx->rvb.tap[i].flags);
    }
    bw_u8(w, fx->crushex.downsample);
    bw_u8(w, fx->crushex.gain);
}

static void save_instrument(BufWriter *w, const MusInstrument *inst)
{
    bw_u32(w, inst->flags);
    bw_u32(w, inst->cydflags);
    bw_write(w, &inst->adsr, sizeof(MusAdsr));
    bw_u8(w, inst->sync_source);
    bw_u8(w, inst->ring_mod);
    bw_u16(w, inst->pw);
    bw_u8(w, inst->volume);

    /* Count program steps up to the last one that is not a NOP, exactly as
     * klystrack's diskop.c does. 0x0000 is a real command (arpeggio base
     * note), so it must not be trimmed; the empty step is MUS_FX_NOP. */
    Uint8 progsteps = 0;
    for (int i = MUS_PROG_LEN - 1; i >= 0; --i) {
        if (inst->program[i] != MUS_FX_NOP) { progsteps = (Uint8)(i + 1); break; }
    }
    bw_u8(w, progsteps);
    if (progsteps) bw_write(w, inst->program, progsteps * sizeof(Uint16));

    bw_u8(w, inst->prog_period);
    bw_u8(w, inst->vibrato_speed);
    bw_u8(w, inst->vibrato_depth);
    bw_u8(w, inst->pwm_speed);
    bw_u8(w, inst->pwm_depth);
    bw_u8(w, inst->slide_speed);
    bw_u8(w, inst->base_note);
    bw_s8(w, inst->finetune); /* v20+ */

    Uint8 name_len = (Uint8)strlen(inst->name);
    bw_u8(w, name_len); /* v11+ */
    if (name_len) bw_write(w, inst->name, name_len);

    bw_u16(w, inst->cutoff);     /* v1+ */
    bw_u8(w, inst->resonance);   /* v1+ */
    bw_u8(w, inst->flttype);     /* v1+ */
    bw_u8(w, inst->ym_env_shape);/* v7+ */
    bw_s16(w, inst->buzz_offset);/* v7+ (was written as VER_READ with sizeof which is Sint16) */
    bw_u8(w, inst->fx_bus);      /* v10+ */
    bw_u8(w, inst->vib_shape);   /* v11+ */
    bw_u8(w, inst->vib_delay);   /* v11+ */
    bw_u8(w, inst->pwm_shape);   /* v11+ */
    bw_u8(w, inst->lfsr_type);   /* v18+ */
    bw_u8(w, inst->wavetable_entry); /* v12+ */

    bw_u32(w, inst->fm_flags);       /* v23+ */
    bw_u8(w, inst->fm_modulation);   /* v23+ */
    bw_u8(w, inst->fm_feedback);     /* v23+ */
    bw_u8(w, inst->fm_harmonic);     /* v23+ */
    bw_write(w, &inst->fm_adsr, sizeof(MusAdsr)); /* v23+ */
    bw_u8(w, inst->fm_attack_start); /* v25+ */
    bw_u8(w, inst->fm_wave);         /* v23+ */
    /* Note: wavetable entries embedded per-instrument are NOT written here.
       In v27 format, wavetable_entry indices refer to the global wavetable section. */
}

/* Serialize the in-memory song to the caller-provided buffer.
 * Returns the number of bytes written (or needed if buf is too small).
 * Call with outBuf=NULL, maxBytes=0 to query required size. */
static int read_instrument_data(MusInstrument *inst, const void *buf, int len);
static int save_song_of(MusSong *song, Uint8 *outBuf, int maxBytes);

EMSCRIPTEN_KEEPALIVE
int klys_save_song(Uint8 *outBuf, int maxBytes)
{
    if (!g_song_loaded) return 0;
    return save_song_of(&g_song, outBuf, maxBytes);
}

/*
 * The export of a song plus standalone instruments: the loaded song with `extraCount` instruments appended to its
 * table (each KLYS_INSTRUMENT_DATA_BYTES long, the klys_set_instrument_data layout) and every pattern step's
 * instrument number passed through remap[256] (NULL = unchanged). The live song is never touched: the writer runs on
 * a copy whose instrument table and pattern steps are private. Returns bytes written (or needed for outBuf NULL).
 */
#define KLYS_INSTRUMENT_DATA_BYTES 147
EMSCRIPTEN_KEEPALIVE
int klys_save_song_extended(Uint8 *outBuf, int maxBytes, const void *extra, int extraCount, const Uint8 *remap)
{
    if (!g_song_loaded || extraCount < 0 || g_song.num_instruments + extraCount > 255) return 0;

    MusSong tmp = g_song;
    tmp.num_instruments = (Uint8)(g_song.num_instruments + extraCount);
    tmp.instrument = (MusInstrument *)calloc(tmp.num_instruments ? tmp.num_instruments : 1, sizeof(MusInstrument));
    if (g_song.num_instruments) memcpy(tmp.instrument, g_song.instrument, g_song.num_instruments * sizeof(MusInstrument));
    for (int i = 0; i < extraCount; i++) {
        MusInstrument *inst = &tmp.instrument[g_song.num_instruments + i];
        mus_get_default_instrument(inst);
        read_instrument_data(inst, (const Uint8 *)extra + i * KLYS_INSTRUMENT_DATA_BYTES, KLYS_INSTRUMENT_DATA_BYTES);
    }
    tmp.pattern = (MusPattern *)calloc(g_song.num_patterns ? g_song.num_patterns : 1, sizeof(MusPattern));
    for (int p = 0; p < g_song.num_patterns; p++) {
        tmp.pattern[p] = g_song.pattern[p];
        int n = g_song.pattern[p].num_steps;
        tmp.pattern[p].step = (MusStep *)calloc(n ? n : 1, sizeof(MusStep));
        if (n) memcpy(tmp.pattern[p].step, g_song.pattern[p].step, n * sizeof(MusStep));
        if (remap) for (int s = 0; s < n; s++) {
            if (tmp.pattern[p].step[s].instrument != MUS_NOTE_NO_INSTRUMENT)
                tmp.pattern[p].step[s].instrument = remap[tmp.pattern[p].step[s].instrument];
        }
    }

    int r = save_song_of(&tmp, outBuf, maxBytes);

    for (int p = 0; p < g_song.num_patterns; p++) free(tmp.pattern[p].step);
    free(tmp.pattern);
    free(tmp.instrument);
    return r;
}

static int save_song_of(MusSong *song, Uint8 *outBuf, int maxBytes)
{
    CydWavetableEntry *wt = g_cyd.wavetable_entries;

    BufWriter w;
    w.buf = outBuf ? outBuf : (Uint8*)""; /* dummy for size query */
    w.pos = 0;
    w.cap = outBuf ? (Uint32)maxBytes : 0;

    /* ---- Header ---- */
    bw_write(&w, MUS_SONG_SIG, 8);       /* signature "cyd!song" */
    bw_u8(&w, MUS_VERSION);               /* version = 27 */
    bw_u8(&w, song->num_channels);        /* v6+ */
    bw_u16(&w, song->time_signature);
    bw_u16(&w, song->sequence_step);      /* v17+ */
    bw_u8(&w, song->num_instruments);
    bw_u16(&w, song->num_patterns);
    bw_write(&w, song->num_sequences, sizeof(Uint16) * song->num_channels);
    bw_u16(&w, song->song_length);
    bw_u16(&w, song->loop_point);
    bw_u8(&w, song->master_volume);       /* v12+ */
    bw_u8(&w, song->song_speed);
    bw_u8(&w, song->song_speed2);
    bw_u8(&w, song->song_rate);
    bw_u32(&w, song->flags);              /* v3+ */
    bw_u8(&w, song->multiplex_period);    /* v9+ */
    bw_u8(&w, song->pitch_inaccuracy);    /* v16+ */

    /* Title (v11+: length-prefixed; v5+: data) */
    Uint8 title_len = (Uint8)strlen(song->title);
    bw_u8(&w, title_len);
    if (title_len) bw_write(&w, song->title, title_len);

    /* FX (v10+) */
    Uint8 n_fx = CYD_MAX_FX_CHANNELS;
    bw_u8(&w, n_fx);
    for (int i = 0; i < n_fx; ++i) {
        save_fx(&w, &song->fx[i]);
    }

    /* Default volumes + panning (v13+) */
    bw_write(&w, song->default_volume, song->num_channels);
    bw_write(&w, song->default_panning, song->num_channels);

    /* ---- Instruments ---- */
    for (int i = 0; i < song->num_instruments; ++i) {
        save_instrument(&w, &song->instrument[i]);
    }

    /* ---- Sequences (v8+ format: position + pattern + note_offset per entry) ---- */
    for (int ch = 0; ch < song->num_channels; ++ch) {
        for (int s = 0; s < song->num_sequences[ch]; ++s) {
            bw_u16(&w, song->sequence[ch][s].position);
            bw_u16(&w, song->sequence[ch][s].pattern);
            bw_s8(&w, song->sequence[ch][s].note_offset);
        }
    }

    /* ---- Patterns (v8+ nibble-packed format) ---- */
    for (int i = 0; i < song->num_patterns; ++i) {
        MusPattern *pat = &song->pattern[i];
        bw_u16(&w, pat->num_steps);
        bw_u8(&w, pat->color); /* v24+ */

        int pack_len = pat->num_steps / 2 + (pat->num_steps & 1);

        /* First pass: build the pack nibbles.
         * Nibble has 4 bits: NOTE(1), INST(2), CTRL(4), CMD(8).
         * Volume flag (128) is stored in the ctrl byte's upper bits (v14+),
         * so if volume is present, CTRL must also be set. */
        Uint8 *pack = calloc(pack_len, 1);
        for (int s = 0; s < pat->num_steps; ++s) {
            MusStep *st = &pat->step[s];
            Uint8 bits = 0;
            if (st->note != MUS_NOTE_NONE) bits |= MUS_PAK_BIT_NOTE;
            if (st->instrument != MUS_NOTE_NO_INSTRUMENT) bits |= MUS_PAK_BIT_INST;
            if (st->ctrl != 0 || st->volume != MUS_NOTE_NO_VOLUME)
                bits |= MUS_PAK_BIT_CTRL;
            if (st->command != 0) bits |= MUS_PAK_BIT_CMD;

            int idx = s / 2;
            if (s & 1 || s == pat->num_steps - 1) {
                pack[idx] |= (bits & 0xf);
            } else {
                pack[idx] |= (bits & 0xf) << 4;
            }
        }

        bw_write(&w, pack, pack_len);

        /* Second pass: write the field data */
        for (int s = 0; s < pat->num_steps; ++s) {
            MusStep *st = &pat->step[s];
            int has_vol = (st->volume != MUS_NOTE_NO_VOLUME);
            int has_ctrl = (st->ctrl != 0 || has_vol);

            if (st->note != MUS_NOTE_NONE)
                bw_u8(&w, st->note);
            if (st->instrument != MUS_NOTE_NO_INSTRUMENT)
                bw_u8(&w, st->instrument);
            if (has_ctrl) {
                Uint8 ctrl_byte = (st->ctrl & 7);
                if (has_vol) ctrl_byte |= MUS_PAK_BIT_VOLUME;
                bw_u8(&w, ctrl_byte);
            }
            if (st->command != 0)
                bw_u16(&w, st->command);
            if (has_vol)
                bw_u8(&w, st->volume);
        }

        free(pack);
    }

    /* ---- Wavetable entries (v12+) ---- */
    Uint8 max_wt = (Uint8)song->num_wavetables;
    bw_u8(&w, max_wt);
    for (int i = 0; i < max_wt; ++i) {
        save_wavetable_entry(&w, &wt[i]);
    }
    /* Wavetable names (v26+) */
    for (int i = 0; i < max_wt; ++i) {
        const char *name = (song->wavetable_names && song->wavetable_names[i])
                           ? song->wavetable_names[i] : "";
        Uint8 len = (Uint8)strlen(name);
        bw_u8(&w, len);
        if (len) bw_write(&w, name, len);
    }

    return (int)w.pos;
}

/* ---- Setter functions for editing ---- */

EMSCRIPTEN_KEEPALIVE
int klys_set_pattern_step(int patIdx, int stepIdx, int note, int instrument, int ctrl, int volume, int cmdLo, int cmdHi)
{
    if (!g_song_loaded || patIdx < 0 || patIdx >= g_song.num_patterns) return 0;
    MusPattern *pat = &g_song.pattern[patIdx];
    if (stepIdx < 0 || stepIdx >= pat->num_steps) return 0;

    MusStep *s = &pat->step[stepIdx];
    s->note = (Uint8)note;
    s->instrument = (Uint8)instrument;
    s->ctrl = (Uint8)ctrl;
    s->volume = (Uint8)volume;
    s->command = (Uint16)((cmdHi << 8) | (cmdLo & 0xFF));
    return 1;
}

EMSCRIPTEN_KEEPALIVE
int klys_set_sequence_entry(int chan, int pos, int position, int pattern, int noteOffset)
{
    if (!g_song_loaded || chan < 0 || chan >= g_song.num_channels) return 0;
    if (pos < 0 || pos >= g_song.num_sequences[chan]) return 0;

    MusSeqPattern *seq = &g_song.sequence[chan][pos];
    seq->position = (Uint16)position;
    seq->pattern = (Uint16)pattern;
    seq->note_offset = (Sint8)noteOffset;
    return 1;
}

/*
 * Replace a channel's whole sequence: count entries of 5 bytes, the layout klys_get_sequence_data gives. The player
 * finds its entry again from the first one at the next row, as it does when the song loops.
 */
EMSCRIPTEN_KEEPALIVE
int klys_set_sequence(int chan, const Uint8 *in, int count)
{
    if (!g_song_loaded || chan < 0 || chan >= g_song.num_channels || count < 0 || count > 0xFFFF) return 0;

    MusSeqPattern *seq = malloc((size_t)(count ? count : 1) * sizeof(*seq));
    if (!seq) return 0;
    for (int i = 0; i < count; i++, in += 5) {
        seq[i].position = (Uint16)(in[0] | (in[1] << 8));
        seq[i].pattern = (Uint16)(in[2] | (in[3] << 8));
        seq[i].note_offset = (Sint8)in[4];
        if (seq[i].pattern >= g_song.num_patterns) { free(seq); return 0; }
    }
    free(g_song.sequence[chan]);
    g_song.sequence[chan] = seq;
    g_song.num_sequences[chan] = (Uint16)count;
    g_mus.song_track[chan].sequence_position = 0;
    return 1;
}

/* Rows in the song and the row it goes back to. */
EMSCRIPTEN_KEEPALIVE
int klys_set_song_length(int rows, int loopPoint)
{
    if (!g_song_loaded || rows < 1 || rows > 0xFFFF || loopPoint < 0 || loopPoint >= rows) return 0;
    g_song.song_length = (Uint16)rows;
    g_song.loop_point = (Uint16)loopPoint;
    return 1;
}

/*
 * A running channel took its filter, waveform, envelope and pulse width from the instrument when the note started
 * (mus_trigger_instrument), so an edit to the instrument struct alone is heard only on the next note. Re-apply what
 * the editor can change to every channel (song or audition) that is playing instrument inst, leaving the channel's
 * pitch, volume, gate and program position as they are.
 */
static void refresh_live_channels(const MusInstrument *inst)
{
    for (int c = 0; c < CYD_MAX_CHANNELS; c++) {
        MusChannel *chn = &g_mus.channel[c];
        if (chn->instrument != inst || !(chn->flags & MUS_CHN_PLAYING)) continue;
        CydChannel *cydchn = &g_cyd.channel[c];
        MusTrackStatus *track = &g_mus.song_track[c];

        Uint32 runtime = cydchn->flags & (CYD_CHN_ENABLE_GATE | CYD_CHN_ENABLE_YM_ENV);
        cydchn->flags = (inst->cydflags & ~(Uint32)(CYD_CHN_ENABLE_GATE | CYD_CHN_ENABLE_YM_ENV)) | runtime;
        cydchn->flttype = inst->flttype;
        cydchn->lfsr_type = inst->lfsr_type;
        cydchn->fx_bus = inst->fx_bus;
        if (!(inst->flags & MUS_INST_YM_BUZZ)) {
            cydchn->adsr.a = inst->adsr.a;
            cydchn->adsr.d = inst->adsr.d;
            cydchn->adsr.s = inst->adsr.s;
            cydchn->adsr.r = inst->adsr.r;
        }
        track->filter_cutoff = inst->cutoff;
        track->filter_resonance = inst->resonance;
        cyd_set_filter_coeffs(&g_cyd, cydchn, inst->cutoff, inst->resonance);
        track->pw = inst->pw;
    }
}

EMSCRIPTEN_KEEPALIVE
int klys_set_instrument_param(int idx, int paramId, int value)
{
    if (!g_song_loaded || idx < 0 || idx >= g_song.num_instruments) return 0;
    MusInstrument *inst = &g_song.instrument[idx];

    switch (paramId) {
        case 0: inst->adsr.a = (Uint8)value; break;
        case 1: inst->adsr.d = (Uint8)value; break;
        case 2: inst->adsr.s = (Uint8)value; break;
        case 3: inst->adsr.r = (Uint8)value; break;
        case 4: inst->flags = (Uint32)value; break;
        case 5: inst->cydflags = (Uint32)value; break;
        case 6: inst->base_note = (Uint8)value; break;
        case 7: inst->finetune = (Sint8)value; break;
        case 8: inst->slide_speed = (Uint8)value; break;
        case 9: inst->pw = (Uint16)value; break;
        case 10: inst->volume = (Uint8)value; break;
        case 11: inst->prog_period = (Uint8)value; break;
        case 12: inst->vibrato_speed = (Uint8)value; break;
        case 13: inst->vibrato_depth = (Uint8)value; break;
        case 14: inst->pwm_speed = (Uint8)value; break;
        case 15: inst->pwm_depth = (Uint8)value; break;
        case 16: inst->cutoff = (Uint16)value; break;
        case 17: inst->resonance = (Uint8)value; break;
        case 18: inst->flttype = (Uint8)value; break;
        case 19: inst->fx_bus = (Uint8)value; break;
        case 20: inst->buzz_offset = (Sint16)value; break;
        case 21: inst->ring_mod = (Uint8)value; break;
        case 22: inst->sync_source = (Uint8)value; break;
        case 23: inst->wavetable_entry = (Uint8)value; break;
        case 24: inst->fm_modulation = (Uint8)value; break;
        case 25: inst->fm_feedback = (Uint8)value; break;
        case 26: inst->fm_harmonic = (Uint8)value; break;
        case 27: inst->fm_adsr.a = (Uint8)value; break;
        case 28: inst->fm_adsr.d = (Uint8)value; break;
        case 29: inst->fm_adsr.s = (Uint8)value; break;
        case 30: inst->fm_adsr.r = (Uint8)value; break;
        /* MAXIMIZED — extended fields */
        case 31: inst->ym_env_shape = (Uint8)value; break;
        case 32: inst->vib_shape = (Uint8)value; break;
        case 33: inst->vib_delay = (Uint8)value; break;
        case 34: inst->pwm_shape = (Uint8)value; break;
        case 35: inst->lfsr_type = (Uint8)value; break;
        case 36: inst->fm_flags = (Uint32)value; break;
        case 37: inst->fm_wave = (Uint8)value; break;
        case 38: inst->fm_attack_start = (Uint8)value; break;
        default: return 0;
    }
    refresh_live_channels(inst);
    return 1;
}

EMSCRIPTEN_KEEPALIVE
int klys_set_instrument_name(int idx, const char *name)
{
    if (!g_song_loaded || idx < 0 || idx >= g_song.num_instruments) return 0;
    if (!name) return 0;
    MusInstrument *inst = &g_song.instrument[idx];
    size_t n = strlen(name);
    if (n > MUS_INSTRUMENT_NAME_LEN) n = MUS_INSTRUMENT_NAME_LEN;
    memcpy(inst->name, name, n);
    inst->name[n] = 0;
    return 1;
}

EMSCRIPTEN_KEEPALIVE
void klys_set_channel_gain(int ch, float gain)
{
    extern void cyd_set_channel_gain(int ch, float gain);
    cyd_set_channel_gain(ch, gain);
}

EMSCRIPTEN_KEEPALIVE
int klys_set_instrument_program_step(int idx, int step, int value)
{
    if (!g_song_loaded || idx < 0 || idx >= g_song.num_instruments) return 0;
    if (step < 0 || step >= MUS_PROG_LEN) return 0;
    g_song.instrument[idx].program[step] = (Uint16)value;
    return 1;
}


/* ---- Instrument editor support ---- */

/*
 * Exact inverse of klys_get_instrument_data. Members are read in the same
 * order; a short `len` stops after the last complete member (the program and
 * the name are written only when the buffer holds all of them). Returns the
 * bytes consumed, 0 for a bad index or no song.
 */
static int read_instrument_data(MusInstrument *inst, const void *buf, int len)
{
    if (!inst || !buf || len <= 0) return 0;

    const Uint8 *in = (const Uint8 *)buf;
    int pos = 0;

#define NEED(n) if (pos + (n) > len) return pos
#define RD8(dst)  do { NEED(1); (dst) = in[pos++]; } while (0)
#define RD16(dst) do { NEED(2); (dst) = (Uint16)(in[pos] | (in[pos + 1] << 8)); pos += 2; } while (0)
#define RD32(dst) do { NEED(4); (dst) = (Uint32)in[pos] | ((Uint32)in[pos + 1] << 8) | ((Uint32)in[pos + 2] << 16) | ((Uint32)in[pos + 3] << 24); pos += 4; } while (0)

    RD8(inst->adsr.a); RD8(inst->adsr.d); RD8(inst->adsr.s); RD8(inst->adsr.r);
    RD32(inst->flags);
    RD32(inst->cydflags);
    RD8(inst->base_note);
    { Uint8 v; RD8(v); inst->finetune = (Sint8)v; }
    RD8(inst->slide_speed);
    RD16(inst->pw);
    RD8(inst->volume);
    RD8(inst->prog_period);
    RD8(inst->vibrato_speed);
    RD8(inst->vibrato_depth);
    RD8(inst->pwm_speed);
    RD8(inst->pwm_depth);
    RD16(inst->cutoff);
    RD8(inst->resonance);
    RD8(inst->flttype);
    RD8(inst->ym_env_shape);
    { Uint16 v; RD16(v); inst->buzz_offset = (Sint16)v; }
    RD8(inst->fx_bus);
    RD8(inst->vib_shape);
    RD8(inst->vib_delay);
    RD8(inst->pwm_shape);
    RD8(inst->lfsr_type);
    RD8(inst->wavetable_entry);
    RD8(inst->ring_mod);
    RD8(inst->sync_source);
    RD32(inst->fm_flags);
    RD8(inst->fm_modulation);
    RD8(inst->fm_feedback);
    RD8(inst->fm_wave);
    RD8(inst->fm_harmonic);
    RD8(inst->fm_adsr.a); RD8(inst->fm_adsr.d); RD8(inst->fm_adsr.s); RD8(inst->fm_adsr.r);
    RD8(inst->fm_attack_start);

    if (pos + MUS_PROG_LEN * 2 <= len) {
        for (int i = 0; i < MUS_PROG_LEN; i++) RD16(inst->program[i]);
    } else {
        return pos;
    }

    if (pos + 32 <= len) {
        memcpy(inst->name, in + pos, 32);
        inst->name[MUS_INSTRUMENT_NAME_LEN] = 0;
        pos += 32;
    }

#undef NEED
#undef RD8
#undef RD16
#undef RD32
    return pos;
}

static int set_instrument_data(int idx, const void *buf, int len)
{
    if (!g_song_loaded || idx < 0 || idx >= g_song.num_instruments) return 0;
    return read_instrument_data(&g_song.instrument[idx], buf, len);
}

/*
 * Standalone instruments (a synth instrument that belongs to no klystrack song): one engine-owned instrument value,
 * auditioned on the spare channel whatever song (or none) is loaded. klys_new_song gives the engine an empty song
 * only when none is loaded, so the audition path (decode, tick callback) has something to run on.
 */
/* The index the voice/program reports give the standalone preview instrument (a song's own are 0..126). */
#define KLYS_PREVIEW_INSTRUMENT_INDEX 0xFE
static MusInstrument g_preview_inst;
static int g_preview_inst_set = 0;

EMSCRIPTEN_KEEPALIVE
int klys_new_song(void)
{
    if (!g_initialized) return 0;
    if (g_song_loaded) return 1; /* a real song is loaded: it stays */
    memset(&g_song, 0, sizeof(g_song));
    g_song.num_channels = 4;
    g_song.song_rate = 50;
    g_song.song_speed = 6;
    g_song.song_speed2 = 6;
    keep_start_speed();
    g_song.master_volume = 128;
    g_song.time_signature = 0x0404;
    g_song.sequence_step = 16;
    for (int i = 0; i < MUS_MAX_CHANNELS; i++) g_song.default_volume[i] = MAX_VOLUME;
    g_song_loaded = 1;
    g_song_ended = 0;
    cyd_set_callback(&g_cyd, mus_advance_tick, &g_mus, g_song.song_rate);
    mus_set_song(&g_mus, &g_song, 0);
    g_song_attached = 1;
    g_playing = 0;
    return 1;
}

EMSCRIPTEN_KEEPALIVE
int klys_set_preview_instrument(const void *buf, int len)
{
    if (!g_preview_inst_set) { mus_get_default_instrument(&g_preview_inst); g_preview_inst_set = 1; }
    int n = read_instrument_data(&g_preview_inst, buf, len);
    if (n > 0) refresh_live_channels(&g_preview_inst);
    return n;
}

EMSCRIPTEN_KEEPALIVE
int klys_preview_note_on_data(int note)
{
    if (!g_initialized || !g_song_loaded || !g_preview_inst_set) return 0;
    if (g_song.num_channels > KLYS_PREVIEW_CHANNEL) return 0;
    if (note < 0) note = 0;
    if (note > 95) note = 95;
    g_mus.channel[KLYS_PREVIEW_CHANNEL].volume = MAX_VOLUME;
    mus_trigger_instrument(&g_mus, KLYS_PREVIEW_CHANNEL, &g_preview_inst, (Uint16)(note << 8), -1);
    g_preview = 1;
    return 1;
}

EMSCRIPTEN_KEEPALIVE
int klys_set_instrument_data(int idx, const void *buf, int len)
{
    int n = set_instrument_data(idx, buf, len);
    if (n > 0) refresh_live_channels(&g_song.instrument[idx]);
    return n;
}

EMSCRIPTEN_KEEPALIVE
int klys_get_num_wavetables(void)
{
    if (!g_song_loaded) return 0;
    return g_song.num_wavetables;
}

EMSCRIPTEN_KEEPALIVE
const char *klys_get_wavetable_name(int i)
{
    if (!g_song_loaded || i < 0 || i >= g_song.num_wavetables || !g_song.wavetable_names || !g_song.wavetable_names[i]) return "";
    return g_song.wavetable_names[i];
}

/* out: samples u32, loop_begin u32, loop_end u32, base_note u16, flags u32 (18 bytes, little-endian). */
EMSCRIPTEN_KEEPALIVE
int klys_get_wavetable_info(int i, void *out)
{
    if (!g_song_loaded || i < 0 || i >= g_song.num_wavetables || !out) return 0;
    const CydWavetableEntry *e = &g_cyd.wavetable_entries[i];
    BufWriter w;
    w.buf = (Uint8 *)out;
    w.pos = 0;
    w.cap = 18;
    bw_u32(&w, e->samples);
    bw_u32(&w, e->loop_begin);
    bw_u32(&w, e->loop_end);
    bw_u16(&w, e->base_note);
    bw_u32(&w, e->flags);
    return (int)w.pos;
}

/* Copy up to maxSamples of entry i's 16-bit sample data to out. Returns the number copied. */
EMSCRIPTEN_KEEPALIVE
int klys_get_wavetable_data(int i, Sint16 *out, int maxSamples)
{
    if (!g_song_loaded || i < 0 || i >= g_song.num_wavetables || !out || maxSamples < 0) return 0;
    const CydWavetableEntry *e = &g_cyd.wavetable_entries[i];
    int n = e->data ? (int)e->samples : 0;
    if (n > maxSamples) n = maxSamples;
    if (n > 0) memcpy(out, e->data, (size_t)n * sizeof(Sint16));
    return n;
}

/* A voice reading `e` past its new end would index outside the data: start it over. */
static void clamp_wave_state(CydWaveState *s, Uint32 samples)
{
    if (s->acc / WAVETABLE_RESOLUTION >= (CydWaveAcc)samples) {
        s->acc = 0;
        if (samples == 0) s->playing = false;
    }
}

/*
 * Replace entry i's samples, loop points and loop flags (CYD_WAVE_LOOP | CYD_WAVE_PINGPONG | CYD_WAVE_NO_INTERPOLATION)
 * in the running engine. Voices playing the entry hear it on their next sample; klys_save_song writes it.
 * Returns the sample count stored, or -1.
 */
/* Grow the song's wavetable count to `need` (at most CYD_WAVE_MAX_ENTRIES) so klys_save_song writes entries up to
 * need-1. New entries keep no name. Returns 1 when the count covers need. */
static int grow_wavetables(int need)
{
    if (need > CYD_WAVE_MAX_ENTRIES) return 0;
    if (need <= g_song.num_wavetables) return 1;
    char **names = (char **)realloc(g_song.wavetable_names, (size_t)need * sizeof(char *));
    if (!names) return 0;
    for (int k = g_song.num_wavetables; k < need; k++) names[k] = NULL;
    g_song.wavetable_names = names;
    g_song.num_wavetables = need;
    return 1;
}

EMSCRIPTEN_KEEPALIVE
int klys_set_wavetable_data(int i, const Sint16 *data, int n, int loopBegin, int loopEnd, int flags)
{
    /* Any of the CYD_WAVE_MAX_ENTRIES entries is editable, as in native klystrack; the song's count grows to cover it. */
    if (!g_song_loaded || i < 0 || i >= CYD_WAVE_MAX_ENTRIES || n < 0 || (n > 0 && !data)) return -1;
    if (!grow_wavetables(i + 1)) return -1;
    CydWavetableEntry *e = &g_cyd.wavetable_entries[i];
    /* A never-used entry has rate 0 (plays at frequency 0): give it native klystrack's defaults, 44100 Hz at C-4. */
    if (e->sample_rate == 0) { e->sample_rate = 44100; e->base_note = MIDDLE_C << 8; }
    cyd_wave_entry_init(e, data, (Uint32)n, CYD_WAVE_TYPE_SINT16, 1, 1, 1);
    Uint32 end = loopEnd < 0 ? 0 : (Uint32)loopEnd;
    if (end > e->samples) end = e->samples;
    Uint32 begin = loopBegin < 0 ? 0 : (Uint32)loopBegin;
    if (begin > end) begin = end;
    e->loop_begin = begin;
    e->loop_end = end;
    const Uint32 editable = CYD_WAVE_LOOP | CYD_WAVE_PINGPONG | CYD_WAVE_NO_INTERPOLATION;
    e->flags = (e->flags & ~editable) | ((Uint32)flags & editable);
    for (int c = 0; c < g_cyd.n_channels; c++) {
        CydChannel *chn = &g_cyd.channel[c];
        if (chn->wave_entry == e)
            for (int s = 0; s < CYD_SUB_OSCS; s++) clamp_wave_state(&chn->subosc[s].wave, e->samples);
#ifndef CYD_DISABLE_FM
        if (chn->fm.wave_entry == e) clamp_wave_state(&chn->fm.wave, e->samples);
#endif
    }
    return (int)e->samples;
}

/*
 * Audition: play instrument `inst` on the spare channel (CYD_MAX_CHANNELS-1),
 * which a song with at most 31 channels never uses. Never starts or stops the
 * song. note is the klystrack note number (C-0 = 0). Returns 1 when started.
 */
/*
 * A loaded song is bound to the sequencer and would advance as soon as the engine renders, so an audition with the
 * transport stopped would also play the song. Unbinding it keeps its position and state (only the pointer moves)
 * and the channels still run their instrument programs; binding it again resumes exactly where it was.
 */
/*
 * Start the song at song row `pos`: klystrack's play(from_cursor) (action.c) calls
 * mus_set_song(&mused.mus, &mused.song, mused.current_sequencepos), which resets the
 * channels and the sequencer and plays on from that row, so a note held since an earlier
 * row is silent. Here the song runs unheard from its start to the row (run_to_seek), and
 * every channel is as the song has it there.
 */
EMSCRIPTEN_KEEPALIVE
void klys_set_song_position(int pos)
{
    if (!g_initialized || !g_song_loaded) return;
    if (pos < 0) pos = 0;
    g_song.song_speed = g_start_speed;
    g_song.song_speed2 = g_start_speed2;
    g_song.song_rate = g_start_rate;
    cyd_set_callback_rate(&g_cyd, g_song.song_rate);
    g_seek = pos > 0 && pos < g_song.song_length ? pos : -1;
    mus_set_song(&g_mus, &g_song, (Uint16)(g_seek >= 0 ? 0 : pos));
    g_song_attached = 1;
}

EMSCRIPTEN_KEEPALIVE
void klys_set_song_running(int on)
{
    if (!g_initialized || !g_song_loaded || !g_song_attached) return;
    g_mus.song = on ? &g_song : NULL;
}

EMSCRIPTEN_KEEPALIVE
int klys_preview_note_on(int inst, int note)
{
    if (!g_initialized || !g_song_loaded) return 0;
    if (g_song.num_channels > KLYS_PREVIEW_CHANNEL) return 0;
    if (inst < 0 || inst >= g_song.num_instruments) return 0;
    if (note < 0) note = 0;
    if (note > 95) note = 95;

    /* The song only sets the volume of its own channels (the rest read 0). */
    g_mus.channel[KLYS_PREVIEW_CHANNEL].volume = MAX_VOLUME;
    mus_trigger_instrument(&g_mus, KLYS_PREVIEW_CHANNEL, &g_song.instrument[inst], (Uint16)(note << 8), -1);
    g_preview = 1;
    return 1;
}

EMSCRIPTEN_KEEPALIVE
void klys_preview_note_off(void)
{
    if (!g_initialized || !g_song_loaded) return;
    mus_release(&g_mus, KLYS_PREVIEW_CHANNEL);
}

/*
 * Per channel, 4 bytes: instrument index (0xFF none), program step
 * (program_counter), program tick, running flag. Returns channels written.
 */
EMSCRIPTEN_KEEPALIVE
int klys_get_channel_program(void *out, int maxCh)
{
    if (!g_initialized || !g_song_loaded || !out) return 0;
    int n = maxCh < MUS_MAX_CHANNELS ? maxCh : MUS_MAX_CHANNELS;
    Uint8 *o = (Uint8 *)out;
    for (int c = 0; c < n; c++) {
        const MusChannel *chn = &g_mus.channel[c];
        int isPrev = chn->instrument == &g_preview_inst;
        int ix = isPrev ? KLYS_PREVIEW_INSTRUMENT_INDEX : chn->instrument ? (int)(chn->instrument - g_song.instrument) : -1;
        int ok = isPrev || (ix >= 0 && ix < g_song.num_instruments);
        o[0] = ok ? (Uint8)ix : 0xFF;
        o[1] = ok ? chn->program_counter : 0;
        o[2] = ok ? chn->program_tick : 0;
        o[3] = (ok && (chn->flags & MUS_CHN_PROGRAM_RUNNING)) ? 1 : 0;
        o += 4;
    }
    return n;
}

/*
 * Live voice state per channel, 16 bytes each (little endian), for editor markers:
 *   0      instrument index playing on the channel (0xFF none)
 *   1      volume envelope stage: 0 attack, 1 decay, 2 sustain, 3 release, 4 off (cyd ATTACK..DONE)
 *   2..3   u16 volume envelope level, 0..65535 = 0..1 (cyd 24-bit envelope >> 8; 0 under YM envelope mode,
 *          which has no linear level)
 *   4..5   u16 effective filter cutoff 0..2047 (track_status->filter_cutoff, after program and envelope)
 *   6..7   u16 pulse width 0..2047 (cyd channel pw, after program and PWM)
 *   8..11  u32 ticks since the note was triggered (current_tick)
 *   12..13 u16 tick rate in Hz (song_rate), so elapsed seconds = ticks / rate
 *   14     filter resonance 0..3
 *   15     1 when the cyd channel is running (not stage off)
 * Returns channels written (channel 31 is the audition channel).
 */
EMSCRIPTEN_KEEPALIVE
int klys_get_channel_voice(void *out, int maxCh)
{
    if (!g_initialized || !g_song_loaded || !out) return 0;
    int n = maxCh < MUS_MAX_CHANNELS ? maxCh : MUS_MAX_CHANNELS;
    Uint8 *o = (Uint8 *)out;
    for (int c = 0; c < n; c++) {
        const MusChannel *chn = &g_mus.channel[c];
        const CydChannel *cc = &g_cyd.channel[c];
        const MusTrackStatus *ts = &g_mus.song_track[c];
        int isPrev = chn->instrument == &g_preview_inst;
        int ix = isPrev ? KLYS_PREVIEW_INSTRUMENT_INDEX : chn->instrument ? (int)(chn->instrument - g_song.instrument) : -1;
        int ok = isPrev || (ix >= 0 && ix < g_song.num_instruments);
        Uint32 env = cc->adsr.envelope;
        Uint32 lvl = (cc->flags & CYD_CHN_ENABLE_YM_ENV) ? 0 : (env >> 8);
        if (lvl > 0xFFFF) lvl = 0xFFFF;
        Uint16 cut = ts->filter_cutoff > 2047 ? 2047 : ts->filter_cutoff;
        Uint16 rate = g_song.song_rate;
        memset(o, 0, 16);
        o[0] = ok ? (Uint8)ix : 0xFF;
        if (ok) {
            o[1] = cc->adsr.envelope_state;
            o[2] = lvl & 0xFF; o[3] = (lvl >> 8) & 0xFF;
            o[4] = cut & 0xFF; o[5] = (cut >> 8) & 0xFF;
            o[6] = cc->pw & 0xFF; o[7] = (cc->pw >> 8) & 0xFF;
            o[8] = chn->current_tick & 0xFF; o[9] = (chn->current_tick >> 8) & 0xFF;
            o[10] = (chn->current_tick >> 16) & 0xFF; o[11] = (chn->current_tick >> 24) & 0xFF;
            o[12] = rate & 0xFF; o[13] = (rate >> 8) & 0xFF;
            o[14] = ts->filter_resonance;
            o[15] = cc->adsr.envelope_state != DONE;
        }
        o += 16;
    }
    return n;
}

/* ---- Instrument slots and single-instrument files (.ki), as native klystrack allows ---- */

/* Resize the song's instrument table to n slots (1..KLYS_MAX_SLOTS). New slots get klystrack's default
 * instrument; channels playing a removed slot are cut. Channel instrument pointers are rebased because the
 * table moves on realloc. Pattern steps that name a slot past the end are ignored by the engine. */
#define KLYS_MAX_SLOTS 127
EMSCRIPTEN_KEEPALIVE
int klys_set_num_instruments(int n)
{
    if (!g_song_loaded || n < 1 || n > KLYS_MAX_SLOTS) return 0;
    int old = g_song.num_instruments;
    if (n == old) return n;
    int chnIdx[CYD_MAX_CHANNELS];
    for (int c = 0; c < CYD_MAX_CHANNELS; c++) {
        const MusInstrument *ci = g_mus.channel[c].instrument;
        chnIdx[c] = (ci && g_song.instrument && ci >= g_song.instrument && ci < g_song.instrument + old)
                    ? (int)(ci - g_song.instrument) : -1;
    }
    MusInstrument *t = (MusInstrument *)realloc(g_song.instrument, (size_t)n * sizeof(MusInstrument));
    if (!t) return 0;
    g_song.instrument = t;
    for (int i = old; i < n; i++) mus_get_default_instrument(&t[i]);
    g_song.num_instruments = (Uint8)n;
    for (int c = 0; c < CYD_MAX_CHANNELS; c++) {
        if (chnIdx[c] < 0) continue;
        if (chnIdx[c] < n) {
            g_mus.channel[c].instrument = &t[chnIdx[c]];
        } else {
            g_mus.channel[c].instrument = NULL;
            g_mus.channel[c].flags &= ~MUS_CHN_PLAYING;
            g_cyd.channel[c].flags &= ~CYD_CHN_ENABLE_GATE;
        }
    }
    return n;
}

/* Load a klystrack .ki file into slot idx through klystrack's own loader. An embedded wave goes into the first
 * free wavetable entry (as native klystrack does); the song's wavetable count grows to cover it. Returns 1/0. */
EMSCRIPTEN_KEEPALIVE
int klys_load_instrument_file(int idx, const void *buf, int len)
{
    if (!g_song_loaded || idx < 0 || idx >= g_song.num_instruments || !buf || len < 9) return 0;
    MusInstrument tmp;
    mus_get_default_instrument(&tmp);
    RWops *rw = RWFromMem(buf, (Uint32)len);
    if (!rw) return 0;
    int ok = mus_load_instrument_RW2(rw, &tmp, g_cyd.wavetable_entries);
    rw->close(rw);
    if (!ok) return 0;
    g_song.instrument[idx] = tmp;
    if (tmp.wavetable_entry < CYD_WAVE_MAX_ENTRIES && g_cyd.wavetable_entries[tmp.wavetable_entry].samples > 0)
        grow_wavetables(tmp.wavetable_entry + 1);
    if (tmp.fm_wave < CYD_WAVE_MAX_ENTRIES && g_cyd.wavetable_entries[tmp.fm_wave].samples > 0)
        grow_wavetables(tmp.fm_wave + 1);
    refresh_live_channels(&g_song.instrument[idx]);
    return 1;
}

/* Write slot idx as a klystrack .ki file: "cyd!inst", version, the instrument record, then its wave(s)
 * embedded (wavetable_entry 0xff, fm_wave 0xff or 0xfe for "same wave") so the file stands alone.
 * Returns bytes written, or the size needed when out is NULL / too small. */
EMSCRIPTEN_KEEPALIVE
int klys_save_instrument_file(int idx, Uint8 *out, int maxBytes)
{
    if (!g_song_loaded || idx < 0 || idx >= g_song.num_instruments) return 0;
    MusInstrument inst = g_song.instrument[idx];
    const CydWavetableEntry *wave = NULL, *fmWave = NULL;
    if (inst.wavetable_entry < CYD_WAVE_MAX_ENTRIES && g_cyd.wavetable_entries[inst.wavetable_entry].samples > 0) {
        wave = &g_cyd.wavetable_entries[inst.wavetable_entry];
    }
    Uint8 origWave = inst.wavetable_entry;
    if (wave) inst.wavetable_entry = 0xff;
    if (wave && inst.fm_wave == origWave) {
        inst.fm_wave = 0xfe;
    } else if (inst.fm_wave < CYD_WAVE_MAX_ENTRIES && g_cyd.wavetable_entries[inst.fm_wave].samples > 0) {
        fmWave = &g_cyd.wavetable_entries[inst.fm_wave];
        inst.fm_wave = 0xff;
    }
    BufWriter w = { out, 0, out ? (Uint32)maxBytes : 0 };
    bw_write(&w, MUS_INST_SIG, 8);
    bw_u8(&w, MUS_VERSION);
    save_instrument(&w, &inst);
    if (wave) save_wavetable_entry(&w, wave);
    if (fmWave) save_wavetable_entry(&w, fmWave);
    return (int)w.pos;
}
