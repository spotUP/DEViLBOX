// One DX7 (sixteen voices) behind a C interface for the AudioWorklet: the firmware-free controller of dx7Lib/clean and the
// two sound chips (EGS, OPS), joined as dx7Lib/device.cpp does. One unit per module instance.
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <memory>

#include <emscripten/emscripten.h>

#include "EGS.h"
#include "filter.h"
#include "clean/Core.h"

using namespace dx7clean;
using dx7Emu::EGS;
using dx7Emu::LP1;

namespace
{
	// Where a row of the table lives. Voice: byte of the 155 byte voice; OpOn: bit of the operator switches;
	// Function: a function parameter; Assign: one of the three targets of a controller; Control, Pedal: a MIDI controller
	enum class Kind : uint8_t { Voice, OpOn, Function, Assign, Tune, Control, Pedal, Bend, Pressure, Expression };

	struct Row { const char* key; Kind kind; uint8_t at; int16_t min, max, bias; };

	constexpr Row Rows[] = {
#include "params.inc"
	};
	constexpr int RowCount = sizeof(Rows) / sizeof(Rows[0]);

	constexpr double NativeRate = 49096.0;	// dx7Lib/device.h
	// device.cpp: output of the volume DAC per 3 bit code
	// Sixteen keys at full velocity add up to 2.1 times full scale (measured, one carrier each): the sum leaves 8 dB lower
	constexpr float Headroom = 0.4f;
	constexpr float DacGain[8] = {0, 710 / 4790.0f, 200 / 4790.0f, 2590 / 4790.0f, 100 / 4790.0f, 1390 / 4790.0f, 380 / 4790.0f, 4790 / 4790.0f};

	// The chips run at 49096 Hz. A windowed sinc filter (Kaiser, 24 taps, 256 phases) brings that to the rate of the host
	constexpr int Taps = 24, Phases = 256, Ring = 64;

	struct Resampler
	{
		float table[Phases + 1][Taps];
		float ring[Ring] = {};
		int head = 0;		// where the next native sample goes
		double frac = 0.0;	// how far the output is past the native sample Taps / 2 behind the head
		double step = 1.0;

		static double bessel0(const double _x)
		{
			double sum = 1.0, term = 1.0;
			for(int k = 1; k < 32; ++k)
			{
				term *= (_x / (2.0 * k)) * (_x / (2.0 * k));
				sum += term;
			}
			return sum;
		}

		void setRate(const double _rate)
		{
			step = NativeRate / _rate;
			const double cutoff = 0.92 * std::min(1.0, _rate / NativeRate), beta = 8.0, pi = 3.14159265358979323846;
			for(int p = 0; p <= Phases; ++p)
			{
				double sum = 0.0, taps[Taps];
				for(int t = 0; t < Taps; ++t)
				{
					const double x = t - (Taps / 2 - 1) - static_cast<double>(p) / Phases;
					const double w = x / (Taps / 2.0);
					const double window = std::fabs(w) < 1.0 ? bessel0(beta * std::sqrt(1.0 - w * w)) / bessel0(beta) : 0.0;
					const double sinc = x == 0.0 ? cutoff : std::sin(pi * cutoff * x) / (pi * x);
					taps[t] = sinc * window;
					sum += taps[t];
				}
				for(int t = 0; t < Taps; ++t)
					table[p][t] = static_cast<float>(taps[t] / sum);
			}
		}

		void push(const float _s)
		{
			ring[head] = _s;
			head = (head + 1) & (Ring - 1);
		}

		float read() const
		{
			const double at = frac * Phases;
			const int p = static_cast<int>(at);
			const float mix = static_cast<float>(at - p);
			const float* a = table[p];
			const float* b = table[p + 1];
			float out = 0.0f;
			for(int t = 0; t < Taps; ++t)
				out += ring[(head - Taps + t) & (Ring - 1)] * (a[t] + (b[t] - a[t]) * mix);
			return out;
		}
	};

	struct Unit
	{
		uint8_t egsRegs[256] = {};
		EGS egs{egsRegs};
		Core core;
		uint8_t opsMode = 0, dac = 7;
		LP1 dacFilter;
		float expression = 1.0f;
		Resampler resampler;
		float values[RowCount];
		bool played = false;	// a key was pressed since the unit was made

		Unit(const double _rate)
		{
			dacFilter.set_f(10.6f / static_cast<float>(NativeRate));
			resampler.setRate(_rate);
			resampler.frac = 1.0;	// the first output sample waits for a native one
			for(int i = 0; i < RowCount; ++i)
				values[i] = NAN;
			core.onWrite = [this](const uint16_t _addr, const uint8_t _value, uint64_t) { busWrite(_addr, _value); };
			settle(4096);
		}

