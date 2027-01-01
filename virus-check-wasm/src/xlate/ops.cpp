// What each instruction does, written after upstream's interpreter function by function (dsp_ops*.inl, dsp.cpp,
// dsp.h, dsp_decode.inl). The modes the dispatcher keeps out of translated code are not here: scaling, sixteen bit
// arithmetic, sixteen bit compatibility and arithmetic saturation are all off.
#include "gen.h"

namespace vt
{
	namespace
	{
		constexpr uint64_t g_lowByte = 0xff;
		constexpr uint64_t g_a1Bits = 0xffffffull << 32;
		constexpr uint32_t g_eun = CCR_E | CCR_U | CCR_N;

		TWord field(const Instruction _i, const Field _f, const TWord _op) { return getFieldValue(_i, _f, _op); }
		TWord field(const Instruction _i, const Field _msb, const Field _lsb, const TWord _op) { return getFieldValue(_i, _msb, _lsb, _op); }
		int64_t sext24c(const TWord _v) { return signextend<int64_t, 24>(static_cast<int64_t>(_v & 0xffffff)); }
	}

	// ____________________________________________________________________________________________________________
	// status register

	void Gen::srBits(const uint32_t _clear, const V32& _bits)
	{
		setSR((SR() & ~_clear) | _bits);
		if(_clear & g_dirtyBits)
			setDirty(Dirty() & ~(_clear & g_dirtyBits));
	}

	void Gen::srSet(const uint32_t _mask)
	{
		setSR(SR() | _mask);
		if(_mask & g_dirtyBits)
			setDirty(Dirty() & ~(_mask & g_dirtyBits));
	}

	void Gen::srClear(const uint32_t _mask)
	{
		setSR(SR() & ~_mask);
		if(_mask & g_dirtyBits)
			setDirty(Dirty() & ~(_mask & g_dirtyBits));
	}

	void Gen::setCCRDirty(const bool _ab, const V64& _alu, const uint32_t _mask)
	{
		setDirty(Dirty() | _mask);
		def(RCalu);
		set(LCalu, _alu);
		def(RCab);
		set(LCab, V32(_ab ? 1 : 0));
	}

	void Gen::resolve()
	{
		If(Dirty());
			use(RCalu);
			const auto alu = g64(LCalu);
			const auto m2 = keep(wrap(shru(alu, c64(54))) & 0x3fe);
			const auto e = ne(m2, V32(0x3fe)) & ne(m2, V32(0));
			const auto u = eqz((wrap(shru(alu, c64(55))) ^ wrap(shru(alu, c64(54)))) & 1);
			const auto n = wrap(shru(alu, c64(63)));
			const auto mask = keep(Dirty() & g_eun);
			setSR((SR() & (mask ^ V32(-1))) | (((e << 5) | (u << 4) | (n << 3)) & mask));
			setDirty(V32(0));
		End();
	}

	V32 Gen::cond(const TWord _cccc)
	{
		const auto nv = [&] { return (shru(SR(), 3) ^ shru(SR(), 1)) & 1; };

		switch(_cccc)
		{
		case CCCC_CarrySet:			return SR() & CCR_C;
		case CCCC_CarryClear:		return eqz(SR() & CCR_C);
		case CCCC_ExtensionSet:		return SR() & CCR_E;
		case CCCC_ExtensionClear:	return eqz(SR() & CCR_E);
		case CCCC_Equal:			return SR() & CCR_Z;
		case CCCC_NotEqual:			return eqz(SR() & CCR_Z);
		case CCCC_LimitSet:			return SR() & CCR_L;
		case CCCC_LimitClear:		return eqz(SR() & CCR_L);
		case CCCC_Minus:			return SR() & CCR_N;
		case CCCC_Plus:				return eqz(SR() & CCR_N);
		case CCCC_GreaterEqual:		return eqz(nv());
		case CCCC_LessThan:			return nv();
		case CCCC_Normalized:		return truth(SR() & CCR_Z) | eqz(SR() & (CCR_U | CCR_E));
		case CCCC_NotNormalized:	return eqz(SR() & CCR_Z) & truth(SR() & (CCR_U | CCR_E));
		case CCCC_GreaterThan:		return eqz(SR() & CCR_Z) & eqz(nv());
		default:					return truth(SR() & CCR_Z) | nv();		// CCCC_LessEqual
		}
	}

	// ____________________________________________________________________________________________________________
	// memory and addresses

	// AGU::updateAddressRegister for linear and modulo addressing, which its modulo branch covers both: with the mask
	// $ffffff and the modulo 0 of linear addressing it leaves the sum as it is. The two other kinds, bit reverse
	// (mask 0) and multiple wrap-around (modulo -1), never get here: Engine::oddAddressing keeps translated code from
	// running while one of the eight registers is set to them
	V32 Gen::agu(const V32& _r, const V32& _n, const int _index, const bool _add)
	{
		const auto r = keep(_r);
		const auto n = keep(shrs(_n << 8, 8));
		const auto lower = keep(r & (MM(_index) ^ V32(-1)));
		const auto modulo = keep(select(MD(_index), V32(0), n & MM(_index)));
		const auto t = t32();
		set(t, _add ? r + n : r - n);
		set(t, g(t) + select(modulo, V32(0), lts(g(t), lower)));
		set(t, g(t) - select(modulo, V32(0), gts(g(t), lower + M(_index))));
		return keep(g(t) & 0xffffff);
	}

	V32 Gen::ea(const TWord _mmm, const TWord _rrr)
	{
		const int i = static_cast<int>(_rrr);
		switch(_mmm)
		{
		case 0:	{ const auto a = keep(R(i));	setR(i, agu(a, N(i), i, false));	return a; }
		case 1:	{ const auto a = keep(R(i));	setR(i, agu(a, N(i), i, true));		return a; }
		case 2:	{ const auto a = keep(R(i));	setR(i, agu(a, V32(1), i, false));	return a; }
		case 3:	{ const auto a = keep(R(i));	setR(i, agu(a, V32(1), i, true));	return a; }
		case 4:	return keep(R(i));
		case 5:	return agu(R(i), N(i), i, true);
		default:
			setR(i, agu(R(i), V32(1), i, false));
			return keep(R(i));
		}
	}

	V32 Gen::eaX(const TWord _mm, const TWord _rrr)
	{
		const int i = static_cast<int>(_rrr);
		const auto a = keep(R(i));
		switch(_mm)
		{
		case 1:	setR(i, agu(a, N(i), i, true));		break;
		case 2:	setR(i, agu(a, V32(1), i, false));	break;
		case 3:	setR(i, agu(a, V32(1), i, true));	break;
		default:									break;
		}
		return a;
	}

	V32 Gen::memRead(const EMemArea _area, const V32& _addr, const bool _periph, const Instruction _inst)
	{
		const auto base = _area == MemArea_P ? L.memP : _area == MemArea_X ? L.memX : L.memY;
		const auto limit = _area == MemArea_P ? L.sizeP : L.limXY;
		const auto v = t32();

		auto slow = [&]
		{
			flushCounters();
			if(_periph)
				set(v, callV(FRdp, {V32(static_cast<int>(_area)), _addr, V32(static_cast<int>(_inst))}));
			else
				set(v, callV(FRd, {V32(static_cast<int>(_area)), _addr}));
			set(LLv, g(LLv) | abs32(L.leave));
			m_lvUsed = true;
		};

		if(!limit)
		{
			slow();
			return g(v);
		}
		if(_area != MemArea_P && L.limBridged)
		{
			// Memory::memTranslateAddress: X and Y from the bridged address on are P memory
			If(ltu(_addr, V32(L.limBridged)));
				set(v, load32(select(V32(base), V32(L.memP), ltu(_addr, V32(limit))) + (_addr << 2)));
			Else();
				slow();
			End();
			return g(v);
		}
		If(ltu(_addr, V32(limit)));
			set(v, load32(V32(base) + (_addr << 2)));
		Else();
			slow();
		End();
		return g(v);
	}

