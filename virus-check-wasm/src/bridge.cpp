// The measuring tool behind /virus-check.html.
//
// It boots a Virus A, B or C from the user's own ROM in upstream's interpreter, holds a chord and counts what the
// plan (thoughts/shared/plans/2026-12-29-retromulator-retry.md, section 7.6) could not know without a ROM:
//   - how many instructions the firmware runs per sample, and how many different program addresses those are,
//   - how often the firmware changes its own program memory, and whether the changed words are code that runs,
//   - how many instructions per sample the audio clock asks for.
//
// One thread: upstream runs the DSP on a thread of its own (Device, DSPThread) and blocks between the two. Here the
// same parts (ROMFile, DspSingle, Microcontroller) are driven from one loop, in the order virusLib/device.cpp uses.
// The counts come from upstream's debugger hooks, so no upstream file is changed.
//
// The loop that drives all this is the hook of every instruction (Probe::onExec), not the caller of DSP::exec: the
// interpreter runs a whole DO loop inside one exec() (DSP::do_start), and real firmware spends its life inside one,
// so that exec() never comes back. Waiting for it, the page heard nothing for 20 seconds with every ROM
// (owner, 2027-01-01).
#include <algorithm>
#include <array>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <memory>
#include <string>
#include <vector>

#include <emscripten/emscripten.h>

#include "dsp56kEmu/debuggerinterface.h"
#include "dsp56kEmu/dsp.h"
#include "synthLib/midiTypes.h"
#include "virusLib/demoplaybackTI.h"
#include "virusLib/dspSingle.h"
#include "virusLib/microcontroller.h"
#include "virusLib/romfile.h"

// The page hears of the run here, also while an exec() lasts for ever
EM_JS(void, vc_tell, (int phase, double samples, double instructions), {
	if(Module['tell']) Module['tell'](phase, samples, instructions);
});

// ROMFile asks for this only when it reads a Virus TI installer, which this tool turns away before it gets here.
// Upstream's own version would bring the whole TI demo player with it.
bool virusLib::DemoPlaybackTI::findDemoData(std::vector<uint8_t>&) { return false; }

namespace
{
	using dsp56k::TWord;

	// ROMFile keeps the boot program and the firmware stream private and hands them only to DspSingle::boot, which
	// starts a thread. This is the standard way to name a private member without touching the class.
	template<typename Tag, typename Tag::type Member> struct Open { friend typename Tag::type get(Tag) { return Member; } };
	struct BootRomTag { using type = virusLib::ROMFile::BootRom virusLib::ROMFile::*; friend type get(BootRomTag); };
	struct StreamTag { using type = std::vector<uint32_t> virusLib::ROMFile::*; friend type get(StreamTag); };
	template struct Open<BootRomTag, &virusLib::ROMFile::m_bootRom>;
	template struct Open<StreamTag, &virusLib::ROMFile::m_commandStream>;

	constexpr uint32_t ProgramSize = 0x040000;	// what Device::createDspInstances gives a Virus A, B and C
	constexpr uint32_t Rate = 12000000 / 256;	// ROMFile::getSamplerate
	constexpr uint32_t Notes = 16;
	constexpr uint32_t PerSampleBins = 1 << 16;

	enum Phase : int { Loading = 0, Booting = 1, Settling = 2, Measuring = 3, Done = 4, Failed = -1 };

	struct Check;

	struct Probe final : dsp56k::DebuggerInterface
	{
		Probe(dsp56k::DSP& _dsp, Check& _check) : DebuggerInterface(_dsp), check(_check) {}
		void onExec(TWord _addr) override;
		void onProgramMemWrite(TWord _addr) override;
		Check& check;
	};

	struct Check
	{
		virusLib::ROMFile rom;
		virusLib::DspSingle dsp;
		std::unique_ptr<virusLib::Microcontroller> mc;
		std::unique_ptr<Probe> probe;

		std::vector<TWord> stream;
		size_t streamAt = 0;

		Phase phase = Loading;
		std::string error;
		uint32_t seconds;

		// every phase
		uint64_t execs = 0;				// instructions run, all phases
		uint64_t frames = 0;			// samples the firmware has written, all phases
		uint64_t phaseFrames = 0;
		uint32_t bootTries = 0;
		bool bootReported = false;
		uint64_t execsAtBoot = 0;
		uint64_t polledAt = 0;
		uint64_t stuck = 0, stuckAt = 0;	// the last sample count seen, and when
		size_t streamSeen = 0;			// the last count of firmware words taken, for the same question while loading
		uint64_t steppedAt = 0, steppedFrames = 0, toldAt = 0;

