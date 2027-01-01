#include "gen.h"

#include <set>

#include "dsp56kEmu/opcodecycles.h"

namespace vt
{
	namespace
	{
		uint32_t addr(const void* _p) { return static_cast<uint32_t>(reinterpret_cast<uintptr_t>(_p)); }

		bool isDoInstruction(const Instruction _i)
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

		bool isRelativeDo(const Instruction _i)
		{
			return _i == Dor_ea || _i == Dor_aa || _i == Dor_xxx || _i == Dor_S || _i == DorForever;
		}

		bool isAbsoluteEa(const Instruction _i, const TWord _op)
		{
			return getFieldValue(_i, Field_MMM, _op) == 6 && getFieldValue(_i, Field_RRR, _op) == 0;
		}
	}

	Translator::Translator(DSP& _dsp, Engine& _engine) : m_dsp(_dsp), m_engine(_engine)
	{
		auto& d = m_dsp;
		auto& l = m_layout;

		static_assert(sizeof(d.reg.x) == 8 && sizeof(d.reg.a) == 8 && sizeof(d.reg.r[0]) == 4 && sizeof(d.reg.sc) == 1 && sizeof(d.reg.ss[0]) == 8);
		static_assert(sizeof(d.ccrCache.alu) == 8 && sizeof(d.ccrCache.ab) == 1 && sizeof(d.ccrCache.dirty) == 4);
		static_assert(sizeof(d.m_instructions) == 8 && sizeof(d.m_cycles) == 8 && sizeof(d.pcCurrentInstruction) == 4 && sizeof(d.m_currentOpLen) == 4);

		l.x = addr(&d.reg.x);				l.y = addr(&d.reg.y);
		l.a = addr(&d.reg.a);				l.b = addr(&d.reg.b);
		l.r = addr(&d.reg.r[0]);			l.n = addr(&d.reg.n[0]);			l.m = addr(&d.reg.m[0]);
		l.mMask = addr(&d.reg.mMask[0]);	l.mModulo = addr(&d.reg.mModulo[0]);
		l.sr = addr(&d.reg.sr);				l.omr = addr(&d.reg.omr);			l.pc = addr(&d.reg.pc);
		l.la = addr(&d.reg.la);				l.lc = addr(&d.reg.lc);				l.sp = addr(&d.reg.sp);
		l.sc = addr(&d.reg.sc);				l.ss = addr(&d.reg.ss[0]);
		l.ccrAlu = addr(&d.ccrCache.alu);	l.ccrAb = addr(&d.ccrCache.ab);		l.ccrDirty = addr(&d.ccrCache.dirty);
		l.instructions = addr(&d.m_instructions);
		l.cycles = addr(&d.m_cycles);
		l.pcCurrent = addr(&d.pcCurrentInstruction);
		l.opLen = addr(&d.m_currentOpLen);

		auto& mem = d.memory();
		l.memX = addr(mem.getMemAreaPtr(MemArea_X));	l.memY = addr(mem.getMemAreaPtr(MemArea_Y));	l.memP = addr(mem.getMemAreaPtr(MemArea_P));
		l.sizeP = mem.sizeP();
		l.limXY = mem.hasMmuSupport() ? 0 : std::min(mem.getBridgedMemoryAddress(), mem.sizeXY());
		// with a bridged address the X and Y areas end there (Memory::calcXYMemSize) and P memory goes on
		l.limBridged = (l.limXY && mem.getBridgedMemoryAddress() == l.limXY && l.limXY < mem.sizeP()) ? mem.sizeP() : 0;

		auto& s = m_engine.m_shared;
		l.insEnd = addr(&s.insEnd);		l.leave = addr(&s.leave);	l.needPost = addr(&s.needPost);
		l.frameTopSc = addr(&s.frameTopSc);	l.frameTopDoPc = addr(&s.frameTopDoPc);
		l.pcmap = addr(m_engine.m_pcmap.data());
		l.codeWords = addr(m_engine.m_covered.data());
	}

