// license:BSD-3-Clause
/**
 * PS1SPUSynth - plays notes on MAME's PlayStation SPU (upstream/, unchanged).
 *
 * The SPU has 24 voices that play 4-bit ADPCM from 512 KB of sound memory, each
 * with a pitch register, a hardware envelope and a signed left and right volume.
 * This file only does what a game's sound driver did: it encodes the waves into
 * sound memory, picks a voice for each note and writes the registers. All sound
 * comes from spu_device::generate().
 */

#include "emu.h"
#include "spu.h"
#include "spureverb.h"

#include <algorithm>
#include <emscripten/bind.h>
#include <array>

namespace {

constexpr uint32_t SPU_CLOCK = 33868800;    // 768 cycles for each 44100 Hz sample
constexpr double SPU_RATE = 44100.0;
constexpr uint32_t RAM_SIZE = 512 * 1024;
constexpr uint32_t FIRST_SAMPLE = 0x1000;   // the console keeps the first 4 KB for capture buffers
constexpr int VOICES = 24;
constexpr int PACKET_SAMPLES = 28;
constexpr int PACKET_BYTES = 16;
constexpr int CHUNK = 16; // a note starts at the next chunk: 0.4 ms at most
constexpr double PI2 = 6.283185307179586;

// Register byte offsets
enum : uint32_t {
	R_VOL_L = 0x0, R_VOL_R = 0x2, R_PITCH = 0x4, R_ADDR = 0x6, R_ADSL = 0x8, R_SRRR = 0xa, R_REPEAT = 0xe,
	R_REVERB_L = 0x184, R_REVERB_R = 0x186, R_KEY_ON = 0x188, R_KEY_OFF = 0x18c,
	R_FM = 0x190, R_NOISE = 0x194, R_REVERB = 0x198, R_TRANSFER = 0x1a6, R_CTRL = 0x1aa,
	R_REVERB_CONFIG = 0x1c0
};

enum Param {
	P_VOLUME, P_WAVE, P_TRANSPOSE, P_FINE_TUNE, P_VOLUME_LEFT, P_VOLUME_RIGHT,
	P_ATTACK_MODE, P_ATTACK_RATE, P_DECAY_RATE, P_SUSTAIN_LEVEL, P_SUSTAIN_MODE, P_SUSTAIN_DIRECTION,
	P_SUSTAIN_RATE, P_RELEASE_MODE, P_RELEASE_RATE, P_NOISE, P_NOISE_CLOCK,
	P_PITCH_MODULATION, P_MODULATOR_WAVE, P_MODULATOR_PITCH, P_MODULATOR_LEVEL,
	P_REVERB, P_REVERB_TYPE, P_REVERB_LEFT, P_REVERB_RIGHT, P_COUNT
};

enum Wave { SINE, TRIANGLE, SAWTOOTH, SQUARE, PULSE, ORGAN, VOWEL, ENSEMBLE, BUILT_IN_WAVES, LOADED = BUILT_IN_WAVES, WAVES };

// Reverb types the emulator has a sound for. "Echo" and "Delay" exist in its table
// without a reverb configuration, so they would do nothing.
constexpr const char *REVERB_NAMES[] = { "Room", "Studio Small", "Studio Medium", "Studio Large", "Hall", "Space Echo", "Half Echo" };
constexpr int REVERB_TYPES = 7;

// Each built-in wave is stored once per zone, so a key plays near 44100 Hz and a
// high key has no harmonics above half the rate. Periods divide the packet loop.
constexpr int ZONE_PERIOD[] = { 224, 112, 56, 28 };
constexpr int ZONES = 4;

struct Region {
	uint32_t start = 0;      // bytes
	uint32_t loop = 0;       // bytes, 0 = plays once
	uint32_t packets = 0;
	double pitch_for_hz = 0; // pitch register for 1 Hz
};

/** Adds one sample run to `out` as SPU ADPCM. The loop start packet uses filter 0,
 *  which needs no earlier samples, so every pass of the loop decodes the same. */
void encode_adpcm(const std::vector<int16_t> &pcm, int loop_packet, std::vector<uint8_t> &out)
{
	static constexpr int F[5][2] = { { 0, 0 }, { 60, 0 }, { 115, -52 }, { 98, -55 }, { 122, -60 } };
	const int packets = (int(pcm.size()) + PACKET_SAMPLES - 1) / PACKET_SAMPLES;
	int h0 = 0, h1 = 0;

	for (int p = 0; p < packets; p++)
	{
		int in[PACKET_SAMPLES];
		for (int i = 0; i < PACKET_SAMPLES; i++)
		{
			const size_t at = size_t(p) * PACKET_SAMPLES + i;
			in[i] = at < pcm.size() ? pcm[at] : 0;
		}

		double best = 1e300;
		int best_filter = 0, best_shift = 0, best_h0 = 0, best_h1 = 0;
		std::array<int, PACKET_SAMPLES> best_nibbles{};

		const int filters = (p == 0 || p == loop_packet) ? 1 : 5;
		for (int f = 0; f < filters; f++)
		{
			// The largest difference to code gives the shift; quantisation error in
			// the history can move the best one by a step, so try the neighbours.
			int peak = 1, a = h0, b = h1;
			for (int s : in)
			{
				peak = std::max(peak, std::abs(s - ((a * F[f][0] + b * F[f][1] + 32) >> 6)));
				b = a; a = s;
			}
			int fit = 12;
			while (fit > 0 && (7 << (12 - fit)) < peak) fit--;

			for (int shift = std::max(0, fit - 1); shift <= std::min(12, fit + 1); shift++)
			{
				const int step = 1 << (12 - shift);
				std::array<int, PACKET_SAMPLES> nibbles{};
				double error = 0;
				a = h0; b = h1;
				for (int i = 0; i < PACKET_SAMPLES; i++)
				{
					const int predicted = (a * F[f][0] + b * F[f][1] + 32) >> 6;
					int n = std::clamp(int(std::lround(double(in[i] - predicted) / step)), -8, 7);
					// The decoder does not clip, so the coded value must stay in 16 bits
					while (n > -8 && predicted + n * step > 32767) n--;
					while (n < 7 && predicted + n * step < -32768) n++;
					const int decoded = predicted + n * step;
					if (decoded > 32767 || decoded < -32768) { error = 1e300; break; }
					const double e = in[i] - decoded;
					error += e * e;
					nibbles[i] = n;
					b = a; a = decoded;
				}
				if (error < best)
				{
					best = error; best_filter = f; best_shift = shift;
					best_h0 = a; best_h1 = b; best_nibbles = nibbles;
				}
			}
		}

		h0 = best_h0; h1 = best_h1;
		out.push_back(uint8_t(best_filter << 4 | best_shift));
		uint8_t flags = 0;
		if (p == loop_packet) flags |= 4 | 2;
		if (p == packets - 1) flags |= loop_packet >= 0 ? 1 | 2 : 1;
		out.push_back(flags);
		for (int i = 0; i < PACKET_SAMPLES; i += 2)
			out.push_back(uint8_t((best_nibbles[i] & 15) | (best_nibbles[i + 1] & 15) << 4));
	}
}

/** Amplitude of harmonic h; `hz` is the frequency it has at the zone's own pitch. */
double harmonic(int wave, int h, double hz)
{
	const auto formant = [hz](double centre, double width, double gain) {
		const double d = (hz - centre) / width;
		return gain * std::exp(-d * d);
	};
	switch (wave)
	{
		case SINE:     return h == 1 ? 1 : 0;
		case TRIANGLE: return h & 1 ? ((h / 2) & 1 ? -1.0 : 1.0) / (h * h) : 0;
		case SQUARE:   return h & 1 ? 1.0 / h : 0;
		case PULSE:    return std::sin(PI2 * h / 16) / h;            // one eighth of the cycle
		case ORGAN:    return h == 1 || h == 2 || h == 3 || h == 4 ? 1.0 / h : h == 6 || h == 8 ? 0.15 : 0;
		case VOWEL:    return 0.08 / h + formant(730, 130, 1) + formant(1090, 150, 0.5) + formant(2440, 220, 0.25);
		default:       return 1.0 / h;                                // sawtooth, and each ensemble player
	}
}

std::vector<int16_t> make_wave(int wave, int period)
{
	// The ensemble is three saws one loop cycle apart (13 cents), so it needs a long loop
	const bool ensemble = wave == ENSEMBLE;
	const int cycles = ensemble ? 128 : 32;
	const int n = period * cycles;
	std::vector<double> sine(n), sum(n, 0.0);
	for (int i = 0; i < n; i++) sine[i] = std::sin(PI2 * i / n);

	for (int h = 1; h < period / 2; h++)
	{
		const double a = harmonic(wave, h, h * SPU_RATE / period);
		if (a == 0) continue;
		for (int player = ensemble ? -1 : 0; player <= (ensemble ? 1 : 0); player++)
		{
			const int64_t turns = int64_t(cycles + player) * h;
			const int64_t phase = player * int64_t(n) / 3 + n;
			for (int i = 0; i < n; i++)
				sum[i] += a * sine[(turns * i + phase) % n];
		}
	}

	double peak = 0, power = 0;
	for (double s : sum) { peak = std::max(peak, std::fabs(s)); power += s * s; }
	const double scale = 32767 * std::min(0.25 / std::sqrt(power / n), 0.9 / peak);
	std::vector<int16_t> pcm(n);
	for (int i = 0; i < n; i++) pcm[i] = int16_t(std::lround(sum[i] * scale));
	return pcm;
}

} // namespace