		// the measured stretch
		bool counting = false;
		uint64_t mExecs = 0, mFrames = 0, mClock0 = 0, mClock = 0;
		uint32_t sample = 1, block = 1;
		std::vector<uint32_t> seenInSample, seenInBlock;	// last sample / block of 64 an address ran in
		std::vector<uint8_t> written;
		std::vector<uint32_t> ranCount;				// how often an address ran
		uint32_t distinctSample = 0, distinctBlock = 0, execsSample = 0;
		std::vector<uint32_t> histDistinct, histExecs, histBlock;
		uint64_t writes = 0, framesWithWrite = 0;
		bool writeInSample = false;
		uint32_t peak = 0;
		// program memory writes after the firmware is loaded and before the measured stretch
		uint64_t writesBefore = 0;

		Check(std::vector<uint8_t> _data, const virusLib::DeviceModel _model, const uint32_t _seconds)
			: rom(std::move(_data), "rom.bin", _model)
			, dsp(ProgramSize, false, nullptr, _model == virusLib::DeviceModel::A)
			, seconds(_seconds)
			, seenInSample(ProgramSize, 0), seenInBlock(ProgramSize, 0), written(ProgramSize, 0), ranCount(ProgramSize, 0)
			, histDistinct(PerSampleBins, 0), histExecs(PerSampleBins, 0), histBlock(PerSampleBins, 0)
		{
			if(!rom.isValid())
			{
				fail("The program part of the file cannot be read: the five program blocks are not where a Virus A, B or C ROM has them.");
				return;
			}

			// upstream's Audio hands samples to a second thread through a ring buffer; here they are counted and dropped
			dsp.getAudio().setReadRxCallback([](uint64_t& _frame, dsp56k::Audio::RxFrame& _values)
			{
				_values.resize(2);
				_values[0].fill(0);
				_values[1].fill(0);
				++_frame;
			});
			dsp.getAudio().setWriteTxCallback([this](uint64_t& _frame, const dsp56k::Audio::TxFrame& _values)
			{
				++_frame;
				onSample(_values);
			});

			mc.reset(new virusLib::Microcontroller(dsp, rom, false));
			probe.reset(new Probe(dsp.getDSP(), *this));
			dsp.getDSP().setDebugger(probe.get());

			// DspSingle::boot, without its thread
			const auto& boot = rom.*get(BootRomTag());
			stream = rom.*get(StreamTag());
			for(uint32_t i = 0; i < boot.data.size(); ++i)
				dsp.getMemory().set(dsp56k::MemArea_P, boot.offset + i, boot.data[i]);

			auto& hdi = dsp.getHDI08();
			while(!hdi.dataRXFull() && streamAt < stream.size())
				hdi.writeRX(&stream[streamAt++], 1);
			hdi.setReadRxCallback([this]
			{
				if(streamAt >= stream.size())
				{
					dsp.getHDI08().setReadRxCallback(nullptr);
					return;
				}
				dsp.getHDI08().writeRX(&stream[streamAt++], 1);
			});
			dsp.getDSP().setPC(boot.offset);
		}

		void fail(const std::string& _why)
		{
			phase = Failed;
			char where[160];
			snprintf(where, sizeof(where), " (firmware words read: %u of %u, samples: %llu, instructions: %llu, program address: $%06x)",
				static_cast<uint32_t>(streamAt), static_cast<uint32_t>(stream.size()), static_cast<unsigned long long>(frames),
				static_cast<unsigned long long>(execs), probe ? dsp.getDSP().getPC().toWord() : 0);
			error = probe ? _why + where : _why;
		}

		void enter(const Phase _phase)
		{
			phase = _phase;
			phaseFrames = 0;
		}

		void onSample(const dsp56k::Audio::TxFrame& _values)
		{
			++frames;
			++phaseFrames;

			// virusLib::Device::onAudioWritten
			mc->getMidiQueue(0).onAudioWritten();
			mc->process();

			if(!counting)
				return;

			for(uint32_t s = 0; s < _values.size(); ++s)
			{
				for(const auto v : _values[s])
				{
					const auto x = static_cast<int32_t>(v << 8) >> 8;
					peak = std::max(peak, static_cast<uint32_t>(x < 0 ? -x : x));
				}
			}

			++mFrames;
			++histDistinct[std::min(distinctSample, PerSampleBins - 1)];
			++histExecs[std::min(execsSample, PerSampleBins - 1)];
			if(writeInSample)
				++framesWithWrite;
			writeInSample = false;
			distinctSample = execsSample = 0;
			++sample;
			if((mFrames & 63) == 0)
			{
				++histBlock[std::min(distinctBlock, PerSampleBins - 1)];
				distinctBlock = 0;
				++block;
			}
		}