	TranslateResult Translator::translate(const std::vector<TWord>& _seeds, const TranslateOptions& _options)
	{
		TranslateResult result;
		auto& info = result.info;
		info.fallbackByInstruction.assign(InstructionCount, 0);
		info.inlineByInstruction.assign(InstructionCount, 0);

		auto& mem = m_dsp.memory();
		const auto sizeP = mem.sizeP();
		const auto& volatileWords = m_engine.volatileWords();
		const auto& opcodes = m_dsp.opcodes();

		Gen gen(m_dsp, m_layout);
		auto& ins = gen.ins;

		std::unordered_map<TWord, uint8_t> wordUse;	// 1: first word of an instruction, 2: another word of one

		// ___________________________________________
		// what the instruction at an address is

		auto decode = [&](const TWord _pc, Ins& in) -> bool
		{
			if(_pc >= sizeP)
				return false;
			in.pc = _pc;
			in.op = mem.getMemAreaPtr(MemArea_P)[_pc];
			in.ext = _pc + 1 < sizeP ? mem.getMemAreaPtr(MemArea_P)[_pc + 1] : 0;
			opcodes.getInstructionTypes(in.op, in.a, in.b);
			const auto len = Opcodes::getOpcodeLength(in.op, in.a, in.b);
			in.len = static_cast<uint8_t>(len ? len : 1);
			in.next = _pc + in.len;
			if(in.next > sizeP)
				return false;
			in.cyc = static_cast<uint8_t>(std::min<uint32_t>(255, std::max<uint32_t>(1, calcCycles(in.a, in.b, _pc, in.op, mem.getBridgedMemoryAddress(), 1))));
			return true;
		};

		auto classify = [&](Ins& in)
		{
			const auto a = in.a;
			const auto op = in.op;
			const auto pc = in.pc;
			const auto rel24 = static_cast<TWord>(static_cast<int32_t>(pc) + signextend<int, 24>(static_cast<int>(in.ext)));

			in.kind = Kind::Plain;
			in.inl = false;

			auto special = [&] { in.kind = Kind::Special; in.inl = false; };
			auto to = [&](const Kind _kind, const TWord _target)
			{
				if(_target >= sizeP)
				{
					special();
					return;
				}
				in.kind = _kind;
				in.target = _target;
				in.inl = true;
			};

			if(in.b != Invalid)
				return;		// an ALU operation with a move

			if(!_options.inlineOps)
			{
				const auto flags = Opcodes::getFlags(a, Invalid);
				if((flags & (OpFlagBranch | OpFlagLoop | OpFlagPopPC)) || isDoInstruction(a))
					special();
				switch(a)
				{
				case BRKcc: case Wait: case Stop: case Illegal: case Trap: case Trapcc: case Debug: case Debugcc: case Reset: case Invalid:
					special();
					break;
				case Rep_ea: case Rep_aa: case Rep_xxx: case Rep_S:
					break;		// looked at below
				default:
					break;
				}
				if(a != Rep_ea && a != Rep_aa && a != Rep_xxx && a != Rep_S)
					return;
			}

			switch(a)
			{
			case Jmp_xxx:	to(Kind::Jump, getFieldValue(a, Field_aaaaaaaaaaaa, op));		break;
			case Jcc_xxx:	to(Kind::CondJump, getFieldValue(a, Field_aaaaaaaaaaaa, op));	break;
			case Jsr_xxx:	to(Kind::Call, getFieldValue(a, Field_aaaaaaaaaaaa, op));		break;
			case Jmp_ea:
				if(isAbsoluteEa(a, op))									to(Kind::Jump, in.ext);
				else if(getFieldValue(a, Field_MMM, op) == 4)			{ in.kind = Kind::DynJump; in.inl = true; }
				else													special();
				break;
			case Jcc_ea:
				if(isAbsoluteEa(a, op))		to(Kind::CondJump, in.ext);
				else						special();
				break;
			case Jsr_ea:
				if(isAbsoluteEa(a, op))		to(Kind::Call, in.ext);
				else						special();
				break;
			case Jscc_xxx:	to(Kind::CondCall, getFieldValue(a, Field_aaaaaaaaaaaa, op));	break;
			case Jscc_ea:
				if(isAbsoluteEa(a, op))		to(Kind::CondCall, in.ext);
				else						special();
				break;
			case Bra_xxx:	to(Kind::Jump, pc + getRelativeAddressOffset<Bra_xxx>(op));		break;
			case Bcc_xxx:	to(Kind::CondJump, pc + getRelativeAddressOffset<Bcc_xxx>(op));	break;
			case Bsr_xxx:	to(Kind::Call, pc + getRelativeAddressOffset<Bsr_xxx>(op));		break;
			case Bra_xxxx:	to(Kind::Jump, rel24);		break;
			case Bcc_xxxx:	to(Kind::CondJump, rel24);	break;
			case Bsr_xxxx:	to(Kind::Call, rel24);		break;
			case Jclr_ea: case Jclr_aa: case Jclr_pp: case Jclr_qq: case Jclr_S:
			case Jset_ea: case Jset_aa: case Jset_pp: case Jset_qq: case Jset_S:
			case Jsclr_ea: case Jsclr_aa: case Jsclr_pp: case Jsclr_qq: case Jsclr_S:
			case Jsset_ea: case Jsset_aa: case Jsset_pp: case Jsset_qq: case Jsset_S:
			case Brclr_ea: case Brclr_aa: case Brclr_pp: case Brclr_qq: case Brclr_S:
			case Brset_ea: case Brset_aa: case Brset_pp: case Brset_qq: case Brset_S:
			case Bsclr_ea: case Bsclr_aa: case Bsclr_pp: case Bsclr_qq: case Bsclr_S:
			case Bsset_ea: case Bsset_aa: case Bsset_pp: case Bsset_qq: case Bsset_S:
				{
					const auto j = Gen::bitJump(a);
					if(!gen.bitJumpOk(in))
						special();
					else
						to(j.call ? Kind::CondCall : Kind::CondJump, j.relative ? rel24 : in.ext);
				}
				break;
			case Rts:
				in.kind = Kind::Rts;
				in.inl = true;
				break;
			case Do_xxx: case Do_S: case Dor_xxx: case Dor_S:
				in.kind = Kind::Do;
				in.target = (isRelativeDo(a) ? rel24 : in.ext) & 0xffffff;
				in.inl = true;
				if(in.target + 1 >= sizeP || ((a == Do_S || a == Dor_S) && !gen.canD6(getFieldValue(a, Field_DDDDDD, op), false)))
					special();
				break;
			case Rep_ea: case Rep_aa: case Rep_xxx: case Rep_S:
				{
					// the instruction it repeats belongs to it
					Ins body;
					if(!decode(in.next, body))
					{
						special();
						break;
					}
					in.bodyPc = body.pc;	in.bodyOp = body.op;	in.bodyExt = body.ext;
					in.bodyLen = body.len;	in.bodyCyc = body.cyc;	in.bodyA = body.a;	in.bodyB = body.b;
					in.next = body.next;
					in.kind = Kind::Plain;		// the interpreter runs both, unless:
					if(!_options.inlineOps || (a != Rep_xxx && a != Rep_S))
						break;
					if(a == Rep_S && !gen.canD6(getFieldValue(a, Field_dddddd, op), false))
						break;
					body.kind = Kind::Plain;
					const auto bodyFlags = Opcodes::getFlags(body.a, body.b);
					if((bodyFlags & (OpFlagBranch | OpFlagLoop | OpFlagPopPC)) || isDoInstruction(body.a) || body.len != 1)
						break;
					if(gen.canInline(body))
					{
						in.kind = Kind::Rep;
						in.inl = true;
					}
				}
				break;
			default:
				{
					const auto flags = Opcodes::getFlags(a, Invalid);
					if((flags & (OpFlagBranch | OpFlagLoop | OpFlagPopPC)) || isDoInstruction(a))
						special();
					switch(a)
					{
					case BRKcc: case Wait: case Stop: case Illegal: case Trap: case Trapcc: case Debug: case Debugcc: case Reset: case Invalid:
						special();
						break;
					default:
						break;
					}
				}
				break;
			}
		};

		// ___________________________________________
		// follow the code from the seeds

		std::vector<TWord> work(_seeds.rbegin(), _seeds.rend());
		std::set<TWord> leaders;
		std::unordered_map<TWord, uint32_t> nopRun;

		while(!work.empty())
		{
			const auto pc = work.back();
			work.pop_back();

			if(pc >= sizeP || wordUse.count(pc))
				continue;
			if(_options.only && !(*_options.only)[pc])
				continue;
			if(_options.maxInstructions && ins.size() >= _options.maxInstructions)
				break;

			Ins in;
			if(!decode(pc, in))
				continue;
			classify(in);

			bool free = true;
			for(TWord w = pc; w < in.next; ++w)
				free &= !wordUse.count(w) && !volatileWords[w];
			if(!free)
				continue;

			wordUse[pc] = 1;
			for(TWord w = pc + 1; w < in.next; ++w)
				wordUse[w] = 2;

			if(isDoInstruction(in.a) && in.b == Invalid)
			{
				const auto la = (isRelativeDo(in.a) ? pc + signextend<int, 24>(static_cast<int>(in.ext)) : in.ext) & 0xffffff;
				if(!gen.loopStart.count(la))
					gen.loopStart[la] = in.next;
				work.push_back(la + 1);
			}

			if(in.kind == Kind::Plain && _options.inlineOps)
				in.inl = gen.canInline(in);

			switch(in.kind)
			{
			case Kind::Jump:
				work.push_back(in.target);
				break;
			case Kind::CondJump:
			case Kind::CondCall:
			case Kind::Call:
				work.push_back(in.target);
				work.push_back(in.next);
				break;
			case Kind::Rts:
			case Kind::DynJump:
				break;
			default:
				if(_options.maxNops && in.a == Nop && in.b == Invalid)
				{
					const auto before = nopRun.find(pc - 1);
					const auto run = (before == nopRun.end() ? 0 : before->second) + 1;
					nopRun[pc] = run;
					if(run >= _options.maxNops)
						break;
				}
				work.push_back(in.next);
				break;
			}

			ins[pc] = in;
		}

		if(ins.empty())
			return result;

		// ___________________________________________
		// loop ends, and where blocks start

		for(auto& it : ins)
		{
			auto& in = it.second;
			if(!gen.loopStart.count(in.end()))
				continue;
			if(in.kind == Kind::Plain)
			{
				in.loopEnd = in.inl;
			}
			else if(in.kind == Kind::Rep)
			{
				in.loopEnd = true;
			}
			else if(in.kind != Kind::Special)
			{
				// a change of flow at the end of a loop: the interpreter knows what to do
				in.kind = Kind::Special;
				in.inl = false;
			}
		}

		if(_options.entryEverywhere)
		{
			for(const auto s : _seeds)
				leaders.insert(s);
		}
		for(const auto a : _options.leaders)
			leaders.insert(a);
		for(const auto& l : gen.loopStart)
		{
			leaders.insert(l.second);
			leaders.insert(l.first + 1);
		}

		{
			TWord expected = 0xffffffff;
			for(auto& it : ins)
			{
				auto& in = it.second;
				if(in.pc != expected || _options.singleStep)
					leaders.insert(in.pc);
				expected = in.next;
				if(in.kind != Kind::Plain || !in.inl || in.loopEnd)
					leaders.insert(in.next);
				if(in.kind == Kind::Jump || in.kind == Kind::CondJump || in.kind == Kind::CondCall || in.kind == Kind::Call)
					leaders.insert(in.target);
				if(in.kind == Kind::Do)
					leaders.insert(in.target + 1);
			}
		}

		// ___________________________________________
		// functions and blocks

		{
			int fn = -1;
			int block = 0;
			uint32_t inFunction = 0, inBlock = 0;
			const auto size = std::max<uint32_t>(1, _options.functionSize);
			const auto blockSize = std::max<uint32_t>(1, _options.blockSize);

			for(auto& it : ins)
			{
				auto& in = it.second;
				// a block is not longer than blockSize: what comes back from the dispatcher into the middle of a block
				// is interpreted up to the next start of one
				in.leader = leaders.count(in.pc) != 0 || inBlock >= blockSize;
				if(in.leader)
					inBlock = 0;
				++inBlock;
				if(fn < 0 || (in.leader && inFunction >= size))
				{
					++fn;
					block = 0;
					inFunction = 0;
					gen.blocksOfFunction.emplace_back();
					in.leader = true;
				}
				if(in.leader)
				{
					block = static_cast<int>(gen.blocksOfFunction[fn].size());
					gen.blocksOfFunction[fn].push_back(in.pc);
					result.entries.emplace_back(in.pc, static_cast<uint32_t>(fn + 1) << 16 | static_cast<uint32_t>(block));
				}
				in.fn = fn;
				in.block = block;
				++inFunction;

				for(TWord w = in.pc; w < in.next; ++w)
					result.covered.emplace_back(w, fn);

				const bool checked = !in.inl || in.kind == Kind::Special || in.loopEnd;
				if(!checked)
					result.endsNoCheck.push_back(in.end());

				++info.instructions;
				if(in.inl)
				{
					++info.inlined;
					++info.inlineByInstruction[in.a];
				}
				else
				{
					++info.fallbackByInstruction[in.a];
				}
			}
			result.functions = static_cast<uint32_t>(fn + 1);
		}

		// ___________________________________________
		// second translations, one instruction per block, for where the dispatcher comes back inside a block (after an
		// interrupt most of all). Each runs up to the next start of a block of the first translation and leaves there

		std::map<TWord, Ins> stepIns;
		const auto firstStepFunction = result.functions;
		if(_options.stepAll || _options.stepFor)
		{
			int fn = -1;
			int block = 0;
			uint32_t inFunction = 0;
			const auto size = std::max<uint32_t>(1, _options.functionSize);

			for(const auto& it : ins)
			{
				auto in = it.second;
				if(in.leader)
					continue;
				if(!_options.stepAll && !(*_options.stepFor)[in.pc])
					continue;
				if(fn < 0 || inFunction >= size)
				{
					fn = static_cast<int>(gen.blocksOfFunction.size());
					inFunction = 0;
					gen.blocksOfFunction.emplace_back();
				}
				block = static_cast<int>(gen.blocksOfFunction[fn].size());
				gen.blocksOfFunction[fn].push_back(in.pc);
				result.entries.emplace_back(in.pc, static_cast<uint32_t>(fn + 1) << 16 | static_cast<uint32_t>(block));
				in.leader = true;
				in.fn = fn;
				in.block = block;
				++inFunction;
				for(TWord w = in.pc; w < in.next; ++w)
					result.coveredAgain.emplace_back(w, fn);
				stepIns[in.pc] = in;
				++info.again;
			}
			result.functions = static_cast<uint32_t>(gen.blocksOfFunction.size());
		}

		// ___________________________________________
		// the module

		Bytes m;
		for(const auto b : {0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00})
			m.u8(b);

		{
			Bytes s;
			auto type = [&](const int _params, const bool _result)
			{
				s.u8(0x60);
				s.u(_params);
				for(int i = 0; i < _params; ++i)
					s.u8(TypeI32);
				s.u(_result ? 1 : 0);
				if(_result)
					s.u8(TypeI32);
			};
			s.u(8);
			type(2, true);	type(3, true);	type(3, false);	type(1, true);
			type(0, true);	type(2, false);	type(0, false);	type(4, true);
			m.section(1, s);
		}
		{
			Bytes s;
			s.u(1 + ImportCount);
			s.str("env");	s.str("memory");	s.u8(2);	s.u8(0);	s.u(1);
			const char* names[ImportCount] = {"rd", "rdp", "wr", "wrp", "interp", "idlepre", "idle", "pushf", "popf", "fetched", "agu", "setm", "port"};
			const int types[ImportCount] = {0, 1, 2, 2, 0, 3, 4, 5, 6, 6, 7, 5, 0};
			for(int i = 0; i < ImportCount; ++i)
			{
				s.str("env");
				s.str(names[i]);
				s.u8(0);
				s.u(types[i]);
			}
			m.section(2, s);
		}
		{
			Bytes s;
			s.u(result.functions);
			for(uint32_t i = 0; i < result.functions; ++i)
				s.u(0);
			m.section(3, s);
		}
		{
			Bytes s;
			s.u(result.functions);
			for(uint32_t i = 0; i < result.functions; ++i)
			{
				const auto name = "f" + std::to_string(i);
				s.str(name.c_str());
				s.u8(0);
				s.u(ImportCount + i);
			}
			m.section(7, s);
		}
		{
			Bytes s;
			s.u(result.functions);
			for(uint32_t i = 0; i < result.functions; ++i)
			{
				// the second translations see only each other: every way out of them leads to the dispatcher
				if(i == firstStepFunction)
					std::swap(gen.ins, stepIns);
				const auto body = gen.function(static_cast<int>(i));
				s.u(body.b.size());
				s.add(body);
			}
			m.section(10, s);
		}

		result.wasm = std::move(m.b);
		info.functions = result.functions;
		info.bytes = static_cast<uint32_t>(result.wasm.size());
		return result;
	}

