// The Pro-One behind lemus_abi.h. The parameter mapping, the wheels and the folding of notes into the 37 keys follow
// lemus machines/proone/plugin/PluginProcessor.cpp (AGPL-3.0). Ours: a folded note also turns the OCTAVE switches, so it
// sounds where it is written as far as they reach (notes 24-96 from their middle position). Lamp bit 0: GATE.
#include "../lemus_abi.h"
#include "proone/core/machine.h"

#include <algorithm>
#include <cmath>
#include <cstring>
#include <memory>
#include <vector>

using namespace proone;

namespace {

enum Param {
#define P(id, name, min, max, def, continuous) id,
#include "proone_params.inc"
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
#include "proone_params.inc"
#undef P
};

constexpr int kFirstNote = 36;
constexpr int kSlice = 16;
constexpr int kDacOfFirstKey = 13; // core/firmware.cpp dacCode
// The firmware reads a key change on its second scan, 10 ms at most.
constexpr double kScanSeconds = 0.011;

std::unique_ptr<Machine> g_machine;
float p[kNumParams];
bool g_dirty = true;   // parameters not yet given to the machine
bool g_started = false; // a note or a sample since create
bool g_noteHeld[128];
bool g_wanted[Board::kKeys]; // keys as the notes ask for them; a press can wait for the firmware to see the release
int g_waitSamples = 0;
int g_keyOctave[Board::kKeys]; // octaves the last note on each key was folded by
bool g_folding = false;        // a note outside the keys has been played
int g_octave = 0;              // octaves the OCTAVE switches are turned by now
double g_rate = 48000;

int keyOf(int note)
{
	int key = note - kFirstNote;
	while (key < 0)
		key += 12;
	while (key >= Board::kKeys)
		key -= 12;
	return key;
}

int octaveOf(int note) { return (note - kFirstNote - keyOf(note)) / 12; }

int octaveSwitch(int param) { return std::clamp(int(p[param]) + g_octave, 0, 3); }

void apply()
{
	if (g_dirty) {
		g_dirty = false;
		Controls c;
		std::memset(static_cast<void *>(&c), 0, sizeof c); // Machine::setControls compares bytes
		c.oscAFreq = p[osca_freq];
		c.oscAOctave = octaveSwitch(osca_octave);
		c.oscASaw = p[osca_saw] >= 0.5f;
		c.oscAPulse = p[osca_pulse] >= 0.5f;
		c.oscAPw = p[osca_pw];
		c.oscASync = p[osca_sync] >= 0.5f;
		c.oscBFreq = p[oscb_freq];
		c.oscBOctave = p[oscb_kybd] >= 0.5f && p[oscb_lofreq] < 0.5f ? octaveSwitch(oscb_octave) : int(p[oscb_octave]);
		c.oscBSaw = p[oscb_saw] >= 0.5f;
		c.oscBTri = p[oscb_tri] >= 0.5f;
		c.oscBPulse = p[oscb_pulse] >= 0.5f;
		c.oscBPw = p[oscb_pw];
		c.oscBLoFreq = p[oscb_lofreq] >= 0.5f;
		c.oscBKybd = p[oscb_kybd] >= 0.5f;
		c.glide = p[glide];
		c.glideAuto = p[glide_auto] >= 0.5f;
		c.mixA = p[mix_a];
		c.mixB = p[mix_b];
		c.mixNoise = p[mix_noise];
		c.cutoff = p[cutoff];
		c.resonance = p[resonance];
		c.filtEnvAmt = p[filt_env];
		c.filtKbdAmt = p[filt_kbd];
		c.filtA = p[filt_a];
		c.filtD = p[filt_d];
		c.filtS = p[filt_s];
		c.filtR = p[filt_r];
		c.ampA = p[amp_a];
		c.ampD = p[amp_d];
		c.ampS = p[amp_s];
		c.ampR = p[amp_r];
		c.lfoFreq = p[lfo_freq];
		c.lfoSaw = p[lfo_saw] >= 0.5f;
		c.lfoTri = p[lfo_tri] >= 0.5f;
		c.lfoSquare = p[lfo_square] >= 0.5f;
		c.modFiltEnvAmt = p[mod_fenv];
		c.routeFiltEnv = Route(int(p[route_fenv]));
		c.modOscBAmt = p[mod_oscb];
		c.routeOscB = Route(int(p[route_oscb]));
		c.modLfoAmt = p[mod_lfo];
		c.routeLfo = Route(int(p[route_lfo]));
		c.destOscAFreq = Dest(int(p[dest_osca_freq]));
		c.destOscAPw = Dest(int(p[dest_osca_pw]));
		c.destOscBFreq = Dest(int(p[dest_oscb_freq]));
		c.destOscBPw = Dest(int(p[dest_oscb_pw]));
		c.destFilter = Dest(int(p[dest_filter]));
		c.retrig = p[retrig] >= 0.5f;
		c.repeat = p[repeat] >= 0.5f;
		c.drone = p[drone] >= 0.5f;
		c.seq = SeqBank(int(p[seq]));
		c.record = p[record] >= 0.5f;
		c.arp = Arp(int(p[arp]));
		c.volume = p[volume];
		c.masterTune = p[tune];
		g_machine->setControls(c);
		Wheels w;
		w.pitch = p[pitch_wheel];
		w.mod = p[mod_wheel];
		g_machine->setWheels(w);
		const bool on = p[power] >= 0.5f;
		if (on != g_machine->powered()) {
			if (on)
				g_machine->powerOn();
			else
				g_machine->powerOff();
			for (int k = 0; k < Board::kKeys; ++k) // both clear the keyboard
				g_machine->setKey(k, g_wanted[k]);
		}
	}
	if (!g_started) {
		g_started = true;
		g_machine->prepare(g_rate); // settles the circuit on the stored knobs, so they do not thump
	}
}

// The firmware picks the key that sounds (low note, arpeggio), so the octave follows the key it puts on the DAC.
void followOctave()
{
	const int key = g_machine->board().dac() - kDacOfFirstKey;
	const bool keyboard = SeqBank(int(p[seq])) == SeqBank::Off && key >= 0 && key < Board::kKeys;
	const int octave = keyboard ? g_keyOctave[key] : 0;
	if (octave == g_octave)
		return;
	g_octave = octave;
	g_dirty = true;
	apply();
}

void pressWaiting()
{
	for (int k = 0; k < Board::kKeys; ++k)
		if (g_wanted[k] && !g_machine->key(k))
			g_machine->setKey(k, true);
	g_waitSamples = 0;
}

bool anyKeyDown()
{
	for (int k = 0; k < Board::kKeys; ++k)
		if (g_machine->key(k))
			return true;
	return false;
}

} // namespace