		// Read what the firmware sends back: the parser in it sees the "booted" notice
		void poll()
		{
			std::vector<synthLib::SMidiEvent> out;
			mc->readMidiOut(out);
		}

		// Upstream reads the host port once per audio block. If nobody reads, the port fills up and the firmware waits
		// for room that never comes.
		void pollSometimes()
		{
			if(frames - polledAt < 64 || phase == Loading)
				return;
			polledAt = frames;
			poll();
		}

		// The order of virusLib::Device::Device after the firmware is loaded
		void step()
		{
			auto& d = dsp.getDSP();

			switch(phase)
			{
			case Loading:
				if(streamAt >= stream.size() && !dsp.getHDI08().hasRXData())
				{
					execsAtBoot = execs;
					enter(Booting);
				}
				break;
			case Booting:
				{
					const auto model = rom.getModel();
					bool ready = false;
					if(model == virusLib::DeviceModel::A)
					{
						// the A sends no notice
						ready = phaseFrames >= 32;
						if(ready)
							dsp.disableESSI1();
					}
					else
					{
						poll();
						bootReported = mc->dspHasBooted();
						// the rack model of the B sends none either: upstream waits 2,048 samples for it. The C always does.
						ready = bootReported || (model == virusLib::DeviceModel::B && phaseFrames >= 256 * 8);
						if(!ready && phaseFrames > Rate * 20)
						{
							fail("The firmware was loaded and ran for 20 seconds of its own time, but never reported that it had started.");
							return;
						}
					}
					if(ready)
					{
						mc->sendInitControlCommands(127);
						enter(Settling);
					}
				}
				break;
			case Settling:
				if(bootTries == 0 && phaseFrames >= 8)
				{
					mc->createDefaultState();
					bootTries = 1;
				}
				pollSometimes();
				// one second for the first sound to be sent to the DSP
				if(bootTries == 1 && phaseFrames >= Rate)
				{
					poll();
					// In single mode the microcontroller passes on the global channel only and drops the rest, so the
					// keys go out on every channel: sixteen of them arrive whatever channel the ROM starts with
					for(uint32_t i = 0; i < Notes; ++i)
					{
						for(uint8_t channel = 0; channel < 16; ++channel)
						{
							const synthLib::SMidiEvent on(synthLib::MidiEventSource::Host, static_cast<uint8_t>(0x90 | channel), static_cast<uint8_t>(36 + 3 * i), 100, 0);
							mc->sendMIDI(on);
						}
					}
					counting = true;
					mClock0 = d.getInstructionCounter();
					enter(Measuring);
				}
				break;
			case Measuring:
				pollSometimes();
				if(mFrames >= static_cast<uint64_t>(Rate) * seconds)
				{
					counting = false;
					mClock = d.getInstructionCounter() - mClock0;
					enter(Done);
				}
				break;
			default:
				break;
			}
		}

		// Called for every instruction. Everything the host does happens here, every 256 instructions or at a new sample
		void tick()
		{
			if(phase < Loading || phase >= Done)
				return;
			if(execs - steppedAt < 256 && frames == steppedFrames)
				return;
			steppedAt = execs;
			steppedFrames = frames;

			step();

			// a program that never writes a sample, or never takes the firmware, would run for ever
			if(frames != stuck || streamAt != streamSeen)
			{
				stuck = frames;
				streamSeen = streamAt;
				stuckAt = execs;
			}
			else if(phase >= Loading && phase < Done && execs - stuckAt > 100'000'000)
			{
				fail(phase == Loading ? "The boot program in the file stopped reading the firmware."
					: "The program in the file runs but writes no sound: 100 million instructions passed without one sample.");
			}

			if(execs - toldAt >= 1'000'000)
			{
				toldAt = execs;
				vc_tell(phase, static_cast<double>(mFrames), static_cast<double>(execs));
			}

			// leaves the DO loops the firmware is in, however deep: the exec() they run in returns
			if(phase < Loading || phase >= Done)
				dsp.getDSP().terminate();
		}

		// Runs at least _budget instructions; to the end of the check if the firmware stays in a loop
		int run(const uint32_t _budget)
		{
			auto& d = dsp.getDSP();
			const auto end = execs + _budget;
			while(execs < end && phase >= Loading && phase < Done)
				d.exec();
			return phase;
		}

