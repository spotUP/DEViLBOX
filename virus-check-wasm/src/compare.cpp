// The second test behind /virus-check.html: the translator on the user's own ROM.
//
// The firmware is run twice on the same notes. First in upstream's interpreter, through upstream's own DSP::exec().
// Then in the runtime of src/xlate, which runs what it can as translated WebAssembly. Both runs give every sample
// and the instruction count at which it was written; the test reports the first sample at which the two differ, how
// fast the translated run was, how much of it still went through the interpreter and why, and how long the worst
// block of 128 samples took.
//
// Everything the host does (reading the host port, sending the keys) happens at fixed instruction counts, in both
// runs at the same place between two instructions. So the two runs have to agree in every bit, and a difference is a
// fault of the translator.
//
// No part of the ROM leaves this program: the report names instruction forms and addresses, never program words.
#include "xlate/access.h"

#include <algorithm>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <memory>
#include <string>
#include <vector>

#include <emscripten/emscripten.h>

#include "dsp56kEmu/debuggerinterface.h"
#include "dsp56kEmu/opcodeinfo.h"
#include "dsp56kEmu/opcodes.h"
#include "synthLib/midiTypes.h"
#include "virusLib/dspSingle.h"
#include "virusLib/microcontroller.h"
#include "virusLib/romfile.h"

#include "xlate/engine.h"

extern "C" void vc_tell(int phase, double samples, double instructions);

namespace
{
	using dsp56k::TWord;

	// see bridge.cpp
	template<typename Tag, typename Tag::type Member> struct Open { friend typename Tag::type get(Tag) { return Member; } };
	struct BootRomTag { using type = virusLib::ROMFile::BootRom virusLib::ROMFile::*; friend type get(BootRomTag); };
	struct StreamTag { using type = std::vector<uint32_t> virusLib::ROMFile::*; friend type get(StreamTag); };
	template struct Open<BootRomTag, &virusLib::ROMFile::m_bootRom>;
	template struct Open<StreamTag, &virusLib::ROMFile::m_commandStream>;

	constexpr uint32_t ProgramSize = 0x040000;
	constexpr uint32_t Rate = 12000000 / 256;
	constexpr uint32_t Notes = 16;
	constexpr uint32_t BlockFrames = 128;

	enum Phase : int { Loading = 0, Booting = 1, Settling = 2, Measuring = 3, Done = 4, Failed = -1 };

	uint64_t fnv(uint64_t _h, const uint64_t _v)
	{
		for(int i = 0; i < 8; ++i)
		{
			_h ^= (_v >> (i * 8)) & 0xff;
			_h *= 0x100000001b3ull;
		}
		return _h;
	}

	// One Virus and its host side, without the way its DSP is run
	struct Host
	{
		virusLib::ROMFile rom;
		virusLib::DspSingle dsp;
		std::unique_ptr<virusLib::Microcontroller> mc;

		std::vector<TWord> stream;
		size_t streamAt = 0;

		Phase phase = Loading;
		std::string error;
		uint32_t seconds;
		int stage;

		uint64_t frames = 0, phaseFrames = 0, mFrames = 0;
		uint32_t bootTries = 0;
		bool bootReported = false;
		bool counting = false;
		uint64_t polledAt = 0;
		uint64_t hostAt = 0;			// instruction count of the host's next turn
		uint64_t stuckFrames = 0, stuckAt = 0;
		size_t stuckStream = 0;
		uint64_t toldAt = 0;
		uint32_t peak = 0;
		std::vector<std::pair<std::string, uint64_t>> stateAtEnd;
		std::vector<TWord> memoryAtEnd[3];
		uint64_t clockAtStart = 0, clockAtEnd = 0;

		std::vector<uint32_t> sound, clock;		// per sample: what was written, and the instruction count then

		void (*frameHook)(void*) = nullptr;
		void* frameArg = nullptr;

