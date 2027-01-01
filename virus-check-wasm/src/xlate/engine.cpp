#include "access.h"

#include "dsp56kEmu/agu.h"

#include "engine.h"
#include "translator.h"

#include <emscripten.h>

using namespace dsp56k;

namespace vt
{
	namespace
	{
		Engine* g_engine = nullptr;

		constexpr uint32_t g_modeMask = SR_S0 | SR_S1 | SR_SC | SR_SA | SR_SM;

		using RegionFunc = int (*)(int, int);
	}

	Engine* currentEngine() { return g_engine; }

	// Compiles a module the translator made and puts its functions into the function table of this program.
	// Returns the table index of the first, 0 if it failed. Synchronous: only ever called off the audio thread
	EM_JS_DEPS(vt_install_deps, "$wasmTable");

	EM_JS(int, vt_install, (const uint8_t* _bytes, int _size, int _functions, int _reuseBase), {
		try
		{
			const bytes = HEAPU8.slice(_bytes, _bytes + _size);
			if(Module["vtModule"])
				Module["vtModule"](bytes);
			const module = new WebAssembly.Module(bytes);
			const instance = new WebAssembly.Instance(module, { env: {
				memory: wasmMemory,
				rd: Module["_vt_rd"], rdp: Module["_vt_rdp"], wr: Module["_vt_wr"], wrp: Module["_vt_wrp"],
				interp: Module["_vt_interp"], idlepre: Module["_vt_idle_pre"], idle: Module["_vt_idle"],
				pushf: Module["_vt_push_frame"], popf: Module["_vt_pop_frame"], fetched: Module["_vt_fetched"],
				agu: Module["_vt_agu"], setm: Module["_vt_set_m"], port: Module["_vt_port"] } });
			let base = _reuseBase;
			if(!base)
			{
				base = wasmTable.length;
				wasmTable.grow(_functions);
			}
			for(let i = 0; i < _functions; ++i)
				wasmTable.set(base + i, instance.exports["f" + i]);
			return base;
		}
		catch(e)
		{
			console.error("vt_install: " + e);
			return 0;
		}
	});

	int g_tune[8] = {0, 0, 0, 0, 0, 0, 0, 0};

	Engine::Engine(DSP& _dsp) : DebuggerInterface(_dsp), m_d(_dsp), m_sizeP(_dsp.memory().sizeP())
	{
		m_shared = {};
		m_pcmap.assign(m_sizeP, 0);
		m_covered.assign(m_sizeP, 0);
		m_endsNoCheck.assign(m_sizeP, 0);
		m_owner.assign(m_sizeP, 0);
		m_volatile.assign(m_sizeP, 0);
		m_miss.assign(m_sizeP, 0);
		m_inside.assign(m_sizeP, 0);
		m_insideAll.assign(m_sizeP, 0);
		m_stepWanted.assign(m_sizeP, 0);
		m_ownerAgain.assign(m_sizeP, 0);
		m_fallbackAt.assign(m_sizeP, 0);
		m_interpretedAt.assign(m_sizeP, 0);
		m_executed.assign(m_sizeP, 0);
		m_kindOp.assign(m_sizeP, 0xffffffff);
		m_kind.assign(m_sizeP, 0);
		g_engine = this;
		m_d.setDebugger(this);
	}

	Engine::~Engine()
	{
		if(m_d.getDebugger() == this)
			m_d.setDebugger(nullptr);
		if(g_engine == this)
			g_engine = nullptr;
	}

	bool Engine::isDo(const TWord _pc, const TWord _op)
	{
		if(_pc >= m_sizeP)
			return false;
		if(m_kindOp[_pc] != _op)
		{
			Instruction a, b;
			m_d.opcodes().getInstructionTypes(_op, a, b);
			bool isDo = false;
			switch(a)
			{
			case Do_ea: case Do_aa: case Do_xxx: case Do_S: case DoForever:
			case Dor_ea: case Dor_aa: case Dor_xxx: case Dor_S: case DorForever:
				isDo = true;
				break;
			default:
				break;
			}
			m_kindOp[_pc] = _op;
			m_kind[_pc] = isDo ? 1 : 0;
		}
		return m_kind[_pc] != 0;
	}

