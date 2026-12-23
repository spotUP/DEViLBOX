// Simple AMIGA Paula Audio channel mixer -- Copyright (C) Michael Schwendt

// This program is free software; you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation; either version 2 of the License, or
// (at your option) any later version.

#ifndef LAMEPAULAMIXER_H
#define LAMEPAULAMIXER_H

#include "PaulaVoice.h"
#include "Filter.h"

namespace tfmxaudiodecoder {

class LamePaulaVoice;
class Decoder;

// We feed audio output "channels" with data from input "voices".
// So, Paula's channels are called voices within the mixer code.

class LamePaulaMixer
{
 public:
    LamePaulaMixer();
    ~LamePaulaMixer();
    void init(udword freq, ubyte bits, ubyte channels, uword zero, ubyte panning);
    void init(Decoder* decoder);

    void setPanning(int);
    void setFiltering(int);
    
    void mute(ubyte voice, bool);
    bool isMuted(ubyte voice);
    // DEViLBOX extension: voices in `mask` leave the mix but keep their scope capture (master-effect isolation slots).
    void setIsolateMask(udword mask);

    void fillBuffer(void* buffer, udword bufferLen, Decoder *decoder);
    void drain();

    PaulaVoice* getVoice(ubyte);

    /**
     * DEViLBOX extension: capture each voice's output (after its volume,
     * before panning and filtering) into `buf`, `capacity` samples per voice,
     * voice v at buf + v*capacity. Each fillBuffer call starts over at 0 and
     * stops at `capacity`. Null disables it.
     */
    void setScopeCapture(sword* buf, udword capacity);

    /**
     * DEViLBOX extension: beside the scope capture (same layout and capacity), the instrument each sample
     * belongs to; and the instruments left out of the mix, 256 flags per voice, voice v at isolated + v*256.
     * The flags are read on the next setIsolateMask or tick.
     */
    void setInstrumentCapture(ubyte* buf, const ubyte* isolated);

    /** DEViLBOX extension: output samples until the next Decoder::run(), and the samples between two runs. */
    udword samplesToNextRun() const { return toFill; }
    double samplesPerRun() const { return samples + samplesPnt / 65536.0; }

 protected:
    void initVoice(ubyte num);
    void initMixTables();
    void end();
    void updatePeriods();
    void updateRate(udword);
    void updateVoiceVolume();
    ubyte getSample_7V();

    sword* scopeBuf = nullptr;
    ubyte* instrumentBuf = nullptr;
    const ubyte* isolatedInstruments = nullptr;
    udword scopeCapacity = 0;
    udword scopePos = 0;     // samples captured so far in this fillBuffer call
    udword scopeAt = 0;      // index of the sample being mixed, for getSample_7V
    void scopeWrite(ubyte v, udword at, ubyte sam) {
        if (scopeBuf && at < scopeCapacity)
            scopeBuf[v*scopeCapacity + at] = (sword)((sbyte)sam * scopeVol[v] * 4);
        if (instrumentBuf && at < scopeCapacity)
            instrumentBuf[v*scopeCapacity + at] = scopeInstrument[v];
    }

    void* (LamePaulaMixer::*mFillFunc)(void*, udword);

    void* fill8bitMono(void*, udword);
    void* fill8bitStereoPanning(void*, udword);
    void* fill16bitMono(void*, udword);
    void* fill16bitStereoPanning(void*, udword);

    static const ubyte MAX_VOICES = 8;
    
    LamePaulaVoice* pVoice[MAX_VOICES];
    ubyte voiceVol[MAX_VOICES];   // in the mix: 0 while muted or isolated
    ubyte scopeVol[MAX_VOICES];   // in the scope capture: 0 only while muted
    ubyte scopeInstrument[MAX_VOICES] = {};  // latched with the volumes, so capture and mix change on one sample
    udword isolateMask = 0;
    bool muted[MAX_VOICES];

    ubyte voices, channels;
    int panning;
    
    // Mapping of input voices to stereo output channels.
    enum VoicePos {
        LEFT,
        RIGHT
    };
    // Paula voices 0 and 3 are connected to left output, 1 and 2 to right output.
    VoicePos panningPos[MAX_VOICES] = {
        LEFT, RIGHT, RIGHT, LEFT,
        LEFT, LEFT, LEFT
    };

    udword pcmFreq;
    ubyte bitsPerSample;

    static const udword AMIGA_CLOCK_PAL = 3546895;
    static const udword AMIGA_CLOCK_NTSC = 3579546;
    const udword AMIGA_CLOCK;

    udword playerRate;

    sbyte mix8vol[(64+1)*256];
    ubyte clipping4[4*256];

    sbyte mix8mono[(64+1)*256];
    sbyte mix8right[(64+1)*256];
    sbyte mix8left[(64+1)*256];
    
    sword mix16mono[(64+1)*256];
    sword mix16right[(64+1)*256];
    sword mix16left[(64+1)*256];

    ubyte zero8bit;   // ``zero''-sample
    uword zero16bit;  // either signed or unsigned
    
    ubyte bufferScale;
    
    udword samplesAdd;
    udword samplesPnt;
    uword samples, samplesOrg;

    udword toFill;
    
    ubyte emptySample[4];

    float basePeriod;

    float f1C, f1Ci;
    sword f1LastLw, f1LastRw;
    sbyte f1LastLb, f1LastRb;

    bool lowpass2;
    Filter f2L, f2R;
};

}  // namespace

#endif  // LAMEPAULAMIXER_H
