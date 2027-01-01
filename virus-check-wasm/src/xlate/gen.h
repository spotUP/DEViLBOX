// The code generator behind the translator: one object per module, it writes one WebAssembly function at a time.
#pragma once

#include "access.h"

#include <map>

#include "dsp56kEmu/opcodes.h"
#include "dsp56kEmu/opcodetypes.h"

#include "translator.h"
#include "wasm.h"

namespace vt
{
	using namespace wasm;
	using namespace dsp56k;

	enum class Kind : uint8_t
	{
		Plain,		// goes on with the next instruction
		Jump,		// to a fixed address
		CondJump,
		Call,		// JSR and BSR to a fixed address
		CondCall,	// JScc, JSCLR, JSSET, BSCLR, BSSET to a fixed address
		Rts,
		DynJump,	// JMP (Rn)
		Do,
		Rep,		// with the instruction it repeats
		Special		// the interpreter runs it and the dispatcher decides where to go on
	};

	struct Ins
	{
		TWord pc = 0, op = 0, ext = 0, next = 0, target = 0;
		uint8_t len = 1, cyc = 1;
		Instruction a = Invalid, b = Invalid;	// as Opcodes::getInstructionTypes gives them
		Kind kind = Kind::Plain;
		bool inl = false;		// translated, else the interpreter runs it
		bool leader = false;	// a block starts here
		bool loopEnd = false;	// ends at the LA of a DO and checks for the end of the loop
		int fn = -1, block = -1;

		// REP: the instruction it repeats
		TWord bodyPc = 0, bodyOp = 0, bodyExt = 0;
		uint8_t bodyLen = 0, bodyCyc = 0;
		Instruction bodyA = Invalid, bodyB = Invalid;

		TWord end() const { return next - 1; }
	};

	enum Local : int
	{
		LBi = 0, LRem = 1,
		LX0, LX1, LY0, LY1,
		LR, LN = LR + 8, LM = LN + 8, LMM = LM + 8, LMD = LMM + 8,
		LSR = LMD + 8, LSP, LSC, LLA, LLC, LDirty, LCab, LPcx, LLv, LRep,
		LT, LI32End = LT + 24,
		LA = LI32End, LB, LCalu, LCyc, LRes, LU, LEnd = LU + 16
	};

	enum RegId : int
	{
		RX, RY, RA, RB, RR, RN = RR + 8, RM = RN + 8, RSR = RM + 8, RSP, RSC, RLA, RLC, RDirty, RCab, RCalu, RCount
	};

	enum Import : int
	{
		FRd, FRdp, FWr, FWrp, FInterp, FIdlePre, FIdle, FPushFrame, FPopFrame, FFetched, FAgu, FSetM, FPort, ImportCount
	};

	constexpr uint32_t g_dirtyBits = CCR_S | CCR_E | CCR_U | CCR_N;

	class Gen
	{
	public:
		Gen(DSP& _dsp, const Layout& _layout) : m_dsp(_dsp), L(_layout) {}

		// ______________________________________________________________
		// the program being translated

		std::map<TWord, Ins> ins;
		std::map<TWord, TWord> loopStart;		// LA of a DO, the first word of its body
		std::vector<std::vector<TWord>> blocksOfFunction;	// first addresses of the blocks

		Bytes function(int _fn);
		// true if the instruction has a translation. Nothing is kept of what it writes
		bool canInline(const Ins& _in);
		// a jump or call on one bit of a register or memory word: what it tests and whether that has a translation
		struct BitJump { int form = -1; bool set = false, call = false, relative = false; };	// form: 0 ea, 1 aa, 2 pp, 3 qq, 4 register
		static BitJump bitJump(Instruction _inst);
		bool bitJumpOk(const Ins& _in) const;

	private:
		DSP& m_dsp;
		const Layout& L;

		Bytes c;
		int m_nest = 0;
		int m_fn = 0, m_block = 0, m_blockCount = 0;
		uint64_t m_used = 0, m_dirty = 0;			// registers of this function, collected while writing it
		uint64_t m_loadMask = 0, m_storeMask = 0;	// what is loaded and stored, known from the first pass
		int m_pendIns = 0, m_pendCyc = 0;			// counted by the code written so far in this block, not yet in the locals
		int m_t32 = 0, m_t64 = 0;
		bool m_lvUsed = false;
		int m_redirect = -1;						// the accumulator whose new value goes to LRes (parallel moves)
		bool m_resWritten = false;
		bool m_wroteAcc[2] = {false, false};
		TWord m_pc = 0, m_ext = 0;					// of the instruction being written

		// ______________________________________________________________
		// statements

