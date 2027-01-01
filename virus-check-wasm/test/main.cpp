// The proof of the translator. Two parts:
//   unit      upstream's unit tests, first in upstream's interpreter to know what this build of it does, then with
//             every instruction run in the interpreter and as translated WebAssembly and the two compared
//   random    every instruction of upstream's table with random fields and a random state, compared the same way
#include "access.h"

#include <cstdio>
#include <cstring>
#include <functional>
#include <map>
#include <random>
#include <set>
#include <sstream>
#include <string>

#define protected public
#include "dsp56kEmu/unittests.h"
#undef protected
#undef verify

#include "dsp56kEmu/opcodes.h"
#include "dsp56kEmu/opcodeinfo.h"

#include "engine.h"

using namespace dsp56k;

// upstream's thread helper names its threads; there are none here
#include <pthread.h>
extern "C" int pthread_setname_np(pthread_t, const char*) { return 0; }

namespace
{
	// ________________________________________________________________________________________________________
	// the state of a DSP that one instruction can change, without its memory

	struct State
	{
		DspRegs reg;
		DSP::CCRCache ccr;
		uint64_t instructions, cycles;
		uint64_t target[2];
		TWord pcCurrent;
		uint32_t opLen;
		DSP::TInterruptFunc interruptFunc;
		DSP::ProcessingMode mode;
		DSP::IdleLoop idle;
		uint64_t interruptCount;
	};

	State take(DSP& d)
	{
		State s;
		s.reg = d.reg;
		s.ccr = d.ccrCache;
		s.instructions = d.m_instructions;
		s.cycles = d.m_cycles;
		s.target[0] = d.perif[0]->getTargetClock();
		s.target[1] = d.perif[1]->getTargetClock();
		s.pcCurrent = d.pcCurrentInstruction;
		s.opLen = d.m_currentOpLen;
		s.interruptFunc = d.m_interruptFunc;
		s.mode = d.m_processingMode;
		s.idle = d.m_idle;
		s.interruptCount = d.m_interruptCount;
		return s;
	}

	void put(DSP& d, const State& s)
	{
		d.reg = s.reg;
		d.ccrCache = s.ccr;
		d.m_instructions = s.instructions;
		d.m_cycles = s.cycles;
		d.perif[0]->resetDelayCycles(s.target[0], 0);
		d.perif[1]->resetDelayCycles(s.target[1], 0);
		d.pcCurrentInstruction = s.pcCurrent;
		d.m_currentOpLen = s.opLen;
		d.m_interruptFunc = s.interruptFunc;
		d.m_processingMode = s.mode;
		d.m_idle = s.idle;
		d.m_interruptCount = s.interruptCount;
	}

	// empty: the same
	std::string diff(const State& a, const State& b)
	{
		std::stringstream ss;
		ss << std::hex;
		auto cmp = [&](const char* _name, const uint64_t _a, const uint64_t _b)
		{
			if(_a != _b)
				ss << ' ' << _name << ' ' << _a << "!=" << _b;
		};
		auto name = [](const char* _n, const size_t _i) { return std::string(_n) + std::to_string(_i); };

		cmp("x", a.reg.x.var, b.reg.x.var);
		cmp("y", a.reg.y.var, b.reg.y.var);
		cmp("a", a.reg.a.var, b.reg.a.var);
		cmp("b", a.reg.b.var, b.reg.b.var);
		for(size_t i = 0; i < 8; ++i)
		{
			cmp(name("r", i).c_str(), a.reg.r[i].var, b.reg.r[i].var);
			cmp(name("n", i).c_str(), a.reg.n[i].var, b.reg.n[i].var);
			cmp(name("m", i).c_str(), a.reg.m[i].var, b.reg.m[i].var);
			cmp(name("mMask", i).c_str(), a.reg.mMask[i], b.reg.mMask[i]);
			cmp(name("mModulo", i).c_str(), a.reg.mModulo[i], b.reg.mModulo[i]);
		}
		cmp("sr", a.reg.sr.var, b.reg.sr.var);
		cmp("omr", a.reg.omr.var, b.reg.omr.var);
		cmp("pc", a.reg.pc.var, b.reg.pc.var);
		cmp("la", a.reg.la.var, b.reg.la.var);
		cmp("lc", a.reg.lc.var, b.reg.lc.var);
		cmp("sp", a.reg.sp.var, b.reg.sp.var);
		cmp("sc", a.reg.sc.var, b.reg.sc.var);
		for(size_t i = 0; i < 16; ++i)
			cmp(name("ss", i).c_str(), a.reg.ss[i].var, b.reg.ss[i].var);
		cmp("sz", a.reg.sz.var, b.reg.sz.var);
		cmp("vba", a.reg.vba.var, b.reg.vba.var);
		cmp("ep", a.reg.ep.var, b.reg.ep.var);
		cmp("ccrDirty", a.ccr.dirty, b.ccr.dirty);
		cmp("ccrAlu", a.ccr.alu.var, b.ccr.alu.var);
		cmp("ccrAb", a.ccr.ab, b.ccr.ab);
		cmp("instructions", a.instructions, b.instructions);
		cmp("cycles", a.cycles, b.cycles);
		cmp("target", a.target[0], b.target[0]);
		cmp("interruptFunc", reinterpret_cast<uintptr_t>(a.interruptFunc), reinterpret_cast<uintptr_t>(b.interruptFunc));
		cmp("mode", a.mode, b.mode);
		cmp("interruptCount", a.interruptCount, b.interruptCount);
		return ss.str();
	}

