// A small writer for WebAssembly function bodies: expressions are values that carry their own bytes, so the code
// that translates an instruction reads like the C++ of the interpreter it follows.
#pragma once

#include <cstdint>
#include <cstring>
#include <vector>

namespace wasm
{
	struct Bytes
	{
		std::vector<uint8_t> b;

		void u8(const int _v) { b.push_back(static_cast<uint8_t>(_v)); }
		void u(uint64_t _v)
		{
			do
			{
				uint8_t c = _v & 0x7f;
				_v >>= 7;
				if(_v)
					c |= 0x80;
				b.push_back(c);
			}
			while(_v);
		}
		void s(int64_t _v)
		{
			for(;;)
			{
				const uint8_t c = _v & 0x7f;
				_v >>= 7;
				if((_v == 0 && !(c & 0x40)) || (_v == -1 && (c & 0x40)))
				{
					b.push_back(c);
					return;
				}
				b.push_back(c | 0x80);
			}
		}
		void add(const Bytes& _o) { b.insert(b.end(), _o.b.begin(), _o.b.end()); }
		void str(const char* _t)
		{
			u(strlen(_t));
			for(; *_t; ++_t)
				u8(*_t);
		}
		void section(const int _id, const Bytes& _content)
		{
			u8(_id);
			u(_content.b.size());
			add(_content);
		}
	};

	enum Op : uint8_t
	{
		Unreachable = 0x00, Block = 0x02, Loop = 0x03, If = 0x04, Else = 0x05, End = 0x0b, Br = 0x0c, BrIf = 0x0d, BrTable = 0x0e, Return = 0x0f,
		Call = 0x10, Drop = 0x1a, Select = 0x1b, LocalGet = 0x20, LocalSet = 0x21, LocalTee = 0x22,
		I32Load = 0x28, I64Load = 0x29, I32Load8U = 0x2d, I32Store = 0x36, I64Store = 0x37, I32Store8 = 0x3a,
		I32Const = 0x41, I64Const = 0x42,
		I32Eqz = 0x45, I32Eq, I32Ne, I32LtS, I32LtU, I32GtS, I32GtU, I32LeS, I32LeU, I32GeS, I32GeU,
		I64Eqz = 0x50, I64Eq, I64Ne, I64LtS, I64LtU, I64GtS, I64GtU, I64LeS, I64LeU, I64GeS, I64GeU,
		I32Add = 0x6a, I32Sub, I32Mul, I32And = 0x71, I32Or, I32Xor, I32Shl, I32ShrS, I32ShrU,
		I64Add = 0x7c, I64Sub, I64Mul, I64And = 0x83, I64Or, I64Xor, I64Shl, I64ShrS, I64ShrU,
		I32WrapI64 = 0xa7, I64ExtendI32S = 0xac, I64ExtendI32U = 0xad,
		TypeI32 = 0x7f, TypeI64 = 0x7e, TypeVoid = 0x40,
	};

	// An expression that leaves one i32 on the stack
	struct V32
	{
		Bytes c;
		V32() = default;
		V32(const int32_t _v) { c.u8(I32Const); c.s(_v); }
		V32(const uint32_t _v) { c.u8(I32Const); c.s(static_cast<int32_t>(_v)); }
	};

	// An expression that leaves one i64 on the stack
	struct V64
	{
		Bytes c;
		V64() = default;
		explicit V64(const int64_t _v) { c.u8(I64Const); c.s(_v); }
	};

	inline V32 bin(V32 _a, const V32& _b, const Op _op) { _a.c.add(_b.c); _a.c.u8(_op); return _a; }
	inline V64 bin(V64 _a, const V64& _b, const Op _op) { _a.c.add(_b.c); _a.c.u8(_op); return _a; }
	inline V32 cmp(const V64& _a, const V64& _b, const Op _op) { V32 r; r.c.add(_a.c); r.c.add(_b.c); r.c.u8(_op); return r; }