		void op(const int _o) { c.u8(_o); }
		void set(const int _local, const V32& _v) { c.add(_v.c); c.u8(LocalSet); c.u(_local); }
		void set(const int _local, const V64& _v) { c.add(_v.c); c.u8(LocalSet); c.u(_local); }
		static V32 g(const int _local) { V32 r; r.c.u8(LocalGet); r.c.u(_local); return r; }
		static V64 g64(const int _local) { V64 r; r.c.u8(LocalGet); r.c.u(_local); return r; }
		void st32(const uint32_t _addr, const V32& _v) { c.u8(I32Const); c.s(0); c.add(_v.c); c.u8(I32Store); c.u(2); c.u(_addr); }
		void st32(const V32& _addr, const V32& _v, const uint32_t _offset = 0) { c.add(_addr.c); c.add(_v.c); c.u8(I32Store); c.u(2); c.u(_offset); }
		void st8(const uint32_t _addr, const V32& _v) { c.u8(I32Const); c.s(0); c.add(_v.c); c.u8(I32Store8); c.u(0); c.u(_addr); }
		void st64(const uint32_t _addr, const V64& _v) { c.u8(I32Const); c.s(0); c.add(_v.c); c.u8(I64Store); c.u(3); c.u(_addr); }
		void st64(const V32& _addr, const V64& _v, const uint32_t _offset = 0) { c.add(_addr.c); c.add(_v.c); c.u8(I64Store); c.u(3); c.u(_offset); }
		void If(const V32& _cond) { c.add(_cond.c); c.u8(wasm::If); c.u8(TypeVoid); ++m_nest; }
		void Else() { c.u8(wasm::Else); }
		void End() { c.u8(wasm::End); --m_nest; }
		void br(const int _depth) { c.u8(Br); c.u(_depth); }
		void call(const Import _f, std::initializer_list<V32> _args) { for(const auto& a : _args) c.add(a.c); c.u8(Call); c.u(_f); }
		static V32 callV(const Import _f, std::initializer_list<V32> _args) { V32 r; for(const auto& a : _args) r.c.add(a.c); r.c.u8(Call); r.c.u(_f); return r; }
		void ret() { c.add(g(LRem).c); c.u8(Return); }
		int t32() { assert(m_t32 < 24); return LT + m_t32++; }
		int t64() { assert(m_t64 < 16); return LU + m_t64++; }
		// the value in a new local
		V32 keep(const V32& _v) { const auto t = t32(); set(t, _v); return g(t); }
		V64 keep(const V64& _v) { const auto t = t64(); set(t, _v); return g64(t); }

		// ______________________________________________________________
		// registers

		void use(const int _r) { m_used |= 1ull << _r; }
		void def(const int _r) { m_used |= 1ull << _r; m_dirty |= 1ull << _r; }

		V32 x0() { use(RX); return g(LX0); }
		V32 x1() { use(RX); return g(LX1); }
		V32 y0() { use(RY); return g(LY0); }
		V32 y1() { use(RY); return g(LY1); }
		void setX0(const V32& _v) { def(RX); set(LX0, _v); }
		void setX1(const V32& _v) { def(RX); set(LX1, _v); }
		void setY0(const V32& _v) { def(RY); set(LY0, _v); }
		void setY1(const V32& _v) { def(RY); set(LY1, _v); }
		V32 R(const int _i) { use(RR + _i); return g(LR + _i); }
		V32 N(const int _i) { use(RN + _i); return g(LN + _i); }
		V32 M(const int _i) { use(RM + _i); return g(LM + _i); }
		V32 MM(const int _i) { use(RM + _i); return g(LMM + _i); }
		V32 MD(const int _i) { use(RM + _i); return g(LMD + _i); }
		void setR(const int _i, const V32& _v) { def(RR + _i); set(LR + _i, _v); }
		void setN(const int _i, const V32& _v) { def(RN + _i); set(LN + _i, _v); }
		V32 SR() { use(RSR); return g(LSR); }
		void setSR(const V32& _v) { def(RSR); set(LSR, _v); }
		V32 SP() { use(RSP); return g(LSP); }
		void setSP(const V32& _v) { def(RSP); set(LSP, _v); }
		V32 SC() { use(RSC); return g(LSC); }
		void setSC(const V32& _v) { def(RSC); set(LSC, _v); }
		V32 LAr() { use(RLA); return g(LLA); }
		void setLA(const V32& _v) { def(RLA); set(LLA, _v); }
		V32 LC() { use(RLC); return g(LLC); }
		void setLC(const V32& _v) { def(RLC); set(LLC, _v); }
		V32 Dirty() { use(RDirty); return g(LDirty); }
		void setDirty(const V32& _v) { def(RDirty); set(LDirty, _v); }

		// the accumulator as the instruction being written sees it
		V64 acc(bool _b);
		void setAcc(bool _b, const V64& _v);