	struct Counts
	{
		uint64_t cases = 0, inlined = 0, fallback = 0, notCompared = 0, different = 0;
	};

	// ________________________________________________________________________________________________________
	// upstream's unit tests

	bool g_trace = false;
	std::string g_onlyTest, g_lastTest;

	// name and function of every test of UnitTests::runAllTests
	struct NamedTest { const char* name; void (UnitTests::*run)(); };
	const NamedTest g_tests[] =
	{
#define T(N) {#N, &UnitTests::N},
#include "tests.inc"
#undef T
	};

	// runs every test, returns the names of those that failed with the reason
	std::map<std::string, std::string> runTests(UnitTests& _tests)
	{
		std::map<std::string, std::string> failed;
		for(const auto& t : g_tests)
		{
			try
			{
				if(!g_onlyTest.empty() && g_onlyTest != t.name)
					continue;
				if(g_trace)
					fprintf(stderr, "test %s\n", t.name);
				(_tests.*t.run)();
			}
			catch(const std::string& e)
			{
				failed[t.name] = e;
			}
			if(g_lastTest == t.name)
				break;
		}
		return failed;
	}

	class ReferenceTests final : public UnitTests
	{
	public:
		ReferenceTests() = default;

	private:
		void runTest(const std::function<void()>& _build, const std::function<void()>& _verify) override { _build(); _verify(); }
		void execStep() override { dsp.execInterpreter(); }
		void emit(const TWord _opA, const TWord _opB, const TWord _pc) override
		{
			dsp.clearOpcodeCache();
			dsp.mem.set(MemArea_P, _pc, _opA);
			dsp.mem.set(MemArea_P, _pc + 1, _opB);
			dsp.setPC(_pc);
			dsp.pcCurrentInstruction = _pc;
			const auto op = dsp.fetchPC();
			dsp.execOp(op);
		}
	};

	class TranslatedTests final : public UnitTests
	{
	public:
		explicit TranslatedTests(const bool _inline) : m_engine(dsp), m_inline(_inline) {}

		Counts counts;
		uint64_t steps = 0, translations = 0, notRepeatable = 0, noCode = 0, modeBits = 0;
		std::vector<std::string> differences;
		vt::Engine m_engine;

	private:
		void runTest(const std::function<void()>& _build, const std::function<void()>& _verify) override { _build(); _verify(); }

		void interpretOne(const TWord _pc)
		{
			dsp.setPC(_pc);
			dsp.pcCurrentInstruction = _pc;
			const auto op = dsp.fetchPC();
			dsp.execOp(op);
		}