	// ____________________________________________________________________________________________________________
	// registers

	V64 Gen::acc(const bool _b)
	{
		if(m_redirect == static_cast<int>(_b) && m_resWritten)
			return g64(LRes);
		use(_b ? RB : RA);
		return g64(_b ? LB : LA);
	}

	void Gen::setAcc(const bool _b, const V64& _v)
	{
		if(m_redirect == static_cast<int>(_b))
		{
			set(LRes, _v);
			m_resWritten = true;
			return;
		}
		m_wroteAcc[_b] = true;
		def(_b ? RB : RA);
		set(_b ? LB : LA, _v);
	}

	void Gen::loadRegs(const uint64_t _mask)
	{
		auto has = [&](const int _r) { return (_mask >> _r) & 1; };

		if(has(RX))
		{
			set(LU, abs64(L.x));
			set(LX0, wrap(g64(LU)) & 0xffffff);
			set(LX1, wrap(shru(g64(LU), c64(24))) & 0xffffff);
		}
		if(has(RY))
		{
			set(LU, abs64(L.y));
			set(LY0, wrap(g64(LU)) & 0xffffff);
			set(LY1, wrap(shru(g64(LU), c64(24))) & 0xffffff);
		}
		if(has(RA))	set(LA, abs64(L.a));
		if(has(RB))	set(LB, abs64(L.b));
		for(int i = 0; i < 8; ++i)
		{
			if(has(RR + i))	set(LR + i, abs32(L.r + i * 4));
			if(has(RN + i))	set(LN + i, abs32(L.n + i * 4));
			if(has(RM + i))
			{
				set(LM + i, abs32(L.m + i * 4));
				set(LMM + i, abs32(L.mMask + i * 4));
				set(LMD + i, abs32(L.mModulo + i * 4));
			}
		}
		if(has(RSR))	set(LSR, abs32(L.sr));
		if(has(RSP))	set(LSP, abs32(L.sp));
		if(has(RSC))	set(LSC, abs8(L.sc));
		if(has(RLA))	set(LLA, abs32(L.la));
		if(has(RLC))	set(LLC, abs32(L.lc));
		if(has(RDirty))	set(LDirty, abs32(L.ccrDirty));
		if(has(RCab))	set(LCab, abs8(L.ccrAb));
		if(has(RCalu))	set(LCalu, abs64(L.ccrAlu));
	}

