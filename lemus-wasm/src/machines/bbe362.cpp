// The BBE 362 behind lemus_abi.h: a stereo effect, so notes do nothing. The parameter mapping, POWER and the sleep on silence
// follow lemus machines/bbe362/plugin/PluginProcessor.cpp (AGPL-3.0).
// Lamps: bits 0-3 CLIP A and 4-7 CLIP B, each a brightness of 0-15; bit 8 FUNCTION green (in), bit 9 FUNCTION red (out).
#include "../lemus_abi.h"
#include "bbe362/core/unit.h"

#include <algorithm>
#include <cmath>
#include <cstring>
#include <memory>

namespace {

enum Param {
#define P(id, name, min, max, def, continuous) id,
#include "bbe362_params.inc"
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
#include "bbe362_params.inc"
#undef P
};

constexpr double kSleepAfter = 2.0; // seconds of silence
constexpr double kLampRate = 30;    // the front panel's timer upstream

std::unique_ptr<bbe362::Unit> g_unit;
float p[kNumParams];
double g_rate = 48000;
bool g_dirty = true;   // parameters not yet given to the unit
bool g_started = false; // a sample since create
bool g_asleep = false;
int g_quiet = 0;
int g_lampWait = 0;
uint32_t g_lamps = 0;

double rotation(float dots) { return (dots - 1.0) / 8.0; }

void apply()
{
	if (g_dirty) {
		g_dirty = false;
		bbe362::Controls c;
		c.lo = rotation(p[lo]);
		c.process = rotation(p[process]);
		c.in = p[function] >= 0.5f;
		g_unit->setControls(c);
		g_unit->setInputGainDb(p[input]);
		const bool on = p[power] >= 0.5f;
		if (g_started && on != g_unit->on()) {
			if (on)
				g_unit->powerOn();
			else
				g_unit->powerOff();
			g_asleep = false;
			g_quiet = 0;
		}
	}
	if (!g_started) {
		g_started = true;
		g_unit->prepare(g_rate, 2); // settles the circuit on the stored knobs
		if (p[power] < 0.5f)
			g_unit->setOff();
	}
}

uint32_t clipLamp(int ch) { return uint32_t(std::lround(std::clamp(g_unit->clipLed(ch), 0.0, 1.0) * 15)); }

} // namespace

int lemus_create(double sampleRate, uint32_t seed)
{
	for (int i = 0; i < kNumParams; ++i)
		p[i] = kParams[i].def;
	g_rate = sampleRate;
	g_dirty = true;
	g_started = g_asleep = false;
	g_quiet = g_lampWait = 0;
	g_lamps = 0;
	g_unit = std::make_unique<bbe362::Unit>();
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
	apply();
	const size_t bytes = size_t(frames) * sizeof(float);
	if (in != nullptr) {
		std::memcpy(outL, in, bytes);
		std::memcpy(outR, in + kLemusBlock, bytes);
	} else {
		std::memset(outL, 0, bytes);
		std::memset(outR, 0, bytes);
	}
	float *io[2] = {outL, outR};
	if (g_unit->dead()) {
		std::memset(outL, 0, bytes);
		std::memset(outR, 0, bytes);
	} else {
		bool silent = true;
		for (const float *ch : io)
			for (int i = 0; i < frames; ++i)
				silent = silent && std::abs(ch[i]) <= 1e-10f; // false for a NaN
		if (g_asleep && silent) {
			g_unit->idle(io, 2, frames);
		} else {
			g_asleep = false;
			g_unit->process(io, 2, frames);
			if (!silent || !g_unit->restful(2) || !g_unit->on())
				g_quiet = 0;
			else if ((g_quiet += frames) >= int(kSleepAfter * g_rate))
				g_asleep = true;
		}
	}
	if ((g_lampWait -= frames) <= 0) {
		g_lampWait += int(g_rate / kLampRate);
		const bool lit = g_unit->rails() > 0.5;
		g_lamps = clipLamp(0) | clipLamp(1) << 4 | (lit ? (p[function] >= 0.5f ? 1u << 8 : 1u << 9) : 0u);
	}
}

uint32_t lemus_lamps() { return g_lamps; }
int lemus_save_state(uint8_t *, int) { return 0; }
int lemus_load_state(const uint8_t *, int size) { return size == 0 ? 0 : -1; }