		void emit(const TWord _opA, const TWord _opB, const TWord _pc) override
		{
			dsp.clearOpcodeCache();
			dsp.mem.set(MemArea_P, _pc, _opA);
			dsp.mem.set(MemArea_P, _pc + 1, _opB);
			m_engine.dropCode();
			++counts.cases;

			const auto before = take(dsp);

			// the interpreter, and what it wrote to memory
			std::vector<vt::Engine::Write> journal;
			m_engine.journal = &journal;
			interpretOne(_pc);
			m_engine.journal = nullptr;
			const auto expected = take(dsp);

			std::map<std::pair<int, TWord>, TWord> written;
			for(const auto& w : journal)
				written[{w.area, w.addr}] = mem.getMemAreaPtr(w.area)[w.addr];
			for(auto it = journal.rbegin(); it != journal.rend(); ++it)
				mem.getMemAreaPtr(it->area)[it->addr] = it->before;
			put(dsp, before);
			dsp.clearOpcodeCache();

			// the translation
			vt::TranslateOptions options;
			options.maxInstructions = 1;
			options.singleStep = true;
			options.inlineOps = m_inline;
			vt::TranslateInfo info;
			dsp.setPC(_pc);
			const bool modes = (dsp.reg.sr.var & (SR_S0 | SR_S1 | SR_SC | SR_SA | SR_SM)) != 0 || m_engine.oddAddressing();
			const bool translated = !modes && m_engine.translate({_pc}, options, &info);
			if(modes && g_trace)
				fprintf(stderr, "  mode sr %06x\n", dsp.reg.sr.var);
			if(modes)				++modeBits;
			else if(!translated)	++noCode;
			if(!translated)
			{
				// the dispatcher leaves these to the interpreter
				++counts.notCompared;
				interpretOne(_pc);
				return;
			}
			++translations;
			if(info.inlined)	++counts.inlined;
			else				++counts.fallback;

			const auto frames = m_engine.shared().nFrames;
			const auto idle = dsp.m_idleEnabled;
			dsp.m_idleEnabled = 0;
			m_engine.enterForced();
			dsp.m_idleEnabled = idle;
			while(m_engine.shared().nFrames > frames)
				m_engine.round(1);
			m_engine.dropCode();

			auto d = diff(expected, take(dsp));
			for(const auto& w : written)
			{
				const auto now = mem.getMemAreaPtr(static_cast<EMemArea>(w.first.first))[w.first.second];
				if(now != w.second)
				{
					std::stringstream ss;
					ss << std::hex << " mem" << w.first.first << ':' << w.first.second << ' ' << w.second << "!=" << now;
					d += ss.str();
				}
			}
			if(!d.empty())
			{
				// is it the instruction? Reading a register of a peripheral can change it, and a peripheral cannot be put back
				const auto now = take(dsp);
				put(dsp, before);
				interpretOne(_pc);
				const bool repeatable = diff(expected, take(dsp)).empty();
				put(dsp, now);
				if(!repeatable)
				{
					++notRepeatable;
					return;
				}
			}
			if(!d.empty())
			{
				++counts.different;
				if(differences.size() < 40)
				{
					std::stringstream ss;
					ss << std::hex << "op " << _opA << ' ' << _opB << " at " << _pc << ':' << d;
					differences.push_back(ss.str());
				}
			}
		}

		// DSP::execInterpreter, which runs a DO loop to its end
		void execStep() override
		{
			const TWord pc = dsp.getPC().toWord();
			const bool stale = m_words.size() <= pc + 2 || (m_words[pc] != mem.getMemAreaPtr(MemArea_P)[pc] || m_words[pc + 1] != mem.getMemAreaPtr(MemArea_P)[pc + 1] || m_words[pc + 2] != mem.getMemAreaPtr(MemArea_P)[pc + 2]);
			if(stale || (!m_engine.hasCode(pc) && m_tried != pc))
			{
				vt::TranslateOptions options;
				options.singleStep = true;
				options.inlineOps = m_inline;
				options.maxInstructions = 3000;		// the memory of the tests is full of NOPs
				m_engine.translate({pc}, options);
				m_words.assign(mem.getMemAreaPtr(MemArea_P), mem.getMemAreaPtr(MemArea_P) + std::min<TWord>(mem.sizeP(), 0x40000));
				m_tried = pc;
				++translations;
			}
			++steps;
			const auto frames = m_engine.shared().nFrames;
			m_engine.round(1);
			while(m_engine.shared().nFrames > frames)
				m_engine.round(1);
		}

		const bool m_inline;
		std::vector<TWord> m_words;
		TWord m_tried = 0xffffffff;
	};