	void Gen::storeRegs(const uint64_t _mask)
	{
		auto has = [&](const int _r) { return (_mask >> _r) & 1; };

		if(has(RX))	st64(L.x, (extu(g(LX1)) << c64(24)) | extu(g(LX0)));
		if(has(RY))	st64(L.y, (extu(g(LY1)) << c64(24)) | extu(g(LY0)));
		if(has(RA))	st64(L.a, g64(LA));
		if(has(RB))	st64(L.b, g64(LB));
		for(int i = 0; i < 8; ++i)
		{
			if(has(RR + i))	st32(L.r + i * 4, g(LR + i));
			if(has(RN + i))	st32(L.n + i * 4, g(LN + i));
		}
		if(has(RSR))	st32(L.sr, g(LSR));
		if(has(RSP))	st32(L.sp, g(LSP));
		if(has(RSC))	st8(L.sc, g(LSC));
		if(has(RLA))	st32(L.la, g(LLA));
		if(has(RLC))	st32(L.lc, g(LLC));
		if(has(RDirty))	st32(L.ccrDirty, g(LDirty));
		if(has(RCab))	st8(L.ccrAb, g(LCab));
		if(has(RCalu))	st64(L.ccrAlu, g64(LCalu));
	}

	// everything the DSP object has to know before other code looks at it. The counters must be in the locals (sync)
	void Gen::flushAll()
	{
		storeRegs(m_storeMask);
		st64(L.instructions, abs64(L.insEnd) - exts(g(LRem)));
		st64(L.cycles, abs64(L.cycles) + g64(LCyc));
		set(LCyc, c64(0));
	}