class PS1SPUSynth : public spu_device
{
public:
	PS1SPUSynth() : spu_device(machine_config(), "spu", nullptr, SPU_CLOCK)
	{
		device_start();
		device_reset();
		m_param[P_VOLUME] = 1;
		m_param[P_WAVE] = SAWTOOTH;
		m_param[P_VOLUME_LEFT] = m_param[P_VOLUME_RIGHT] = 50;
		m_param[P_ATTACK_RATE] = 20;
		m_param[P_DECAY_RATE] = 10;
		m_param[P_SUSTAIN_LEVEL] = 12;
		m_param[P_SUSTAIN_RATE] = 127;
		m_param[P_RELEASE_RATE] = 14;
		m_param[P_NOISE_CLOCK] = 48;
		m_param[P_MODULATOR_PITCH] = 12;
		m_param[P_MODULATOR_LEVEL] = 8;
		m_param[P_REVERB_TYPE] = 4;
		m_param[P_REVERB_LEFT] = m_param[P_REVERB_RIGHT] = 50;

		for (int w = 0; w < BUILT_IN_WAVES; w++)
			for (int z = 0; z < ZONES; z++)
			{
				m_region[w][z] = store(make_wave(w, ZONE_PERIOD[z]), 0);
				m_region[w][z].pitch_for_hz = 4096.0 * ZONE_PERIOD[z] / SPU_RATE;
			}
		m_loaded_at = m_next_free;
		write_control();
		write_reverb();
	}

