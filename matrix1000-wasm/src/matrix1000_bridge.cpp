// One Matrix-1000 unit (six voices) behind a C interface for the AudioWorklet: controller, voice board and analog spread
// of matrixLib, joined as its device.cpp does. One unit per module instance.
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <memory>
#include <vector>

#include <emscripten/emscripten.h>

#include "clean/analog.h"
#include "clean/core.h"
#include "clean/lfo.h"
#include "voiceBoard.h"

using namespace matrixClean;

namespace
{
	// Where a row of the table lives. Patch and Bus: byte of the 134 byte patch; Master: byte of the global block;
	// Control: a MIDI controller
	enum class Kind : uint8_t { Patch, Master, Control, Bend, Pressure, Sync, Timing, Analog };

	struct Row { const char* key; Kind kind; uint8_t at; int16_t min, max; };

	constexpr Row Rows[] = {
#include "params.inc"
	};
	constexpr int RowCount = sizeof(Rows) / sizeof(Rows[0]);

	// The MIDI line runs four times as fast as the real one, as in device.cpp: a six note chord takes 1.4 ms
	constexpr double ByteUs = Core::ByteUs / 4.0;

	// device.cpp: LFO rate per level step, and the note lengths an LFO can follow (beats)
	constexpr double LfoHzPerIncrement = 5.9466e-4;
	constexpr double Divisions[] = {0.0, 16.0, 8.0, 4.0, 3.0, 2.0, 4.0 / 3.0, 1.5, 1.0, 2.0 / 3.0, 0.75, 0.5, 1.0 / 3.0, 0.375, 0.25, 1.0 / 6.0, 0.125};

	struct Unit
	{
		Core core;
		VoiceBoard board;
		analog::Unit analog;
		std::vector<HwWrite> writes;
		double lineFree = 0.0;
		double bpm = 120.0;
		int sync[2] = {0, 0};

		void send(std::initializer_list<uint8_t> _bytes)
		{
			double t = std::max(board.getTimeUs(), lineFree);
			for(const auto b : _bytes)
			{
				core.midiIn(t, b);
				t += ByteUs;
			}
			lineFree = t;
		}

		void flush()
		{
			core.takeWrites(writes);
			for(const auto& w : writes)
			{
				const double t = w.timeUs;
				switch(w.target)
				{
				case Target::Cv: board.writeCv(t, w.channel, static_cast<uint16_t>(w.value & 0x1fff), static_cast<uint8_t>((w.value >> 13) & 3)); break;
				case Target::Mux: if(w.value) board.inhibitCv(t); break;
				case Target::Pit: board.writeTimer(t, w.channel / 4, w.channel % 4, static_cast<uint8_t>(w.value)); break;
				case Target::DcoMode: board.writeDcoMode(t, w.channel / 2, w.channel % 2, static_cast<uint8_t>(w.value)); break;
				case Target::Dco: board.writeDcoCount(t, w.channel / 2, w.channel % 2, static_cast<uint16_t>(w.value)); break;
				case Target::Range: board.writeRangeLatch(t, w.channel / 2, w.channel % 2, w.value != 0); break;
				case Target::Noise: board.writeNoiseLatch(t, w.value != 0); break;
				case Target::Ctrl: board.writeControlLatch(t, static_cast<uint8_t>(w.value)); break;
				case Target::Idle: board.setIdle(t, w.value != 0); break;
				case Target::Latch: break;
				}
			}
		}

		void applySync(const int _lfo)
		{
			int best = -1;
			if(sync[_lfo] > 0)
			{
				const double hz = bpm / 60.0 / Divisions[sync[_lfo]];
				double nearest = 1e9;
				for(int i = 0; i < 64; ++i)
				{
					const double off = std::fabs(std::log(lfoCurve::step(i) * LfoHzPerIncrement / hz));
					if(off < nearest)
					{
						nearest = off;
						best = i;
					}
				}
			}
			core.setLfoSpeedOverride(static_cast<uint32_t>(_lfo), best);
		}