	void Engine::pushFrame(const uint32_t _stackCount, const uint32_t _doPc)
	{
		auto& s = m_shared;
		if(s.nFrames >= 64)
		{
			++stats.oddEvents;
			return;
		}
		s.frames[s.nFrames++] = {_stackCount, 0, _doPc, 0};
		s.frameTopSc = _stackCount;
		s.frameTopDoPc = _doPc;
	}

	void Engine::popFrame()
	{
		auto& s = m_shared;
		--s.nFrames;
		s.frameTopSc = s.nFrames ? s.frames[s.nFrames - 1].stackCount : 0;
		s.frameTopDoPc = s.nFrames ? s.frames[s.nFrames - 1].doPc : 0xffffffff;
	}

	// What DSP::execInterpreter does after an instruction, and what every DSP::do_start on upstream's call stack
	// does after it, innermost first
	void Engine::post()
	{
		auto& d = m_d;

		auto idle = [&]
		{
			if(d.reg.pc.var <= static_cast<int32_t>(d.pcCurrentInstruction) && d.m_idleEnabled)
			{
				const auto before = d.m_instructions;
				d.checkIdleLoop();
				stats.idleSkipped += d.m_instructions - before;
				++stats.idleChecks;
			}
		};

		idle();

		auto& s = m_shared;

		while(s.nFrames)
		{
			auto& f = s.frames[s.nFrames - 1];
			const TWord la = d.reg.la.var;
			bool leaveLoop = false;

			if(d.pcCurrentInstruction + d.m_currentOpLen == la + 1)
				f.fetchedLA = 1;

			if(static_cast<TWord>(d.reg.pc.var) == la + 1 && f.fetchedLA)
			{
				f.fetchedLA = 0;

				if(!d.sr_test_noCache(SR_LF))
				{
					leaveLoop = true;
				}
				else
				{
					bool ended = false;
					if(!d.sr_test_noCache(SR_FV))
					{
						if(d.reg.lc.var <= 1)
						{
							d.setPC(la + 1);
							d.do_end();
							ended = true;
						}
						else
						{
							--d.reg.lc.var;
						}
					}
					if(ended)
						leaveLoop = true;
					else
						d.setPC(hiword(d.reg.ss[d.ssIndex()]));
				}
			}

			if(!leaveLoop && d.reg.sc.var >= f.stackCount)
				break;

			// DSP::do_start returns: the end of DSP::execOp and of DSP::execInterpreter for the DO instruction
			const auto doPc = f.doPc;
			popFrame();
			if(d.pcCurrentInstruction == doPc)
			{
				++d.m_instructions;
				d.m_cycles += d.getOpcodeCycles(doPc);
			}
			idle();
		}
	}

	void Engine::stepBody()
	{
		auto& d = m_d;

		const TWord pc = d.reg.pc.toWord();
		d.pcCurrentInstruction = pc;
		d.m_srCurrentInstruction = d.reg.sr.toWord();

		if(m_recordExecuted && pc < m_sizeP)
			m_executed[pc] = 1;
		// a word that ran as an instruction, and the word after it, which can be its second
		if(pc + 1 < m_sizeP)
		{
			m_covered[pc] |= 2;
			m_covered[pc + 1] |= 2;
		}

		const auto op = d.fetchPC();
		m_afterRti = op == 0x000004;

		if(isDo(pc, op))
		{
			// DSP::do_start runs the whole loop. With the terminate flag it only opens it: the body then runs
			// through here instruction by instruction
			const auto ins = d.m_instructions;
			const auto cyc = d.m_cycles;
			d.m_terminate.store(true, std::memory_order_relaxed);
			d.execOp(op);
			d.m_terminate.store(false, std::memory_order_relaxed);
			if(d.m_instructions == ins + 2)
			{
				// the loop is open: counted in do_start and again at the end of execOp, because no instruction ran in
				// between. A loop with a count of 0 is skipped and counted once
				d.m_instructions = ins + 1;
				d.m_cycles = cyc + (d.m_cycles - cyc) / 2;
				pushFrame(d.reg.sc.var, pc);
				return;
			}
		}
		else
		{
			d.execOp(op);
		}

		post();
	}