int lemus_create(double sampleRate, uint32_t seed)
{
	for (int i = 0; i < kNumParams; ++i)
		p[i] = kParams[i].def;
	std::fill(std::begin(g_noteHeld), std::end(g_noteHeld), false);
	std::fill(std::begin(g_wanted), std::end(g_wanted), false);
	std::fill(std::begin(g_keyOctave), std::end(g_keyOctave), 0);
	g_folding = false;
	g_octave = 0;
	g_waitSamples = 0;
	g_dirty = true;
	g_started = false;
	g_rate = sampleRate;
	g_machine = std::make_unique<Machine>();
	g_machine->setSeed(seed);
	g_machine->prepare(sampleRate);
	return 0;
}

void lemus_destroy() { g_machine.reset(); }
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

// The unit's keyboard has no velocity.
void lemus_note_on(int note, int)
{
	if (note < 0 || note > 127)
		return;
	apply();
	const int key = keyOf(note);
	g_noteHeld[note] = true;
	g_wanted[key] = true;
	g_keyOctave[key] = octaveOf(note);
	g_folding = g_folding || g_keyOctave[key] != 0;
	// A tracker lets a note go and plays the next at the same instant. The firmware scans the keys every few milliseconds,
	// would miss the gap and tie the notes, so the press waits until it has let the gate go.
	if (g_waitSamples == 0 || anyKeyDown())
		pressWaiting();
}

void lemus_note_off(int note)
{
	if (note < 0 || note > 127 || !g_noteHeld[note])
		return;
	g_noteHeld[note] = false;
	const int key = keyOf(note);
	for (int n = 0; n < 128; ++n)
		if (g_noteHeld[n] && keyOf(n) == key) {
			g_keyOctave[key] = octaveOf(n);
			return;
		}
	g_wanted[key] = false;
	g_machine->setKey(key, false);
	g_waitSamples = int(kScanSeconds * g_rate);
}

void lemus_all_notes_off()
{
	for (int n = 0; n < 128; ++n)
		lemus_note_off(n);
}

void lemus_process(const float *in, float *outL, float *outR, int frames)
{
	apply();
	Jacks jacks;
	jacks.extAudio = in != nullptr;
	g_machine->setJacks(jacks);
	for (int at = 0; at < frames;) {
		if (g_waitSamples > 0 && !g_machine->board().gate())
			pressWaiting();
		if (g_folding)
			followOctave();
		int n = g_waitSamples > 0 || g_folding ? std::min(kSlice, frames - at) : frames - at;
		if (g_waitSamples > 0)
			n = std::min(n, g_waitSamples);
		g_machine->render(outL + at, n, in != nullptr ? in + at : nullptr);
		at += n;
		if (g_waitSamples > 0 && (g_waitSamples -= n) == 0)
			pressWaiting();
	}
	std::copy(outL, outL + frames, outR);
}

uint32_t lemus_lamps() { return g_machine->board().gate() ? 1u : 0u; }

int lemus_save_state(uint8_t *data, int capacity)
{
	const auto ram = g_machine->saveRam();
	std::copy_n(ram.begin(), std::min(int(ram.size()), capacity), data);
	return int(ram.size());
}

int lemus_load_state(const uint8_t *data, int size)
{
	return g_machine->loadRam(std::vector<uint8_t>(data, data + size)) ? 0 : -1;
}
