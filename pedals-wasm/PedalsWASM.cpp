/**
 * PedalsWASM.cpp - four guitar pedals, ported from the plugins DEViLBOX used to load from another server
 * (github.com/webaudiomodules/wam-examples, commit 2179e50cf7bbc1f038a6e423651d9915505621f8).
 *
 *   0 Big Muff       BigMuff.dsp (Faust, "bmpf"); its helper code is Guitarix's (GPL-2.0-or-later).
 *   1 TS-9 Overdrive TS9_OverdriveFaustGenerated.dsp: Guitarix, (C) 2009, 2010 Hermann Meyer, James Warden,
 *                    Andreas Degert, (C) 2011 Pete Shorthose, adapted by GRAME 2014. GPL-2.0-or-later.
 *   2 Stone Phaser   StonePhaserStereo.dsp 1.2.2 by Jean Pierre Cimalando. CC0-1.0.
 *   3 QuadraFuzz     quadrafuzz (Web Audio nodes): the same four filters and curves written anew.
 *
 * The originals of 0 and 1 are mono. Here each side of a stereo signal goes through its own copy of the
 * circuit, so the pedal does not fold the mix to mono; a mono signal comes out as in the original.
 * tools/pedals-compare.ts holds each port against the original.
 *
 * Build: see CMakeLists.txt (Emscripten 5.0.0)
 */

#include <algorithm>
#include <cmath>
#include <cstring>
#include <emscripten/emscripten.h>