	~PS1SPUSynth() override { device_stop(); }

	void initialize(int sample_rate) { m_step = SPU_RATE / std::max(8000, sample_rate); }

	void noteOn(int note, int velocity)
	{
		if (note < 0 || note > 127) return;
		if (velocity <= 0) { noteOff(note); return; }
		noteOff(note);

		const bool pair = m_param[P_PITCH_MODULATION] != 0;
		const int v = allocate(pair);
		Voice &voice = m_voice[v];
		voice = Voice();
		voice.note = note;
		voice.held = true;
		voice.age = ++m_age;
		voice.velocity = std::min(velocity, 127) / 127.0;
		if (pair)
		{
			Voice &mod = m_voice[v - 1];
			mod = Voice();
			mod.note = note;
			mod.modulates = true;
			mod.age = m_age;
			start_voice(v - 1, int(m_param[P_MODULATOR_WAVE]), 0);
			// Fast attack, then a steady level: the modulation depth
			reg_voice(v - 1, R_ADSL, uint16_t(m_param[P_MODULATOR_LEVEL]));
			reg_voice(v - 1, R_SRRR, 127 << 6);
		}
		start_voice(v, int(m_param[P_WAVE]), m_offset_packets);
		m_offset_packets = 0;
		reg_voice(v, R_ADSL, envelope_low());
		reg_voice(v, R_SRRR, envelope_high());

		write_switches();
		uint32_t keys = 1u << v;
		if (pair) keys |= 1u << (v - 1);
		write_mask(R_KEY_ON, keys);
		// Past the loop start its mark is never read, so name the loop by register
		if (voice.skipped) reg_voice(v, R_REPEAT, uint16_t(voice.region.loop >> 3));
	}