	void Gen::reloadAll()
	{
		loadRegs(m_loadMask);
		set(LRem, wrap(abs64(L.insEnd) - abs64(L.instructions)));
	}

	// the counters as the DSP object has to show them to a peripheral in the middle of a block
	void Gen::flushCounters()
	{
		st64(L.instructions, abs64(L.insEnd) - exts(g(LRem) - V32(m_pendIns)));
		st64(L.cycles, abs64(L.cycles) + g64(LCyc) + c64(m_pendCyc));
		set(LCyc, c64(-static_cast<int64_t>(m_pendCyc)));
	}

	// ____________________________________________________________________________________________________________
	// the shape of a function

	void Gen::sync(const bool _reset)
	{
		if(m_pendIns)
			set(LRem, g(LRem) - V32(m_pendIns));
		if(m_pendCyc)
			set(LCyc, g64(LCyc) + c64(m_pendCyc));
		if(_reset)
			m_pendIns = m_pendCyc = 0;
	}

	void Gen::exitTo(const V32& _pc)
	{
		sync(false);
		set(LPcx, _pc);
		br(m_nest + m_blockCount - m_block);
	}

	void Gen::exitTo(const TWord _pc)
	{
		exitTo(V32(_pc));
	}

	void Gen::exitPost(const TWord _pcCurrent, const TWord _len, const V32& _pc)
	{
		st32(L.pcCurrent, V32(_pcCurrent));
		st32(L.opLen, V32(_len));
		st32(L.needPost, V32(1));
		exitTo(_pc);
	}

	void Gen::jumpTo(const TWord _pc)
	{
		const auto it = ins.find(_pc);
		if(it == ins.end() || !it->second.leader || it->second.fn != m_fn)
		{
			exitTo(_pc);
			return;
		}
		sync(false);
		const auto target = it->second.block;
		if(target > m_block)
		{
			br(m_nest + target - m_block - 1);
		}
		else
		{
			set(LBi, V32(target));
			br(m_nest + m_blockCount - 1 - m_block);
		}
	}

	void Gen::dynJump(const V32& _pc)
	{
		const auto e = t32();
		If(ltu(_pc, V32(L.sizeP)));
			set(e, load32(V32(L.pcmap) + (_pc << 2)));
			If(eq(shru(g(e), 16), V32(m_fn + 1)));
				sync(false);
				set(LBi, g(e) & 0xffff);
				br(m_nest + m_blockCount - 1 - m_block);
			End();
		End();
		exitTo(_pc);
	}

	// DSP::checkIdleLoop. The counters are in the locals, the target is where the instruction jumped to
	void Gen::idleCall(const V32& _target)
	{
		st64(L.instructions, abs64(L.insEnd) - exts(g(LRem)));
		If(callV(FIdlePre, {_target}));
			flushAll();
			st32(L.pc, _target);
			If(callV(FIdle, {}));
				ret();
			End();
		End();
	}

	void Gen::idleStatic(const TWord _pcCurrent, const TWord _target)
	{
		if(_target <= _pcCurrent)
			idleCall(V32(_target));
	}