		Host(const std::vector<uint8_t>& _data, const virusLib::DeviceModel _model, const uint32_t _seconds, const int _stage)
			: rom(_data, "rom.bin", _model)
			, dsp(ProgramSize, false, nullptr, _model == virusLib::DeviceModel::A)
			, seconds(_seconds)
			, stage(_stage)
		{
			if(!rom.isValid())
			{
				fail("The program part of the file cannot be read: the five program blocks are not where a Virus A, B or C ROM has them.");
				return;
			}

			sound.reserve(static_cast<size_t>(Rate) * (_seconds + 3));
			clock.reserve(static_cast<size_t>(Rate) * (_seconds + 3));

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

		bool running() const { return phase >= Loading && phase < Done; }

		void fail(const std::string& _why)
		{
			phase = Failed;
			char where[200];
			snprintf(where, sizeof(where), " (%s run, firmware words read: %u of %u, samples: %llu, instruction count: %llu)",
				stage ? "translated" : "interpreter", static_cast<uint32_t>(streamAt), static_cast<uint32_t>(stream.size()),
				static_cast<unsigned long long>(frames), static_cast<unsigned long long>(mc ? dsp.getDSP().getInstructionCounter() : 0));
			error = _why + where;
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

			uint64_t h = 0xcbf29ce484222325ull;
			for(uint32_t s = 0; s < _values.size(); ++s)
			{
				for(const auto v : _values[s])
				{
					h = fnv(h, v);
					if(counting)
					{
						const auto x = static_cast<int32_t>(v << 8) >> 8;
						peak = std::max(peak, static_cast<uint32_t>(x < 0 ? -x : x));
					}
				}
			}
			sound.push_back(static_cast<uint32_t>(h ^ (h >> 32)));
			clock.push_back(static_cast<uint32_t>(dsp.getDSP().getInstructionCounter()));

			if(counting)
				++mFrames;
			if(frameHook)
				frameHook(frameArg);
		}

		void poll()
		{
			std::vector<synthLib::SMidiEvent> out;
			mc->readMidiOut(out);
		}

		void pollSometimes()
		{
			if(frames - polledAt < 64 || phase == Loading)
				return;
			polledAt = frames;
			poll();
		}

		// as Check::step of bridge.cpp: the order of virusLib::Device::Device after the firmware is loaded
		void step()
		{
			auto& d = dsp.getDSP();

			switch(phase)
			{
			case Loading:
				if(streamAt >= stream.size() && !dsp.getHDI08().hasRXData())
					enter(Booting);
				break;
			case Booting:
				{
					const auto model = rom.getModel();
					bool ready = false;
					if(model == virusLib::DeviceModel::A)
					{
						ready = phaseFrames >= 32;
						if(ready)
							dsp.disableESSI1();
					}
					else
					{
						poll();
						bootReported = mc->dspHasBooted();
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
				if(bootTries == 1 && phaseFrames >= Rate)
				{
					poll();
					for(uint32_t i = 0; i < Notes; ++i)
					{
						for(uint8_t channel = 0; channel < 16; ++channel)
						{
							const synthLib::SMidiEvent on(synthLib::MidiEventSource::Host, static_cast<uint8_t>(0x90 | channel), static_cast<uint8_t>(36 + 3 * i), 100, 0);
							mc->sendMIDI(on);
						}
					}
					counting = true;
					clockAtStart = d.getInstructionCounter();
					enter(Measuring);
				}
				break;
			case Measuring:
				pollSometimes();
				if(mFrames >= static_cast<uint64_t>(Rate) * seconds)
				{
					counting = false;
					clockAtEnd = d.getInstructionCounter();
					stateAtEnd = stateNow();
					for(const auto area : {dsp56k::MemArea_P, dsp56k::MemArea_X, dsp56k::MemArea_Y})
						memoryAtEnd[area] = memoryNow(area);
					enter(Done);
				}
				break;
			default:
				break;
			}
		}

		// The host's turn, between two instructions
		void turn()
		{
			auto& d = dsp.getDSP();
			const auto now = d.getInstructionCounter();

			if(running())
				step();

			if(frames != stuckFrames || streamAt != stuckStream)
			{
				stuckFrames = frames;
				stuckStream = streamAt;
				stuckAt = now;
			}
			else if(running() && now - stuckAt > 400'000'000)
			{
				fail(phase == Loading ? "The boot program in the file stopped reading the firmware."
					: "The program in the file runs but writes no sound: 400 million instruction counts passed without one sample.");
			}

			if(now - toldAt >= 2'000'000)
			{
				toldAt = now;
				vc_tell(stage * 10 + phase, static_cast<double>(mFrames), static_cast<double>(now));
			}

			// while it plays the host has little to do, and a turn ends a stretch of translated code
			hostAt = now + (phase == Measuring ? 16384 : 256);
		}

		// registers, flags, counters and a sum of each of the three memories, each under its name
		std::vector<std::pair<std::string, uint64_t>> stateNow()
		{
			auto& d = dsp.getDSP();
			auto& mem = dsp.getMemory();
			const auto& r = d.reg;
			std::vector<std::pair<std::string, uint64_t>> res;
			auto add = [&](const std::string& _name, const uint64_t _v) { res.emplace_back(_name, _v); };
			add("x", r.x.var); add("y", r.y.var); add("a", r.a.var); add("b", r.b.var);
			for(int i = 0; i < 8; ++i)
			{
				add("r" + std::to_string(i), r.r[i].var); add("n" + std::to_string(i), r.n[i].var); add("m" + std::to_string(i), r.m[i].var);
			}
			add("sr", r.sr.var); add("omr", r.omr.var); add("pc", r.pc.var); add("la", r.la.var); add("lc", r.lc.var); add("sp", r.sp.var); add("sc", r.sc.var);
			for(size_t i = 0; i < r.ss.size(); ++i)
				add("stack" + std::to_string(i), r.ss[i].var);
			add("flags kept for later", d.ccrCache.dirty);
			add("value the flags come from", d.ccrCache.alu.var);
			add("instruction count", d.m_instructions);
			add("cycle count", d.m_cycles);
			const char* names[] = {"program memory", "X memory", "Y memory"};
			int n = 0;
			for(const auto area : {dsp56k::MemArea_P, dsp56k::MemArea_X, dsp56k::MemArea_Y})
			{
				const auto* words = mem.getMemAreaPtr(area);
				const auto size = memorySize(area);
				uint64_t h = 0xcbf29ce484222325ull;
				for(TWord i = 0; i < size; ++i)
					h = (h ^ words[i]) * 0x100000001b3ull;
				add(names[n++], h);
			}
			return res;
		}

		TWord memorySize(const dsp56k::EMemArea _area)
		{
			auto& mem = dsp.getMemory();
			const auto bridged = mem.getBridgedMemoryAddress();
			// virusLib::DspSingle moves the start of its memory up to the next cache line without asking for the room,
			// so the last words of program memory can lie behind what it owns, in memory of something else. Those
			// words are not the DSP's: they are left out (the firmware is far below them)
			const auto notOwned = static_cast<TWord>(dsp56k::g_cacheLineSize / sizeof(TWord));
			return _area == dsp56k::MemArea_P ? mem.sizeP() - notOwned : (bridged ? std::min(mem.sizeXY(), bridged) : mem.sizeXY());
		}

		std::vector<TWord> memoryNow(const dsp56k::EMemArea _area)
		{
			const auto* words = dsp.getMemory().getMemAreaPtr(_area);
			return std::vector<TWord>(words, words + memorySize(_area));
		}
	};

}

// The first run: upstream's interpreter. The host gets its turns where upstream calls the debugger
namespace
{
	struct Watch final : dsp56k::DebuggerInterface
	{
		Watch(dsp56k::DSP& _dsp, Host& _host) : DebuggerInterface(_dsp), host(_host), d(_dsp) {}

		void onExec(TWord) override
		{
			if(d.m_instructions < host.hostAt)
				return;
			const auto before = host.phase;
			host.turn();
			if(before != Measuring && host.phase == Measuring)
				measureStart = emscripten_get_now();
			if(before == Measuring && host.phase != Measuring)
				measureMs = emscripten_get_now() - measureStart;
			// leaves the DO loops the firmware is in: the exec() they run in returns
			if(!host.running())
				d.terminate();
		}

		Host& host;
		dsp56k::DSP& d;
		double measureStart = 0, measureMs = 0;
	};

	struct Duel
	{
		std::vector<uint8_t> data;
		virusLib::DeviceModel model;
		uint32_t seconds;
		int stage = 0;			// 0: the interpreter runs, 1: the translated run, 2: done
		std::string error;
		std::string report;

		// of the interpreter's run
		std::vector<uint32_t> refSound, refClock;
		std::vector<std::pair<std::string, uint64_t>> refState;
		std::vector<TWord> refMemory[3];
		uint64_t refFrames = 0, refClockMeasured = 0;
		double refMs = 0;
		uint32_t refPeak = 0;
		bool refBootReported = false;

		std::unique_ptr<Host> host;
		std::unique_ptr<Watch> watch;
		std::unique_ptr<vt::Engine> engine;

		// of the translated run
		uint32_t warmFrames;
		uint64_t fault = 0;					// tests: the sample after which the translated run is disturbed
		int want = 0;						// 1: first translation, 2: the one that is measured, 3: after code was thrown out
		uint32_t generations = 0, regens = 0, refused = 0;
		double genMs[2] = {0, 0}, regenMs = 0;
		vt::TranslateInfo info;
		uint64_t invalidationsSeen = 0, noCodeSeen = 0, insideSeen = 0, lastGenFrame = 0;
		bool timing = false, blockDirty = false;
		double blockStart = 0, timedStart = 0, timedMs = 0, pausedMs = 0;
		std::vector<float> blocks;
		uint32_t dirtyBlocks = 0;
		uint64_t insAtWarm = 0, insAtEnd = 0;
		vt::Stats stats;
		std::vector<double> out;

		Duel(std::vector<uint8_t> _data, const virusLib::DeviceModel _model, const uint32_t _seconds)
			: data(std::move(_data)), model(_model), seconds(_seconds), warmFrames(std::min<uint32_t>(Rate / 2, Rate * _seconds / 4))
		{
			host.reset(new Host(data, model, seconds, 0));
			if(host->phase == Failed)
			{
				error = host->error;
				stage = -1;
				return;
			}
			watch.reset(new Watch(host->dsp.getDSP(), *host));
			host->dsp.getDSP().setDebugger(watch.get());
		}

		int phase() const
		{
			if(stage < 0)
				return Failed;
			if(stage >= 2)
				return 100;
			return stage * 10 + host->phase;
		}

		int run()
		{
			if(stage == 0)
			{
				auto& d = host->dsp.getDSP();
				while(host->running())
					d.exec();
				if(host->phase == Failed)
				{
					error = host->error;
					stage = -1;
					return Failed;
				}
				refSound.swap(host->sound);
				refClock.swap(host->clock);
				refState = host->stateAtEnd;
				for(int i = 0; i < 3; ++i)
					refMemory[i].swap(host->memoryAtEnd[i]);
				refFrames = host->frames;
				refClockMeasured = host->clockAtEnd - host->clockAtStart;
				refMs = watch->measureMs;
				refPeak = host->peak;
				refBootReported = host->bootReported;
				d.setDebugger(nullptr);
				watch.reset();
				host.reset();

				host.reset(new Host(data, model, seconds, 1));
				engine.reset(new vt::Engine(host->dsp.getDSP()));
				engine->recordExecuted(true);
				engine->hostArg = this;
				engine->hostHook = [](void* _p)
				{
					auto& self = *static_cast<Duel*>(_p);
					self.host->turn();
					self.engine->hostAt = self.host->hostAt;
					// the test of the test: one bit of one address register, once
					if(self.fault && self.host->mFrames >= self.fault)
					{
						self.host->dsp.getDSP().reg.r[3].var ^= 1;
						self.fault = 0;
					}
				};
				engine->hostAt = 0;
				host->frameArg = this;
				host->frameHook = [](void* _p) { static_cast<Duel*>(_p)->onFrame(); };
				stage = 1;
				return phase();
			}

			if(stage == 1)
			{
				// in pieces, so that the page hears of it
				for(uint32_t i = 0; i < 20000 && host->running(); ++i)
				{
					engine->round(1u << 28);
					if(want)
						translate();
				}
				if(host->phase == Failed)
				{
					error = host->error;
					stage = -1;
					return Failed;
				}
				if(!host->running())
				{
					finish();
					stage = 2;
				}
				return phase();
			}
			return phase();
		}

		// after every sample of the translated run. The translated code may be on the stack: nothing is replaced here
		void onFrame()
		{
			if(!host->counting)
				return;
			const auto f = host->mFrames;

			if(f == 1)
			{
				want = 1;
				return;
			}
			if(f == warmFrames)
			{
				want = 2;
				return;
			}
			if(f < warmFrames)
				return;

			if(timing && (f - warmFrames) % BlockFrames == 0)
			{
				const auto now = emscripten_get_now();
				const auto took = now - blockStart;
				if(blockDirty)
					++dirtyBlocks;
				else
					blocks.push_back(static_cast<float>(took));
				blockDirty = false;
				blockStart = now;
			}

			// code was thrown out because the firmware changed it, or code ran that had not run before: translate again,
			// a few times
			const bool thrownOut = engine->stats.invalidations > invalidationsSeen;
			const bool newCode = engine->stats.interpreted[vt::ReasonNoCode] > noCodeSeen + 512;
			// or the dispatcher had to interpret inside blocks that have no second translation yet
			const bool newInside = engine->stats.interpreted[vt::ReasonInside] > insideSeen + 4096;
			if((thrownOut || newCode || newInside) && f - lastGenFrame >= 2048 && regens < 8)
				want = 3;
		}

		void translate()
		{
			const auto which = want;
			want = 0;

			const auto t0 = emscripten_get_now();

			// Only what ran so far is translated: the firmware is many times larger than what plays a sound, and the
			// speed of translated code falls with its size. What runs later for the first time is interpreted and
			// taken in by the next translation
			std::vector<TWord> seeds = engine->executedAddresses();
			for(const auto a : engine->missedAddresses())
				seeds.push_back(a);
			std::vector<uint8_t> ran(host->dsp.getMemory().sizeP(), 0);
			for(const auto a : seeds)
				ran[a] = 1;

			vt::TranslateOptions options;
			options.maxNops = 16;
			if(vt::g_tune[0])
				options.functionSize = static_cast<uint32_t>(vt::g_tune[0]);
			options.only = &ran;
			// where the last translation came back to the dispatcher inside a block again and again, a block starts
			options.leaders = engine->insideAddresses(32);
			// and where it came back to anywhere inside a block, that block gets a second translation to enter
			if(!(vt::g_tune[2] & 4))
				options.stepFor = &engine->stepWanted(4);
			if(vt::g_tune[2] & 8)
				options.stepAll = true;
			if(vt::g_tune[2] & 1)
				options.entryEverywhere = true;
			if(vt::g_tune[3])
				options.blockSize = static_cast<uint32_t>(vt::g_tune[3]);
			if(!engine->translate(seeds, options, &info))
				++refused;

			const auto took = emscripten_get_now() - t0;
			lastGenFrame = host->mFrames;
			invalidationsSeen = engine->stats.invalidations;
			noCodeSeen = engine->stats.interpreted[vt::ReasonNoCode];
			insideSeen = engine->stats.interpreted[vt::ReasonInside];

			if(which == 1)
			{
				genMs[0] = took;
				engine->trackVolatile(true);
				generations = 1;
			}
			else if(which == 2)
			{
				genMs[1] = took;
				generations = 2;
				engine->resetCounts();
				invalidationsSeen = 0;
				noCodeSeen = 0;
				insideSeen = 0;
				insAtWarm = host->dsp.getDSP().getInstructionCounter();
				timing = true;
				timedStart = blockStart = emscripten_get_now();
				blockDirty = false;
			}
			else
			{
				++regens;
				regenMs += took;
				pausedMs += took;
				blockDirty = true;
			}
		}

		// browsers make their clocks coarse: block times cannot be finer than this
		static double clockStep()
		{
			double smallest = 1e9;
			auto last = emscripten_get_now();
			const auto start = last;
			for(int steps = 0; steps < 20;)
			{
				const auto now = emscripten_get_now();
				if(now - start > 200)
					break;
				if(now == last)
					continue;
				smallest = std::min(smallest, now - last);
				last = now;
				++steps;
			}
			return smallest > 1e8 ? 0.0 : smallest;
		}

		static const char* nameOf(const dsp56k::Instruction _inst)
		{
			for(size_t i = 0; i < dsp56k::g_opcodeCount; ++i)
			{
				if(dsp56k::g_opcodes[i].m_instruction == _inst)
					return dsp56k::g_opcodes[i].m_assembly;
			}
			return "?";
		}

		// the form of the instruction at an address, never its words
		std::string formAt(const TWord _pc)
		{
			auto& d = host->dsp.getDSP();
			auto& mem = host->dsp.getMemory();
			if(_pc >= mem.sizeP())
				return "?";
			dsp56k::Instruction a, b;
			d.opcodes().getInstructionTypes(mem.getMemAreaPtr(dsp56k::MemArea_P)[_pc], a, b);
			if(b == dsp56k::Invalid)
				return nameOf(a);
			return std::string(nameOf(a)) + " with " + nameOf(b);
		}

		void topOf(const std::vector<uint32_t>& _counts, const char* _title, const uint64_t _all)
		{
			// by form
			std::vector<std::pair<std::string, uint64_t>> forms;
			std::vector<std::pair<uint32_t, TWord>> addresses;
			uint64_t total = 0;
			for(TWord pc = 0; pc < _counts.size(); ++pc)
			{
				const auto n = _counts[pc];
				if(!n)
					continue;
				total += n;
				addresses.emplace_back(n, pc);
				const auto form = formAt(pc);
				auto it = std::find_if(forms.begin(), forms.end(), [&](const auto& f) { return f.first == form; });
				if(it == forms.end())
					forms.emplace_back(form, n);
				else
					it->second += n;
			}
			std::sort(forms.begin(), forms.end(), [](const auto& x, const auto& y) { return x.second > y.second; });
			std::sort(addresses.begin(), addresses.end(), [](const auto& x, const auto& y) { return x.first > y.first; });

			char line[320];
			snprintf(line, sizeof(line), "%s: %llu times at %u addresses (%.2f %% of the instructions)\n", _title,
				static_cast<unsigned long long>(total), static_cast<uint32_t>(addresses.size()), _all ? 100.0 * static_cast<double>(total) / static_cast<double>(_all) : 0.0);
			report += line;
			for(size_t i = 0; i < forms.size() && i < 14; ++i)
			{
				snprintf(line, sizeof(line), "  %9llu  %s\n", static_cast<unsigned long long>(forms[i].second), forms[i].first.c_str());
				report += line;
			}
			if(forms.size() > 14)
			{
				snprintf(line, sizeof(line), "  and %u more forms\n", static_cast<uint32_t>(forms.size() - 14));
				report += line;
			}
			for(size_t i = 0; i < addresses.size() && i < 10; ++i)
			{
				snprintf(line, sizeof(line), "  %9u  at $%06x  %s\n", addresses[i].first, addresses[i].second, formAt(addresses[i].second).c_str());
				report += line;
			}
		}

		void finish()
		{
			auto& d = host->dsp.getDSP();
			const auto end = emscripten_get_now();
			timedMs = end - timedStart - pausedMs;
			insAtEnd = host->clockAtEnd;
			stats = engine->stats;

			// the first sample at which the two runs differ
			const auto n = std::min(refSound.size(), host->sound.size());
			double first = -1;
			int what = 0;
			for(size_t i = 0; i < n; ++i)
			{
				const bool s = refSound[i] != host->sound[i];
				const bool c = refClock[i] != host->clock[i];
				if(s || c)
				{
					first = static_cast<double>(i);
					what = (s ? 1 : 0) | (c ? 2 : 0);
					break;
				}
			}
			if(first < 0 && refSound.size() != host->sound.size())
			{
				first = static_cast<double>(n);
				what = 4;
			}

			uint64_t interpreted = 0;
			for(const auto i : stats.interpreted)
				interpreted += i;
			const uint64_t counted = insAtEnd - insAtWarm;
			const uint64_t executed = counted - stats.idleSkipped;

			const double allowed = 1000.0 * BlockFrames / Rate;
			size_t worstBlock = 0;
			double lateAfterFirstSecond = 0;
			for(size_t i = 0; i < blocks.size(); ++i)
			{
				if(blocks[i] > blocks[worstBlock])
					worstBlock = i;
				if(blocks[i] > allowed && i >= Rate / BlockFrames)
					++lateAfterFirstSecond;
			}
			double quarter[4] = {0, 0, 0, 0};
			for(size_t q = 0; q < 4 && blocks.size() >= 4; ++q)
			{
				std::vector<float> part(blocks.begin() + static_cast<std::ptrdiff_t>(blocks.size() * q / 4), blocks.begin() + static_cast<std::ptrdiff_t>(blocks.size() * (q + 1) / 4));
				std::sort(part.begin(), part.end());
				quarter[q] = part[part.size() / 2];
			}
			std::vector<float> sorted = blocks;
			std::sort(sorted.begin(), sorted.end());
			auto at = [&](const double _p) { return sorted.empty() ? 0.0 : static_cast<double>(sorted[static_cast<size_t>(_p * static_cast<double>(sorted.size() - 1))]); };
			const double budgetMs = 1000.0 * BlockFrames / Rate;
			const auto over = static_cast<double>(std::count_if(sorted.begin(), sorted.end(), [&](const float _b) { return _b > budgetMs; }));

			uint32_t volatileWords = 0;
			for(const auto v : engine->volatileWords())
				volatileWords += v ? 1 : 0;

			out = {
				static_cast<double>(n),															// 0 samples compared
				first,																			// 1 first different sample, -1: none
				static_cast<double>(what),														// 2 1: sound, 2: instruction count, 3: both, 4: number of samples
				refState == host->stateAtEnd ? 1.0 : 0.0,										// 3 registers and memories the same at the end
				static_cast<double>(host->mFrames - warmFrames),								// 4 samples in the timed stretch
				timedMs,																		// 5
				static_cast<double>(executed),													// 6 instructions run in it
				static_cast<double>(counted),													// 7 instructions the clock counted in it
				static_cast<double>(interpreted),												// 8 run by the dispatcher in the interpreter
				static_cast<double>(stats.fallback),											// 9 handed to the interpreter by translated code
				static_cast<double>(stats.interpreted[vt::ReasonNoCode]),						// 10
				static_cast<double>(stats.interpreted[vt::ReasonVolatile]),						// 11
				static_cast<double>(stats.interpreted[vt::ReasonPeripheral]),					// 12
				static_cast<double>(stats.interpreted[vt::ReasonBudget]),						// 13
				static_cast<double>(stats.interpreted[vt::ReasonInterrupt]),					// 14
				static_cast<double>(stats.interpreted[vt::ReasonMode]),							// 15
				static_cast<double>(stats.interpreted[vt::ReasonLoop]),							// 16
				static_cast<double>(stats.interpreted[vt::ReasonHost]),							// 17
				static_cast<double>(stats.entries),												// 18
				static_cast<double>(sorted.size()),												// 19 blocks of 128 samples timed
				at(0.5), at(0.99), at(1.0),														// 20 21 22 ms
				over,																			// 23 blocks that took longer than they last
				budgetMs,																		// 24
				static_cast<double>(dirtyBlocks),												// 25 blocks left out: code was translated in them
				clockStep(),																	// 26 the smallest step of this browser's clock
				genMs[0], genMs[1], static_cast<double>(regens), regenMs,						// 27 28 29 30
				static_cast<double>(info.instructions), static_cast<double>(info.inlined),		// 31 32
				static_cast<double>(info.functions), static_cast<double>(info.bytes),			// 33 34
				static_cast<double>(volatileWords),												// 35
				static_cast<double>(stats.invalidations),										// 36
				refMs,																			// 37 the interpreter, whole measured stretch
				static_cast<double>(refClockMeasured),											// 38 instructions the clock counted in the whole measured stretch
				static_cast<double>(Rate),														// 39
				static_cast<double>(host->peak),												// 40
				static_cast<double>(stats.idleChecks),											// 41
				static_cast<double>(stats.slowReads), static_cast<double>(stats.slowWrites),	// 42 43
				static_cast<double>(stats.oddEvents),											// 44
				static_cast<double>(warmFrames),												// 45
				static_cast<double>(seconds),													// 46
				refPeak == host->peak ? 1.0 : 0.0,												// 47
				static_cast<double>(Notes),														// 48
				refBootReported ? 1.0 : 0.0,													// 49
				static_cast<double>(worstBlock),												// 50 which of the timed blocks was the worst, from 0
				lateAfterFirstSecond,															// 51 late blocks after the first second of the timed stretch
				quarter[0], quarter[1], quarter[2], quarter[3],									// 52 to 55 median block time in each quarter of the timed stretch: a browser that compiles late gets faster
				static_cast<double>(refused),													// 56 translations the browser did not take (or that had nothing to translate)
				static_cast<double>(stats.interpreted[vt::ReasonInside]),						// 57 interpreted up to the next start of a block
				static_cast<double>(stats.ports),												// 58 calls of the peripherals from translated code
			};

			report.clear();
			if(refState != host->stateAtEnd)
			{
				report += "Different after the last sample:";
				for(size_t i = 0; i < refState.size() && i < host->stateAtEnd.size(); ++i)
				{
					if(refState[i].second != host->stateAtEnd[i].second)
						report += " " + refState[i].first + ",";
				}
				report.back() = '\n';
				// where, never what
				const char* names[] = {"program memory", "X memory", "Y memory"};
				for(int area = 0; area < 3; ++area)
				{
					const auto& x = refMemory[area];
					const auto& y = host->memoryAtEnd[area];
					uint32_t count = 0;
					std::string where;
					for(size_t i = 0; i < x.size() && i < y.size(); ++i)
					{
						if(x[i] == y[i])
							continue;
						if(++count <= 12)
						{
							char text[16];
							snprintf(text, sizeof(text), " $%06x", static_cast<uint32_t>(i));
							where += text;
						}
					}
					if(count)
						report += std::string("  ") + names[area] + ": " + std::to_string(count) + " words differ, at" + where + (count > 12 ? " and more" : "") + "\n";
				}
			}
			topOf(engine->fallbackAt(), "Handed to the interpreter by translated code (no inline translation yet)", executed);
			topOf(engine->interpretedAt(), "Run by the dispatcher in the interpreter", executed);

			// the words the firmware changes
			char line[320];
			snprintf(line, sizeof(line), "Program words changed while playing: %u\n", volatileWords);
			report += line;
			const auto& vol = engine->volatileWords();
			const auto& ran = engine->interpretedAt();
			uint32_t listed = 0;
			for(TWord pc = 0; pc < vol.size() && listed < 40; ++pc)
			{
				if(!vol[pc])
					continue;
				++listed;
				// the changed word is the first word of an instruction that ran, the second word of one, or data
				if(ran[pc])
					snprintf(line, sizeof(line), "  $%06x  first word of an instruction that ran %u times (now %s)\n", pc, ran[pc], formAt(pc).c_str());
				else if(pc && ran[pc - 1])
					snprintf(line, sizeof(line), "  $%06x  second word of %s, which ran %u times\n", pc, formAt(pc - 1).c_str(), ran[pc - 1]);
				else
					snprintf(line, sizeof(line), "  $%06x  did not run as code\n", pc);
				report += line;
			}

			engine.reset();
			host.reset();
			refSound.clear();
			refSound.shrink_to_fit();
			refClock.clear();
			refClock.shrink_to_fit();
		}
	};

	std::unique_ptr<Duel> g_duel;
}

extern "C"
{
	// _model: 0, 1 or 2 for A, B or C. Returns the phase: 0 to 3 while the interpreter runs (as vc_run), 10 to 13 while
	// the translated run does, 100 when both are done, -1 failed (vc2_error says why)
	// _fault: 0, or for the tests of this test the measured sample after which one bit of a register is flipped in the
	// translated run, to see that the comparison finds it
	EMSCRIPTEN_KEEPALIVE int vc2_create(const uint8_t* _rom, const uint32_t _size, const int _model, const uint32_t _seconds, const uint32_t _fault)
	{
		g_duel.reset();
		g_duel.reset(new Duel(std::vector<uint8_t>(_rom, _rom + _size), static_cast<virusLib::DeviceModel>(_model), _seconds));
		g_duel->fault = _fault;
		return g_duel->phase();
	}

	// The interpreter's run in one call, the translated run in pieces
	EMSCRIPTEN_KEEPALIVE int vc2_run()
	{
		return g_duel ? g_duel->run() : Failed;
	}

	// for measuring scripts, before vc2_create
	EMSCRIPTEN_KEEPALIVE void vc2_tune(const int _which, const int _value)
	{
		if(_which >= 0 && _which < 8)
			vt::g_tune[_which] = _value;
	}

	// 1 from the moment the translated run is timed
	EMSCRIPTEN_KEEPALIVE int vc2_timing()
	{
		return g_duel && g_duel->timing ? 1 : 0;
	}

	EMSCRIPTEN_KEEPALIVE int vc2_stats()
	{
		return g_duel ? static_cast<int>(g_duel->out.size()) : 0;
	}

	EMSCRIPTEN_KEEPALIVE double vc2_stat(const int _which)
	{
		return g_duel && _which >= 0 && _which < static_cast<int>(g_duel->out.size()) ? g_duel->out[_which] : -1;
	}

	EMSCRIPTEN_KEEPALIVE const char* vc2_report()
	{
		return g_duel ? g_duel->report.c_str() : "";
	}

	EMSCRIPTEN_KEEPALIVE const char* vc2_error()
	{
		return g_duel ? g_duel->error.c_str() : "";
	}

	EMSCRIPTEN_KEEPALIVE void vc2_destroy()
	{
		g_duel.reset();
	}
}