	void Engine::step()
	{
		auto& d = m_d;
		const auto frames = m_shared.nFrames;
		d.m_interruptFunc(&d);
		if(m_shared.nFrames != frames)
			++stats.oddEvents;
		if(d.m_instructions >= hostAt)
			hostHook(hostArg);
		stepBody();
	}

	void Engine::interpret(const Reason _reason)
	{
		const auto ins = m_d.m_instructions;
		const auto skipped = stats.idleSkipped;
		step();
		// the address is the one the instruction ran at: an interrupt may have moved the PC first
		const auto pc = m_d.pcCurrentInstruction;
		if(pc < m_sizeP)
			++m_interpretedAt[pc];
		stats.interpreted[_reason] += (m_d.m_instructions - ins) - (stats.idleSkipped - skipped);
	}

	void Engine::resetCounts()
	{
		stats = Stats();
		std::fill(m_fallbackAt.begin(), m_fallbackAt.end(), 0);
		std::fill(m_interpretedAt.begin(), m_interpretedAt.end(), 0);
		std::fill(m_miss.begin(), m_miss.end(), 0);
	}

	// Bit reverse addressing (DSP::set_m gives it the mask 0) or multiple wrap-around (modulo -1) in one of the
	// address registers: Gen::agu has no code for these
	bool Engine::oddAddressing() const
	{
		const auto& r = m_d.reg;
		uint32_t odd = 0;
		for(size_t i = 0; i < 8; ++i)
			odd |= static_cast<uint32_t>(r.mMask[i] == 0) | static_cast<uint32_t>(r.mModulo[i] == 0xffffffffu);
		return odd != 0;
	}

	bool Engine::mustLeave()
	{
		auto& d = m_d;
		const auto& s = m_shared;
		if(m_invalidated
			|| d.m_interruptFunc != m_entryFunc
			|| d.perif[0]->getTargetClock() != m_entryTarget
			|| (d.reg.sr.var & g_modeMask)
			|| oddAddressing()
			|| (s.nFrames && (s.frames[s.nFrames - 1].fetchedLA || (static_cast<TWord>(d.reg.la.var) < m_sizeP && m_endsNoCheck[d.reg.la.var]))))
		{
			m_shared.leave = 1;
			return true;
		}
		return false;
	}

	void Engine::run(const volatile bool& _stop)
	{
		while(!_stop)
			round(1u << 28);
	}

	// The instruction at the PC in the interpreter, after the interrupt function has had its call for it
	void Engine::interpretBody(const Reason _reason)
	{
		auto& d = m_d;
		m_fromCode = false;
		const auto ins = d.m_instructions;
		const auto skipped = stats.idleSkipped;
		if(d.m_instructions >= hostAt)
			hostHook(hostArg);
		stepBody();
		if(d.pcCurrentInstruction < m_sizeP)
			++m_interpretedAt[d.pcCurrentInstruction];
		stats.interpreted[_reason] += (d.m_instructions - ins) - (stats.idleSkipped - skipped);
	}

	// What translated code asks when the instruction count it was given is reached (Gen::portCheck): the call of the
	// interrupt function that DSP::execInterpreter makes before the next instruction. Returns how many instructions
	// may run before the next call, or 0: back to the dispatcher. The registers of the DSP are in the locals of the
	// translated code meanwhile, so nothing here may look at them: the peripherals do not
	uint32_t Engine::port()
	{
		auto& d = m_d;
		auto& s = m_shared;

		auto f = d.m_interruptFunc;
		if(f == d.m_execPeripheralsFunc)
		{
			if(d.perif[0]->getTargetClock() <= d.m_instructions)
			{
				f(&d);
				f = d.m_interruptFunc;
				if(f != d.m_execPeripheralsFunc || d.perif[0]->getTargetClock() <= d.m_instructions)
				{
					// an interrupt is pending or the peripherals want to run again: the dispatcher has one
					// instruction interpreted first, as round() does it
					m_portDone = true;
					return 0;
				}
				m_entryTarget = d.perif[0]->getTargetClock();
			}
		}
		else if(f != &dspExecNop)
		{
			return 0;
		}

		if(m_invalidated || d.m_instructions >= hostAt || d.m_instructions >= m_capEnd)
			return 0;

		uint64_t budget = f == &dspExecNop ? (1 << 20) : d.perif[0]->getTargetClock() - d.m_instructions;
		budget = std::min(budget, hostAt - d.m_instructions);
		budget = std::min(budget, m_capEnd - d.m_instructions);
		s.insEnd = d.m_instructions + budget;
		return static_cast<uint32_t>(budget);
	}