	void Gen::memWrite(const EMemArea _area, const V32& _addr, const V32& _value, const bool _periph)
	{
		const auto base = _area == MemArea_X ? L.memX : L.memY;

		auto slow = [&]
		{
			flushCounters();
			call(_periph ? FWrp : FWr, {V32(static_cast<int>(_area)), _addr, _value});
			set(LLv, g(LLv) | abs32(L.leave));
			m_lvUsed = true;
		};

		if(!L.limXY)
		{
			slow();
			return;
		}
		if((g_tune[1] & 2) && !_periph)
		{
			st32(V32(base) + (_addr << 2), _value & 0xffffff);
			return;
		}
		If(ltu(_addr, V32(L.limXY)));
			st32(V32(base) + (_addr << 2), _value & 0xffffff);
		Else();
			if(L.limBridged)
			{
				// P memory by way of X or Y. A word that is or was code goes to the helper, which drops translated code
				If(ltu(_addr, V32(L.limBridged)));
					If(load8(V32(L.codeWords) + _addr));
						slow();
					Else();
						st32(V32(L.memP) + (_addr << 2), _value & 0xffffff);
					End();
				Else();
					slow();
				End();
			}
			else
			{
				slow();
			}
		End();
	}

	V32 Gen::memReadAt(const EMemArea _area, const TWord _addr, const bool _periph, const Instruction _inst)
	{
		const auto base = _area == MemArea_P ? L.memP : _area == MemArea_X ? L.memX : L.memY;
		const auto limit = _area == MemArea_P ? L.sizeP : L.limXY;
		if(_addr < limit)
			return abs32(base + _addr * 4);
		if(_area != MemArea_P && _addr < L.limBridged)
			return abs32(L.memP + _addr * 4);
		return memRead(_area, V32(_addr), _periph, _inst);
	}

	void Gen::memWriteAt(const EMemArea _area, const TWord _addr, const V32& _value, const bool _periph)
	{
		const auto base = _area == MemArea_X ? L.memX : L.memY;
		if(_addr < L.limXY)
			st32(base + _addr * 4, _value & 0xffffff);
		else
			memWrite(_area, V32(_addr), _value, _periph);
	}

	// ____________________________________________________________________________________________________________
	// operands

	V32 Gen::limited(const bool _b)
	{
		// DSP::limit_transfer
		if(g_tune[1] & 4)
			return keep(wrap(shru(acc(_b), c64(32))) & 0xffffff);
		const auto a = keep(acc(_b));
		const auto ok = keep(ltu(a + c64(1ll << 55), c64(1ll << 56)));
		setSR(SR() | (eqz(ok) << 6));
		return keep(select(wrap(shru(a, c64(32))) & 0xffffff, select(V32(0x800000), V32(0x7fffff), lts(a, c64(0))), ok));
	}

	void Gen::setAcc24(const bool _b, const V32& _v)
	{
		setAcc(_b, shrs(extu(_v) << c64(40), c64(8)));
	}

	V32 Gen::accPart(const bool _b, const int _shift, const uint32_t _mask)
	{
		return wrap(shru(acc(_b), c64(_shift))) & _mask;
	}

	void Gen::setAccPart(const bool _b, const int _shift, const uint64_t _mask, const V32& _v)
	{
		setAcc(_b, (acc(_b) & c64u(~(_mask << _shift))) | ((extu(_v) & c64u(_mask)) << c64(_shift)));
	}

	bool Gen::readD5(const TWord _d, V32& _out)
	{
		switch(_d)
		{
		case 0x04:	_out = x0();	return true;
		case 0x05:	_out = x1();	return true;
		case 0x06:	_out = y0();	return true;
		case 0x07:	_out = y1();	return true;
		case 0x08:	_out = accPart(false, 8, 0xffffff);		return true;
		case 0x09:	_out = accPart(true, 8, 0xffffff);		return true;
		case 0x0a:	_out = wrap(shrs(acc(false), c64(56))) & 0xffffff;	return true;
		case 0x0b:	_out = wrap(shrs(acc(true), c64(56))) & 0xffffff;	return true;
		case 0x0c:	_out = accPart(false, 32, 0xffffff);	return true;
		case 0x0d:	_out = accPart(true, 32, 0xffffff);		return true;
		case 0x0e:	_out = limited(false);	return true;
		case 0x0f:	_out = limited(true);	return true;
		default:	break;
		}
		if((_d & 0x18) == 0x10)	{ _out = R(_d & 7);	return true; }
		if((_d & 0x18) == 0x18)	{ _out = N(_d & 7);	return true; }
		return false;
	}

	bool Gen::writeD5(const TWord _d, const V32& _v)
	{
		switch(_d)
		{
		case 0x04:	setX0(_v);	return true;
		case 0x05:	setX1(_v);	return true;
		case 0x06:	setY0(_v);	return true;
		case 0x07:	setY1(_v);	return true;
		case 0x08:	setAccPart(false, 8, 0xffffff, _v);		return true;
		case 0x09:	setAccPart(true, 8, 0xffffff, _v);		return true;
		case 0x0a:	setAccPart(false, 56, 0xff, _v);		return true;
		case 0x0b:	setAccPart(true, 56, 0xff, _v);			return true;
		case 0x0c:	setAccPart(false, 32, 0xffffff, _v);	return true;
		case 0x0d:	setAccPart(true, 32, 0xffffff, _v);		return true;
		case 0x0e:	setAcc24(false, _v);	return true;
		case 0x0f:	setAcc24(true, _v);		return true;
		default:	break;
		}
		if((_d & 0x18) == 0x10)	{ setR(_d & 7, _v);	return true; }
		if((_d & 0x18) == 0x18)	{ setN(_d & 7, _v);	return true; }
		return false;
	}

	bool Gen::canD6(const TWord _d, const bool _write) const
	{
		const auto d = _d & 0x3f;
		if(d < 4)
			return !_write;
		if(d < 0x28)
			return true;
		if(_write)
			return d == 0x3f;
		return d == 0x39 || d == 0x3a || d == 0x3b || d == 0x3e || d == 0x3f || d == 0x31;
	}

	bool Gen::readD6(const TWord _d, V32& _out)
	{
		const auto d = _d & 0x3f;
		if(!canD6(d, false))
			return false;
		if(d < 4)
			return readD5(d + 4, _out);
		if(d < 0x20)
			return readD5(d, _out);
		if(d < 0x28)
		{
			_out = M(d & 7);
			return true;
		}
		switch(d)
		{
		case 0x31:	_out = SC();			return true;
		case 0x39:	resolve();	_out = SR();	return true;
		case 0x3a:	_out = abs32(L.omr);	return true;
		case 0x3b:	_out = SP();			return true;
		case 0x3e:	_out = LAr();			return true;
		default:	_out = LC();			return true;
		}
	}