	// the instruction is counted (count()) and goes to a fixed address
	void Gen::transfer(const TWord _pcCurrent, const TWord _target)
	{
		if(_target <= _pcCurrent)
		{
			// idleCall wants the counters in the locals, and so does the jump: once
			const auto ins = m_pendIns, cyc = m_pendCyc;
			sync(true);
			idleCall(V32(_target));
			jumpTo(_target);
			m_pendIns = ins;
			m_pendCyc = cyc;
			return;
		}
		jumpTo(_target);
	}

	// DSP::execInterpreter calls the interrupt function before every instruction. Here it is called when the
	// instruction count has reached the one the dispatcher or the last call gave (Engine::port): the peripherals are
	// due, or the host. Most of the time the peripherals have run after that and nothing else changed, and the
	// translated code goes on with a new count. Else it goes back to the dispatcher, before the instruction
	void Gen::portCheck(const Ins& _in)
	{
		If(les(g(LRem), V32(m_pendIns)));
			const auto t = t32();
			set(t, callV(FPort, {g(LRem) - V32(m_pendIns), wrap(g64(LCyc)) + V32(m_pendCyc)}));
			// the helper has added the cycles up to here
			set(LCyc, c64(-static_cast<int64_t>(m_pendCyc)));
			If(eqz(g(t)));
				exitTo(_in.pc);
			End();
			set(LRem, g(t) + V32(m_pendIns));
		End();
	}

	void Gen::leaveCheck(const Ins& _in)
	{
		if(!m_lvUsed)
			return;
		m_lvUsed = false;
		If(g(LLv));
			set(LLv, V32(0));
			if(_in.loopEnd)
				exitPost(_in.kind == Kind::Rep ? _in.bodyPc : _in.pc, _in.kind == Kind::Rep ? _in.bodyLen : _in.len, V32(_in.next));
			else
				exitTo(_in.next);
		End();
	}

	// What DSP::do_start does after the instruction that ends at LA, for an instruction that went on to LA + 1
	void Gen::loopEndCheck(const Ins& _in, const TWord _pcCurrent, const TWord _len)
	{
		const auto e = _in.end();
		const auto next = V32(_in.next);
		const auto start = loopStart[e];

		auto top = [&] { return load64(V32(L.ss) + ((SP() & 15) << 3)); };

		auto loopBack = [&]
		{
			const auto t = t32();
			set(t, wrap(shru(top(), c64(24))) & 0xffffff);
			If(eq(g(t), V32(start)));
				jumpTo(start);
			End();
			exitTo(g(t));
		};

		If(eq(LAr(), V32(e)));
		If(abs32(L.frameTopSc));
			// a loop flag that is gone, or a DO that is its own last instruction: as the interpreter does it
			If(eqz(SR() & SR_LF) | eq(abs32(L.frameTopDoPc), V32(_pcCurrent)));
				exitPost(_pcCurrent, _len, next);
			End();
			If(eqz(SR() & SR_FV));
				If(les(LC(), V32(1)));
					{
						// DSP::do_end
						const auto t = t64();
						set(t, top());
						setSR((SR() & ~static_cast<uint32_t>(SR_LF | SR_FV)) | (wrap(g64(t)) & (SR_LF | SR_FV)));
						setSP(SP() - 1);
						setSC((SC() - 1) & 0xff);
						set(t, top());
						setLC(wrap(g64(t)) & 0xffffff);
						setLA(wrap(shru(g64(t), c64(24))) & 0xffffff);
						setSP(SP() - 1);
						setSC((SC() - 1) & 0xff);
						call(FPopFrame, {});
						// the loop around this one
						If(abs32(L.frameTopSc));
							If(eq(LAr(), V32(e)) | ltu(SC(), abs32(L.frameTopSc)));
								exitPost(_pcCurrent, _len, next);
							End();
						End();
					}
				Else();
					setLC(LC() - 1);
					loopBack();
				End();
			Else();
				loopBack();
			End();
		End();
		End();
	}

	void Gen::fallback(const Ins& _in, const bool _always)
	{
		sync(true);
		flushAll();
		if(_always)
		{
			call(FInterp, {V32(_in.pc), V32(0xffffffffu)});
			op(Drop);
			ret();
			return;
		}
		If(callV(FInterp, {V32(_in.pc), V32(_in.next)}));
			ret();
		End();
		reloadAll();
	}

	void Gen::stackPush(const V64& _value)
	{
		setSP(SP() + 1);
		setSC((SC() + 1) & 0xff);
		st64(V32(L.ss) + ((SP() & 15) << 3), _value);
	}

	bool Gen::emitDo(const Ins& _in)
	{
		const auto a = _in.a;
		V32 cnt;
		bool constant = false;
		TWord constantCount = 0;

		if(a == Do_xxx || a == Dor_xxx)
		{
			constantCount = getFieldValue(a, Field_hhhh, Field_iiiiiiii, _in.op);
			constant = true;
			cnt = V32(constantCount);
		}
		else
		{
			V32 v;
			if(!readD6(getFieldValue(a, Field_DDDDDD, _in.op), v))
				return false;
			cnt = keep(v);
		}

		count(_in);

		// DSP::do_exec: no loop at all for a count of 0
		if(constant && !constantCount)
		{
			transfer(_in.pc, _in.target + 1);
			return true;
		}
		if(!constant)
		{
			If(eqz(cnt));
				transfer(_in.pc, _in.target + 1);
			End();
		}

		// DSP::do_start
		stackPush((extu(LAr()) << c64(24)) | extu(LC()));
		setLA(V32(_in.target));
		setLC(cnt);
		resolve();
		stackPush(c64(static_cast<int64_t>(_in.next) << 24) | extu(SR()));
		setSR((SR() & ~static_cast<uint32_t>(SR_FV)) | SR_LF);
		call(FPushFrame, {SC(), V32(_in.pc)});
		return true;
	}