		// device.cpp: the EGS registers at 0x3000, the OPS mode and algorithm at 0x2804 and 0x2805, the volume DAC at 0x280A
		void busWrite(const uint16_t _addr, const uint8_t _value)
		{
			if((_addr & 0xff00) == 0x3000)
			{
				egsRegs[_addr & 0xff] = _value;
				egs.update(static_cast<uint8_t>(_addr));
			}
			else if(_addr == 0x2804)
				opsMode = _value;
			else if(_addr == 0x2805)
				egs.setAlgorithm(opsMode, _value);
			else if(_addr == 0x280a)
				dac = _value & 7;
		}

		// One sample of the chips: 24 controller cycles, 96 EGS clocks
		float native()
		{
			float out[4];
			int count = 0;
			core.advance(regs::kCyclesPerSample);
			egs.clock(out, count, 96);
			return out[0] * Headroom * dacFilter.operate(DacGain[dac] * expression + 1e-18f);
		}

		// Lets the controller finish what it was sent, unheard
		void settle(const int _samples)
		{
			for(int i = 0; i < _samples; ++i)
				native();
		}

		void midi(std::initializer_list<uint8_t> _bytes) { core.midiIn(_bytes.begin(), _bytes.size()); }

		uint8_t assign(const int _controller) const
		{
			uint8_t bits = 0;
			for(int i = 0; i < RowCount; ++i)
				if(Rows[i].kind == Kind::Assign && Rows[i].at / 4 == _controller && values[i] > 0.5f)
					bits |= static_cast<uint8_t>(1 << (Rows[i].at & 3));
			return bits;
		}

		uint8_t opMask() const
		{
			uint8_t mask = 0;
			for(int i = 0; i < RowCount; ++i)
				if(Rows[i].kind == Kind::OpOn && !(values[i] < 0.5f))
					mask |= static_cast<uint8_t>(1 << Rows[i].at);
			return mask;
		}

		static uint8_t stored(const Row& _r, const float _value) { return static_cast<uint8_t>(std::lround(_value) + _r.bias); }

		// `first`: the unit takes the value as held in its memory at power-on, nothing restarts
		void function(const uint8_t _param, const uint8_t _value, const bool _first)
		{
			if(_first)
				core.presetFunction(_param, _value);
			else
				core.setFunction(_param, _value);
		}

		// Everything but the voice: functions, controllers, pedals
		void send(const int _i, const bool _first)
		{
			const Row& r = Rows[_i];
			const float value = values[_i];
			const int v = static_cast<int>(std::lround(value));
			switch(r.kind)
			{
			case Kind::Voice:
			case Kind::OpOn:
				break;
			case Kind::Function: function(r.at, static_cast<uint8_t>(v), _first); break;
			case Kind::Assign: function(static_cast<uint8_t>(fn::WheelAssign + 2 * (r.at / 4)), assign(r.at / 4), _first); break;
			case Kind::Tune: core.setMasterTune(v); break;
			case Kind::Control: midi({0xb0, r.at, static_cast<uint8_t>(v)}); break;
			case Kind::Pedal: midi({0xb0, r.at, static_cast<uint8_t>(v ? 127 : 0)}); break;
			case Kind::Pressure: midi({0xd0, static_cast<uint8_t>(v)}); break;
			case Kind::Bend:
			{
				const int b = std::min(16383, static_cast<int>(std::lround(8192.0 * (1.0 + value))));
				midi({0xe0, static_cast<uint8_t>(b & 0x7f), static_cast<uint8_t>(b >> 7)});
				break;
			}
			case Kind::Expression: expression = value / 127.0f; break;
			}
		}

		// One control moves: the unit's own parameter change message, sounding voices follow as on the DX7
		void set(const int _i, const float _value)
		{
			const Row& r = Rows[_i];
			if(values[_i] == _value)
				return;
			values[_i] = _value;
			if(r.kind == Kind::Voice)
				midi({0xf0, 0x43, 0x10, static_cast<uint8_t>(r.at >> 7), static_cast<uint8_t>(r.at & 0x7f), stored(r, _value), 0xf7});
			else if(r.kind == Kind::OpOn)
				midi({0xf0, 0x43, 0x10, static_cast<uint8_t>(vced::kOpMaskIndex >> 7), static_cast<uint8_t>(vced::kOpMaskIndex & 0x7f), opMask(), 0xf7});
			else
				send(_i, false);
		}