	bool Gen::writeD6(const TWord _d, const V32& _v)
	{
		const auto d = _d & 0x3f;
		if(!canD6(d, true))
			return false;
		if(d < 0x20)
			return writeD5(d, _v);
		if(d < 0x28)
		{
			// DSP::set_m, the three values it sets come back from the DSP object
			const int i = static_cast<int>(d & 7);
			use(RM + i);
			flushCounters();
			call(FSetM, {V32(i), _v});
			// the new value can be one of the kinds of addressing that translated code leaves to the interpreter
			set(LLv, g(LLv) | abs32(L.leave));
			m_lvUsed = true;
			set(LM + i, abs32(L.m + i * 4));
			set(LMM + i, abs32(L.mMask + i * 4));
			set(LMD + i, abs32(L.mModulo + i * 4));
			return true;
		}
		setLC(_v);
		return true;
	}

	V64 Gen::jjj56(const TWord _jjj, const bool _b)
	{
		auto long48 = [](const V32& _hi, const V32& _lo) { return shrs(((extu(_hi) << c64(24)) | extu(_lo)) << c64(16), c64(8)); };
		auto word = [](const V32& _v) { return shrs(extu(_v) << c64(40), c64(8)); };

		switch(_jjj)
		{
		case 0:
		case 1:		return acc(_b);
		case 2:		return long48(x1(), x0());
		case 3:		return long48(y1(), y0());
		case 4:		return word(x0());
		case 5:		return word(y0());
		case 6:		return word(x1());
		default:	return word(y1());
		}
	}

	V32 Gen::jj(const TWord _jj)
	{
		switch(_jj)
		{
		case 0:		return x0();
		case 1:		return y0();
		case 2:		return x1();
		default:	return y1();
		}
	}

	// ____________________________________________________________________________________________________________
	// ALU

	// Z from the result, the bits the caller worked out, and E, U and N left for later
	void Gen::aluZDirty(const bool _ab, const V64& _d, const V32& _otherBits, const uint32_t _clear)
	{
		srBits(CCR_Z | _clear, (eqz(_d) << 2) | _otherBits);
		setCCRDirty(_ab, _d, g_eun);
	}

	void Gen::aluAdd(const bool _ab, const V64& _val, const bool _carry)
	{
		const auto d64 = keep(acc(_ab));
		const auto val = keep(_val);
		const auto sum = keep(d64 + val);
		const auto res = _carry ? keep(sum + (extu(SR() & CCR_C) << c64(8))) : sum;
		const auto carry = _carry ? (ltu(sum, d64) | ltu(res, sum)) : ltu(sum, d64);
		const auto overflow = keep(wrap(shru((res ^ d64) & (res ^ val), c64(63))));
		setAcc(_ab, res & c64u(~g_lowByte));
		aluZDirty(_ab, acc(_ab), carry | (overflow << 1) | (overflow << 6), CCR_C | CCR_V);
	}

	void Gen::aluSub(const bool _ab, const V64& _val, const bool _carry)
	{
		const auto d64 = keep(acc(_ab));
		const auto val = keep(_val);
		const auto diff = keep(d64 - val);
		V64 res = diff;
		V32 carry = gtu(val, d64);
		if(_carry)
		{
			const auto borrow = keep(extu(SR() & CCR_C) << c64(8));
			res = keep(diff - borrow);
			carry = carry | gtu(borrow, diff);
		}
		const auto overflow = keep(wrap(shru((d64 ^ val) & (d64 ^ res), c64(63))));
		const auto c = keep(carry);
		setAcc(_ab, res & c64u(~g_lowByte));
		aluZDirty(_ab, acc(_ab), c | (overflow << 1) | (overflow << 6), CCR_C | CCR_V);
	}

	void Gen::aluCmp(const bool _ab, const V64& _val, const bool _magnitude)
	{
		auto magnitude = [&](const V64& _v)
		{
			const auto v = keep(_v);
			return keep(select(c64(0) - v, v, lts(v, c64(0))));
		};

		const auto d64 = _magnitude ? magnitude(acc(_ab)) : keep(acc(_ab));
		const auto val = _magnitude ? magnitude(_val) : keep(_val);
		const auto res = keep(d64 - val);
		const auto d = keep(res & c64u(~g_lowByte));
		const auto carry = gtu(val, d64);
		if(_magnitude)
		{
			srBits(CCR_Z | CCR_V | CCR_C, (eqz(d) << 2) | carry);
		}
		else
		{
			const auto overflow = keep(wrap(shru((d64 ^ val) & (d64 ^ res), c64(63))));
			srBits(CCR_Z | CCR_V | CCR_C, (eqz(d) << 2) | carry | (overflow << 1) | (overflow << 6));
		}
		setCCRDirty(_ab, d, g_eun);
	}

	void Gen::aluLogic(const bool _ab, const V32& _val, const int _what)
	{
		const auto v = extu(_val) << c64(32);
		if(_what == 0)		setAcc(_ab, acc(_ab) & (v | c64u(0xFF000000FFFFFF00ull)));
		else if(_what == 1)	setAcc(_ab, acc(_ab) | v);
		else				setAcc(_ab, acc(_ab) ^ v);
		const auto d = acc(_ab);
		srBits(CCR_N | CCR_Z | CCR_V, ((wrap(shru(d, c64(55))) & 1) << 3) | (eqz(d & c64u(g_a1Bits)) << 2));
	}

	void Gen::aluAsl(const bool _dst, const bool _src, const int _shift)
	{
		const auto d64 = keep(acc(_src));
		const auto carry = _shift ? (wrap(shru(d64, c64(64 - _shift))) & 1) : V32(0);
		const auto mask = static_cast<uint64_t>(static_cast<int64_t>(0x8000000000000000ull) >> _shift);
		const auto v = keep(d64 & c64u(mask));
		const auto overflow = keep(ne(v, c64u(mask)) & ne(v, c64(0)));
		const auto c = keep(carry);
		setAcc(_dst, (d64 << c64(_shift)) & c64u(~g_lowByte));
		aluZDirty(_dst, acc(_dst), c | (overflow << 1) | (overflow << 6), CCR_C | CCR_V);
	}

	void Gen::aluAsr(const bool _dst, const bool _src, const int _shift)
	{
		const auto d64 = keep(acc(_src));
		const auto c = keep(_shift ? (wrap(shru(d64, c64(_shift - 1 + 8))) & 1) : V32(0));
		setAcc(_dst, shrs(d64, c64(_shift)) & c64u(~g_lowByte));
		aluZDirty(_dst, acc(_dst), c, CCR_C | CCR_V);
	}

	bool Gen::aluLsl(const bool _ab, const int _shift)
	{
		if(_shift > 23)
			return false;
		const auto d = keep(accPart(_ab, 32, 0xffffff));
		const auto c = _shift ? (shru(d, 24 - _shift) & 1) : V32(0);
		const auto res = keep((d << _shift) & 0xffffff);
		const auto cc = keep(c);
		setAccPart(_ab, 32, 0xffffff, res);
		srBits(CCR_C | CCR_N | CCR_Z | CCR_V, cc | (shru(res, 23) << 3) | (eqz(res) << 2));
		return true;
	}

	bool Gen::aluLsr(const bool _ab, const int _shift)
	{
		if(_shift > 23)
			return false;
		const auto d = keep(accPart(_ab, 32, 0xffffff));
		const auto c = _shift ? (shru(d, _shift - 1) & 1) : V32(0);
		const auto res = keep(shru(d, _shift));
		const auto cc = keep(c);
		setAccPart(_ab, 32, 0xffffff, res);
		srBits(CCR_C | CCR_N | CCR_Z | CCR_V, cc | (shru(res, 23) << 3) | (eqz(res) << 2));
		return true;
	}

