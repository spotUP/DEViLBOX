// The ProCo RAT behind lemus_abi.h: a stereo effect, one pedal per side, so notes do nothing. The parameter mapping, the sleep on
// silence and the shared work for two equal sides follow lemus machines/rat/plugin/PluginProcessor.cpp (AGPL-3.0).
// The 1984 pedal has no lamp.
#include "../lemus_abi.h"
#include "rat/core/unit.h"

#include <algorithm>
#include <array>
#include <cmath>
#include <cstring>
#include <memory>

namespace {

enum Param {
#define P(id, name, min, max, def, continuous) id,
#include "rat_params.inc"
#undef P
	kNumParams
};

struct ParamDef {
	const char *name;
	float min, max, def;
	int continuous;
};
constexpr ParamDef kParams[] = {
#define P(id, name, min, max, def, continuous) {name, min, max, def, continuous},
#include "rat_params.inc"
#undef P
};

constexpr double kSleepAfter = 0.1;    // seconds of silent input with the output under kQuiet
constexpr float kSilent = 1e-10f;      // at full DISTORTION the pedal has about 70 dB of gain
constexpr float kQuiet = 1e-6f;

struct Sides {
	std::array<rat::Channel, 2> ch;
};
struct Idle {
	bool asleep = false;
	int quiet = 0;
};

std::unique_ptr<Sides> g_sides;
float p[kNumParams];
double g_rate = 48000;
bool g_dirty = true;    // parameters not yet given to the pedals
bool g_started = false; // a sample since create
bool g_lockstep = true; // the two sides are in the same state
std::array<Idle, 2> g_idle;

void apply()
{
	if (!g_dirty)
		return;
	g_dirty = false;
	rat::Controls c;
	c.distortion = p[distortion] / 10.0;
	c.filter = p[filter] / 10.0;
	c.volume = p[volume] / 10.0;
	for (auto &side : g_sides->ch) {
		if (!g_started) {
			// Builds the circuit and settles it on the stored knobs
			side.pedal().setControls(c, true);
			side.pedal().setCalibration(rat::capturedCalibration());
			side.setLevelDbu(rat::kDefaultLevelDbu);
		} else {
			side.pedal().setControls(c);
		}
		side.setInputGainDb(p[input]);
		side.setEngaged(p[on] >= 0.5f);
		if (!g_started)
			side.prepare(g_rate);
	}
	g_started = true;
	g_idle = {};
}

float magnitude(const float *x, int n)
{
	float m = 0;
	for (int i = 0; i < n; ++i)
		m = std::max(m, std::abs(x[i]));
	return m;
}

} // namespace

int lemus_create(double sampleRate, uint32_t)
{
	for (int i = 0; i < kNumParams; ++i)
		p[i] = kParams[i].def;
	g_rate = sampleRate;
	g_dirty = g_lockstep = true;
	g_started = false;
	g_idle = {};
	g_sides = std::make_unique<Sides>();
	return 0;
}

void lemus_destroy() { g_sides.reset(); }
int lemus_set_rom(int, const uint8_t *, int) { return -1; }

int lemus_get_num_params() { return kNumParams; }
const char *lemus_param_name(int i) { return kParams[i].name; }
float lemus_param_min(int i) { return kParams[i].min; }
float lemus_param_max(int i) { return kParams[i].max; }
float lemus_param_default(int i) { return kParams[i].def; }
int lemus_param_continuous(int i) { return kParams[i].continuous; }
float lemus_get_param(int i) { return i >= 0 && i < kNumParams ? p[i] : 0.0f; }

void lemus_set_param(int i, float value)
{
	if (i < 0 || i >= kNumParams || !std::isfinite(value))
		return;
	const float v = std::clamp(value, kParams[i].min, kParams[i].max);
	p[i] = kParams[i].continuous ? v : std::round(v);
	g_dirty = true;
}

void lemus_note_on(int, int) {}
void lemus_note_off(int) {}
void lemus_all_notes_off() {}

void lemus_process(const float *in, float *outL, float *outR, int frames)
{
	apply();
	float *io[2] = {outL, outR};
	const size_t bytes = size_t(frames) * sizeof(float);
	for (int ch = 0; ch < 2; ++ch) {
		if (in == nullptr) {
			std::memset(io[ch], 0, bytes);
			continue;
		}
		for (int i = 0; i < frames; ++i) {
			const float x = in[ch * kLemusBlock + i];
			io[ch][i] = std::isfinite(x) ? x : 0.0f; // the solver would keep a NaN
		}
	}

	// While both sides have had the same input since create, their states are the same: the left does the work for both.
	int live = 2;
	if (g_lockstep) {
		if (std::memcmp(outL, outR, bytes) == 0) {
			live = 1;
		} else {
			g_sides->ch[1].copyStateFrom(g_sides->ch[0]);
			g_lockstep = false;
		}
		g_idle[1] = g_idle[0];
	}

	bool run[2] = {}, silentIn[2] = {};
	for (int ch = 0; ch < live; ++ch) {
		silentIn[ch] = magnitude(io[ch], frames) <= kSilent;
		run[ch] = !(g_idle[ch].asleep && silentIn[ch]);
		if (!run[ch])
			std::memset(io[ch], 0, bytes);
	}
	if (run[0] && run[1]) {
		for (int i = 0; i < frames; ++i) {
			double l, r;
			rat::Channel::processPair(g_sides->ch[0], g_sides->ch[1], outL[i], outR[i], l, r);
			outL[i] = float(l);
			outR[i] = float(r);
		}
	} else {
		for (int ch = 0; ch < live; ++ch)
			for (int i = 0; run[ch] && i < frames; ++i)
				io[ch][i] = float(g_sides->ch[ch].process(io[ch][i]));
	}
	for (int ch = 0; ch < live; ++ch) {
		if (!run[ch])
			continue;
		Idle &idle = g_idle[ch];
		idle.asleep = false;
		if (!silentIn[ch] || magnitude(io[ch], frames) > kQuiet)
			idle.quiet = 0;
		else if ((idle.quiet += frames) >= int(kSleepAfter * g_rate))
			idle.asleep = true;
	}
	if (live == 1) {
		std::memcpy(outR, outL, bytes);
		g_idle[1] = g_idle[0];
	}
}

uint32_t lemus_lamps() { return 0; }
int lemus_save_state(uint8_t *, int) { return 0; }
int lemus_load_state(const uint8_t *, int size) { return size == 0 ? 0 : -1; }