	inline V32 operator+(const V32& _a, const V32& _b) { return bin(_a, _b, I32Add); }
	inline V32 operator-(const V32& _a, const V32& _b) { return bin(_a, _b, I32Sub); }
	inline V32 operator*(const V32& _a, const V32& _b) { return bin(_a, _b, I32Mul); }
	inline V32 operator&(const V32& _a, const V32& _b) { return bin(_a, _b, I32And); }
	inline V32 operator|(const V32& _a, const V32& _b) { return bin(_a, _b, I32Or); }
	inline V32 operator^(const V32& _a, const V32& _b) { return bin(_a, _b, I32Xor); }
	inline V32 operator<<(const V32& _a, const V32& _b) { return bin(_a, _b, I32Shl); }
	inline V32 shrs(const V32& _a, const V32& _b) { return bin(_a, _b, I32ShrS); }
	inline V32 shru(const V32& _a, const V32& _b) { return bin(_a, _b, I32ShrU); }
	inline V32 eq(const V32& _a, const V32& _b) { return bin(_a, _b, I32Eq); }
	inline V32 ne(const V32& _a, const V32& _b) { return bin(_a, _b, I32Ne); }
	inline V32 lts(const V32& _a, const V32& _b) { return bin(_a, _b, I32LtS); }
	inline V32 ltu(const V32& _a, const V32& _b) { return bin(_a, _b, I32LtU); }
	inline V32 gts(const V32& _a, const V32& _b) { return bin(_a, _b, I32GtS); }
	inline V32 gtu(const V32& _a, const V32& _b) { return bin(_a, _b, I32GtU); }
	inline V32 les(const V32& _a, const V32& _b) { return bin(_a, _b, I32LeS); }
	inline V32 leu(const V32& _a, const V32& _b) { return bin(_a, _b, I32LeU); }
	inline V32 ges(const V32& _a, const V32& _b) { return bin(_a, _b, I32GeS); }
	inline V32 geu(const V32& _a, const V32& _b) { return bin(_a, _b, I32GeU); }
	inline V32 eqz(V32 _a) { _a.c.u8(I32Eqz); return _a; }
	// 0 or 1
	inline V32 truth(const V32& _a) { return ne(_a, V32(0)); }

	inline V64 operator+(const V64& _a, const V64& _b) { return bin(_a, _b, I64Add); }
	inline V64 operator-(const V64& _a, const V64& _b) { return bin(_a, _b, I64Sub); }
	inline V64 operator*(const V64& _a, const V64& _b) { return bin(_a, _b, I64Mul); }
	inline V64 operator&(const V64& _a, const V64& _b) { return bin(_a, _b, I64And); }
	inline V64 operator|(const V64& _a, const V64& _b) { return bin(_a, _b, I64Or); }
	inline V64 operator^(const V64& _a, const V64& _b) { return bin(_a, _b, I64Xor); }
	inline V64 operator<<(const V64& _a, const V64& _b) { return bin(_a, _b, I64Shl); }
	inline V64 shrs(const V64& _a, const V64& _b) { return bin(_a, _b, I64ShrS); }
	inline V64 shru(const V64& _a, const V64& _b) { return bin(_a, _b, I64ShrU); }
	inline V32 eq(const V64& _a, const V64& _b) { return cmp(_a, _b, I64Eq); }
	inline V32 ne(const V64& _a, const V64& _b) { return cmp(_a, _b, I64Ne); }
	inline V32 lts(const V64& _a, const V64& _b) { return cmp(_a, _b, I64LtS); }
	inline V32 ltu(const V64& _a, const V64& _b) { return cmp(_a, _b, I64LtU); }
	inline V32 gts(const V64& _a, const V64& _b) { return cmp(_a, _b, I64GtS); }
	inline V32 gtu(const V64& _a, const V64& _b) { return cmp(_a, _b, I64GtU); }
	inline V32 ges(const V64& _a, const V64& _b) { return cmp(_a, _b, I64GeS); }
	inline V32 eqz(const V64& _a) { V32 r; r.c.add(_a.c); r.c.u8(I64Eqz); return r; }

	inline V64 c64(const int64_t _v) { return V64(_v); }
	inline V64 c64u(const uint64_t _v) { return V64(static_cast<int64_t>(_v)); }
	inline V32 wrap(const V64& _a) { V32 r; r.c.add(_a.c); r.c.u8(I32WrapI64); return r; }
	inline V64 exts(const V32& _a) { V64 r; r.c.add(_a.c); r.c.u8(I64ExtendI32S); return r; }
	inline V64 extu(const V32& _a) { V64 r; r.c.add(_a.c); r.c.u8(I64ExtendI32U); return r; }
	// _cond ? _a : _b, both are evaluated
	inline V32 select(V32 _a, const V32& _b, const V32& _cond) { _a.c.add(_b.c); _a.c.add(_cond.c); _a.c.u8(Select); return _a; }
	inline V64 select(V64 _a, const V64& _b, const V32& _cond) { _a.c.add(_b.c); _a.c.add(_cond.c); _a.c.u8(Select); return _a; }

	inline V32 load32(V32 _addr, const uint32_t _offset = 0) { _addr.c.u8(I32Load); _addr.c.u(2); _addr.c.u(_offset); return _addr; }
	inline V32 load8(V32 _addr, const uint32_t _offset = 0) { _addr.c.u8(I32Load8U); _addr.c.u(0); _addr.c.u(_offset); return _addr; }
	inline V64 load64(const V32& _addr, const uint32_t _offset = 0) { V64 r; r.c.add(_addr.c); r.c.u8(I64Load); r.c.u(3); r.c.u(_offset); return r; }
	// the word at an absolute address
	inline V32 abs32(const uint32_t _addr) { return load32(V32(0), _addr); }
	inline V64 abs64(const uint32_t _addr) { return load64(V32(0), _addr); }
	inline V32 abs8(const uint32_t _addr) { return load8(V32(0), _addr); }
}