	void Gen::aluMpy(const bool _ab, const V32& _s1, const V32& _s2, const bool _negate, const bool _accumulate)
	{
		V64 res = (sext24(_s1) * sext24(_s2)) << c64(9);
		if(_negate)
			res = c64(0) - res;
		if(_accumulate)
			res = res + acc(_ab);
		setAcc(_ab, res & c64u(~g_lowByte));
		// DSP::sr_v_update compares the result with itself above bit 55: V is cleared
		aluZDirty(_ab, acc(_ab), V32(0), CCR_V);
	}

	void Gen::aluRnd(const bool _ab)
	{
		const auto alu = keep(acc(_ab) + c64(1ll << 31));
		// convergent rounding, unless the rounding mode bit asks for two's complement rounding
		const auto even = eqz(SR() & SR_RM) & eqz(alu & c64(0xffffffffll));
		setAcc(_ab, select(alu & c64u(~(1ull << 32)), alu, even) & c64u(~0xffffffffull));
		aluZDirty(_ab, acc(_ab), V32(0), CCR_V);
	}

	bool Gen::emitAlu(const Instruction _inst, const TWord _op)
	{
		const bool D = (_op >> 3) & 1;

		switch(_inst)
		{
		case Add_SD:	aluAdd(D, jjj56(field(_inst, Field_JJJ, _op), !D), false);	return true;
		case Sub_SD:	aluSub(D, jjj56(field(_inst, Field_JJJ, _op), !D), false);	return true;
		case Cmp_S1S2:	aluCmp(D, jjj56(field(_inst, Field_JJJ, _op), !D), false);	return true;
		case Cmpm_S1S2:	aluCmp(D, jjj56(field(_inst, Field_JJJ, _op), !D), true);	return true;
		case Tfr:		setAcc(D, jjj56(field(_inst, Field_JJJ, _op), !D));			return true;
		case And_SD:	aluLogic(D, jj(field(_inst, Field_JJ, _op)), 0);			return true;
		case Or_SD:		aluLogic(D, jj(field(_inst, Field_JJ, _op)), 1);			return true;
		case Eor_SD:	aluLogic(D, jj(field(_inst, Field_JJ, _op)), 2);			return true;
		case ADC:
			resolve();
			aluAdd(D, jjj56(field(_inst, Field_J, _op) + 2, !D), true);
			return true;
		case Sbc:
			resolve();
			aluSub(D, jjj56(field(_inst, Field_J, _op) + 2, !D), true);
			return true;
		case Mpy_S1S2D:
		case Mpyr_S1S2D:
		case Mac_S1S2:
		case Macr_S1S2:
			{
				// DSP::alu_multiply
				const bool round = _op & 1;
				const bool accumulate = (_op >> 1) & 1;
				const bool negate = (_op >> 2) & 1;
				V32 s1, s2;
				switch((_op >> 4) & 7)
				{
				case 0:		s1 = x0();	s2 = x0();	break;
				case 1:		s1 = y0();	s2 = y0();	break;
				case 2:		s1 = x1();	s2 = x0();	break;
				case 3:		s1 = y1();	s2 = y0();	break;
				case 4:		s1 = x0();	s2 = y1();	break;
				case 5:		s1 = y0();	s2 = x0();	break;
				case 6:		s1 = x1();	s2 = y0();	break;
				default:	s1 = y1();	s2 = x1();	break;
				}
				aluMpy(D, s1, s2, negate, accumulate);
				if(round)
					aluRnd(D);
			}
			return true;
		case Abs:
			{
				const auto d64 = keep(acc(D));
				setAcc(D, select(c64(0) - d64, d64, lts(d64, c64(0))) & c64u(~g_lowByte));
				const auto v = keep(eq(acc(D), c64u(1ull << 63)));
				srBits(CCR_Z | CCR_V, (eqz(acc(D)) << 2) | (v << 1) | (v << 6));
				setCCRDirty(D, acc(D), CCR_S | g_eun);
			}
			return true;
		case Neg:
			{
				const auto value = keep(acc(D));
				setAcc(D, (c64(0) - value) & c64u(~g_lowByte));
				const auto v = keep(eq(value, c64u(1ull << 63)));
				srBits(CCR_Z | CCR_V, (eqz(acc(D)) << 2) | (v << 1) | (v << 6));
				setCCRDirty(D, acc(D), CCR_S | g_eun);
			}
			return true;
		case Not:
			{
				const auto masked = keep((acc(D) ^ c64(-1)) & c64u(g_a1Bits));
				setAcc(D, (acc(D) & c64u(0xff000000ffffff00ull)) | masked);
				srBits(CCR_N | CCR_Z | CCR_V, ((wrap(shru(acc(D), c64(55))) & 1) << 3) | (eqz(masked) << 2));
			}
			return true;
		case Clr:
			setAcc(D, c64(0));
			srBits(CCR_E | CCR_N | CCR_V | CCR_U | CCR_Z, V32(CCR_U | CCR_Z));
			return true;
		case Tst:
			// DSP::alu_tst: a compare with 0 that leaves C alone and clears V
			resolve();
			srBits(CCR_Z | CCR_V, eqz(acc(D)) << 2);
			setCCRDirty(D, acc(D), g_eun);
			return true;
		case Rnd:		aluRnd(D);			return true;
		case Asl_D:		aluAsl(D, D, 1);	return true;
		case Asr_D:		aluAsr(D, D, 1);	return true;
		case Lsl_D:		return aluLsl(D, 1);
		case Lsr_D:		return aluLsr(D, 1);
		case Addl:
			{
				const auto old = keep(acc(D));
				const auto source = keep(acc(!D));
				const auto shifted = keep(old << c64(1));
				const auto sum = keep(shifted + source);
				const auto res = keep(sum & c64u(~g_lowByte));
				const auto overflow = keep(wrap(shru((old ^ shifted) | ((res ^ shifted) & (res ^ source)), c64(63))));
				const auto carry = keep(ltu(sum, shifted));
				setAcc(D, res);
				aluZDirty(D, acc(D), carry | (overflow << 1) | (overflow << 6), CCR_C | CCR_V);
			}
			return true;
		case Addr:
			{
				const auto d = keep(acc(D));
				const auto halved = keep(shru(d, c64(1)) | (d & c64u(1ull << 63)));
				const auto res = keep(halved + acc(!D));
				const auto carry = keep(ltu(res, halved));
				setAcc(D, res & c64u(~g_lowByte));
				aluZDirty(D, acc(D), carry, CCR_C | CCR_V);
			}
			return true;
		case Subl:
			{
				const auto old = keep(acc(D));
				setAcc(D, ((old << c64(1)) - acc(!D)) & c64u(~g_lowByte));
				const auto changed = keep(wrap(shru(old ^ acc(D), c64(63))));
				aluZDirty(D, acc(D), changed | (changed << 1), CCR_C | CCR_V);
			}
			return true;
		case Subr:
			{
				const auto old = keep(acc(D));
				setAcc(D, (shrs(old, c64(1)) - acc(!D)) & c64u(~g_lowByte));
				aluZDirty(D, acc(D), wrap(shru(old ^ acc(D), c64(63))), CCR_C);
			}
			return true;
		case Rol:
			{
				resolve();
				const auto d = keep(acc(D));
				const auto c = keep(wrap(shru(d, c64(55))) & 1);
				const auto shifted = keep(((wrap(shru(d, c64(32))) << 1) | (SR() & CCR_C)) & 0xffffff);
				setAcc(D, (d & c64u(0xff000000ffffff00ull)) | (extu(shifted) << c64(32)));
				srBits(CCR_N | CCR_Z | CCR_V | CCR_C, (shru(shifted, 23) << 3) | (eqz(shifted) << 2) | c);
			}
			return true;
		case Ror:
			{
				resolve();
				const auto d = keep(acc(D));
				const auto a1 = keep(wrap(shru(d, c64(32))) & 0xffffff);
				const auto result = keep(shru(a1, 1) | ((SR() & CCR_C) << 23));
				setAcc(D, (d & c64u(~g_a1Bits)) | (extu(result) << c64(32)));
				srBits(CCR_N | CCR_Z | CCR_V | CCR_C, (shru(result, 23) << 3) | (eqz(result) << 2) | (a1 & 1));
			}
			return true;
		default:
			return false;
		}
	}