		void loadRegs(uint64_t _mask);
		void storeRegs(uint64_t _mask);
		void flushAll();
		void reloadAll();

		// ______________________________________________________________
		// status register, as the interpreter keeps it

		// SR = (SR & ~_clear) | _bits. Bits that are set or cleared explicitly are no longer dirty
		void srBits(uint32_t _clear, const V32& _bits);
		void srSet(uint32_t _mask);
		void srClear(uint32_t _mask);
		void setCCRDirty(bool _ab, const V64& _alu, uint32_t _mask);
		void resolve();								// DSP::updateDirtyCCR
		V32 cond(TWord _cccc);						// DSP::decode_cccc, after resolve()

		// ______________________________________________________________
		// memory and addresses

		V32 agu(const V32& _r, const V32& _n, int _index, bool _add);
		V32 ea(TWord _mmm, TWord _rrr);				// DSP::decode_MMMRRR_read without the two modes of the extension word
		V32 eaX(TWord _mm, TWord _rrr);				// DSP::decode_XMove_MMRRR
		V32 memRead(EMemArea _area, const V32& _addr, bool _periph, Instruction _inst);
		void memWrite(EMemArea _area, const V32& _addr, const V32& _value, bool _periph);
		V32 memReadAt(EMemArea _area, TWord _addr, bool _periph, Instruction _inst);
		void memWriteAt(EMemArea _area, TWord _addr, const V32& _value, bool _periph);
		void flushCounters();
		void stackPush(const V64& _value);			// incSP and the whole stack entry

		// ______________________________________________________________
		// the shape of a function

		void sync(bool _reset);
		void exitTo(TWord _pc);
		void exitTo(const V32& _pc);
		void exitPost(TWord _pcCurrent, TWord _len, const V32& _pc);
		void jumpTo(TWord _pc);
		void dynJump(const V32& _pc);
		void transfer(TWord _pcCurrent, TWord _target);
		void idleStatic(TWord _pcCurrent, TWord _target);
		void idleCall(const V32& _target);
		void count(const Ins& _in) { ++m_pendIns; m_pendCyc += _in.cyc; }
		void portCheck(const Ins& _in);
		void leaveCheck(const Ins& _in);
		void loopEndCheck(const Ins& _in, TWord _pcCurrent, TWord _len);

		void block(int _index, const std::vector<TWord>& _starts);
		void instruction(const Ins& _in);
		void fallback(const Ins& _in, bool _always);
		bool emitDo(const Ins& _in);
		bool emitRep(const Ins& _in);

		// ______________________________________________________________
		// instructions (ops.cpp). false: no translation

		bool emitOp(Instruction _a, Instruction _b, TWord _op, TWord _ext, TWord _pc);
		bool emitSingle(Instruction _inst, TWord _op);
		bool emitAlu(Instruction _inst, TWord _op);
		bool emitMove(Instruction _inst, TWord _op);
		V32 jumpCond(const Ins& _in);					// the condition of a CondJump or CondCall, 0 or not 0

		V32 limited(bool _b);							// DSP::getA<TReg24> / getB
		void setAcc24(bool _b, const V32& _v);			// DSP::setA(TReg24)
		V32 accPart(bool _b, int _shift, uint32_t _mask);
		void setAccPart(bool _b, int _shift, uint64_t _mask, const V32& _v);
		bool readD5(TWord _ddddd, V32& _out);			// decode_ddddd_read
		bool writeD5(TWord _ddddd, const V32& _v);		// decode_ddddd_write<TReg24>
		bool readD6(TWord _dddddd, V32& _out);			// decode_dddddd_read
		bool writeD6(TWord _dddddd, const V32& _v);		// decode_dddddd_write
		bool canD6(TWord _dddddd, bool _write) const;
		V64 jjj56(TWord _jjj, bool _b);					// decode_JJJ_read_56
		V32 jj(TWord _jj);
		static V64 sext24(const V32& _v) { return exts(shrs(_v << 8, 8)); }

		void aluAdd(bool _ab, const V64& _val, bool _carry);
		void aluSub(bool _ab, const V64& _val, bool _carry);
		void aluCmp(bool _ab, const V64& _val, bool _magnitude);
		void aluLogic(bool _ab, const V32& _val, int _what);
		void aluAsl(bool _dst, bool _src, int _shift);
		void aluAsr(bool _dst, bool _src, int _shift);
		bool aluLsl(bool _ab, int _shift);
		bool aluLsr(bool _ab, int _shift);
		void aluMpy(bool _ab, const V32& _s1, const V32& _s2, bool _negate, bool _accumulate);
		void aluRnd(bool _ab);
		void aluZDirty(bool _ab, const V64& _d, const V32& _otherBits, uint32_t _clear);

		friend class Translator;
	};
}