namespace {

constexpr int MAX_INSTANCES = 32;
constexpr int MAX_PARAMS = 6;
constexpr float PI = 3.14159265358979323846f;

float hzToKey(float hz) { return 12.0f * std::log2(hz / 440.0f) + 69.0f; }
float keyToHz(float key) { return 440.0f * std::exp2((key - 69.0f) / 12.0f); }
float dbToGain(float db) { return std::pow(10.0f, db / 20.0f); }

/** Faust's lowpass(1, fc) / highpass(1, fc): first order, bilinear. */
struct FirstOrder {
    float b0 = 1, b1 = 0, a1 = 0, x1 = 0, y1 = 0;
    void lowpass(float fc, float sr) {
        const float c = 1.0f / std::tan(PI * fc / sr);
        b0 = b1 = 1.0f / (1.0f + c);
        a1 = (1.0f - c) / (1.0f + c);
    }
    void highpass(float fc, float sr) {
        const float c = 1.0f / std::tan(PI * fc / sr);
        b0 = c / (1.0f + c);
        b1 = -b0;
        a1 = (1.0f - c) / (1.0f + c);
    }
    float process(float x) {
        const float y = b0 * x + b1 * x1 - a1 * y1;
        x1 = x;
        y1 = y;
        return y;
    }
};

/** y += (target - y) * (1 - pole): Faust's smooth(pole). */
struct Smooth {
    float y = 0;
    float process(float target, float pole) { return y = target * (1.0f - pole) + y * pole; }
};

// ---- 0 Big Muff ----------------------------------------------------------------

struct BigMuffSide {
    FirstOrder toneHigh, toneLow, outLow, outHigh;
    void init(float sr) {
        toneHigh.highpass(1856, sr);
        toneLow.lowpass(408, sr);
        outLow.lowpass(5631, sr);
        outHigh.highpass(80, sr);
    }
    float process(float in, float gain, float drive, float tone, float wet) {
        float x = in * wet * gain;
        x = toneHigh.process(x) * tone + toneLow.process(x) * (1.0f - tone);
        const float k = drive / 101.0f;
        x = (1.0f + k) * x / (1.0f + k * std::fabs(x));
        x += ((2.0f * x - std::fabs(x) * x) - x) * 0.5f * drive * 0.5f;
        x = std::clamp(x, -0.7f, 0.7f);
        x += std::pow(x, 7.0f);
        return outHigh.process(outLow.process(in * (1.0f - wet) + x));
    }
};

// ---- 1 TS-9 --------------------------------------------------------------------

/** Diode clipper of the TS-9 over |x| / (3 + |x|): Guitarix, tools/ts9sim.py, after Tamas Kenez's analysis. */
constexpr float TS9_TABLE[100] = {
    0.0f, -0.0296990148227f, -0.0599780676992f, -0.0908231643281f, -0.122163239629f, -0.15376009788f,
    -0.184938007182f, -0.214177260107f, -0.239335434213f, -0.259232575019f, -0.274433909887f, -0.286183308354f,
    -0.29553854444f, -0.303222323477f, -0.309706249977f, -0.315301338712f, -0.320218440785f, -0.324604982281f,
    -0.328567120703f, -0.332183356975f, -0.335513124719f, -0.33860236542f, -0.34148724693f, -0.344196707008f,
    -0.346754233717f, -0.34917913798f, -0.351487480543f, -0.35369275887f, -0.355806424152f, -0.357838275995f,
    -0.359796767655f, -0.361689244919f, -0.363522135105f, -0.365301098113f, -0.367031148289f, -0.368716753588f,
    -0.370361916943f, -0.371970243537f, -0.373544996828f, -0.375089145544f, -0.376605403346f, -0.378096262548f,
    -0.379564022938f, -0.381010816596f, -0.382438629377f, -0.383849319643f, -0.385244634694f, -0.386626225283f,
    -0.387995658543f, -0.389354429565f, -0.39070397188f, -0.392045667012f, -0.393380853288f, -0.39471083403f,
    -0.396036885269f, -0.397360263098f, -0.398682210753f, -0.400003965547f, -0.401326765733f, -0.402651857394f,
    -0.403980501471f, -0.405313980999f, -0.406653608692f, -0.40800073496f, -0.409356756504f, -0.410723125631f,
    -0.412101360439f, -0.413493056085f, -0.414899897347f, -0.416323672745f, -0.417766290556f, -0.419229797097f,
    -0.420716397759f, -0.422228481377f, -0.423768648654f, -0.425339745558f, -0.426944902828f, -0.428587583057f,
    -0.430271637224f, -0.432001373102f, -0.433781638746f, -0.435617925286f, -0.437516494692f, -0.439484540257f,
    -0.441530390423f, -0.443663770898f, -0.445896146322f, -0.448241172434f, -0.450715304661f, -0.453338632988f,
    -0.45613605235f, -0.45913894467f, -0.46238766699f, -0.465935359011f, -0.469854010456f, -0.474244617411f,
    -0.479255257451f, -0.48511588606f, -0.492212726244f, -0.501272723631f,
};

float ts9Clip(float x) {
    const float a = std::fabs(x);
    const float at = a / (3.0f + a) * 101.97f;
    const int i = static_cast<int>(at);
    const float v = i >= 99 ? TS9_TABLE[99] : TS9_TABLE[i] + (TS9_TABLE[i + 1] - TS9_TABLE[i]) * (at - static_cast<float>(i));
    return std::copysign(v, -x);
}

struct Ts9Side {
    FirstOrder driveStage, tone;
    float process(float x, float gain) { return tone.process(x - ts9Clip(driveStage.process(x) - x)) * gain; }
};

// ---- 2 Stone Phaser ------------------------------------------------------------

constexpr int LFO_SIZE = 128;
float lfoTable[LFO_SIZE];

/** A triangle with rounded tips (roundness 0.95), one turn. */
void buildLfoTable() {
    const float a = 0.95f * 0.5f + 0.5f;
    for (int i = 0; i < LFO_SIZE; i++) {
        const float x = static_cast<float>(i) / LFO_SIZE;
        lfoTable[i] = 1.0f - std::sin(2.0f * (x < 0.5f ? x : 1.0f - x) * std::asin(a)) / a;
    }
}

float lfoAt(float phase) {
    const float at = phase * LFO_SIZE;
    const int i = std::clamp(static_cast<int>(at), 0, LFO_SIZE - 1);
    return lfoTable[i] + (lfoTable[(i + 1) % LFO_SIZE] - lfoTable[i]) * (at - static_cast<float>(i));
}

struct PhaserSide {
    // One state per filter (direct form II), as Faust writes them: the coefficients move, so the form is heard.
    float hp = 0, fb = 0, last = 0;
    float ap[4] = {};
    static float highpass(float x, float p, float& state) {
        const float w = x + p * state, y = 0.5f * (1.0f + p) * (w - state);
        state = w;
        return y;
    }
    float process(float in, float freq, float feedback, float inPole, float fbPole, float dry, float wet, float sr) {
        float x = highpass(in, inPole, hp) + highpass(last, fbPole, fb) * feedback;
        const float a = -1.0f + 2.0f * PI * freq / sr;
        for (float& state : ap) {
            const float w = x - a * state;
            x = a * w + state;
            state = w;
        }
        last = x;
        return in * dry + x * wet;
    }
};

// ---- 3 QuadraFuzz --------------------------------------------------------------

/** Biquad with the coefficients of Web Audio's BiquadFilterNode, which the original is built from. */
struct Biquad {
    double b0 = 1, b1 = 0, b2 = 0, a1 = 0, a2 = 0, x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    enum Kind { Low, Band, High };
    void set(Kind kind, double fc, double q, double sr) {
        const double w = 2.0 * M_PI * fc / sr, c = std::cos(w);
        const double linearQ = kind == Band ? q : std::pow(10.0, q / 20.0);
        const double alpha = std::sin(w) / (2.0 * linearQ), a0 = 1.0 + alpha;
        if (kind == Low) { b0 = b2 = (1.0 - c) / 2.0; b1 = 1.0 - c; }
        if (kind == High) { b0 = b2 = (1.0 + c) / 2.0; b1 = -(1.0 + c); }
        if (kind == Band) { b0 = alpha; b1 = 0; b2 = -alpha; }
        b0 /= a0; b1 /= a0; b2 /= a0;
        a1 = -2.0 * c / a0;
        a2 = (1.0 - alpha) / a0;
    }
    float process(float x) {
        const double y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
        x2 = x1; x1 = x; y2 = y1; y1 = y;
        return static_cast<float>(y);
    }
};

float quadraCurve(float x, float amount) {
    const float k = amount * 150.0f, v = std::clamp(x, -1.0f, 1.0f);
    return (3.0f + k) * v * 20.0f * (PI / 180.0f) / (PI + k * std::fabs(v));
}

struct QuadraSide {
    Biquad band[4];
    void init(float sr) {
        band[0].set(Biquad::Low, 147, 0.7071, sr);
        band[1].set(Biquad::Band, 587, 0.7071, sr);
        band[2].set(Biquad::Band, 2490, 0.7071, sr);
        band[3].set(Biquad::High, 4980, 0.7071, sr);
    }
    float process(float x, const float* amounts) {
        float sum = 0;
        for (int i = 0; i < 4; i++) sum += quadraCurve(band[i].process(x), amounts[i]);
        return sum;
    }
};

// ---- the pedal board of instances ----------------------------------------------

enum Kind { BIG_MUFF, TS9, STONE_PHASER, QUADRA_FUZZ, KINDS };

struct Param { float def, min, max; };
/** In the order of src/engine/effects/pedalParams.ts. */
constexpr Param PARAMS[KINDS][MAX_PARAMS] = {
    { {0, -24, 12}, {1, -3, 100}, {50, 0, 100}, {100, 50, 100} },                           // input dB, drive, tone %, output %
    { {50, 0, 100}, {400, 100, 1000}, {-16, -20, 4} },                                      // drive %, tone Hz, level dB
    { {0, 0, 1}, {0.2f, 0.01f, 5}, {75, 0, 99}, {500, 10, 5000}, {50, 0, 100}, {0, -180, 180} }, // color, rate Hz, feedback %, low cut Hz, mix %, stereo phase deg
    { {60, 0, 100}, {80, 0, 100}, {50, 0, 100}, {50, 0, 100} },                             // gain % of low, low mid, high mid, high
};

struct Pedal {
    bool active = false;
    int kind = 0;
    float sr = 48000;
    float param[MAX_PARAMS] = {};
    BigMuffSide muff[2];
    Ts9Side ts9[2];
    PhaserSide phaser[2];
    QuadraSide quadra[2];
    Smooth smooth[10];
    float lfo = 0;