	uint32_t Engine::portFromCode(const int32_t _remaining, const int32_t _cycles)
	{
		auto& d = m_d;
		d.m_instructions = m_shared.insEnd - static_cast<int64_t>(_remaining);
		d.m_cycles += static_cast<int64_t>(_cycles);
		++stats.ports;
		return port();
	}

	void Engine::round(const uint64_t _cap)
	{
		auto& d = m_d;
		auto& s = m_shared;

		if(m_portDone)
		{
			// port() has called the interrupt function for the instruction at the PC
			m_portDone = false;
			interpretBody(ReasonPeripheral);
			return;
		}

		// DSP::execInterpreter calls the interrupt function before every instruction. In translated code nobody
		// calls it, which is right as long as it would do nothing: the function of the peripherals before their
		// clock is due, and the empty one of a long interrupt. Here it is called when it has something to do, and
		// then one instruction has to run before it may be called again
		auto f = d.m_interruptFunc;

		if(f == d.m_execPeripheralsFunc)
		{
			if(d.perif[0]->getTargetClock() <= d.m_instructions)
			{
				f(&d);
				f = d.m_interruptFunc;
				if(f != d.m_execPeripheralsFunc || d.perif[0]->getTargetClock() <= d.m_instructions)
				{
					interpretBody(ReasonPeripheral);
					return;
				}
			}
		}
		else if(f == &dspExecDefaultPreventInterrupt)
		{
			f(&d);
			f = d.m_interruptFunc;
			if(f != d.m_execPeripheralsFunc || d.perif[0]->getTargetClock() <= d.m_instructions)
			{
				interpretBody(ReasonInterrupt);
				return;
			}
		}
		else if(f != &dspExecNop)
		{
			interpret(ReasonInterrupt);
			return;
		}

		// from here on the interrupt function has nothing to do before the next instruction
		uint64_t budget = f == &dspExecNop ? (1 << 20) : d.perif[0]->getTargetClock() - d.m_instructions;

		const TWord pc = d.reg.pc.toWord();
		uint32_t entry = 0;

		if(!m_active || pc >= m_sizeP || !(entry = m_pcmap[pc]))
		{
			if(pc >= m_sizeP)
			{
				interpretBody(ReasonNoCode);
			}
			else if(m_volatile[pc])
			{
				++m_miss[pc];
				interpretBody(ReasonVolatile);
			}
			else if(m_active && (m_covered[pc] & 1) && !m_entriesOfFunction[m_owner[pc] - 1].empty())
			{
				// translated, but no block starts here. Where an interrupt came back to is chance
				if(m_fromCode && !m_afterRti)
					++m_inside[pc];
				++m_insideAll[pc];
				interpretBody(ReasonInside);
			}
			else
			{
				++m_miss[pc];
				interpretBody(ReasonNoCode);
			}
			return;
		}

		if((d.reg.sr.var & g_modeMask) || oddAddressing())
		{
			interpretBody(ReasonMode);
			return;
		}

		if(s.nFrames && (s.frames[s.nFrames - 1].fetchedLA || (static_cast<TWord>(d.reg.la.var) < m_sizeP && m_endsNoCheck[d.reg.la.var])))
		{
			interpretBody(ReasonLoop);
			return;
		}

		if(budget > _cap)
			budget = _cap;

		if(d.m_instructions >= hostAt)
		{
			// upstream's interpreter calls the hook after the interrupt function and runs the instruction whatever the
			// hook did
			interpretBody(ReasonHost);
			return;
		}
		if(budget > hostAt - d.m_instructions)
			budget = hostAt - d.m_instructions;

		if(!enter(entry, budget, _cap) && !m_portDone)
			interpretBody(ReasonBudget);
	}