	// ____________________________________________________________________________________________________________
	// moves

	bool Gen::emitMove(const Instruction _inst, const TWord _op)
	{
		// the source or destination of the general memory forms: immediate, absolute or through an address register
		enum { Imm, Abs, Reg };
		auto eaKind = [&]
		{
			const auto mmm = field(_inst, Field_MMM, _op), rrr = field(_inst, Field_RRR, _op);
			if(mmm != 6)
				return static_cast<int>(Reg);
			return rrr == 4 ? static_cast<int>(Imm) : static_cast<int>(Abs);
		};
		// DSP::readMem for those forms, with the check for a peripheral
		auto readGeneral = [&](const EMemArea _area) -> V32
		{
			switch(eaKind())
			{
			case Imm:	return V32(m_ext);
			case Abs:	return keep(memReadAt(_area, m_ext, true, _inst));
			default:	return keep(memRead(_area, ea(field(_inst, Field_MMM, _op), field(_inst, Field_RRR, _op)), true, _inst));
			}
		};
		auto writeGeneral = [&](const EMemArea _area, const V32& _value, const bool _periph)
		{
			if(eaKind() != Reg)
				memWriteAt(_area, m_ext, _value, _periph);		// the immediate mode would write to the address in the extension word too
			else
				memWrite(_area, ea(field(_inst, Field_MMM, _op), field(_inst, Field_RRR, _op)), _value, _periph);
		};
		auto eeRead = [&](const TWord _ee, const bool _y) -> V32
		{
			switch(_ee)
			{
			case 0:		return _y ? y0() : x0();
			case 1:		return _y ? y1() : x1();
			case 2:		return limited(false);
			default:	return limited(true);
			}
		};
		auto eeWrite = [&](const TWord _ee, const bool _y, const V32& _v)
		{
			switch(_ee)
			{
			case 0:		if(_y) setY0(_v); else setX0(_v);	break;
			case 1:		if(_y) setY1(_v); else setX1(_v);	break;
			case 2:		setAcc24(false, _v);	break;
			default:	setAcc24(true, _v);		break;
			}
		};

		switch(_inst)
		{
		case Move_Nop:
			return true;
		case Move_xx:
			{
				const auto d = field(_inst, Field_ddddd, _op);
				const auto i = field(_inst, Field_iiiiiiii, _op);
				switch(d)
				{
				case 0x04: case 0x05: case 0x06: case 0x07:
					return writeD5(d, V32(i << 16));
				case 0x0e: case 0x0f:
					setAcc(d & 1, c64(static_cast<int64_t>(static_cast<int8_t>(i)) << 48));
					return true;
				default:
					return writeD5(d, V32(i));
				}
			}
		case Mover:
			{
				V32 v;
				if(!readD5(field(_inst, Field_eeeee, _op), v))
					return false;
				return writeD5(field(_inst, Field_ddddd, _op), keep(v));
			}
		case Move_ea:
			ea(field(_inst, Field_MM, _op), field(_inst, Field_RRR, _op));
			return true;
		case Movex_ea:
		case Movey_ea:
			{
				const auto area = _inst == Movex_ea ? MemArea_X : MemArea_Y;
				const auto d = field(_inst, Field_dd, Field_ddd, _op);
				if(field(_inst, Field_W, _op))
					return writeD5(d, readGeneral(area));
				if(eaKind() == Imm)
					return false;
				V32 v;
				if(!readD5(d, v))
					return false;
				writeGeneral(area, keep(v), true);
				return true;
			}
		case Movex_aa:
		case Movey_aa:
			{
				const auto area = _inst == Movex_aa ? MemArea_X : MemArea_Y;
				const auto d = field(_inst, Field_dd, Field_ddd, _op);
				const auto a = field(_inst, Field_aaaaaa, _op);
				if(field(_inst, Field_W, _op))
					return writeD5(d, keep(memReadAt(area, a, false, _inst)));
				V32 v;
				if(!readD5(d, v))
					return false;
				memWriteAt(area, a, keep(v), false);
				return true;
			}
		case Movexr_ea:
		case Moveyr_ea:
			{
				const bool y = _inst == Moveyr_ea;
				const auto area = y ? MemArea_Y : MemArea_X;
				const auto ff = field(_inst, Field_ff, _op);
				const bool d = field(_inst, Field_d, _op);
				const bool hi = field(_inst, y ? Field_e : Field_F, _op);
				const auto ab = limited(d);
				if(y)	{ if(hi) setX1(ab); else setX0(ab); }
				else	{ if(hi) setY1(ab); else setY0(ab); }
				if(field(_inst, Field_W, _op))
				{
					eeWrite(ff, y, readGeneral(area));
					return true;
				}
				if(eaKind() == Imm)
					return false;
				if(y)
				{
					// DSP::writeMem: the value is read before the address is worked out, and a peripheral is looked for
					const auto v = keep(eeRead(ff, true));
					writeGeneral(area, v, true);
				}
				else
				{
					if(eaKind() == Reg)
					{
						const auto a = ea(field(_inst, Field_MMM, _op), field(_inst, Field_RRR, _op));
						memWrite(area, a, keep(eeRead(ff, false)), false);
					}
					else
					{
						memWriteAt(area, m_ext, keep(eeRead(ff, false)), false);
					}
				}
				return true;
			}
		case Movexr_A:
		case Moveyr_A:
			{
				const bool y = _inst == Moveyr_A;
				const auto area = y ? MemArea_Y : MemArea_X;
				const bool d = field(_inst, Field_d, _op);
				if(eaKind() == Imm)
					return false;
				if(eaKind() == Reg)
				{
					const auto a = ea(field(_inst, Field_MMM, _op), field(_inst, Field_RRR, _op));
					memWrite(area, a, limited(d), false);
				}
				else
				{
					memWriteAt(area, m_ext, limited(d), false);
				}
				setAcc24(d, y ? y0() : x0());
				return true;
			}
		case Movel_ea:
		case Movel_aa:
			{
				const auto lll = field(_inst, Field_L, Field_LL, _op);
				const bool write = field(_inst, Field_W, _op);
				bool fixed = false;
				TWord fixedAddr = 0;
				V32 a;
				if(_inst == Movel_aa)
				{
					fixed = true;
					fixedAddr = field(_inst, Field_aaaaaa, _op);
				}
				else if(eaKind() != Reg)
				{
					fixed = true;
					fixedAddr = m_ext;
				}
				else
				{
					a = ea(field(_inst, Field_MMM, _op), field(_inst, Field_RRR, _op));
				}
				auto rd = [&](const EMemArea _area) { return fixed ? keep(memReadAt(_area, fixedAddr, false, _inst)) : keep(memRead(_area, a, false, _inst)); };
				auto wr = [&](const EMemArea _area, const V32& _v) { if(fixed) memWriteAt(_area, fixedAddr, _v, false); else memWrite(_area, a, _v, false); };

				if(write)
				{
					const auto x = rd(MemArea_X);
					const auto y = rd(MemArea_Y);
					switch(lll)
					{
					case 0:	setAccPart(false, 32, 0xffffff, x);	setAccPart(false, 8, 0xffffff, y);	break;
					case 1:	setAccPart(true, 32, 0xffffff, x);	setAccPart(true, 8, 0xffffff, y);	break;
					case 2:	setX1(x);	setX0(y);	break;
					case 3:	setY1(x);	setY0(y);	break;
					case 4:
					case 5:
						setAcc(lll & 1, shrs(((extu(x) << c64(24)) | extu(y)) << c64(16), c64(8)));
						break;
					case 6:	setAcc24(false, x);	setAcc24(true, y);	break;
					default:	setAcc24(true, x);	setAcc24(false, y);	break;
					}
					return true;
				}

				V32 x, y;
				switch(lll)
				{
				case 0:	x = accPart(false, 32, 0xffffff);	y = accPart(false, 8, 0xffffff);	break;
				case 1:	x = accPart(true, 32, 0xffffff);	y = accPart(true, 8, 0xffffff);		break;
				case 2:	x = x1();	y = x0();	break;
				case 3:	x = y1();	y = y0();	break;
				case 4:
				case 5:
					{
						// DSP::limitTransferLong
						const auto value = keep(shrs(acc(lll & 1), c64(8)));
						const auto high = keep(gts(value, c64(0x00007fffffffffffll)));
						const auto low = keep(lts(value, c64(-0x0000800000000000ll)));
						setSR(SR() | ((high | low) << 6));
						const auto limitedValue = keep(select(c64(0x00007fffffffffffll), select(c64(-0x0000800000000000ll), value, low), high));
						x = wrap(shru(limitedValue, c64(24))) & 0xffffff;
						y = wrap(limitedValue) & 0xffffff;
					}
					break;
				case 6:	x = limited(false);	y = limited(true);	break;
				default:	x = limited(true);	y = limited(false);	break;
				}
				const auto xv = keep(x);
				const auto yv = keep(y);
				wr(MemArea_X, xv);
				wr(MemArea_Y, yv);
				return true;
			}
		case Movexy:
			{
				const auto rrr = field(_inst, Field_RRR, _op);
				const auto ax = eaX(field(_inst, Field_MM, _op), rrr);
				const auto ay = eaX(field(_inst, Field_mm, _op), (field(_inst, Field_rr, _op) + (rrr >= 4 ? 0 : 4)) & 7);
				const bool writeX = field(_inst, Field_W, _op);
				const bool writeY = field(_inst, Field_w, _op);
				const auto ee = field(_inst, Field_ee, _op);
				const auto ff = field(_inst, Field_ff, _op);
				if(!writeX)	memWrite(MemArea_X, ax, keep(eeRead(ee, false)), false);
				if(!writeY)	memWrite(MemArea_Y, ay, keep(eeRead(ff, true)), false);
				if(writeX)	eeWrite(ee, false, keep(memRead(MemArea_X, ax, false, _inst)));
				if(writeY)	eeWrite(ff, true, keep(memRead(MemArea_Y, ay, false, _inst)));
				return true;
			}
		default:
			return false;
		}
	}