		static double percentile(const std::vector<uint32_t>& _hist, const double _p)
		{
			uint64_t total = 0;
			for(const auto n : _hist)
				total += n;
			if(!total)
				return 0;
			const auto want = static_cast<uint64_t>(_p * static_cast<double>(total - 1));
			uint64_t at = 0;
			for(size_t i = 0; i < _hist.size(); ++i)
			{
				at += _hist[i];
				if(at > want)
					return static_cast<double>(i);
			}
			return static_cast<double>(_hist.size() - 1);
		}

		double stat(const int _which)
		{
			switch(_which)
			{
			case 0: return static_cast<double>(execs);
			case 1: return static_cast<double>(frames);
			case 2: return static_cast<double>(mFrames);
			case 3: return static_cast<double>(mExecs);
			case 4: return static_cast<double>(mClock);
			case 5: return percentile(histExecs, 0.5);
			case 6: return percentile(histExecs, 0.95);
			case 7: return percentile(histExecs, 1.0);
			case 8: return percentile(histDistinct, 0.5);
			case 9: return percentile(histDistinct, 0.95);
			case 10: return percentile(histDistinct, 1.0);
			case 11: return percentile(histBlock, 0.5);
			case 12: return percentile(histBlock, 1.0);
			case 13: return static_cast<double>(ranCount.size() - std::count(ranCount.begin(), ranCount.end(), 0u));
			case 14: return static_cast<double>(writes);
			case 15: return static_cast<double>(std::count(written.begin(), written.end(), 1));
			case 16:
				{
					uint32_t both = 0;
					for(size_t i = 0; i < ranCount.size(); ++i)
						both += (ranCount[i] && written[i]) ? 1 : 0;
					return both;
				}
			case 17: return static_cast<double>(framesWithWrite);
			case 18: return static_cast<double>(peak);
			case 19: return static_cast<double>(writesBefore);
			case 20: return static_cast<double>(stream.size());
			case 21: return static_cast<double>(streamAt);
			case 22: return bootReported ? 1 : 0;
			case 23: return static_cast<double>(execsAtBoot);
			case 24: return static_cast<double>(Rate);
			case 25: return static_cast<double>(Notes);
			case 26: return static_cast<double>(dsp.getEsxiClock().getSpeedInHz());
			case 27:
				{
					// instructions that ran from words the firmware changed in the measured stretch
					uint64_t n = 0;
					for(size_t i = 0; i < ranCount.size(); ++i)
						n += written[i] ? ranCount[i] : 0;
					return static_cast<double>(n);
				}
			default: return -1;
			}
		}
	};

	void Probe::onExec(const TWord _addr)
	{
		auto& c = check;
		++c.execs;
		c.tick();
		if(!c.counting)
			return;
		++c.mExecs;
		++c.execsSample;
		if(_addr >= ProgramSize)
			return;
		++c.ranCount[_addr];
		if(c.seenInSample[_addr] != c.sample)
		{
			c.seenInSample[_addr] = c.sample;
			++c.distinctSample;
		}
		if(c.seenInBlock[_addr] != c.block)
		{
			c.seenInBlock[_addr] = c.block;
			++c.distinctBlock;
		}
	}

	void Probe::onProgramMemWrite(const TWord _addr)
	{
		auto& c = check;
		if(c.phase == Loading)
			return;
		if(!c.counting)
		{
			++c.writesBefore;
			return;
		}
		++c.writes;
		c.writeInSample = true;
		if(_addr < ProgramSize)
			c.written[_addr] = 1;
	}

	std::unique_ptr<Check> g_check;
}

extern "C"
{
	// _model: 0, 1 or 2 for A, B or C (virusLib::DeviceModel). Returns the phase.
	EMSCRIPTEN_KEEPALIVE int vc_create(const uint8_t* _rom, const uint32_t _size, const int _model, const uint32_t _seconds)
	{
		g_check.reset();
		g_check.reset(new Check(std::vector<uint8_t>(_rom, _rom + _size), static_cast<virusLib::DeviceModel>(_model), _seconds));
		return g_check->phase;
	}

	// Runs _budget instructions or more (a loop of the firmware is not left) and returns the phase: 0 loading the firmware, 1 starting, 2 settling,
	// 3 measuring, 4 done, -1 failed (vc_error says why)
	EMSCRIPTEN_KEEPALIVE int vc_run(const uint32_t _budget)
	{
		return g_check ? g_check->run(_budget) : Failed;
	}

	EMSCRIPTEN_KEEPALIVE double vc_stat(const int _which)
	{
		return g_check ? g_check->stat(_which) : -1;
	}

	EMSCRIPTEN_KEEPALIVE const char* vc_error()
	{
		return g_check ? g_check->error.c_str() : "";
	}

	EMSCRIPTEN_KEEPALIVE void vc_destroy()
	{
		g_check.reset();
	}
}