	bool Engine::enter(const uint32_t _entry, const uint64_t _budget, const uint64_t _cap)
	{
		auto& d = m_d;
		auto& s = m_shared;

		const TWord pc = d.reg.pc.toWord();
		const auto before = d.m_instructions;

		m_capEnd = before + _cap;
		s.insEnd = before + _budget;
		s.leave = 0;
		m_invalidated = false;
		m_entryFunc = d.m_interruptFunc;
		m_entryTarget = d.perif[0]->getTargetClock();
		++stats.entries;

		reinterpret_cast<RegionFunc>(m_tableBase + (_entry >> 16) - 1)(static_cast<int>(_entry & 0xffff), static_cast<int>(_budget));

		m_fromCode = true;

		if(s.needPost)
		{
			s.needPost = 0;
			post();
			return true;
		}
		// false: the block is longer than what may run before the next peripheral is due
		return d.m_instructions != before || d.reg.pc.toWord() != pc;
	}

	bool Engine::enterForced()
	{
		const TWord pc = m_d.reg.pc.toWord();
		if(!hasCode(pc))
			return false;
		return enter(m_pcmap[pc], 1, 1);
	}

	void Engine::invalidate(const TWord _addr)
	{
		const auto owner = m_owner[_addr];
		if(!owner)
			return;
		for(const auto o : {owner, m_ownerAgain[_addr]})
		{
			if(!o)
				continue;
			for(const auto pc : m_entriesOfFunction[o - 1])
				m_pcmap[pc] = 0;
			m_entriesOfFunction[o - 1].clear();
		}
		m_invalidated = true;
		m_shared.leave = 1;
		++stats.invalidations;
	}

	// Upstream calls this before the instruction at an interrupt vector (DSP::execInterrupt), as it calls the debugger
	// before every other instruction in DSP::execInterpreter: the host gets its turn there too
	void Engine::onExec(TWord)
	{
		if(m_d.m_instructions >= hostAt && hostHook)
			hostHook(hostArg);
	}

	void Engine::onProgramMemWrite(const TWord _addr)
	{
		// DSP::memWriteP calls this only when the value changed
		if(_addr < m_sizeP)
		{
			m_kindOp[_addr] = 0xffffffff;
			if(m_trackVolatile)
				m_volatile[_addr] = 1;
			if(m_covered[_addr] & 1)
				invalidate(_addr);
		}
	}

	void Engine::onMemoryWrite(const EMemArea _area, const TWord _addr, const TWord _value)
	{
		auto& mem = m_d.memory();
		const auto bridged = mem.getBridgedMemoryAddress();
		const bool toP = _area == MemArea_P || (!mem.hasMmuSupport() && _addr >= bridged);

		if(journal)
		{
			const auto area = toP ? MemArea_P : _area;
			if(_addr < mem.size(area))
				journal->push_back({area, _addr, mem.getMemAreaPtr(area)[_addr]});
		}

		// X and Y above the bridged address are program memory, and this write does not go through memWriteP
		if(_area == MemArea_P || !toP || _addr >= m_sizeP)
			return;
		if(mem.getMemAreaPtr(MemArea_P)[_addr] != (_value & 0xffffff))
		{
			m_kindOp[_addr] = 0xffffffff;
			if(m_trackVolatile)
				m_volatile[_addr] = 1;
			if(m_covered[_addr] & 1)
				invalidate(_addr);
		}
	}

	void Engine::dropCode()
	{
		for(const auto a : m_coveredWords)
		{
			m_pcmap[a] = 0;
			m_covered[a] &= 2;
			m_inside[a] = 0;
			m_insideAll[a] = 0;
			m_ownerAgain[a] = 0;
			m_endsNoCheck[a] = 0;
			m_owner[a] = 0;
		}
		m_coveredWords.clear();
		m_entriesOfFunction.clear();
		m_active = false;
	}

