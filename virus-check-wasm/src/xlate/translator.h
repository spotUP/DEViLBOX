// Turns DSP56300 program memory into a WebAssembly module that does what upstream's interpreter does with it.
// Registers live in locals while a function runs and are written back when it returns or calls a helper. What
// has no translation here is handed to the interpreter one instruction at a time, inside the function.
#pragma once

#include <cstdint>
#include <utility>
#include <vector>

#include "engine.h"

namespace vt
{
	// Addresses in the linear memory that the module shares with the runtime
	struct Layout
	{
		uint32_t x, y, a, b, r, n, m, mMask, mModulo;
		uint32_t sr, omr, pc, la, lc, sp, sc, ss;
		uint32_t ccrAlu, ccrAb, ccrDirty;
		uint32_t instructions, cycles, pcCurrent, opLen;
		uint32_t memX, memY, memP;
		uint32_t limXY;		// X and Y addresses below this are plain memory of their own
		uint32_t limBridged;	// 0, or X and Y addresses from limXY to below this are P memory
		uint32_t codeWords;		// a byte per P word, not 0: the word is or was code, a write to it is for Engine::onMemoryWrite
		uint32_t sizeP;
		uint32_t insEnd, leave, needPost, frameTopSc, frameTopDoPc;
		uint32_t pcmap;
	};

	struct TranslateResult
	{
		std::vector<uint8_t> wasm;
		uint32_t functions = 0;
		std::vector<std::pair<uint32_t, uint32_t>> entries;		// address, pcmap value
		std::vector<std::pair<uint32_t, uint32_t>> covered;		// address of a translated word, function
		std::vector<std::pair<uint32_t, uint32_t>> coveredAgain;	// the same for the second translations
		std::vector<uint32_t> endsNoCheck;						// last words of instructions without a loop end check
		TranslateInfo info;
	};

	class Translator
	{
	public:
		Translator(dsp56k::DSP& _dsp, Engine& _engine);
		TranslateResult translate(const std::vector<TWord>& _seeds, const TranslateOptions& _options);

	private:
		dsp56k::DSP& m_dsp;
		Engine& m_engine;
		Layout m_layout;
	};
}