	/** The level of the newest voice on this key, as if struck at this velocity, without a new attack. */
	void setNoteVolume(int note, int velocity)
	{
		for (int v = 0; v < VOICES; v++)
		{
			if (!m_voice[v].held || m_voice[v].note != note) continue;
			m_voice[v].velocity = std::clamp(velocity, 0, 127) / 127.0;
			write_volume(v);
		}
	}

	void noteOff(int note)
	{
		uint32_t keys = 0;
		for (int v = 0; v < VOICES; v++)
			if (m_voice[v].held && m_voice[v].note == note) { m_voice[v].held = false; keys |= 1u << v; }
		if (keys) write_mask(R_KEY_OFF, keys);
	}

	void allNotesOff()
	{
		uint32_t keys = 0;
		for (int v = 0; v < VOICES; v++)
			if (m_voice[v].held) { m_voice[v].held = false; keys |= 1u << v; }
		if (keys) write_mask(R_KEY_OFF, keys);
	}

	void pitchBend(float semitones) { m_bend = std::isfinite(semitones) ? semitones : 0; write_all_pitches(); }

	/** Start position of the next note, in samples (each packet holds 28). */
	void setSampleOffset(int samples) { m_offset_packets = std::max(0, samples) / PACKET_SAMPLES; }

	void setParameter(int id, float value)
	{
		static constexpr float RANGE[P_COUNT][2] = {
			{ 0, 1 }, { 0, WAVES - 1 }, { -24, 24 }, { -100, 100 }, { -100, 100 }, { -100, 100 },
			{ 0, 1 }, { 0, 107 }, { 0, 15 }, { 0, 15 }, { 0, 1 }, { 0, 1 },
			{ 0, 127 }, { 0, 1 }, { 0, 26 }, { 0, 1 }, { 0, 63 },
			{ 0, 1 }, { 0, WAVES - 1 }, { -24, 36 }, { 0, 15 },
			{ 0, 1 }, { 0, REVERB_TYPES - 1 }, { -100, 100 }, { -100, 100 }
		};
		if (id < 0 || id >= P_COUNT || !std::isfinite(value)) return;
		value = std::clamp(value, RANGE[id][0], RANGE[id][1]);
		if (id != P_VOLUME && id != P_FINE_TUNE) value = std::round(value);
		m_param[id] = value;

		switch (id)
		{
			case P_TRANSPOSE: case P_FINE_TUNE: case P_MODULATOR_PITCH: write_all_pitches(); break;
			case P_VOLUME_LEFT: case P_VOLUME_RIGHT:
				for (int v = 0; v < VOICES; v++) write_volume(v);
				break;
			case P_NOISE: case P_REVERB: write_switches(); break;
			case P_NOISE_CLOCK: write_control(); break;
			case P_REVERB_TYPE: case P_REVERB_LEFT: case P_REVERB_RIGHT: write_reverb(); break;
			default: break; // read at the next key on, as the chip does, or in process()
		}
	}

