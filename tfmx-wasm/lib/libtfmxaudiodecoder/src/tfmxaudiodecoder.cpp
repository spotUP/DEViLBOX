// C language wrapper library for TFMX & FC audio decoder library

// This program is free software; you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation; either version 2 of the License, or
// (at your option) any later version.
//
// This program is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU General Public License for more details.
//
// You should have received a copy of the GNU General Public License along
// with this program; if not, see <https://www.gnu.org/licenses/>.

#include "tfmxaudiodecoder.h"
#include "DecoderProxy.h"
#include "LamePaulaMixer.h"

#define TFMX_DECLARE_DECODER \
    tfmxdec *p = static_cast<tfmxdec*>(decoder)

struct tfmxdec {
    tfmxaudiodecoder::DecoderProxy dec;
    tfmxaudiodecoder::LamePaulaMixer mixer;
};

void* tfmxdec_new() {
    tfmxdec *p = new tfmxdec;
    p->dec.setMixer(&p->mixer);
    return (void*)p;
}

void tfmxdec_delete(void* decoder) {
    TFMX_DECLARE_DECODER;
    delete p;
}

void tfmxdec_set_path(void* decoder, const char* path) {
    TFMX_DECLARE_DECODER;
    p->dec.setPath(path);
}

int tfmxdec_detect(void* decoder, void* buffer, uint32_t length) {
    TFMX_DECLARE_DECODER;
    return p->dec.maybeOurs(buffer,length);
}

int tfmxdec_init(void* decoder, void* buffer, uint32_t length, int songNumber) {
    TFMX_DECLARE_DECODER;
    return p->dec.init(buffer,length,songNumber);
}

int tfmxdec_reinit(void* decoder, int songNumber) {
    TFMX_DECLARE_DECODER;
    return p->dec.reinit(songNumber);
}

void tfmxdec_seek(void* decoder, int32_t ms) {
    TFMX_DECLARE_DECODER;
    p->dec.seek(ms);
}

void tfmxdec_mixer_init(void* decoder, int frequency, int precision, int channels, int zero, int panning) {
    TFMX_DECLARE_DECODER;
    p->mixer.init(frequency,precision,channels,zero,panning);
}

void tfmxdec_buffer_fill(void* decoder, void* buffer, uint32_t length) {
    TFMX_DECLARE_DECODER;
    p->dec.mixerFillBuffer(buffer,length);
}

int tfmxdec_song_end(void* decoder) {
    TFMX_DECLARE_DECODER;
    return p->dec.getSongEndFlag();
}

uint32_t tfmxdec_duration(void* decoder) {
    TFMX_DECLARE_DECODER;
    return p->dec.getDuration();
}

const char* tfmxdec_format_id(void* decoder) {
    TFMX_DECLARE_DECODER;
    return p->dec.getFormatID();
}

const char* tfmxdec_format_name(void* decoder) {
    TFMX_DECLARE_DECODER;
    return p->dec.getFormatName();
}

int tfmxdec_songs(void* decoder) {
    TFMX_DECLARE_DECODER;
    return p->dec.getSongs();
}

void tfmxdec_end_shorts(void* decoder, int flag, int secs) {
    TFMX_DECLARE_DECODER;
    p->dec.endShorts(flag,secs);
}

void tfmxdec_set_loop_mode(void* decoder, int flag) {
    TFMX_DECLARE_DECODER;
    p->dec.setLoopMode(flag);
}

int tfmxdec_voices(void* decoder) {
    TFMX_DECLARE_DECODER;
    return p->dec.getVoices();
}

int tfmxdec_scope_channels(void* decoder) {
    TFMX_DECLARE_DECODER;
    return p->dec.getScopeChannels();
}

int tfmxdec_voice_channel(void* decoder, unsigned int voice) {
    TFMX_DECLARE_DECODER;
    return p->dec.getVoiceChannel((ubyte)voice);
}

const char* tfmxdec_get_name(void* decoder) {
    TFMX_DECLARE_DECODER;
    return p->dec.getInfoString("name");
}

const char* tfmxdec_get_artist(void* decoder) {
    TFMX_DECLARE_DECODER;
    return p->dec.getInfoString("artist");
}

const char* tfmxdec_get_title(void* decoder) {
    TFMX_DECLARE_DECODER;
    return p->dec.getInfoString("title");
}