	// ____________________________________________________________________________________________________________
	// the instructions that stand alone

	bool Gen::emitSingle(const Instruction _inst, const TWord _op)
	{
		auto bitAddress = [&](V32& _a, bool& _fixed, TWord& _fixedAddr) -> bool
		{
			const auto mmm = field(_inst, Field_MMM, _op), rrr = field(_inst, Field_RRR, _op);
			_fixed = false;
			if(mmm == 6)
			{
				if(rrr == 4)
					return false;
				_fixed = true;
				_fixedAddr = m_ext;
				return true;
			}
			_a = ea(mmm, rrr);
			return true;
		};
		// 0: clear, 1: set, 2: change, 3: test only
		auto bitOp = [&](const V32& _v, const TWord _bit, const int _what) -> V32
		{
			const auto v = keep(_v);
			srBits(CCR_C, shru(v, static_cast<int>(_bit)) & 1);
			switch(_what)
			{
			case 0:		return v & ~(1u << _bit);
			case 1:		return v | (1u << _bit);
			default:	return v ^ (1u << _bit);
			}
		};
		auto bitWhat = [&]
		{
			switch(_inst)
			{
			case Bclr_ea: case Bclr_aa: case Bclr_D:	return 0;
			case Bset_ea: case Bset_aa: case Bset_D:	return 1;
			case Bchg_ea: case Bchg_aa: case Bchg_D:	return 2;
			default:									return 3;
			}
		};

		switch(_inst)
		{
		case Nop:
			return true;
		case Add_xx:	aluAdd(field(_inst, Field_d, _op), c64(static_cast<int64_t>(field(_inst, Field_iiiiii, _op)) << 32), false);	return true;
		case Sub_xx:	aluSub(field(_inst, Field_d, _op), c64(static_cast<int64_t>(field(_inst, Field_iiiiii, _op)) << 32), false);	return true;
		case Add_xxxx:	aluAdd(field(_inst, Field_d, _op), c64(sext24c(m_ext) << 32), false);	return true;
		case Sub_xxxx:	aluSub(field(_inst, Field_d, _op), c64(sext24c(m_ext) << 32), false);	return true;
		case Cmp_xxS2:	aluCmp((_op >> 3) & 1, c64(static_cast<int64_t>(field(_inst, Field_iiiiii, _op)) << 32), false);	return true;
		case Cmp_xxxxS2:	aluCmp((_op >> 3) & 1, c64(sext24c(m_ext) << 32), false);	return true;
		case And_xx:	aluLogic(field(_inst, Field_d, _op), V32(field(_inst, Field_iiiiii, _op)), 0);	return true;
		case Or_xx:		aluLogic(field(_inst, Field_d, _op), V32(field(_inst, Field_iiiiii, _op)), 1);	return true;
		case Eor_xx:	aluLogic(field(_inst, Field_d, _op), V32(field(_inst, Field_iiiiii, _op)), 2);	return true;
		case And_xxxx:	aluLogic(field(_inst, Field_d, _op), V32(m_ext), 0);	return true;
		case Or_xxxx:	aluLogic(field(_inst, Field_d, _op), V32(m_ext), 1);	return true;
		case Eor_xxxx:	aluLogic(field(_inst, Field_d, _op), V32(m_ext), 2);	return true;
		case Asl_ii:
		case Asr_ii:
			{
				const auto shift = static_cast<int>(field(_inst, Field_iiiiii, _op));
				if(shift > 56)
					return false;
				if(_inst == Asl_ii)	aluAsl(field(_inst, Field_D, _op), field(_inst, Field_S, _op), shift);
				else				aluAsr(field(_inst, Field_D, _op), field(_inst, Field_S, _op), shift);
			}
			return true;
		case Lsl_ii:	return aluLsl(field(_inst, Field_D, _op), static_cast<int>(field(_inst, Field_iiiii, _op)));
		case Lsr_ii:	return aluLsr(field(_inst, Field_D, _op), static_cast<int>(field(_inst, Field_iiiii, _op)));
		case Inc:
			{
				const bool ab = field(_inst, Field_d, _op);
				setAcc(ab, (acc(ab) + c64(256)) & c64u(~g_lowByte));
				const auto v = keep(eq(acc(ab), c64u(1ull << 63)));
				aluZDirty(ab, acc(ab), eqz(acc(ab)) | (v << 1) | (v << 6), CCR_C | CCR_V);
			}
			return true;
		case Dec:
			{
				const bool ab = field(_inst, Field_d, _op);
				const auto borrow = keep(eqz(acc(ab)));
				setAcc(ab, (acc(ab) - c64(256)) & c64u(~g_lowByte));
				const auto v = keep(eq(acc(ab), c64u((1ull << 63) - 256)));
				aluZDirty(ab, acc(ab), borrow | (v << 1) | (v << 6), CCR_C | CCR_V);
			}
			return true;
		case Div:
			{
				const bool ab = field(_inst, Field_d, _op);
				const auto s = keep(shrs(extu(jj(field(_inst, Field_JJ, _op))) << c64(40), c64(8)));	// the source in A1 with its sign
				const auto old = keep(acc(ab));
				const auto add = keep(wrap(shru(old ^ s, c64(63))));
				const auto d = keep((old << c64(1)) | (extu(SR() & CCR_C) << c64(8)));
				const auto changed = keep(wrap(shru(d ^ old, c64(63))));
				const auto sum = select(d + s, d - s, add);
				setAcc(ab, (sum & c64u(0xffffffff00000000ull)) | (d & c64u(0xffffff00ull)));
				srBits(CCR_C | CCR_V, eqz(shru(acc(ab), c64(63))) | (changed << 1) | (changed << 6));
			}
			return true;
		case Mpyi:
		case Mpyri:
		case Maci_xxxx:
		case Macri_xxxx:
			{
				const bool ab = field(_inst, Field_d, _op);
				aluMpy(ab, jj(field(_inst, Field_qq, _op)), V32(m_ext & 0xffffff), field(_inst, Field_k, _op), _inst == Maci_xxxx || _inst == Macri_xxxx);
				if(_inst == Mpyri || _inst == Macri_xxxx)
					aluRnd(ab);
			}
			return true;
		case Mpy_SD:
		case Mpyr_SD:
			{
				const bool ab = field(_inst, Field_d, _op);
				V32 s1;
				switch(field(_inst, Field_QQ, _op))
				{
				case 0:		s1 = y1();	break;
				case 1:		s1 = x0();	break;
				case 2:		s1 = y0();	break;
				default:	s1 = x1();	break;
				}
				aluMpy(ab, s1, V32(0x800000u >> field(_inst, Field_sssss, _op)), field(_inst, Field_k, _op), false);
				if(_inst == Mpyr_SD)
					aluRnd(ab);
			}
			return true;
		case Lua_ea:
			{
				const int i = static_cast<int>(field(_inst, Field_RRR, _op));
				V32 r;
				switch(field(_inst, Field_MM, _op))
				{
				case 0:		r = agu(R(i), N(i), i, false);		break;
				case 1:		r = agu(R(i), N(i), i, true);		break;
				case 2:		r = agu(R(i), V32(1), i, false);	break;
				default:	r = agu(R(i), V32(1), i, true);		break;
				}
				return writeD5(field(_inst, Field_ddddd, _op), r);
			}
		case Lua_Rn:
			{
				const int i = static_cast<int>(field(_inst, Field_RRR, _op));
				const auto a = signextend<int, 7>(static_cast<int>(field(_inst, Field_aaa, Field_aaaa, _op)));
				const auto r = a > 0 ? agu(R(i), V32(a), i, true) : agu(R(i), V32(-a), i, false);
				const auto d = field(_inst, Field_dddd, _op);
				if(d < 8)	setR(static_cast<int>(d), r);
				else		setN(static_cast<int>(d & 7), r);
			}
			return true;
		case Tcc_S1D1:
		case Tcc_S1D1S2D2:
		case Tcc_S2D2:
			{
				resolve();
				If(cond(field(_inst, Field_CCCC, _op)));
					if(_inst != Tcc_S2D2)
					{
						const bool ab = field(_inst, Field_d, _op);
						setAcc(ab, jjj56(field(_inst, Field_JJJ, _op), !ab));
					}
					if(_inst != Tcc_S1D1)
						setR(static_cast<int>(field(_inst, Field_TTT, _op)), R(static_cast<int>(field(_inst, Field_ttt, _op))));
				End();
			}
			return true;
		case Btst_D:
		case Bclr_D:
		case Bset_D:
		case Bchg_D:
			{
				const auto d = field(_inst, Field_DDDDDD, _op);
				const auto bit = field(_inst, Field_bbbbb, _op);
				const auto what = bitWhat();
				if(bit > 23 || d == 0x39 || !canD6(d, false) || (what != 3 && !canD6(d, true)))
					return false;
				V32 v;
				readD6(d, v);
				const auto res = bitOp(v, bit, what);
				if(what != 3)
					return writeD6(d, keep(res));
			}
			return true;
		case Btst_ea:
		case Bclr_ea:
		case Bset_ea:
		case Bchg_ea:
			{
				const auto area = static_cast<EMemArea>(field(_inst, Field_S, _op) + MemArea_X);
				const auto bit = field(_inst, Field_bbbbb, _op);
				const auto what = bitWhat();
				V32 a;
				bool fixed;
				TWord fixedAddr;
				if(bit > 23 || !bitAddress(a, fixed, fixedAddr))
					return false;
				const auto v = fixed ? memReadAt(area, fixedAddr, true, _inst) : memRead(area, a, true, _inst);
				const auto res = bitOp(v, bit, what);
				if(what == 3)
					return true;
				if(fixed)	memWriteAt(area, fixedAddr, keep(res), true);
				else		memWrite(area, a, keep(res), true);
			}
			return true;
		case Btst_aa:
		case Bclr_aa:
		case Bset_aa:
		case Bchg_aa:
			{
				const auto area = static_cast<EMemArea>(field(_inst, Field_S, _op) + MemArea_X);
				const auto bit = field(_inst, Field_bbbbb, _op);
				const auto what = bitWhat();
				const auto a = field(_inst, Field_aaaaaa, _op);
				if(bit > 23)
					return false;
				const auto res = bitOp(memReadAt(area, a, false, _inst), bit, what);
				if(what != 3)
					memWriteAt(area, a, keep(res), false);
			}
			return true;
		case Btst_pp: case Bclr_pp: case Bset_pp: case Bchg_pp:
		case Btst_qq: case Bclr_qq: case Bset_qq: case Bchg_qq:
			{
				const auto area = static_cast<EMemArea>(field(_inst, Field_S, _op) + MemArea_X);
				const auto bit = field(_inst, Field_bbbbb, _op);
				const auto what = bitWhat();
				TWord a;
				switch(_inst)
				{
				case Btst_pp: case Bclr_pp: case Bset_pp: case Bchg_pp:	a = 0xffffc0 + field(_inst, Field_pppppp, _op);	break;
				default:												a = 0xffff80 + field(_inst, Field_qqqqqq, _op);	break;
				}
				if(bit > 23)
					return false;
				const auto res = bitOp(memRead(area, V32(a), true, _inst), bit, what);
				if(what != 3)
					memWrite(area, V32(a), keep(res), true);
			}
			return true;
		case Movep_Spp:
		case Movep_SXqq:
		case Movep_SYqq:
			{
				const auto d = field(_inst, Field_dddddd, _op);
				const bool write = field(_inst, Field_W, _op);
				EMemArea area;
				TWord a;
				if(_inst == Movep_Spp)
				{
					area = field(_inst, Field_s, _op) ? MemArea_Y : MemArea_X;
					a = 0xffffc0 + field(_inst, Field_pppppp, _op);
				}
				else
				{
					area = _inst == Movep_SYqq ? MemArea_Y : MemArea_X;
					a = 0xffff80 + field(Movep_SXqq, Field_q, Field_qqqqq, _op);
				}
				if(!canD6(d, !write))
					return false;
				if(write)
				{
					V32 v;
					readD6(d, v);
					memWrite(area, V32(a), keep(v), true);
					return true;
				}
				return writeD6(d, memRead(area, V32(a), true, _inst));
			}
		case Movep_ppea:
		case Movep_Xqqea:
		case Movep_Yqqea:
			{
				const auto mmm = field(_inst, Field_MMM, _op), rrr = field(_inst, Field_RRR, _op);
				const bool write = field(_inst, Field_W, _op);
				const auto other = static_cast<EMemArea>(field(_inst, Field_S, _op) + MemArea_X);
				EMemArea area;
				TWord a;
				if(_inst == Movep_ppea)
				{
					area = field(_inst, Field_s, _op) ? MemArea_Y : MemArea_X;
					a = 0xffffc0 + field(_inst, Field_pppppp, _op);
				}
				else
				{
					area = _inst == Movep_Yqqea ? MemArea_Y : MemArea_X;
					a = 0xffff80 + field(_inst, Field_qqqqqq, _op);
				}
				const bool immediate = mmm == 6 && rrr == 4;
				const bool absolute = mmm == 6 && rrr != 4;
				if(write)
				{
					// to the peripheral
					V32 v;
					if(immediate)		v = V32(m_ext);
					else if(absolute)	v = keep(memReadAt(other, m_ext, true, _inst));
					else				v = keep(memRead(other, ea(mmm, rrr), true, _inst));
					memWrite(area, V32(a), v, true);
					return true;
				}
				if(immediate)
					return false;
				{
					// DSP::writeMem works the address out before the peripheral is read only in Movep_ppea
					if(_inst == Movep_ppea)
					{
						const auto to = absolute ? V32(m_ext) : keep(ea(mmm, rrr));
						const auto v = keep(memRead(area, V32(a), true, _inst));
						memWrite(other, to, v, true);
					}
					else
					{
						const auto v = keep(memRead(area, V32(a), true, _inst));
						if(absolute)	memWriteAt(other, m_ext, v, true);
						else			memWrite(other, ea(mmm, rrr), v, true);
					}
				}
			}
			return true;
		case Movex_Rnxxxx:
		case Movey_Rnxxxx:
		case Movex_Rnxxx:
		case Movey_Rnxxx:
			{
				const bool isLong = _inst == Movex_Rnxxxx || _inst == Movey_Rnxxxx;
				const auto area = (_inst == Movex_Rnxxxx || _inst == Movex_Rnxxx) ? MemArea_X : MemArea_Y;
				const int i = static_cast<int>(field(_inst, Field_RRR, _op));
				const bool write = field(_inst, Field_W, _op);
				const int displacement = isLong ? signextend<int, 24>(static_cast<int>(m_ext)) : signextend<int, 7>(static_cast<int>(field(_inst, Field_aaaaaa, Field_a, _op)));
				const auto d = isLong ? field(_inst, Field_DDDDDD, _op) : field(_inst, Field_DDDD, _op);
				if(isLong && !canD6(d, write))
					return false;
				if(!isLong && d < 4)
					return false;
				// DSP::decode_RRR_read
				const auto a = displacement > 0 ? agu(R(i), V32(displacement), i, true) : agu(R(i), V32(-displacement), i, false);
				if(write)
				{
					const auto v = keep(memRead(area, a, false, _inst));
					return isLong ? writeD6(d, v) : writeD5(d, v);
				}
				V32 v;
				if(isLong)	readD6(d, v);
				else		readD5(d, v);
				memWrite(area, a, keep(v), false);
			}
			return true;
		case Movec_ea:
		case Movec_aa:
			{
				// the control registers have the numbers of decode_dddddd with 0x20 added, but for the ones below
				const auto control = field(_inst, Field_DDDDD, _op);
				const auto d6 = 0x20 + control;
				const bool write = field(_inst, Field_W, _op);
				const auto area = static_cast<EMemArea>(field(_inst, Field_S, _op) + MemArea_X);
				if(control == 0x0a || control == 0x10 || control == 0x18 || control == 0x1c || control == 0x1d)
					return false;
				if(!canD6(d6, write))
					return false;
				if(_inst == Movec_aa)
				{
					const auto a = field(_inst, Field_aaaaaa, _op);
					if(write)
						return writeD6(d6, keep(memReadAt(area, a, false, _inst)));
					V32 v;
					readD6(d6, v);
					memWriteAt(area, a, keep(v), false);
					return true;
				}
				const auto mmm = field(_inst, Field_MMM, _op), rrr = field(_inst, Field_RRR, _op);
				const bool immediate = mmm == 6 && rrr == 4;
				const bool absolute = mmm == 6 && rrr != 4;
				if(write)
				{
					if(immediate)	return writeD6(d6, V32(m_ext));
					if(absolute)	return writeD6(d6, keep(memReadAt(area, m_ext, true, _inst)));
					return writeD6(d6, keep(memRead(area, ea(mmm, rrr), true, _inst)));
				}
				if(immediate)
					return false;
				{
					// the address first, then the register
					const auto a = absolute ? V32(m_ext) : keep(ea(mmm, rrr));
					V32 v;
					readD6(d6, v);
					memWrite(area, a, keep(v), false);
				}
			}
			return true;
		case Movec_xx:
			{
				const auto d = field(_inst, Field_DDDDD, _op);
				const auto i = field(_inst, Field_iiiiiiii, _op);
				if((d & 0x18) == 0)
					return writeD6(0x20 + d, V32(i));
				if(d == 0x1f)
					return writeD6(0x3f, V32(i));
			}
			return false;
		case Movec_S1D2:
			{
				// the control registers have the numbers of decode_dddddd with 0x20 added
				const auto control = 0x20 + field(_inst, Field_DDDDD, _op);
				const auto other = field(_inst, Field_eeeeee, _op);
				const bool toControl = field(_inst, Field_W, _op);
				const auto from = toControl ? other : control;
				const auto to = toControl ? control : other;
				if(!canD6(from, false) || !canD6(to, true))
					return false;
				V32 v;
				readD6(from, v);
				return writeD6(to, keep(v));
			}
		default:
			break;
		}

		return emitMove(_inst, _op);
	}

	bool Gen::emitOp(const Instruction _a, const Instruction _b, const TWord _op, const TWord _ext, const TWord _pc)
	{
		m_ext = _ext;
		m_pc = _pc;

		if(_b == Invalid)
			return emitSingle(_a, _op);

		if(_b == Ifcc || _b == Ifcc_U)
			return false;

		// DSP::exec_parallel: the ALU operation first, the move sees the accumulators as they were before it, and
		// the result of the ALU operation replaces what the move wrote if it changed its accumulator
		const bool D = (_op >> 3) & 1;
		const auto before = t64();
		use(D ? RB : RA);
		set(before, g64(D ? LB : LA));

		m_redirect = D;
		m_resWritten = false;
		m_wroteAcc[0] = m_wroteAcc[1] = false;
		const bool alu = emitAlu(_a, _op);
		m_redirect = -1;
		if(!alu)
			return false;
		const bool resWritten = m_resWritten;
		m_resWritten = false;

		if(!emitMove(_b, _op))
			return false;

		if(resWritten)
		{
			if(m_wroteAcc[D])
				setAcc(D, select(g64(LRes), acc(D), ne(g64(LRes), g64(before))));
			else
				setAcc(D, g64(LRes));
		}
		return true;
	}
}