	void controlChange(int cc, int value)
	{
		if (cc == 7) setParameter(P_VOLUME, value / 127.0f);
		else if (cc == 120 || cc == 123) allNotesOff();
	}

	void programChange(int program) { setParameter(P_WAVE, float(program)); }

	/** Encodes 16-bit mono samples into the free sound memory and selects them.
	 *  Returns the number of samples that fitted. */
	int loadSample(uintptr_t data, int samples, float rate, int base_note, bool loops)
	{
		if (!data || samples <= 0 || !(rate > 0)) return 0;
		const int room = int((RAM_SIZE - m_loaded_at) / PACKET_BYTES) * PACKET_SAMPLES;
		const int n = std::min(samples, room);
		const int16_t *src = reinterpret_cast<const int16_t *>(data);
		spureg.chon = 0;
		m_voice.fill(Voice());
		m_next_free = m_loaded_at;
		Region region = store(std::vector<int16_t>(src, src + n), loops ? 0 : -1);
		region.pitch_for_hz = 4096.0 * rate / SPU_RATE / note_hz(base_note);
		for (Region &r : m_region[LOADED]) r = region;
		m_param[P_WAVE] = LOADED;
		return n;
	}

	void process(uintptr_t left, uintptr_t right, int frames)
	{
		float *l = reinterpret_cast<float *>(left), *r = reinterpret_cast<float *>(right);
		const float gain = float(m_param[P_VOLUME]) / 32768.0f;
		for (int i = 0; i < frames; i++)
		{
			while (m_phase >= 1) { next_frame(); m_phase -= 1; }
			l[i] = hermite(0) * gain;
			r[i] = hermite(1) * gain;
			m_phase += m_step;
		}
	}

	int activeVoices() const { return __builtin_popcount(spureg.chon & 0xffffff); }

private:
	struct Voice
	{
		int note = -1;
		bool held = false, modulates = false, skipped = false;
		uint32_t age = 0;
		double velocity = 0;
		Region region;
	};

	static double note_hz(double note) { return 440.0 * std::pow(2.0, (note - 69) / 12); }

	void reg16(uint32_t byte_offset, uint16_t value) { write(byte_offset / 2, value); }
	void reg_voice(int v, uint32_t r, uint16_t value) { reg16(v * 0x10 + r, value); }
	void write_mask(uint32_t r, uint32_t mask) { reg16(r, uint16_t(mask)); reg16(r + 2, uint16_t(mask >> 16)); }
	bool sounding(int v) const { return spureg.chon >> v & 1; }

	Region store(const std::vector<int16_t> &pcm, int loop_packet)
	{
		std::vector<uint8_t> data;
		encode_adpcm(pcm, loop_packet, data);
		Region region;
		region.start = m_next_free;
		region.loop = loop_packet >= 0 ? m_next_free + loop_packet * PACKET_BYTES : 0;
		region.packets = uint32_t(data.size() / PACKET_BYTES);
		reg16(R_TRANSFER, uint16_t(m_next_free >> 3));
		start_dma(data.data(), true, uint32_t(data.size()));
		m_next_free += uint32_t(data.size());
		return region;
	}

	/** A free voice, else the oldest released one, else the oldest. With pitch
	 *  modulation a note takes two neighbours: voice n - 1 bends voice n. */
	int allocate(bool pair)
	{
		int best = -1;
		uint64_t best_rank = ~uint64_t(0);
		for (int v = pair ? 1 : 0; v < VOICES; v += pair ? 2 : 1)
		{
			uint64_t rank = 0;
			for (int part = pair ? v - 1 : v; part <= v; part++)
			{
				if (!sounding(part)) continue;
				const Voice &voice = m_voice[part];
				const bool busy = voice.held || (voice.modulates && m_voice[part + 1].held);
				rank = std::max(rank, (uint64_t(busy ? 2 : 1) << 32) + voice.age);
			}
			if (rank < best_rank) { best_rank = rank; best = v; }
		}
		// A stolen voice can be half of a pair; the other half must not play on alone
		const int first = pair ? best - 1 : best;
		uint32_t orphans = 0;
		if (m_voice[best].modulates && best + 1 < VOICES) orphans |= 1u << (best + 1);
		if (first > 0 && m_voice[first - 1].modulates) orphans |= 1u << (first - 1);
		for (int v = 0; v < VOICES; v++)
			if (orphans >> v & 1) m_voice[v] = Voice();
		if (orphans) write_mask(R_KEY_OFF, orphans);
		return best;
	}