	int unitTests(const bool _inline)
	{
		const auto count = sizeof(g_tests) / sizeof(g_tests[0]);

		std::map<std::string, std::string> reference;
		{
			ReferenceTests tests;
			reference = runTests(tests);
		}
		printf("ref: upstream's unit tests in upstream's interpreter, this build: %d of %d pass\n", static_cast<int>(count - reference.size()), static_cast<int>(count));
		for(const auto& f : reference)
			printf("  fails in upstream's interpreter: %s\n", f.first.c_str());

		TranslatedTests tests(_inline);
		const auto failed = runTests(tests);

		const auto& c = tests.counts;
		const auto& s = tests.m_engine.stats;
		printf("unit (%s): single instructions %llu: translated inline %llu, through the interpreter function %llu, left to the dispatcher's interpreter for the mode bits %llu, no code %llu, not repeatable in the interpreter itself %llu, DIFFERENT %llu\n",
			_inline ? "inline" : "fallback only",
			(unsigned long long)c.cases, (unsigned long long)c.inlined, (unsigned long long)c.fallback, (unsigned long long)tests.modeBits, (unsigned long long)tests.noCode, (unsigned long long)tests.notRepeatable, (unsigned long long)c.different);
		uint64_t interpreted = 0;
		for(const auto i : s.interpreted)
			interpreted += i;
		printf("unit: program steps %llu, translations %llu, entries into translated code %llu, instructions the dispatcher interpreted %llu, handed to the interpreter by translated code %llu\n",
			(unsigned long long)tests.steps, (unsigned long long)tests.translations, (unsigned long long)s.entries, (unsigned long long)interpreted, (unsigned long long)s.fallback);
		for(const auto& d : tests.differences)
			printf("  %s\n", d.c_str());

		int res = c.different ? 1 : 0;
		int same = 0;
		for(const auto& t : g_tests)
		{
			const bool ref = reference.count(t.name) != 0;
			const bool now = failed.count(t.name) != 0;
			if(ref == now)
			{
				++same;
				continue;
			}
			res = 1;
			printf("  %s: %s with the translator, %s\n", t.name, now ? "FAILS" : "passes", now ? failed.at(t.name).c_str() : "fails in upstream's interpreter");
		}
		printf("unit: %d of %d tests end as in upstream's interpreter, %d pass\n", same, static_cast<int>(count), static_cast<int>(count - failed.size()));
		return res;
	}

	// ________________________________________________________________________________________________________
	// random instructions

	// X and Y from g_bridged on are program memory, so they have g_bridged words of their own
	constexpr TWord g_sizeP = 0x1000, g_bridged = 0xc00, g_sizeXY = g_bridged;

	struct Random
	{
		std::mt19937_64 gen;
		explicit Random(const uint64_t _seed) : gen(_seed) {}
		uint64_t operator()() { return gen(); }
		uint32_t below(const uint32_t _n) { return static_cast<uint32_t>(gen() % _n); }
		bool one(const uint32_t _in) { return below(_in) == 0; }

		TWord word()
		{
			switch(below(8))
			{
			case 0:		return 0;
			case 1:		return 0x7fffff;
			case 2:		return 0x800000;
			case 3:		return 0xffffff;
			case 4:		return below(64);
			case 5:		return 0xffffff - below(64);
			default:	return static_cast<TWord>(gen()) & 0xffffff;
			}
		}

		// upstream's MOVEM reads a peripheral of program memory, which there is none of, through a null pointer
		bool peripherals = true;

		TWord address()
		{
			switch(below(16))
			{
			case 0:		return peripherals ? static_cast<TWord>(gen()) & 0xffffff : static_cast<TWord>(gen()) % 0xffff80;
			case 1:		return peripherals ? 0xffff80 + below(128) : below(g_sizeP);
			case 2:		return g_bridged - 4 + below(8);
			case 3:		return g_sizeP - 4 + below(8);
			case 4:		return below(4);
			default:	return below(g_sizeP);
			}
		}