    void init(int k, float rate) {
        *this = Pedal();
        active = true;
        kind = k;
        sr = rate;
        for (int i = 0; i < MAX_PARAMS; i++) param[i] = PARAMS[k][i].def;
        for (int s = 0; s < 2; s++) { muff[s].init(sr); quadra[s].init(sr); }
        updateTs9();
    }

    void updateTs9() {
        const float r1 = 4700, r2 = 51000 + 5000 * param[0], c = 0.047e-6f;
        const float a1 = (r1 + r2) * c * 2 * sr, a2 = r1 * c * 2 * sr;
        for (Ts9Side& side : ts9) {
            side.driveStage.b0 = (1 + a1) / (1 + a2);
            side.driveStage.b1 = (1 - a1) / (1 + a2);
            side.driveStage.a1 = (1 - a2) / (1 + a2);
            side.tone.lowpass(param[1], sr);
        }
    }

    void set(int i, float v) {
        param[i] = std::clamp(v, PARAMS[kind][i].min, PARAMS[kind][i].max);
        if (kind == TS9) updateTs9();
    }

    void process(const float* const in[2], float* const out[2], int n) {
        switch (kind) {
            case BIG_MUFF: {
                const float target = dbToGain(param[0]), wet = param[3] / 100.0f;
                for (int i = 0; i < n; i++) {
                    const float gain = smooth[0].process(target, 0.999f);
                    for (int s = 0; s < 2; s++) out[s][i] = muff[s].process(in[s][i], gain, param[1], param[2] / 100.0f, wet);
                }
                break;
            }
            case TS9: {
                const float target = dbToGain(param[2]);
                for (int i = 0; i < n; i++) {
                    const float gain = smooth[0].process(target, 0.999f);
                    for (int s = 0; s < 2; s++) out[s][i] = ts9[s].process(in[s][i], gain);
                }
                break;
            }
            case STONE_PHASER: processPhaser(in, out, n); break;
            default: {
                const float amounts[4] = { param[0] / 100, param[1] / 100, param[2] / 100, param[3] / 100 };
                for (int s = 0; s < 2; s++) for (int i = 0; i < n; i++) out[s][i] = quadra[s].process(in[s][i], amounts);
            }
        }
    }