	void start_voice(int v, int wave, uint32_t offset_packets)
	{
		if (!m_region[wave][0].packets) wave = SINE; // nothing loaded yet
		const double hz = voice_hz(v);
		int zone = 0;
		while (zone < ZONES - 1 && hz * m_region[wave][zone].pitch_for_hz > 4096) zone++;
		Voice &voice = m_voice[v];
		voice.region = m_region[wave][zone];
		// An offset past the end plays from the start
		if (offset_packets >= voice.region.packets) offset_packets = 0;
		voice.skipped = offset_packets && voice.region.loop;
		reg_voice(v, R_ADDR, uint16_t((voice.region.start + offset_packets * PACKET_BYTES) >> 3));
		reg_voice(v, R_REPEAT, 0);
		write_pitch(v);
		write_volume(v);
	}

	double voice_hz(int v) const
	{
		const Voice &voice = m_voice[v];
		const double shift = voice.modulates ? m_param[P_MODULATOR_PITCH] : 0;
		return note_hz(voice.note + m_param[P_TRANSPOSE] + m_param[P_FINE_TUNE] / 100 + m_bend + shift);
	}

	void write_pitch(int v)
	{
		const double pitch = voice_hz(v) * m_voice[v].region.pitch_for_hz;
		reg_voice(v, R_PITCH, uint16_t(std::clamp(std::lround(pitch), 1L, 0x3fffL)));
	}

	void write_all_pitches()
	{
		for (int v = 0; v < VOICES; v++)
			if (m_voice[v].note >= 0) write_pitch(v);
	}

	void write_volume(int v)
	{
		const Voice &voice = m_voice[v];
		if (voice.note < 0) return;
		const double level = voice.modulates ? 0 : voice.velocity * 0x3fff / 100;
		// 15 bits signed: a negative volume turns the phase over. Bit 15 would ask for a sweep.
		reg_voice(v, R_VOL_L, uint16_t(int(std::lround(level * m_param[P_VOLUME_LEFT])) & 0x7fff));
		reg_voice(v, R_VOL_R, uint16_t(int(std::lround(level * m_param[P_VOLUME_RIGHT])) & 0x7fff));
	}

	uint16_t envelope_low() const
	{
		// Rates past the emulator's table (100 exponential, 108 linear) divide by zero
		const int attack = std::min(int(m_param[P_ATTACK_RATE]), m_param[P_ATTACK_MODE] ? 99 : 107);
		return uint16_t((m_param[P_ATTACK_MODE] ? 0x8000 : 0) | attack << 8 | int(m_param[P_DECAY_RATE]) << 4 | int(m_param[P_SUSTAIN_LEVEL]));
	}

	uint16_t envelope_high() const
	{
		return uint16_t((m_param[P_SUSTAIN_MODE] ? 0x8000 : 0) | (m_param[P_SUSTAIN_DIRECTION] ? 0x4000 : 0)
			| int(m_param[P_SUSTAIN_RATE]) << 6 | (m_param[P_RELEASE_MODE] ? 0x20 : 0) | int(m_param[P_RELEASE_RATE]));
	}