	bool Gen::emitRep(const Ins& _in)
	{
		const auto a = _in.a;
		V32 cnt;
		if(a == Rep_xxx)
		{
			cnt = V32(getFieldValue(a, Field_hhhh, Field_iiiiiiii, _in.op));
		}
		else
		{
			if(!readD6(getFieldValue(a, Field_dddddd, _in.op), cnt))
				return false;
		}

		// DSP::rep_exec
		{
			const auto count = keep(cnt);
			set(LRep, LC());
			setLC(count - 1);
		}

		const auto t32Mark = m_t32, t64Mark = m_t64;
		m_pc = _in.bodyPc;
		m_ext = _in.bodyExt;
		if(!emitOp(_in.bodyA, _in.bodyB, _in.bodyOp, _in.bodyExt, _in.bodyPc))
			return false;

		++m_pendIns;
		m_pendCyc += _in.cyc;
		++m_pendIns;
		m_pendCyc += _in.bodyCyc;

		c.u8(Block); c.u8(TypeVoid); ++m_nest;
		c.u8(Loop); c.u8(TypeVoid); ++m_nest;
			c.add(les(LC(), V32(0)).c);
			c.u8(BrIf); c.u(1);
			setLC(LC() - 1);
			m_t32 = t32Mark;
			m_t64 = t64Mark;
			emitOp(_in.bodyA, _in.bodyB, _in.bodyOp, _in.bodyExt, _in.bodyPc);
			set(LRem, g(LRem) - 1);
			set(LCyc, g64(LCyc) + c64(_in.bodyCyc));
			br(0);
		End();
		End();

		setLC(g(LRep));
		return true;
	}

	Gen::BitJump Gen::bitJump(const Instruction _inst)
	{
		BitJump j;
		auto is = [&](const Instruction _ea, const bool _set, const bool _call, const bool _relative)
		{
			// the five forms of one instruction follow each other in upstream's list: ea, aa, pp, qq, S
			const int form = static_cast<int>(_inst) - static_cast<int>(_ea);
			if(form < 0 || form > 4)
				return;
			j.form = form;	j.set = _set;	j.call = _call;	j.relative = _relative;
		};
		static_assert(Jclr_S == Jclr_ea + 4 && Jset_S == Jset_ea + 4 && Jsclr_S == Jsclr_ea + 4 && Jsset_S == Jsset_ea + 4);
		static_assert(Brclr_S == Brclr_ea + 4 && Brset_S == Brset_ea + 4 && Bsclr_S == Bsclr_ea + 4 && Bsset_S == Bsset_ea + 4);
		static_assert(Jclr_aa == Jclr_ea + 1 && Jclr_pp == Jclr_ea + 2 && Jclr_qq == Jclr_ea + 3 && Bsset_aa == Bsset_ea + 1 && Bsset_pp == Bsset_ea + 2 && Bsset_qq == Bsset_ea + 3);
		is(Jclr_ea, false, false, false);	is(Jset_ea, true, false, false);
		is(Jsclr_ea, false, true, false);	is(Jsset_ea, true, true, false);
		is(Brclr_ea, false, false, true);	is(Brset_ea, true, false, true);
		is(Bsclr_ea, false, true, true);	is(Bsset_ea, true, true, true);
		return j;
	}

	bool Gen::bitJumpOk(const Ins& _in) const
	{
		const auto j = bitJump(_in.a);
		if(j.form < 0 || getFieldValue(_in.a, Field_bbbbb, _in.op) > 23)
			return false;
		switch(j.form)
		{
		case 0:		return getFieldValue(_in.a, Field_MMM, _in.op) != 6;	// the extension word is the address to jump to
		case 4:		return canD6(getFieldValue(_in.a, Field_DDDDDD, _in.op), false);
		default:	return true;
		}
	}

	V32 Gen::jumpCond(const Ins& _in)
	{
		const auto a = _in.a;
		const auto op = _in.op;
		const auto j = bitJump(a);

		if(j.form < 0)
		{
			resolve();
			return cond(getFieldValue(a, Field_CCCC, op));
		}

		V32 v;
		if(j.form == 4)
		{
			readD6(getFieldValue(a, Field_DDDDDD, op), v);
		}
		else
		{
			const auto area = getFieldValue(a, Field_S, op) ? MemArea_Y : MemArea_X;
			switch(j.form)
			{
			case 0:		v = memRead(area, ea(getFieldValue(a, Field_MMM, op), getFieldValue(a, Field_RRR, op)), true, a);	break;
			case 1:		v = memReadAt(area, getFieldValue(a, Field_aaaaaa, op), false, a);									break;
			case 2:		v = memRead(area, V32(0xffffc0 + getFieldValue(a, Field_pppppp, op)), true, a);					break;
			default:	v = memRead(area, V32(0xffff80 + getFieldValue(a, Field_qqqqqq, op)), true, a);					break;
			}
		}
		const auto bit = shru(v, static_cast<int>(getFieldValue(a, Field_bbbbb, op))) & 1;
		return j.set ? bit : eqz(bit);
	}