	bool Engine::translate(const std::vector<TWord>& _seeds, const TranslateOptions& _options, TranslateInfo* _info)
	{
		dropCode();

		Translator translator(m_d, *this);
		auto result = translator.translate(_seeds, _options);
		if(_info)
			*_info = result.info;
		if(result.wasm.empty() || !result.functions)
			return false;

		// a table slot is never given back, so a module of the same size or smaller takes the slots of the last one
		const int reuse = (m_tableBase && result.functions <= m_functions) ? m_tableBase : 0;
		const int base = vt_install(result.wasm.data(), static_cast<int>(result.wasm.size()), static_cast<int>(result.functions), reuse);
		if(!base)
			return false;
		m_tableBase = base;
		if(!reuse)
			m_functions = result.functions;

		m_entriesOfFunction.assign(result.functions, {});
		for(const auto& e : result.entries)
		{
			m_pcmap[e.first] = e.second;
			m_entriesOfFunction[(e.second >> 16) - 1].push_back(e.first);
		}
		for(const auto& c : result.covered)
		{
			m_covered[c.first] |= 1;
			m_coveredWords.push_back(c.first);
			m_owner[c.first] = static_cast<uint16_t>(c.second + 1);
		}
		for(const auto& c : result.coveredAgain)
			m_ownerAgain[c.first] = static_cast<uint16_t>(c.second + 1);
		for(const auto a : result.endsNoCheck)
			m_endsNoCheck[a] = 1;
		m_active = true;
		return true;
	}

	const std::vector<uint8_t>& Engine::stepWanted(const uint32_t _min)
	{
		for(TWord i = 0; i < m_sizeP; ++i)
		{
			if(m_insideAll[i] >= _min)
				m_stepWanted[i] = 1;
		}
		return m_stepWanted;
	}

	std::vector<TWord> Engine::insideAddresses(const uint32_t _min) const
	{
		std::vector<TWord> res;
		for(TWord i = 0; i < m_sizeP; ++i)
		{
			if(m_inside[i] >= _min)
				res.push_back(i);
		}
		return res;
	}

	std::vector<TWord> Engine::missedAddresses() const
	{
		std::vector<TWord> res;
		for(TWord i = 0; i < m_sizeP; ++i)
		{
			if(m_miss[i])
				res.push_back(i);
		}
		std::sort(res.begin(), res.end(), [this](const TWord a, const TWord b) { return m_miss[a] > m_miss[b]; });
		return res;
	}

	std::vector<TWord> Engine::executedAddresses() const
	{
		std::vector<TWord> res;
		for(TWord i = 0; i < m_sizeP; ++i)
		{
			if(m_executed[i])
				res.push_back(i);
		}
		return res;
	}
}

// ____________________________________________________________________________________________________________
// called by translated code

