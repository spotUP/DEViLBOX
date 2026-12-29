// The Minimoog Model D behind lemus_abi.h. The parameter mapping, the power switch, the new random streams at each power-on and
// the sleep follow lemus machines/minimoog/plugin/PluginProcessor.cpp (AGPL-3.0). Lamp bit 0: OVERLOAD.
#include "../lemus_abi.h"
#include "minimoog/core/board.h"

#include <algorithm>
#include <cmath>
#include <memory>

using namespace minimoog;

namespace {

enum Param {
#define P(id, name, min, max, def, continuous) id,
#include "minimoog_params.inc"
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
#include "minimoog_params.inc"
#undef P
};

std::unique_ptr<Board> g_board;
float p[kNumParams];
bool g_dirty = true;
bool g_started = false;   // a note or a sample since create
bool g_poweredOn = false; // the board runs
bool g_noteHeld[128];
int g_keysDown = 0;
// A tracker lets a note go and plays the next at the same instant. On the unit that is a tie: the contours strike again only when
// all keys have been up for a while (measured: 7.3 ms is too short, 8.0 ms is enough, whatever the notes, glide and decay). So a
// press right after the last key-up waits until the keys have been up this long.
constexpr double kStrikeGapSeconds = 0.009;
int g_waitLeft = 0;      // samples until a press strikes again; counts from the last key-up
bool g_pressWaits[128];  // held notes whose keys are not down yet
double g_rate = 48000;
uint64_t g_seedState = 0;

// Asleep: no key down, the contours settled and the output at the noise floor for 0.1 s. The board stands still and its hiss
// goes on as white noise at the measured level.
bool g_asleep = false;
int g_quiet = 0;
double g_quietSumSq = 0, g_quietFout = 0, g_quietLout = 0, g_sleepHiss = 0;
uint32_t g_hissSeed = 1;

bool on(Param i) { return p[i] >= 0.5f; }
/** A knob as the board takes it, 0 to 1 */
double turn(Param i) { return double(p[i] - kParams[i].min) / double(kParams[i].max - kParams[i].min); }

void wake()
{
	g_asleep = false;
	g_quiet = 0;
	g_quietSumSq = 0;
}

// Every unit and every power-on has its own hiss and drift (splitmix64, as upstream)
void reseed()
{
	uint64_t z = (g_seedState += 0x9e3779b97f4a7c15ull);
	z = (z ^ (z >> 30)) * 0xbf58476d1ce4e5b9ull;
	z = (z ^ (z >> 27)) * 0x94d049bb133111ebull;
	z ^= z >> 31;
	g_board->setSeed(z | 1);
	g_hissSeed = uint32_t(z >> 32) | 1u;
}

void sleepHiss(float *out, int n)
{
	const auto uniform = [] {
		g_hissSeed ^= g_hissSeed << 13;
		g_hissSeed ^= g_hissSeed >> 17;
		g_hissSeed ^= g_hissSeed << 5;
		return (double(g_hissSeed) + 1.0) * (1.0 / 4294967296.0);
	};
	for (int i = 0; i < n; i += 2) {
		const double r = g_sleepHiss * std::sqrt(-2.0 * std::log(uniform()));
		const double a = 6.283185307179586 * uniform();
		out[i] = float(r * std::cos(a));
		if (i + 1 < n)
			out[i + 1] = float(r * std::sin(a));
	}
}

Controls controls()
{
	Controls c;
	c.tune = turn(tune);
	c.glide = turn(glide);
	c.modMix = turn(mod_mix);
	c.oscMod = on(osc_mod);
	c.osc3Kbd = on(osc3_control);
	c.range = {int(p[range1]), int(p[range2]), int(p[range3])};
	c.wave = {int(p[wave1]), int(p[wave2]), int(p[wave3])};
	c.freq2 = turn(freq2);
	c.freq3 = turn(freq3);
	c.vol = {turn(vol1), turn(vol2), turn(vol3)};
	c.on = {on(on1), on(on2), on(on3)};
	c.volNoise = turn(vol_noise);
	c.volExt = turn(vol_ext);
	c.onNoise = on(on_noise);
	c.onExt = on(on_ext);
	c.noisePink = on(noise);
	c.cutoff = turn(cutoff);
	c.emphasis = turn(emphasis);
	c.amount = turn(amount);
	c.filterMod = on(filter_mod);
	c.kbd1 = on(kbd1);
	c.kbd2 = on(kbd2);
	c.fAttack = turn(f_attack);
	c.fDecay = turn(f_decay);
	c.fSustain = turn(f_sustain);
	c.lAttack = turn(l_attack);
	c.lDecay = turn(l_decay);
	c.lSustain = turn(l_sustain);
	c.volume = turn(volume);
	c.mainOut = on(main_out);
	c.a440 = on(a440);
	c.phones = turn(phones);
	c.phonesToExt = on(phones_to_ext);
	c.decay = on(decay);
	c.glideOn = on(glide_on);
	return c;
}

void releaseKeys()
{
	std::fill(std::begin(g_noteHeld), std::end(g_noteHeld), false);
	std::fill(std::begin(g_pressWaits), std::end(g_pressWaits), false);
	g_keysDown = 0;
	g_waitLeft = 0;
	g_board->allKeysUp();
}

void apply()
{
	if (!g_dirty)
		return;
	g_dirty = false;
	const bool powered = on(power);
	if (!powered && g_poweredOn) {
		releaseKeys();
		g_poweredOn = false;
	}
	if (!powered && g_started)
		return; // nothing reaches a unit that is off
	g_board->setControls(controls());
	g_board->setPitchWheel((double(p[pitch_wheel]) + 1.0) / 2.0);
	g_board->setModWheel(p[mod_wheel]);
	if (!g_started) {
		// A unit that has been on a while: every circuit settled on the stored knobs
		g_started = true;
		reseed();
		g_board->prepare(g_rate);
		g_poweredOn = powered;
	} else if (!g_poweredOn) {
		reseed();
		g_board->powerOn();
		g_poweredOn = true;
	}
	wake();
}

void render(float *out, int n)
{
	if (g_asleep) {
		g_board->idle(n); // the drift goes on
		if (g_sleepHiss > 0)
			sleepHiss(out, n);
		else
			std::fill(out, out + n, 0.0f);
		return;
	}
	g_board->render(out, n);
	if (g_keysDown > 0 || g_board->poweringOn()) {
		g_quiet = 0;
		g_quietSumSq = 0;
		return;
	}
	double sumSq = 0;
	float peak = 0;
	for (int i = 0; i < n; ++i) {
		sumSq += double(out[i]) * out[i];
		peak = std::max(peak, std::abs(out[i]));
	}
	const double floor = on(main_out) ? 67e-6 / Board::kVoltsFullScale * turn(volume) : 0.0;
	const double limit = std::max(1.4 * floor, 70e-6 / Board::kVoltsFullScale);
	const bool loud = n >= 64 ? std::sqrt(sumSq / n) > limit : peak > float(6 * limit);
	const double fout = g_board->filterContour(), lout = g_board->loudnessContour();
	if (g_quiet == 0) {
		g_quietFout = fout;
		g_quietLout = lout;
	}
	const bool settled = std::abs(fout - g_quietFout) < 1e-3 && std::abs(lout - g_quietLout) < 1e-3 && !on(a440);
	if (loud || !settled) {
		g_quiet = 0;
		g_quietSumSq = 0;
	} else {
		g_quiet += n;
		g_quietSumSq += sumSq;
	}
	if (g_quiet > int(0.1 * g_rate)) {
		g_asleep = true;
		g_sleepHiss = std::sqrt(g_quietSumSq / g_quiet);
	}
}

void pressWaiting()
{
	for (int note = 0; note < 128; ++note)
		if (g_pressWaits[note]) {
			g_pressWaits[note] = false;
			g_board->keyDown(note - kLowKeyNote);
		}
}

} // namespace