	void write_switches()
	{
		uint32_t fm = 0, carriers = 0;
		for (int v = 0; v < VOICES; v++)
		{
			if (m_voice[v].note < 0) continue;
			if (m_voice[v].modulates) fm |= 2u << v;
			else carriers |= 1u << v;
		}
		write_mask(R_FM, fm);
		write_mask(R_NOISE, m_param[P_NOISE] ? carriers : 0);
		write_mask(R_REVERB, m_param[P_REVERB] ? carriers : 0);
	}

	void write_control() { reg16(R_CTRL, uint16_t(0xc080 | int(m_param[P_NOISE_CLOCK]) << 8)); }

	void write_reverb()
	{
		reg16(R_REVERB_L, uint16_t(int16_t(m_param[P_REVERB_LEFT] * 0x7fff / 100)));
		reg16(R_REVERB_R, uint16_t(int16_t(m_param[P_REVERB_RIGHT] * 0x7fff / 100)));
		const char *name = REVERB_NAMES[int(m_param[P_REVERB_TYPE])];
		const reverb_preset *preset = reverb_presets;
		while (strcmp(preset->name, name)) preset++;
		for (int i = 0; i < 32; i++) reg16(R_REVERB_CONFIG + i * 2, preset->param[i]);
	}

	void next_frame()
	{
		if (m_chunk_at == CHUNK)
		{
			generate(m_chunk, sizeof(m_chunk));
			m_chunk_at = 0;
			retire_voices();
		}
		for (int c = 0; c < 2; c++)
		{
			for (int i = 0; i < 3; i++) m_history[c][i] = m_history[c][i + 1];
			m_history[c][3] = m_chunk[m_chunk_at * 2 + c];
		}
		m_chunk_at++;
	}

	/** Forgets voices the chip has finished, and ends the modulator of each. */
	void retire_voices()
	{
		uint32_t keys = 0;
		for (int v = 0; v < VOICES; v++)
		{
			if (m_voice[v].note < 0 || sounding(v)) continue;
			if (!m_voice[v].modulates && v > 0 && m_voice[v - 1].modulates) keys |= 1u << (v - 1);
			m_voice[v] = Voice();
		}
		if (keys) write_mask(R_KEY_OFF, keys);
	}

	float hermite(int c) const
	{
		const float *h = m_history[c], t = float(m_phase);
		const float a = 0.5f * (h[3] - h[0]) + 1.5f * (h[1] - h[2]);
		const float b = h[0] - 2.5f * h[1] + 2 * h[2] - 0.5f * h[3];
		return ((a * t + b) * t + 0.5f * (h[2] - h[0])) * t + h[1];
	}

	std::array<Voice, VOICES> m_voice;
	Region m_region[WAVES][ZONES];
	double m_param[P_COUNT] = {};
	double m_bend = 0, m_phase = 0, m_step = 1;
	uint32_t m_age = 0, m_offset_packets = 0, m_next_free = FIRST_SAMPLE, m_loaded_at = 0;
	int m_chunk_at = CHUNK;
	int16_t m_chunk[CHUNK * 2] = {};
	float m_history[2][4] = {};
};

EMSCRIPTEN_BINDINGS(PS1SPUSynth) {
	emscripten::class_<PS1SPUSynth>("PS1SPUSynth")
		.constructor<>()
		.function("initialize", &PS1SPUSynth::initialize)
		.function("noteOn", &PS1SPUSynth::noteOn)
		.function("noteOff", &PS1SPUSynth::noteOff)
		.function("setNoteVolume", &PS1SPUSynth::setNoteVolume)
		.function("allNotesOff", &PS1SPUSynth::allNotesOff)
		.function("setParameter", &PS1SPUSynth::setParameter)
		.function("controlChange", &PS1SPUSynth::controlChange)
		.function("pitchBend", &PS1SPUSynth::pitchBend)
		.function("programChange", &PS1SPUSynth::programChange)
		.function("setSampleOffset", &PS1SPUSynth::setSampleOffset)
		.function("loadSample", &PS1SPUSynth::loadSample)
		.function("activeVoices", &PS1SPUSynth::activeVoices)
		.function("process", &PS1SPUSynth::process);
}