extern "C"
{
	using namespace vt;

	EMSCRIPTEN_KEEPALIVE uint32_t vt_rd(const uint32_t _area, const uint32_t _addr)
	{
		auto& e = *g_engine;
		++e.stats.slowReads;
		return e.dsp().memRead(static_cast<EMemArea>(_area), _addr);
	}

	EMSCRIPTEN_KEEPALIVE uint32_t vt_rdp(const uint32_t _area, const uint32_t _addr, const uint32_t _inst)
	{
		auto& e = *g_engine;
		auto& d = e.dsp();
		++e.stats.slowReads;
		if(!d.isPeripheralAddress(_addr))
			return d.memRead(static_cast<EMemArea>(_area), _addr);
		const auto res = d.memReadPeriph(static_cast<EMemArea>(_area), _addr, static_cast<Instruction>(_inst));
		e.mustLeave();
		return res;
	}

	EMSCRIPTEN_KEEPALIVE void vt_wr(const uint32_t _area, const uint32_t _addr, const uint32_t _value)
	{
		auto& e = *g_engine;
		++e.stats.slowWrites;
		e.dsp().memWrite(static_cast<EMemArea>(_area), _addr, _value);
	}

	EMSCRIPTEN_KEEPALIVE void vt_wrp(const uint32_t _area, const uint32_t _addr, const uint32_t _value)
	{
		auto& e = *g_engine;
		auto& d = e.dsp();
		++e.stats.slowWrites;
		if(!d.isPeripheralAddress(_addr))
		{
			d.memWrite(static_cast<EMemArea>(_area), _addr, _value);
			return;
		}
		d.memWritePeriph(static_cast<EMemArea>(_area), _addr, _value);
		e.mustLeave();
	}

	// One instruction in the interpreter, with what follows it. _next: where the translated code goes on if
	// nothing unusual happened. Returns 1 if the translated code has to return to the dispatcher
	EMSCRIPTEN_KEEPALIVE uint32_t vt_interp(const uint32_t _pc, const uint32_t _next)
	{
		auto& e = *g_engine;
		auto& d = e.dsp();
		d.reg.pc.var = static_cast<int32_t>(_pc);
		e.countFallback(_pc);
		const auto ins = d.m_instructions;
		const auto skipped = e.stats.idleSkipped;
		e.stepBody();
		e.stats.fallback += (d.m_instructions - ins) - (e.stats.idleSkipped - skipped);
		if(e.mustLeave())
			return 1;
		return static_cast<TWord>(d.reg.pc.var) != _next || d.m_instructions >= e.m_shared.insEnd;
	}

	// DSP::checkIdleLoop up to the point where it compares the state of the registers, which are in the
	// locals of the translated code. Returns 1 if it gets that far: the caller then stores them and calls vt_idle
	EMSCRIPTEN_KEEPALIVE uint32_t vt_idle_pre(const uint32_t _head)
	{
		auto& e = *g_engine;
		auto& d = e.dsp();
		++e.stats.idleChecks;
		if(!d.m_idleEnabled)
			return 0;

		auto& idle = d.m_idle;

		if(d.m_processingMode == DSP::FastInterrupt || d.m_processingMode == DSP::LongInterrupt)
		{
			idle.head = 0xffffffff;
			return 0;
		}

		const auto now = d.m_instructions;
		const bool recent = now - idle.visit <= DSP::IdleMaxLoopLength;

		if(_head != idle.head)
		{
			if(recent && idle.head != 0xffffffff)
				return 0;
			idle.head = _head;
			idle.visit = now;
			idle.interrupts = d.m_interruptCount;
			idle.hashed = false;
			return 0;
		}

		const bool quiet = recent && idle.interrupts == d.m_interruptCount;

		if(!quiet)
		{
			idle.visit = now;
			idle.interrupts = d.m_interruptCount;
			idle.hashed = false;
			return 0;
		}
		return 1;
	}

	// the whole DSP::checkIdleLoop, all registers are in the DSP. Returns 1 if the translated code has to return
	EMSCRIPTEN_KEEPALIVE uint32_t vt_idle()
	{
		auto& e = *g_engine;
		auto& d = e.dsp();
		const auto before = d.m_instructions;
		d.checkIdleLoop();
		e.stats.idleSkipped += d.m_instructions - before;
		if(d.m_instructions != before)
		{
			e.m_shared.leave = 1;
			return 1;
		}
		return e.mustLeave() ? 1 : 0;
	}

	EMSCRIPTEN_KEEPALIVE void vt_push_frame(const uint32_t _stackCount, const uint32_t _doPc)
	{
		g_engine->pushFrame(_stackCount, _doPc);
	}

	EMSCRIPTEN_KEEPALIVE void vt_pop_frame()
	{
		g_engine->popFrame();
	}

	EMSCRIPTEN_KEEPALIVE void vt_fetched()
	{
		auto& s = g_engine->m_shared;
		if(s.nFrames)
			s.frames[s.nFrames - 1].fetchedLA = 1;
	}

	// AGU::updateAddressRegister for the modes the translated code does not do inline
	EMSCRIPTEN_KEEPALIVE uint32_t vt_agu(const uint32_t _r, const uint32_t _n, const uint32_t _index, const uint32_t _add)
	{
		auto& reg = g_engine->dsp().reg;
		TWord r = _r;
		if(_add)
			AGU::updateAddressRegister<true>(r, _n, reg.m[_index].var, reg.mMask[_index], reg.mModulo[_index]);
		else
			AGU::updateAddressRegister<false>(r, _n, reg.m[_index].var, reg.mMask[_index], reg.mModulo[_index]);
		return r;
	}

	EMSCRIPTEN_KEEPALIVE uint32_t vt_port(const int32_t _remaining, const int32_t _cycles)
	{
		return g_engine->portFromCode(_remaining, _cycles);
	}

	EMSCRIPTEN_KEEPALIVE void vt_set_m(const uint32_t _index, const uint32_t _value)
	{
		g_engine->dsp().set_m(static_cast<int>(_index), _value);
		g_engine->mustLeave();
	}
}