		int64_t accumulator()
		{
			uint64_t v;
			switch(below(12))
			{
			case 0:		v = 0;											break;
			case 1:		v = 0x007fffffffffffull;						break;
			case 2:		v = 0xff800000000000ull;						break;
			case 3:		v = 0x00800000000000ull;						break;
			case 4:		v = 0x7fffffffffffffull;						break;
			case 5:		v = 0x80000000000000ull;						break;
			case 6:		v = 0xffffffffffffffull;						break;
			case 7:		v = static_cast<uint64_t>(word()) << 24;		break;
			case 8:		v = static_cast<uint64_t>(static_cast<int64_t>(static_cast<int32_t>(gen())) << 16);	break;
			case 9:		v = gen() & 0xffffffull;						break;
			default:	v = gen();										break;
			}
			return static_cast<int64_t>(v << 8);
		}
	};

	struct Machine
	{
		DefaultMemoryValidator validator;
		PeripheralsNop px, py;		// reads give 0 and writes are dropped: nothing to restore between the two runs
		Memory mem;
		DSP dsp;
		vt::Engine engine;
		State reset;

		Machine() : mem(validator, g_sizeP, g_sizeP, g_bridged), dsp(mem, &px, &py), engine(dsp)
		{
			dsp.resetHW();
			reset = take(dsp);
		}
	};

	// cases of the random run that the dispatcher leaves to the interpreter for the kind of addressing
	uint64_t g_oddAddressing = 0;

	void randomState(Machine& _m, Random& _r, const bool _small)
	{
		auto& d = _m.dsp;
		put(d, _m.reset);
		auto& reg = d.reg;

		auto word = [&] { return _small ? _r.below(48) : _r.word(); };

		reg.x.var = (static_cast<int64_t>(word()) << 24) | word();
		reg.y.var = (static_cast<int64_t>(word()) << 24) | word();
		reg.a.var = _small ? static_cast<int64_t>(_r.below(48)) << 32 : _r.accumulator();
		reg.b.var = _small ? static_cast<int64_t>(_r.below(48)) << 32 : _r.accumulator();
		for(int i = 0; i < 8; ++i)
		{
			reg.r[i].var = _small ? _r.below(48) + 0x40 : _r.address();
			reg.n[i].var = _small ? _r.below(8) : (_r.one(2) ? _r.below(16) : _r.word());
			// mostly linear and modulo addressing: with one register in one of the two other kinds the dispatcher
			// leaves the instruction to the interpreter, and then there is nothing to compare
			TWord m = 0xffffff;
			const auto kind = _r.below(128);
			if(kind == 0)			m = 0;											// bit reverse
			else if(kind == 1)		m = 0x8000 | ((1u << _r.below(12)) - 1);		// multiple wrap-around
			else if(kind < 24)		m = 1 + _r.below(63);							// modulo
			else if(kind < 40)		m = 1 + (_r.word() & 0xff7ffe);					// modulo, any size
			// a loop count can come from any register, and the loops of the test are to be short
			d.set_m(i, _small ? 1 + _r.below(47) : m);
		}

		TWord sr = static_cast<TWord>(_r()) & 0xff;
		if(!_small)
		{
			if(_r.one(2))	sr |= SR_RM;
			if(_r.one(4))	sr |= SR_I0;
			if(_r.one(4))	sr |= SR_I1;
			if(_r.one(8))	sr |= SR_LF;
			if(_r.one(16))	sr |= SR_FV;
			if(_r.one(8))	sr |= SR_CE;
		}
		reg.sr.var = sr;

		// what the interpreter may have left for later
		d.ccrCache.dirty = _r.one(2) ? 0 : (static_cast<uint32_t>(_r()) & (CCR_E | CCR_U | CCR_N | (_r.one(4) ? CCR_S : 0)));
		d.ccrCache.alu.var = _r.accumulator();
		d.ccrCache.ab = _r.one(2);

		if(_small)
		{
			reg.sz.var = _r.below(48);
			reg.ep.var = _r.below(48);
			reg.vba.var = _r.below(48) << 8;
			reg.omr.var &= 0xff;
		}
		reg.la.var = _small ? _r.below(48) : _r.address();
		reg.lc.var = _small ? _r.below(48) : _r.word();
		const auto sp = _r.one(16) ? (_r.one(2) ? 0 : 15) : 1 + _r.below(12);
		reg.sp.var = sp;
		reg.sc.var = static_cast<uint8_t>(sp);
		for(auto& s : reg.ss)
			s.var = _small ? (static_cast<int64_t>(_r.below(48)) << 24) | _r.below(48) : (static_cast<int64_t>(_r.address()) << 24) | (static_cast<TWord>(_r()) & 0xffffff & ~(SR_S0 | SR_S1 | SR_SC | SR_SA | SR_SM));

		d.m_instructions = 1000 + _r.below(1000);
		d.m_cycles = 5000 + _r.below(1000);
		// the peripherals are not due while the instruction runs
		d.perif[0]->resetDelayCycles(d.m_instructions + (1u << 24), 0);
		d.perif[1]->resetDelayCycles(d.m_instructions + (1u << 24), 0);
	}

