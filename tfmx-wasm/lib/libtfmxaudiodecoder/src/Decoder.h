// TFMX audio decoder library by Michael Schwendt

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

#ifndef DECODER_H
#define DECODER_H

#include <string>

#include "MyTypes.h"

namespace tfmxaudiodecoder {

class PaulaVoice;

class Decoder {
public:
    Decoder();
    virtual ~Decoder() { };

    virtual void setPath(std::string pathArg);

    virtual bool init(void*, udword, int) { return false; }
    virtual bool detect(void*, udword) { return false; }
    virtual void restart() { }
    virtual void setPaulaVoice(ubyte,PaulaVoice*) { }
    virtual int run() { return 20; }
    virtual void seek(sdword);

    /**
     * DEViLBOX extension: trigger a single instrument macro for editor
     * preview. Default implementation is a no-op so non-TFMX decoders
     * (FC, Hippel CoSo, etc.) ignore it gracefully. TFMXDecoder overrides
     * to set up cmd.aa/bb/cd/ee and call its private noteCmd path.
     */
    virtual void previewMacro(int /*macroIdx*/, int /*note*/,
                              int /*volume*/, int /*channel*/) { }

    /**
     * DEViLBOX extension: a keyboard decoder runs only what previewMacro starts. Its sequencer is off
     * (the song never plays). previewStop(false) silences every voice; previewStop(true) is the replayer's key-up:
     * a voice plays its release, and is silenced only once its macro would ring for ever. No-ops for non-TFMX decoders.
     */
    virtual void setPreviewOnly(bool /*on*/) { }
    virtual void previewStop(bool /*release*/) { }

    /**
     * DEViLBOX extension: where voice 0 is reading. `step` counts track
     * steps from the song's first; `offset` is the module-file offset of the
     * next pattern byte the voice reads. False when the decoder cannot say.
     */
    virtual bool getPlayPosition(int& /*step*/, udword& /*offset*/, int& /*wait*/) { return false; }
    /** DEViLBOX extension: every track's pattern position, out[2t] = mdat offset of the command track t is on
     *  (-1: the track plays no pattern), out[2t+1] = ticks it still waits there. Returns the track count, 0 for none. */
    virtual int getTrackPositions(int& /*step*/, int* /*out*/, int /*maxTracks*/) { return 0; }
    /** DEViLBOX extension: the pattern tick clock. A pattern tick (one count of a track's wait) takes runsPerTick
     *  run() calls; runsInto of them have passed since the tick the track positions belong to. false: not reported. */
    virtual bool getTickClock(int& /*runsInto*/, int& /*runsPerTick*/) { return false; }

    /**
     * DEViLBOX extension: the walk. While on, a decoder that supports it
     * records every track-step load and every pattern row a voice reads, with
     * the tick (run() calls since the walk was switched on) it happened on.
     * walkEnable(true) clears the record. Records are walkRecordInts() ints
     * each: tick, kind (0 step load, 1 row read), voice, step (counted from
     * the song's first), then kind-specific fields (see HippelDecoder.cpp).
     */
    virtual bool walkEnable(bool /*on*/) { return false; }
    virtual int walkCount() { return 0; }
    virtual const int* walkData() { return 0; }
    
    virtual ubyte getVoices() { return 0; }

    /**
     * DEViLBOX extension: the editor-grid channels a song lays out, one
     * oscilloscope each, and the channel that voice v plays for right now
     * (-1 for none). By default a channel is a voice. TFMX keeps voice =
     * channel and only widens the count to its 8 grid columns.
     */
    virtual int getScopeChannels() { return getVoices(); }
    virtual int getVoiceChannel(ubyte v) { return v; }
    virtual int getSongs() { return 0; }

    const std::string getFormatName() { return formatName; }
    const std::string getFormatID() { return formatID; }
    const char* getInfoString(const std::string which);
    udword getDuration() { return duration; }
    bool getSongEndFlag() { return songEnd; }
    void setLoopMode(bool x) { loopMode = x; }
    void setSongEndFlag(bool x) { songEnd = x; }
    udword getRate() { return rate; }

protected:
    void setRate(udword);  // [Hz] *256
    void setBPM(uword);

    static const std::string UNKNOWN_FORMAT_ID;
        
    std::string formatID;
    std::string formatName;
    std::string author, title, game, name;

    std::string path;

    bool songEnd, loopMode;
    udword duration;
    udword rate;
    udword tickFP, tickFPadd;
};

}  // namespace

#endif  // DECODER_H