		// true: the row is part of the patch or of the global block
		bool set(const Row& _r, const float _value)
		{
			const int v = static_cast<int>(std::lround(_value));
			switch(_r.kind)
			{
			case Kind::Patch: core.editBuffer().data[_r.at] = static_cast<uint8_t>(v); return true;
			case Kind::Master: core.master().data[_r.at] = static_cast<uint8_t>(v); return true;
			case Kind::Control: send({0xb0, _r.at, static_cast<uint8_t>(v)}); break;
			case Kind::Pressure: send({0xd0, static_cast<uint8_t>(v)}); break;
			case Kind::Bend:
			{
				const int b = std::min(16383, static_cast<int>(std::lround(8192.0 * (1.0 + _value))));
				send({0xe0, static_cast<uint8_t>(b & 0x7f), static_cast<uint8_t>(b >> 7)});
				break;
			}
			case Kind::Sync: sync[_r.at] = v; applySync(_r.at); break;
			case Kind::Timing: core.setOutputMode(v ? OutputMode::Smooth : OutputMode::Vintage); break;
			case Kind::Analog:
				switch(_r.at)
				{
				case 0: analog.setEnabled(v != 0); break;
				case 1: if(analog.amount() != _value) analog.setAmount(_value); break;
				case 2: if(analog.seed() != static_cast<uint32_t>(v)) analog.setSeed(static_cast<uint32_t>(v)); break;
				default: analog.setResidual(v ? analog::Residual::Reference : analog::Residual::Drawn); break;
				}
				analog.applyTo(board);
				break;
			}
			return false;
		}
	};

	std::unique_ptr<Unit> g_unit;
	bool valid(const int _i) { return g_unit && _i >= 0 && _i < RowCount; }
	float clampTo(const Row& _r, const float _v) { return std::clamp(_v, static_cast<float>(_r.min), static_cast<float>(_r.max)); }
}

extern "C"
{
	EMSCRIPTEN_KEEPALIVE int m1000_create(const float _rate)
	{
		g_unit = std::make_unique<Unit>();
		g_unit->board.setSamplerate(_rate);
		g_unit->board.reset();
		g_unit->core.setAnalog(&g_unit->analog);
		g_unit->flush();
		return 0;
	}
	EMSCRIPTEN_KEEPALIVE void m1000_destroy() { g_unit.reset(); }

	EMSCRIPTEN_KEEPALIVE int m1000_param_count() { return RowCount; }
	EMSCRIPTEN_KEEPALIVE const char* m1000_param_key(const int _i) { return Rows[_i].key; }
	EMSCRIPTEN_KEEPALIVE int m1000_param_min(const int _i) { return Rows[_i].min; }
	EMSCRIPTEN_KEEPALIVE int m1000_param_max(const int _i) { return Rows[_i].max; }

	// One control moves: sounding voices follow, nothing restarts
	EMSCRIPTEN_KEEPALIVE void m1000_set_param(const int _i, const float _value)
	{
		if(valid(_i) && g_unit->set(Rows[_i], clampTo(Rows[_i], _value)))
			g_unit->core.editsDone();
	}
	// Every row at once (a loaded instrument): the unit's own patch load
	EMSCRIPTEN_KEEPALIVE void m1000_set_all(const float* _values, const int _count)
	{
		if(!g_unit)
			return;
		for(int i = 0; i < std::min(_count, RowCount); ++i)
			if(std::isfinite(_values[i]))
				g_unit->set(Rows[i], clampTo(Rows[i], _values[i]));
		g_unit->core.loadEditBuffer(Patch(g_unit->core.editBuffer()));
	}

	EMSCRIPTEN_KEEPALIVE void m1000_note_on(const int _note, const int _velocity)
	{
		if(g_unit) g_unit->send({0x90, static_cast<uint8_t>(_note & 0x7f), static_cast<uint8_t>(std::clamp(_velocity, 1, 127))});
	}
	EMSCRIPTEN_KEEPALIVE void m1000_note_off(const int _note)
	{
		if(g_unit) g_unit->send({0x80, static_cast<uint8_t>(_note & 0x7f), 64});
	}
	EMSCRIPTEN_KEEPALIVE void m1000_all_notes_off() { if(g_unit) g_unit->send({0xb0, 123, 0}); }

	EMSCRIPTEN_KEEPALIVE void m1000_tempo(const float _bpm)
	{
		if(!g_unit || !(_bpm > 0.0f))
			return;
		g_unit->bpm = _bpm;
		g_unit->applySync(0);
		g_unit->applySync(1);
	}

	// Bits 0-5: the gate of each voice's amplifier envelope has not come to rest
	EMSCRIPTEN_KEEPALIVE int m1000_voices()
	{
		int bits = 0;
		if(g_unit)
			for(uint32_t v = 0; v < VoiceBoard::VoiceCount; ++v)
				if(g_unit->core.envelope(v, 1).stage() != Envelope::Stage::Idle)
					bits |= 1 << v;
		return bits;
	}

	EMSCRIPTEN_KEEPALIVE void m1000_process(float* _out, const int _count)
	{
		if(!g_unit || _count <= 0)
			return;
		auto& u = *g_unit;
		const double t1 = u.board.getTimeUs() + _count * 1e6 / static_cast<double>(u.board.getSamplerate());
		u.core.advance(t1);
		u.flush();
		u.board.render(_out, static_cast<size_t>(_count));
	}
}