	void Gen::instruction(const Ins& _in)
	{
		m_t32 = m_t64 = 0;
		m_lvUsed = false;
		m_redirect = -1;
		m_pc = _in.pc;
		m_ext = _in.ext;

		switch(_in.kind)
		{
		case Kind::Special:
			fallback(_in, true);
			return;
		case Kind::Plain:
			if(!_in.inl)
			{
				fallback(_in, false);
				return;
			}
			emitOp(_in.a, _in.b, _in.op, _in.ext, _in.pc);
			count(_in);
			leaveCheck(_in);
			if(_in.loopEnd)
				loopEndCheck(_in, _in.pc, _in.len);
			return;
		case Kind::Rep:
			emitRep(_in);
			leaveCheck(_in);
			if(_in.loopEnd)
				loopEndCheck(_in, _in.bodyPc, _in.bodyLen);
			return;
		case Kind::Jump:
			count(_in);
			transfer(_in.pc, _in.target);
			return;
		case Kind::CondJump:
		case Kind::CondCall:
			{
				const bool isCall = _in.kind == Kind::CondCall;
				const auto t = keep(jumpCond(_in));
				count(_in);
				auto push = [&]
				{
					resolve();
					stackPush(c64(static_cast<int64_t>(_in.next) << 24) | extu(SR()));
				};
				if(m_lvUsed)
				{
					// what was read asked for the dispatcher: the jump is taken there
					m_lvUsed = false;
					If(g(LLv));
						set(LLv, V32(0));
						if(isCall)
						{
							If(t);
								push();
							End();
						}
						exitPost(_in.pc, _in.len, select(V32(_in.target), V32(_in.next), t));
					End();
				}
				If(t);
					if(isCall)
						push();
					transfer(_in.pc, _in.target);
				End();
			}
			return;
		case Kind::Call:
			resolve();
			stackPush(c64(static_cast<int64_t>(_in.next) << 24) | extu(SR()));
			count(_in);
			transfer(_in.pc, _in.target);
			return;
		case Kind::Rts:
			{
				const auto t = t32();
				set(t, wrap(shru(load64(V32(L.ss) + ((SP() & 15) << 3)), c64(24))) & 0xffffff);
				setSP(SP() - 1);
				setSC((SC() - 1) & 0xff);
				count(_in);
				sync(true);
				// a loop that was opened inside the subroutine is left with it
				If(ltu(SC(), abs32(L.frameTopSc)));
					exitPost(_in.pc, _in.len, g(t));
				End();
				If(leu(g(t), V32(_in.pc)));
					idleCall(g(t));
				End();
				dynJump(g(t));
			}
			return;
		case Kind::DynJump:
			{
				const auto t = keep(R(static_cast<int>(getFieldValue(_in.a, Field_RRR, _in.op))));
				count(_in);
				sync(true);
				If(leu(t, V32(_in.pc)));
					idleCall(t);
				End();
				dynJump(t);
			}
			return;
		case Kind::Do:
			emitDo(_in);
			return;
		}
	}

	void Gen::block(const int _index, const std::vector<TWord>& _starts)
	{
		m_block = _index;
		m_pendIns = m_pendCyc = 0;

		const auto first = _starts[_index];
		auto it = ins.find(first);

		const Ins* last = nullptr;
		for(; it != ins.end() && it->second.fn == m_fn && it->second.block == _index; ++it)
		{
			portCheck(it->second);
			instruction(it->second);
			last = &it->second;
		}

		switch(last->kind)
		{
		case Kind::Special:
		case Kind::Jump:
		case Kind::Rts:
		case Kind::DynJump:
			return;		// nothing goes on from here
		default:
			break;
		}

		const bool natural = _index + 1 < static_cast<int>(_starts.size()) && _starts[_index + 1] == last->next;
		if(natural)
			sync(true);
		else
			jumpTo(last->next);
	}

	Bytes Gen::function(const int _fn)
	{
		const auto& starts = blocksOfFunction[_fn];
		m_fn = _fn;
		m_blockCount = static_cast<int>(starts.size());

		for(int pass = 0; pass < 2; ++pass)
		{
			if(pass == 0)
			{
				m_loadMask = m_storeMask = ~0ull;
			}
			else
			{
				m_loadMask = m_used;
				m_storeMask = m_dirty;
			}
			m_used = m_dirty = 0;
			m_nest = 0;
			c.b.clear();

			c.u(2);
			c.u(LI32End - 2);	c.u8(TypeI32);
			c.u(LEnd - LI32End);	c.u8(TypeI64);

			loadRegs(m_loadMask);

			c.u8(Block); c.u8(TypeVoid);
			c.u8(Loop); c.u8(TypeVoid);
			for(int i = 0; i < m_blockCount; ++i)
			{
				c.u8(Block);
				c.u8(TypeVoid);
			}
			c.add(g(LBi).c);
			c.u8(BrTable);
			c.u(m_blockCount - 1);
			for(int i = 0; i < m_blockCount; ++i)
				c.u(i);
			c.u8(wasm::End);

			for(int i = 0; i < m_blockCount; ++i)
			{
				block(i, starts);
				assert(m_nest == 0);
				if(i + 1 < m_blockCount)
					c.u8(wasm::End);
			}

			c.u8(wasm::End);	// loop
			c.u8(wasm::End);	// exit

			flushAll();
			st32(L.pc, g(LPcx));
			c.add(g(LRem).c);
			c.u8(wasm::End);
		}

		return c;
	}

	bool Gen::canInline(const Ins& _in)
	{
		const auto keepC = c;
		const auto used = m_used, dirty = m_dirty;
		const auto nest = m_nest;
		m_t32 = m_t64 = 0;
		m_redirect = -1;
		m_pc = _in.pc;
		m_ext = _in.ext;
		m_blockCount = 1;
		m_block = 0;
		const bool res = emitOp(_in.a, _in.b, _in.op, _in.ext, _in.pc);
		c = keepC;
		m_used = used;
		m_dirty = dirty;
		m_nest = nest;
		m_lvUsed = false;
		return res;
	}
}