	bool isLoopInstruction(const Instruction _i)
	{
		switch(_i)
		{
		case Do_ea: case Do_aa: case Do_xxx: case Do_S: case DoForever:
		case Dor_ea: case Dor_aa: case Dor_xxx: case Dor_S: case DorForever:
			return true;
		default:
			return false;
		}
	}

	bool isRepInstruction(const Instruction _i)
	{
		return _i == Rep_ea || _i == Rep_aa || _i == Rep_xxx || _i == Rep_S;
	}

	// what stops the machine or the test run
	bool isLeftOut(const Instruction _i)
	{
		switch(_i)
		{
		case Wait: case Stop: case Reset: case Debug: case Debugcc: case DoForever: case DorForever:
			return true;
		default:
			return false;
		}
	}

	int randomTests(const uint32_t _casesPerInstruction, const uint64_t _seed, const bool _inline, const int _only)
	{
		Machine m;
		auto& d = m.dsp;
		auto& mem = m.mem;
		Random r(_seed);
		Opcodes opcodes;

		std::vector<const OpcodeInfo*> moves, alus, singles;
		for(size_t i = 0; i < g_opcodeCount; ++i)
		{
			const auto& oi = g_opcodes[i];
			const bool lowOpen = oi.m_opcode[23] == '?';
			const bool highOpen = oi.m_opcode[0] == '?';
			if(highOpen)		alus.push_back(&oi);
			else if(lowOpen)	moves.push_back(&oi);
			else				singles.push_back(&oi);
		}

		auto bits = [&](const OpcodeInfo& _oi) { return (static_cast<TWord>(r()) & ~(_oi.m_mask0 | _oi.m_mask1) & 0xffffff) | _oi.m_mask1; };

		// a word that upstream reads as this instruction
		auto make = [&](const OpcodeInfo& _oi, TWord& _op, Instruction& _a, Instruction& _b)
		{
			const bool lowOpen = _oi.m_opcode[23] == '?';
			const bool highOpen = _oi.m_opcode[0] == '?';
			for(int attempt = 0; attempt < 200; ++attempt)
			{
				TWord op = bits(_oi);
				if(highOpen)
				{
					const auto& move = *moves[r.below(static_cast<uint32_t>(moves.size()))];
					op = (op & 0xff) | (bits(move) & 0xffff00);
				}
				else if(lowOpen)
				{
					const auto& alu = *alus[r.below(static_cast<uint32_t>(alus.size()))];
					op = (op & 0xffff00) | (r.one(4) ? 0 : (bits(alu) & 0xff));
				}
				opcodes.getInstructionTypes(op, _a, _b);
				if(_a == _oi.m_instruction || _b == _oi.m_instruction)
				{
					_op = op;
					return true;
				}
			}
			return false;
		};

		std::vector<TWord> imageP(g_sizeP), imageX(g_sizeXY), imageY(g_sizeXY);

		struct Row { Counts c; uint32_t made = 0; std::string first; };
		std::vector<Row> rows(g_opcodeCount);
		Counts total;

		for(size_t index = 0; index < g_opcodeCount; ++index)
		{
			const auto& oi = g_opcodes[index];
			auto& row = rows[index];
			if(_only >= 0 && static_cast<int>(index) != _only)
				continue;
			if(isLeftOut(oi.m_instruction))
				continue;

			for(uint32_t n = 0; n < _casesPerInstruction; ++n)
			{
				TWord op;
				Instruction a, b;
				if(!make(oi, op, a, b))
					break;
				++row.made;

				const bool loop = isLoopInstruction(a) && b == Invalid;
				const bool rep = isRepInstruction(a) && b == Invalid;
				const bool small = loop || rep;

				r.peripherals = !((a == Movem_ea || a == Movem_aa) && b == Invalid);

				const TWord pc = 0x100 + r.below(g_bridged - 0x200);
				TWord ext = r.one(3) && r.peripherals ? static_cast<TWord>(r()) & 0xffffff : r.address();

				// memory
				for(auto& w : imageP)	w = small ? 0 : r.word();
				for(auto& w : imageX)	w = small ? r.below(48) : r.word();
				for(auto& w : imageY)	w = small ? r.below(48) : r.word();
				if(loop)
				{
					// the loop: a few NOPs
					const auto len = 1 + r.below(6);
					const bool relative = a == Dor_ea || a == Dor_aa || a == Dor_xxx || a == Dor_S;
					ext = relative ? len + 1 : pc + 1 + len;
				}
				imageP[pc] = op;
				imageP[pc + 1] = ext;
				if(rep)
				{
					// what it repeats: an ALU operation with a move
					TWord body = 0;
					Instruction ba, bb;
					make(*alus[r.below(static_cast<uint32_t>(alus.size()))], body, ba, bb);
					imageP[pc + 1] = body;
				}

				auto load = [&]
				{
					memcpy(mem.getMemAreaPtr(MemArea_P), imageP.data(), g_sizeP * sizeof(TWord));
					memcpy(mem.getMemAreaPtr(MemArea_X), imageX.data(), g_sizeXY * sizeof(TWord));
					memcpy(mem.getMemAreaPtr(MemArea_Y), imageY.data(), g_sizeXY * sizeof(TWord));
					d.clearOpcodeCache();
				};

				load();
				randomState(m, r, small);
				if(!r.peripherals)
				{
					// no address register may reach the peripherals either
					for(int i = 0; i < 8; ++i)
					{
						d.reg.r[i].var = r.below(g_sizeP);
						d.reg.n[i].var = r.below(16);
						d.set_m(i, 0xffffff);
					}
				}
				d.setPC(pc);
				const auto before = take(d);

				if(g_trace)
					fprintf(stderr, "case %d %d: op %06x %06x at %x, sp %x sc %x sr %06x\n", static_cast<int>(index), n, op, imageP[pc + 1], pc, d.reg.sp.var, d.reg.sc.var, d.reg.sr.var);

				// upstream's interpreter
				d.pcCurrentInstruction = pc;
				d.execOp(d.fetchPC());
				const auto expected = take(d);
				if(g_trace)
					fprintf(stderr, "  interpreter: pc %x sp %x sc %x lc %x la %x instructions %llu\n", d.reg.pc.var, d.reg.sp.var, d.reg.sc.var, d.reg.lc.var, d.reg.la.var, (unsigned long long)(expected.instructions - before.instructions));
				// a loop count from a register that upstream does not know is whatever it finds: not a case for this run
				if(expected.instructions - before.instructions > 500000)
					continue;
				std::vector<TWord> expP(mem.getMemAreaPtr(MemArea_P), mem.getMemAreaPtr(MemArea_P) + g_sizeP), expX(mem.getMemAreaPtr(MemArea_X), mem.getMemAreaPtr(MemArea_X) + g_sizeXY), expY(mem.getMemAreaPtr(MemArea_Y), mem.getMemAreaPtr(MemArea_Y) + g_sizeXY);

				// the translation
				load();
				put(d, before);
				m.engine.dropCode();

				vt::TranslateOptions options;
				options.maxInstructions = 1;
				options.singleStep = true;
				options.inlineOps = _inline;
				vt::TranslateInfo info;
				++row.c.cases;
				// bit reverse and multiple wrap-around addressing: the dispatcher leaves these to the interpreter
				if(m.engine.oddAddressing())
					++g_oddAddressing;
				if(m.engine.oddAddressing() || !m.engine.translate({pc}, options, &info))
				{
					++row.c.notCompared;
					continue;
				}
				if(info.inlined)	++row.c.inlined;
				else				++row.c.fallback;
				if(g_trace)
					fprintf(stderr, "  a %d b %d instructions %u inlined %u\n", a, b, info.instructions, info.inlined);

				const auto idle = d.m_idleEnabled;
				d.m_idleEnabled = 0;
				m.engine.enterForced();
				d.m_idleEnabled = idle;
				uint32_t rounds = 0;
				while(m.engine.shared().nFrames && rounds < 2000000)
				{
					m.engine.round(1);
					++rounds;
				}

				auto dif = diff(expected, take(d));
				if(m.engine.shared().nFrames)
				{
					dif += " the loop does not end";
					while(m.engine.shared().nFrames)
						m.engine.popFrame();
				}
				if(memcmp(mem.getMemAreaPtr(MemArea_P), expP.data(), g_sizeP * sizeof(TWord)))		dif += " memP";
				if(memcmp(mem.getMemAreaPtr(MemArea_X), expX.data(), g_sizeXY * sizeof(TWord)))	dif += " memX";
				if(memcmp(mem.getMemAreaPtr(MemArea_Y), expY.data(), g_sizeXY * sizeof(TWord)))	dif += " memY";
				if(!dif.empty())
				{
					++row.c.different;
					if(row.first.empty())
					{
						std::stringstream ss;
						ss << std::hex << "op " << op << ' ' << imageP[pc + 1] << " at " << pc << " (a " << std::dec << a << ", b " << b << "):" << dif;
						row.first = ss.str();
					}
				}
			}
		}

		uint32_t always = 0, sometimes = 0, never = 0, notMade = 0, leftOut = 0, withDifference = 0;
		puts("random: instruction, cases, translated inline, through the interpreter function, different");
		for(size_t index = 0; index < g_opcodeCount; ++index)
		{
			const auto& oi = g_opcodes[index];
			const auto& row = rows[index];
			if(_only >= 0 && static_cast<int>(index) != _only)
				continue;
			if(isLeftOut(oi.m_instruction))
			{
				++leftOut;
				continue;
			}
			if(!row.made)
			{
				++notMade;
				printf("  %-28s no word of this form is read as this instruction\n", oi.m_assembly);
				continue;
			}
			total.cases += row.c.cases;
			total.inlined += row.c.inlined;
			total.fallback += row.c.fallback;
			total.notCompared += row.c.notCompared;
			total.different += row.c.different;
			if(row.c.inlined == row.c.cases)	++always;
			else if(row.c.inlined)				++sometimes;
			else								++never;
			if(row.c.different)
				++withDifference;
			printf("  %3d %-28s %6llu %6llu %6llu %6llu%s%s\n", static_cast<int>(index), oi.m_assembly, (unsigned long long)row.c.cases, (unsigned long long)row.c.inlined,
				(unsigned long long)row.c.fallback, (unsigned long long)row.c.different, row.first.empty() ? "" : "  ", row.first.c_str());
		}
		printf("random (%s, seed %llu): %llu cases, inline %llu, through the interpreter function %llu, no code %llu, DIFFERENT %llu\n",
			_inline ? "inline" : "fallback only", (unsigned long long)_seed,
			(unsigned long long)total.cases, (unsigned long long)total.inlined, (unsigned long long)total.fallback, (unsigned long long)total.notCompared, (unsigned long long)total.different);
		printf("random: %llu of the cases without code have an address register in bit reverse or multiple wrap-around addressing\n", (unsigned long long)g_oddAddressing);
		printf("random: instruction forms in upstream's table %d: always inline %u, inline for some encodings %u, never inline %u, left out of the run %u, not reachable %u; forms with a difference %u\n",
			static_cast<int>(g_opcodeCount), always, sometimes, never, leftOut, notMade, withDifference);
		return total.different ? 1 : 0;
	}
}

int main(const int _argc, char** _argv)
{
	const std::string what = _argc > 1 ? _argv[1] : "all";
	const bool inlineOps = !(_argc > 2 && std::string(_argv[2]) == "fallback");
	const uint32_t cases = _argc > 3 ? static_cast<uint32_t>(atoi(_argv[3])) : 300;
	const uint64_t seed = _argc > 4 ? static_cast<uint64_t>(atoll(_argv[4])) : 1;
	const int only = _argc > 5 ? atoi(_argv[5]) : -1;

	g_trace = _argc > 6;
	if(_argc > 7)
		g_onlyTest = _argv[7];
	if(_argc > 8)
		g_lastTest = _argv[8];

	int res = 0;
	if(what == "unit" || what == "all")
		res |= unitTests(inlineOps);
	if(what == "random" || what == "all")
		res |= randomTests(cases, seed, inlineOps, only);
	return res;
}