    void processPhaser(const float* const in[2], float* const out[2], int n) {
        const bool color = param[0] >= 0.5f;
        const float pole = std::exp(-10.0f / sr);
        const float turn = param[4] / 100.0f * PI / 2.0f;
        const float wetTarget = std::sin(turn), dryTarget = std::cos(turn);
        const float low = hzToKey(color ? 80.0f : 300.0f), high = hzToKey(color ? 2200.0f : 6000.0f);
        const float inPole = std::exp(-2.0f * PI * 33.0f / sr);
        for (int i = 0; i < n; i++) {
            const float wet = smooth[0].process(wetTarget, pole), dry = smooth[1].process(dryTarget, pole);
            const float fb = smooth[2].process(param[2] * 0.01f, pole);
            const float feedback = smooth[3].process(color ? fb : 0.1f * fb, pole);
            const float fbPole = std::exp(-2.0f * PI * smooth[4].process(param[3], pole) / sr);
            const float lo = smooth[5].process(low, pole), hi = smooth[6].process(high, pole);
            const float phase = smooth[7].process(param[5] / 360.0f + 1.0f, pole);
            lfo += smooth[8].y / sr;
            lfo -= std::floor(lfo);
            smooth[8].process(param[1], pole);
            const float right = lfo + phase;
            const float at[2] = { lfo, right - std::floor(right) };
            for (int s = 0; s < 2; s++) {
                const float freq = keyToHz(lo + lfoAt(at[s]) * (hi - lo));
                out[s][i] = phaser[s].process(in[s][i], freq, feedback, inPole, fbPole, dry, wet, sr);
            }
        }
    }
};

Pedal pedals[MAX_INSTANCES];
bool valid(int h) { return h >= 0 && h < MAX_INSTANCES && pedals[h].active; }

}  // namespace

extern "C" {

EMSCRIPTEN_KEEPALIVE int pedals_create(int kind, int sampleRate) {
    if (kind < 0 || kind >= KINDS) return -1;
    if (lfoTable[0] == 0.0f) buildLfoTable();
    for (int h = 0; h < MAX_INSTANCES; h++) {
        if (pedals[h].active) continue;
        pedals[h].init(kind, static_cast<float>(sampleRate));
        return h;
    }
    return -1;
}

EMSCRIPTEN_KEEPALIVE void pedals_destroy(int h) { if (valid(h)) pedals[h].active = false; }

EMSCRIPTEN_KEEPALIVE void pedals_set(int h, int index, float value) {
    if (valid(h) && index >= 0 && index < MAX_PARAMS && std::isfinite(value)) pedals[h].set(index, value);
}

EMSCRIPTEN_KEEPALIVE void pedals_process(int h, const float* inL, const float* inR, float* outL, float* outR, int n) {
    if (!valid(h)) {
        std::memcpy(outL, inL, n * sizeof(float));
        std::memcpy(outR, inR, n * sizeof(float));
        return;
    }
    const float* const in[2] = { inL, inR };
    float* const out[2] = { outL, outR };
    pedals[h].process(in, out, n);
}

}  // extern "C"
