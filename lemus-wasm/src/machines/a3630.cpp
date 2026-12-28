// The Alesis 3630 behind lemus_abi.h: a stereo effect, left into channel A and right into B, so notes do nothing. The parameter
// mapping, POWER and the sleep on silence follow lemus machines/a3630/plugin/PluginProcessor.cpp (AGPL-3.0).
// Its lamps are brightnesses, so they are in lemus_levels: per channel GAIN REDUCTION (-1 dB first), INPUT/OUTPUT (-30 dB
// first), GATE OPEN, GATE CLOSE.
#include "../lemus_abi.h"
#include "a3630/core/unit.h"

#include <algorithm>
#include <cmath>
#include <cstring>
#include <memory>

namespace {

enum Param {
#define P(id, name, min, max, def, continuous) id,
#include "a3630_params.inc"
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
#include "a3630_params.inc"
#undef P
};

constexpr int kPerChannel = b_threshold - a_threshold; // B's parameters follow A's in the same order
constexpr int kChannelLamps = 26, kLamps = 2 * kChannelLamps;
constexpr double kSleepAfter = 0.1; // seconds, the circuit settled and the input silent
constexpr double kLampRate = 30;    // the front panel's timer upstream
constexpr float kLampSteps = 64;

std::unique_ptr<a3630::Unit> g_unit;
float p[kNumParams];
double g_rate = 48000;
bool g_dirty = true;    // parameters not yet given to the unit
bool g_started = false; // a sample since create
bool g_asleep = false;
int g_quiet = 0;
int64_t g_asleepSamples = 0;
float g_sum[kLamps], g_levels[kLamps]; // the lamps' light summed since the last reading, and that reading
int g_lampSamples = 0;

bool pressed(int param) { return p[param] >= 0.5f; }

a3630::Controls controls()
{
	a3630::Controls c;
	for (int ch = 0; ch < 2; ++ch) {
		const int at = ch * kPerChannel;
		auto &cc = c.ch[ch];
		cc.threshold = p[at + a_threshold];
		cc.ratio = p[at + a_ratio];
		cc.attack = p[at + a_attack];
		cc.release = p[at + a_release];
		cc.output = p[at + a_output];
		cc.gateThreshold = p[at + a_gate];
		cc.gateRate = p[at + a_rate];
		cc.peak = pressed(at + a_peak);
		cc.softKnee = !pressed(at + a_knee);
		cc.monitorOutput = !pressed(at + a_meter);
		cc.bypass = pressed(at + a_bypass);
		cc.minus10 = pressed(at + a_level);
		cc.sideChain = pressed(at + a_sidechain);
	}
	c.link = pressed(link);
	return c;
}

void wake()
{
	if (g_asleep)
		g_unit->endSleep(g_asleepSamples);
	g_asleep = false;
	g_quiet = 0;
}

void apply()
{
	if (!g_dirty)
		return;
	g_dirty = false;
	if (!g_started) {
		// Not a power-on: warm and settled on the stored knobs, or cold with POWER off
		g_started = true;
		g_unit->setControls(controls());
		if (pressed(power))
			g_unit->powerOn();
		g_unit->prepare(g_rate, 2);
		if (!pressed(power))
			g_unit->setCold();
		return;
	}
	const auto c = controls();
	if (c != g_unit->controls()) {
		g_unit->setControls(c);
		wake();
	}
	if (pressed(power) != g_unit->powerSwitch()) {
		wake();
		if (pressed(power))
			g_unit->powerOn();
		else
			g_unit->powerOff();
	}
}

bool silent(const float *x, int n)
{
	for (int i = 0; i < n; ++i)
		if (!(std::abs(x[i]) <= 1e-10f)) // true for a NaN
			return false;
	return true;
}

void readLamps(int frames)
{
	// Asleep, the lamps stand as the last block left them
	for (int ch = 0; ch < 2; ++ch) {
		const auto &l = g_unit->lamps(ch);
		float *sum = g_sum + ch * kChannelLamps;
		for (int j = 0; j < 12; ++j) {
			sum[j] += l.gr[size_t(j)] * float(frames);
			sum[12 + j] += l.io[size_t(j)] * float(frames);
		}
		sum[24] += l.open * float(frames);
		sum[25] += l.close * float(frames);
	}
	if ((g_lampSamples += frames) < int(g_rate / kLampRate))
		return;
	for (int i = 0; i < kLamps; ++i) {
		const float share = std::clamp(g_sum[i] / float(g_lampSamples), 0.0f, 1.0f);
		g_levels[i] = std::round(share * kLampSteps) / kLampSteps;
		g_sum[i] = 0;
	}
	g_lampSamples = 0;
}

} // namespace

int lemus_create(double sampleRate, uint32_t seed)
{
	for (int i = 0; i < kNumParams; ++i)
		p[i] = kParams[i].def;
	g_rate = sampleRate;
	g_dirty = true;
	g_started = g_asleep = false;
	g_quiet = g_lampSamples = 0;
	g_asleepSamples = 0;
	std::fill(std::begin(g_sum), std::end(g_sum), 0.0f);
	std::fill(std::begin(g_levels), std::end(g_levels), 0.0f);
	g_unit = std::make_unique<a3630::Unit>();
	g_unit->setSeed(seed);
	return 0;
}

void lemus_destroy() { g_unit.reset(); }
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
	static const float kNothing[4 * kLemusBlock] = {};
	apply();
	if (in == nullptr)
		in = kNothing;
	const float *inR = in + kLemusBlock, *scL = in + 2 * kLemusBlock, *scR = in + 3 * kLemusBlock;
	const bool plugA = pressed(a_sidechain), plugB = pressed(b_sidechain);
	const bool quiet = silent(in, frames) && silent(inR, frames) && (!plugA || silent(scL, frames)) && (!plugB || silent(scR, frames));

	// Asleep once settled with the input silent: the circuit holds still, its hiss plays on.
	if (g_asleep && quiet) {
		g_unit->idle(outL, outR, frames);
		g_asleepSamples += frames;
	} else {
		if (g_asleep)
			wake();
		g_unit->process(in, inR, outL, outR, frames, plugA ? scL : nullptr, plugB ? scR : nullptr);
		if (!quiet || !g_unit->settled())
			g_quiet = 0;
		else if ((g_quiet += frames) >= int(kSleepAfter * g_rate)) {
			g_asleep = true;
			g_asleepSamples = 0;
			g_unit->beginSleep();
		}
	}
	readLamps(frames);
}

uint32_t lemus_lamps() { return 0; }
int lemus_levels(float *out, int capacity)
{
	std::memcpy(out, g_levels, size_t(std::clamp(capacity, 0, kLamps)) * sizeof(float));
	return kLamps;
}
int lemus_save_state(uint8_t *, int) { return 0; }
int lemus_load_state(const uint8_t *, int size) { return size == 0 ? 0 : -1; }