const char* tfmxdec_get_game(void* decoder) {
    TFMX_DECLARE_DECODER;
    return p->dec.getInfoString("game");
}

void tfmxdec_mute_voice(void* decoder, bool mute, unsigned int voice) {
    TFMX_DECLARE_DECODER;
    p->mixer.mute(voice,mute);
}

void tfmxdec_isolate_voices(void* decoder, uint32_t mask) {
    TFMX_DECLARE_DECODER;
    p->mixer.setIsolateMask(mask);
}

uint16_t tfmxdec_get_voice_volume(void* decoder, unsigned int voice) {
    TFMX_DECLARE_DECODER;
    if ( !p->mixer.isMuted(voice) ) {
        return (p->mixer.getVoice(voice)->paula.volume/64.0)*100;
    }
    else {
        return 0;
    }
}

uint32_t tfmxdec_voice_note_starts(void* decoder, unsigned int voice) {
    TFMX_DECLARE_DECODER;
    tfmxaudiodecoder::PaulaVoice* v = p->mixer.getVoice(voice);
    return v ? v->noteStarts : 0;
}

int tfmxdec_load(void* decoder, const char* path, int songNumber) {
    TFMX_DECLARE_DECODER;
    return p->dec.load( path, songNumber );
}

void tfmxdec_set_filtering(void* decoder, int flag) {
    TFMX_DECLARE_DECODER;
    p->mixer.setFiltering(flag);
}

void tfmxdec_set_scope_capture(void* decoder, int16_t* buf, uint32_t capacity) {
    TFMX_DECLARE_DECODER;
    p->mixer.setScopeCapture(buf, capacity);
}

void tfmxdec_set_instrument_capture(void* decoder, uint8_t* buf, const uint8_t* isolated) {
    TFMX_DECLARE_DECODER;
    p->mixer.setInstrumentCapture(buf, isolated);
}

int tfmxdec_get_play_position(void* decoder, int32_t* step, uint32_t* offset, int32_t* wait) {
    TFMX_DECLARE_DECODER;
    int s = 0, w = -1; udword o = 0;
    if (!p->dec.getPlayPosition(s, o, w)) return 0;
    *step = s; *offset = o; *wait = w;
    return 1;
}

int tfmxdec_get_track_positions(void* decoder, int32_t* step, int32_t* out, int maxTracks) {
    TFMX_DECLARE_DECODER;
    int s = 0;
    const int n = p->dec.getTrackPositions(s, out, maxTracks);
    if (n > 0) *step = s;
    return n;
}

int tfmxdec_get_tick_clock(void* decoder, int32_t* out) {
    TFMX_DECLARE_DECODER;
    int into = 0, per = 0;
    const double perRun = p->mixer.samplesPerRun();
    if (!p->dec.getTickClock(into, per) || per <= 0 || perRun <= 0) return 0;
    double sinceRun = perRun - p->mixer.samplesToNextRun();
    if (sinceRun < 0) sinceRun = 0;
    double phase = (into + sinceRun / perRun) / per;
    if (phase > 1) phase = 1;
    out[0] = (int32_t)(phase * 65535.0);
    out[1] = (int32_t)(perRun * per * 256.0);
    return 1;
}

int tfmxdec_walk_enable(void* decoder, int on) {
    TFMX_DECLARE_DECODER;
    return p->dec.walkEnable(on != 0) ? 1 : 0;
}

void tfmxdec_walk_run(void* decoder, int ticks) {
    TFMX_DECLARE_DECODER;
    for (int i = 0; i < ticks; i++) p->dec.run();
}

int tfmxdec_walk_count(void* decoder) {
    TFMX_DECLARE_DECODER;
    return p->dec.walkCount();
}

const int32_t* tfmxdec_walk_data(void* decoder) {
    TFMX_DECLARE_DECODER;
    return (const int32_t*)p->dec.walkData();
}

void tfmxdec_preview_macro(void* decoder, int macroIdx, int note,
                           int volume, int channel) {
    TFMX_DECLARE_DECODER;
    p->dec.previewMacro(macroIdx, note, volume, channel);
}

void tfmxdec_set_preview_only(void* decoder, int on) {
    TFMX_DECLARE_DECODER;
    p->dec.setPreviewOnly(on != 0);
}

void tfmxdec_preview_stop(void* decoder, int release) {
    TFMX_DECLARE_DECODER;
    p->dec.previewStop(release != 0);
}