int lemus_create(double sampleRate, uint32_t seed)
{
	for (int i = 0; i < kNumParams; ++i)
		p[i] = kParams[i].def;
	std::fill(std::begin(g_noteHeld), std::end(g_noteHeld), false);
	std::fill(std::begin(g_pressWaits), std::end(g_pressWaits), false);
	g_keysDown = 0;
	g_waitLeft = 0;
	g_dirty = true;
	g_started = false;
	g_poweredOn = false;
	g_rate = sampleRate;
	g_seedState = seed;
	wake();
	g_board = std::make_unique<Board>();
	return 0;
}

void lemus_destroy() { g_board.reset(); }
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
	const float next = kParams[i].continuous ? v : std::round(v);
	if (next == p[i])
		return; // the same setting again must not wake the unit
	p[i] = next;
	g_dirty = true;
}

// The unit's keyboard has no velocity. The lowest key held sounds; notes outside the 44 keys extend the string (upstream).
void lemus_note_on(int note, int)
{
	if (note < 0 || note > 127)
		return;
	apply();
	if (!g_poweredOn || g_noteHeld[note])
		return;
	g_noteHeld[note] = true;
	++g_keysDown;
	if (g_waitLeft > 0)
		g_pressWaits[note] = true;
	else
		g_board->keyDown(note - kLowKeyNote);
	wake();
}

void lemus_note_off(int note)
{
	if (note < 0 || note > 127 || !g_noteHeld[note])
		return;
	g_noteHeld[note] = false;
	--g_keysDown;
	if (g_pressWaits[note]) {
		g_pressWaits[note] = false; // its key never went down
		return;
	}
	g_board->keyUp(note - kLowKeyNote);
	if (g_keysDown == 0)
		g_waitLeft = int(std::ceil(kStrikeGapSeconds * g_rate));
}

void lemus_all_notes_off()
{
	for (int n = 0; n < 128; ++n)
		lemus_note_off(n);
}

void lemus_process(const float *, float *outL, float *outR, int frames)
{
	apply();
	if (g_poweredOn) {
		for (int at = 0; at < frames;) {
			const int n = g_waitLeft > 0 ? std::min(g_waitLeft, frames - at) : frames - at;
			render(outL + at, n);
			at += n;
			if (g_waitLeft > 0 && (g_waitLeft -= n) == 0)
				pressWaiting();
		}
	} else
		std::fill(outL, outL + frames, 0.0f);
	std::copy(outL, outL + frames, outR);
}

uint32_t lemus_lamps() { return g_poweredOn && !g_asleep && g_board->overload() > 0.2 ? 1u : 0u; }

// No battery-backed memory.
int lemus_save_state(uint8_t *, int) { return 0; }
int lemus_load_state(const uint8_t *, int) { return -1; }