		// Every row at once (a loaded instrument, a chosen voice): the voice goes into memory 1 and is called up by a
		// program change, the unit's own voice load; of the rest only what differs is sent
		void setAll(const float* _values, const int _count)
		{
			const bool first = std::isnan(values[0]);
			bool voice = first;
			bool changed[RowCount] = {};
			for(int i = 0; i < std::min(_count, RowCount); ++i)
			{
				if(!std::isfinite(_values[i]))
					continue;
				const float v = std::clamp(_values[i], static_cast<float>(Rows[i].min), static_cast<float>(Rows[i].max));
				if(values[i] == v)
					continue;
				values[i] = v;
				changed[i] = true;
				voice |= Rows[i].kind == Kind::Voice;
			}
			if(voice)
			{
				Vced v = initVoice();
				for(int i = 0; i < RowCount; ++i)
					if(Rows[i].kind == Kind::Voice && std::isfinite(values[i]))
						v[Rows[i].at] = stored(Rows[i], values[i]);
				core.storeInternal(0, v);
				midi({0xc0, 0});
			}
			// A program change switches every operator on
			if(opMask() != 0x3f || (!voice && std::any_of(Rows, Rows + RowCount, [&](const Row& r) { return r.kind == Kind::OpOn && changed[&r - Rows]; })))
				midi({0xf0, 0x43, 0x10, static_cast<uint8_t>(vced::kOpMaskIndex >> 7), static_cast<uint8_t>(vced::kOpMaskIndex & 0x7f), opMask(), 0xf7});
			for(int i = 0; i < RowCount; ++i)
				if(changed[i] && std::isfinite(values[i]))
					send(i, first);
			// No key yet: the voice is there before the first note. Later the load takes its time, as on the DX7
			if(!played)
				settle(6144);
		}

		void process(float* _out, const int _count)
		{
			for(int i = 0; i < _count; ++i)
			{
				while(resampler.frac >= 1.0)
				{
					resampler.push(native());
					resampler.frac -= 1.0;
				}
				_out[i] = resampler.read();
				resampler.frac += resampler.step;
			}
		}
	};

	std::unique_ptr<Unit> g_unit;
	bool valid(const int _i) { return g_unit && _i >= 0 && _i < RowCount; }
}

extern "C"
{
	EMSCRIPTEN_KEEPALIVE int rdx7_create(const float _rate)
	{
		g_unit = std::make_unique<Unit>(_rate);
		return 0;
	}
	EMSCRIPTEN_KEEPALIVE void rdx7_destroy() { g_unit.reset(); }

	EMSCRIPTEN_KEEPALIVE int rdx7_param_count() { return RowCount; }
	EMSCRIPTEN_KEEPALIVE const char* rdx7_param_key(const int _i) { return Rows[_i].key; }
	EMSCRIPTEN_KEEPALIVE int rdx7_param_min(const int _i) { return Rows[_i].min; }
	EMSCRIPTEN_KEEPALIVE int rdx7_param_max(const int _i) { return Rows[_i].max; }

	EMSCRIPTEN_KEEPALIVE void rdx7_set_param(const int _i, const float _value)
	{
		if(valid(_i) && std::isfinite(_value))
			g_unit->set(_i, std::clamp(_value, static_cast<float>(Rows[_i].min), static_cast<float>(Rows[_i].max)));
	}
	EMSCRIPTEN_KEEPALIVE void rdx7_set_all(const float* _values, const int _count)
	{
		if(g_unit)
			g_unit->setAll(_values, _count);
	}

	EMSCRIPTEN_KEEPALIVE void rdx7_note_on(const int _note, const int _velocity)
	{
		if(!g_unit)
			return;
		g_unit->played = true;
		g_unit->midi({0x90, static_cast<uint8_t>(_note & 0x7f), static_cast<uint8_t>(std::clamp(_velocity, 1, 127))});
	}
	EMSCRIPTEN_KEEPALIVE void rdx7_note_off(const int _note)
	{
		if(g_unit) g_unit->midi({0x80, static_cast<uint8_t>(_note & 0x7f), 64});
	}
	// device.cpp, all sound off: the pedal up, then every key
	EMSCRIPTEN_KEEPALIVE void rdx7_all_notes_off()
	{
		if(!g_unit)
			return;
		g_unit->midi({0xb0, 64, 0});
		g_unit->midi({0xb0, 123, 0});
		// The pedal row keeps its value: press it again if it is held
		for(int i = 0; i < RowCount; ++i)
			if(Rows[i].kind == Kind::Pedal && Rows[i].at == 64 && g_unit->values[i] > 0.5f)
				g_unit->midi({0xb0, 64, 127});
	}

	EMSCRIPTEN_KEEPALIVE void rdx7_process(float* _out, const int _count)
	{
		if(g_unit && _count > 0)
			g_unit->process(_out, _count);
	}
}
