/* C language wrapper library for TFMX & FC audio decoder library
 *
 * This program is free software; you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation; either version 2 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License along
 * with this program; if not, see <https://www.gnu.org/licenses/>.
 */
#ifndef TFMXAUDIODECODER_H
#define TFMXAUDIODECODER_H

/* If filtering input files by PC-style file name extension,
 * the commonly used extensions are:
 *
 *     .tfx, .tfm, .mdat, .tfmx
 *     .hip, .hipc, .hip7, .mcmd
 *     .fc, .fc3, .fc4, .fc13, .fc14, .smod
 *
 * Some module collections have kept the original file naming style
 * of TFMX files with AmigaDOS, which didn't use PC-style file name
 * extensions (except for special icon files ending with ".info").
 * Such files may start with
 *
 *     mdat.
 *
 * with the corresponding sample data file starting with "smpl.".
 * Renaming such files is highly recommended, because many file explorers
 * only support filtering/sorting by file name extension.
 */

#define TFMXAUDIODECODER_VERSION 010002

#ifdef __cplusplus
extern "C" {
#endif

    #include <stdint.h>
    
    /* Return ptr to new decoder object. */
    void* tfmxdec_new();

    /* Delete decoder object. */
    void tfmxdec_delete(void* decoder);

    /* Set the path to the local input file.
       If not providing this, the library cannot load multi-file formats. */
    void tfmxdec_set_path(void* decoder, const char*);
    
    /* Initialize decoder with input data from a memory buffer.
       Input buffer may be freed as buffer contents get copied.
       Song numbers start at 0.
       Returns: boolean integer 1 = success, 0 = failure */
    int tfmxdec_init(void* decoder, void* buffer, uint32_t length, int songNumber);

    /* With an already initialized decoder, this can be called
       to init a different song or reinit the current song.
       Song numbers start at 0. Current is < 0.
       Returns: boolean integer 1 = success, 0 = failure */
    int tfmxdec_reinit(void* decoder, int songNumber);

    /* Initialize decoder's audio sample mixer.
       frequency : output sample frequency
       precision : bits per sample
       channels : 1=mono, 2=stereo
       zero : value of silent output sample
              (e.g. 0x80 for unsigned 8-bit, 0x0000 for signed 16-bit)
       panning : 100 to 0, default = 75
                 100=full stereo, 50=middle, 0=mirrored full stereo */
    void tfmxdec_mixer_init(void* decoder, int frequency, int precision,
                            int channels, int zero, int panning);

    /* If planning to ignore a song's end as to loop to the beginning,
       call this with 1 = true. */
    void tfmxdec_set_loop_mode(void* decoder, int flag);

    /* Return 1 (true) if song end has been reached, else 0 (false). */
    int tfmxdec_song_end(void* decoder);

    /* Only to be called after initialization.
       Return number of songs. */
    int tfmxdec_songs(void* decoder);
    
    /* Return duration of initialized song in milli-seconds [ms]. */
    uint32_t tfmxdec_duration(void* decoder);

    /* Set an initialized decoder's play position in milli-seconds [ms]. */
    void tfmxdec_seek(void* decoder, int32_t ms);

    /* DEViLBOX extension: voice 0's track step (from the song's first) and
     * the module-file offset of its next pattern byte. Returns 0 when the
     * decoder cannot report one. */
    int tfmxdec_get_play_position(void* decoder, int32_t* step, uint32_t* offset, int32_t* wait);
    /* DEViLBOX extension: every track's pattern position (Decoder::getTrackPositions); returns the track count. */
    int tfmxdec_get_track_positions(void* decoder, int32_t* step, int32_t* out, int maxTracks);
    /* DEViLBOX extension: the pattern tick clock at the last sample rendered. out[0] = how far the running pattern
     * tick has played, 0..65535 (65536 = the whole tick); out[1] = one pattern tick in output samples, times 256.
     * Returns 0 when the decoder does not report it. */
    int tfmxdec_get_tick_clock(void* decoder, int32_t* out);

    /* DEViLBOX extension: the walk (see Decoder.h). Enable clears the record;
     * count is in records of 10 int32; data points at the first. Hippel
     * TFMX 4V and 7V only. */
    int tfmxdec_walk_enable(void* decoder, int on);
    void tfmxdec_walk_run(void* decoder, int ticks);  /* run the sequencer for `ticks` ticks, no audio */
    int tfmxdec_walk_count(void* decoder);
    const int32_t* tfmxdec_walk_data(void* decoder);

    /* DEViLBOX extension: capture each voice's output into `buf` (voice v at
     * buf + v*capacity, up to `capacity` samples per buffer_fill call, 16-bit
     * stereo mixing only). NULL disables. */
    void tfmxdec_set_scope_capture(void* decoder, int16_t* buf, uint32_t capacity);
    /* DEViLBOX extension: the instrument (TFMX macro, 255 unknown) of each captured sample, laid out as the scope
       capture; and 256 flags per voice for the instruments left out of the mix (read by tfmxdec_isolate_voices). */
    void tfmxdec_set_instrument_capture(void* decoder, uint8_t* buf, const uint8_t* isolated);

    /* Return short C-string identifying the detected input data format. */
    const char* tfmxdec_format_id(void* decoder);
    
    /* Return C-string describing the detected input data format. */
    const char* tfmxdec_format_name(void* decoder);

    /* Fill output sample buffer. */
    void tfmxdec_buffer_fill(void* decoder, void* buffer, uint32_t length);

    /* Whether to end short tracks/subsongs immediately,
       if they are shorter than N seconds.
       Default: false */
    void tfmxdec_end_shorts(void* decoder, int flag, int secs);

    /* Optional!
       Apply input format header check to a memory buffer containing
       at least 0xb80 bytes (= HippelDecoder::TFMX_PROBE_SIZE).
       With a minimum of 5 bytes it can detect only some raw modules with
       a tag at the very beginning. And full init may reject such data
       later, if taking a closer look.
       Returns: boolean integer 1 = recognized data, 0 = unknown data */
    int tfmxdec_detect(void* decoder, void* buffer, uint32_t length);

    /* Like _init but with local file. */
    int tfmxdec_load(void* decoder, const char* path, int songNumber);

    /* Since most modules in these formats don't store a title/name internally,
       this helper function contructs a name from the filename. */
    const char* tfmxdec_get_name(void* decoder);
    
    /* Not that useful, but some TFMX-MOD files provide content for them. */
    const char* tfmxdec_get_artist(void* decoder);
    const char* tfmxdec_get_title(void* decoder);
    const char* tfmxdec_get_game(void* decoder);

    /* Only to be called after initialization.
       Return number of voices. */
    int tfmxdec_voices(void* decoder);

    /* DEViLBOX extension: the editor-grid channels (one scope each), and the
       channel voice `voice` plays for right now, -1 for none. */
    int tfmxdec_scope_channels(void* decoder);
    int tfmxdec_voice_channel(void* decoder, unsigned int voice);
    
    /* With the number of voices retrieved via tfmxdec_get_voices,
       use this to mute/unmute individual voices. */
    void tfmxdec_mute_voice(void* decoder, bool mute, unsigned int voice);
    /* DEViLBOX extension: voices in mask leave the mix, keep their scope capture. */
    void tfmxdec_isolate_voices(void* decoder, uint32_t mask);

    /* Returns: 0 to 100 */
    unsigned short int tfmxdec_get_voice_volume(void* decoder, unsigned int voice);
    /* DEViLBOX extension: the voice's note starts so far (its DMA-on count). */
    uint32_t tfmxdec_voice_note_starts(void* decoder, unsigned int voice);

    /* Not recommended and ought not be on by default, because Paula's
       external low-pass filter is applied to the whole output and creates
       an overall muffled sound, which had most users of Amiga looking into
       ways how to disable the filtering.
       Default: off = 0, set flag to 1 = on. */
    void tfmxdec_set_filtering(void* decoder, int flag);

    /* DEViLBOX extension: trigger an instrument macro on a chosen voice for
     * editor preview/audition. The macro is set up exactly as if the
     * sequencer had played a "note" command at that pattern row, then
     * processed by the regular tick loop on subsequent buffer fills.
     *
     *   macroIdx: 0..127  instrument macro index
     *   note:     0..63   TFMX note value
     *   volume:   0..15   relative volume (high nibble of cmd.cd)
     *   channel:  0..7    voice index (mapped via channelToVoiceMap)
     *
     * No-op for non-TFMX (Hippel etc.) decoders.
     */
    void tfmxdec_preview_macro(void* decoder, int macroIdx, int note,
                               int volume, int channel);

    /* DEViLBOX extension: a keyboard decoder - the sequencer never steps (the song does not play), only
     * tfmxdec_preview_macro voices sound; tfmxdec_preview_stop silences them at once (release 0) or gives them the replayer's key-up (release 1). */
    void tfmxdec_set_preview_only(void* decoder, int on);
    void tfmxdec_preview_stop(void* decoder, int release);

#ifdef __cplusplus
}
#endif

#endif  /* TFMXAUDIODECODER_H */
