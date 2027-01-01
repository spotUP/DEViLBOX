// The runtime of the translated DSP56300: it runs program memory either as WebAssembly that the translator made
// of it, or one instruction at a time in upstream's interpreter, and leaves the DSP in the state upstream's own
// DSP::exec() loop would leave it in, bit for bit.
#pragma once

#include <cstdint>
#include <string>
#include <vector>

#include "dsp56kEmu/debuggerinterface.h"
#include "dsp56kEmu/types.h"

namespace dsp56k
{
	class DSP;
}

namespace vt
{
	using dsp56k::TWord;

	// An open DO loop. Upstream runs a loop inside DSP::do_start and keeps these in that call's stack frame
	struct Frame
	{
		uint32_t stackCount;	// SC when the loop was opened, the loop is left when SC falls below it
		uint32_t fetchedLA;		// the instruction that ends at LA has run
		uint32_t doPc;
		uint32_t pad;
	};

	// Read and written by translated code, at fixed addresses
	struct Shared
	{
		uint64_t insEnd;		// instruction count at which the translated code has to be back
		uint32_t leave;			// set by a helper: go back to the dispatcher after this instruction
		uint32_t needPost;		// what follows an instruction (idle check, loop end) is still to do
		uint32_t frameTopSc;	// stackCount of the innermost open loop, 0 without one
		uint32_t frameTopDoPc;
		uint32_t nFrames;
		uint32_t pad;
		Frame frames[64];
	};

	enum Reason
	{
		ReasonNoCode,			// nothing translated at this address
		ReasonVolatile,			// the word was changed while running
		ReasonPeripheral,		// a peripheral was due before this instruction
		ReasonBudget,			// a peripheral is due before the end of the translated block
		ReasonInterrupt,		// interrupt entry and exit
		ReasonMode,				// scaling, sixteen bit or saturation mode
		ReasonLoop,				// a loop the translated code has no end check for
		ReasonHost,				// the host had something to do before this instruction
		ReasonCount
	};

	struct Stats
	{
		uint64_t interpreted[ReasonCount] = {};	// instructions the dispatcher ran one by one
		uint64_t fallback = 0;					// instructions translated code handed to the interpreter
		uint64_t idleSkipped = 0;				// instruction counts upstream's idle skip jumped over
		uint64_t entries = 0;					// calls into translated code
		uint64_t idleChecks = 0;
		uint64_t slowReads = 0;
		uint64_t slowWrites = 0;
		uint64_t invalidations = 0;
		uint64_t oddEvents = 0;					// what the engine does not mirror (a DO in an interrupt vector)
	};

	struct TranslateOptions
	{
		uint32_t maxInstructions = 0;	// 0: follow the code as far as it goes
		uint32_t maxNops = 0;			// 0: no limit. Else the code is not followed through more NOPs in a row than this: empty memory
		const std::vector<uint8_t>* only = nullptr;	// if set: only instructions at addresses with a nonzero entry are translated
		uint32_t functionSize = 300;	// instructions per WebAssembly function
		bool inlineOps = true;			// false: every instruction is handed to the interpreter
		bool singleStep = false;		// every instruction is a block of its own (tests)
	};

	struct TranslateInfo
	{
		uint32_t instructions = 0;
		uint32_t inlined = 0;
		uint32_t functions = 0;
		uint32_t bytes = 0;
		std::vector<uint32_t> fallbackByInstruction;	// index: dsp56k::Instruction
		std::vector<uint32_t> inlineByInstruction;
	};

	class Engine final : public dsp56k::DebuggerInterface
	{
	public:
		explicit Engine(dsp56k::DSP& _dsp);
		~Engine() override;

		// one instruction, as DSP::execInterpreter runs it, but without running a DO loop to its end
		void step();
		// runs until _stop is set (by a callback of a peripheral)
		void run(const volatile bool& _stop);
		// translates what can be reached from _seeds and replaces the code in use. false: nothing could be made
		bool translate(const std::vector<TWord>& _seeds, const TranslateOptions& _options, TranslateInfo* _info = nullptr);
		void dropCode();

		// addresses the dispatcher had no code for, most often first
		std::vector<TWord> missedAddresses() const;
		std::vector<TWord> executedAddresses() const;
		const std::vector<uint8_t>& volatileWords() const { return m_volatile; }
		void recordExecuted(bool _on) { m_recordExecuted = _on; }
		// from now on, a program word that changes is remembered and left to the interpreter by the next translate()
		void trackVolatile(bool _on) { m_trackVolatile = _on; }

		// one turn of run(): translated code for at most _cap instructions, or one instruction in the interpreter
		void round(uint64_t _cap);
		bool hasCode(TWord _pc) const { return m_active && _pc < m_sizeP && m_pcmap[_pc] != 0; }
		// for tests: the translated code at the PC without the checks of round()
		bool enterForced();
		// for tests: every write to memory, with the area and address it really went to and the value before it
		struct Write { dsp56k::EMemArea area; TWord addr; TWord before; };
		std::vector<Write>* journal = nullptr;

		// The host's turn: called before the first instruction that starts at or after this instruction count, at the
		// place where DSP::execInterpreter calls the debugger's onExec. The hook sets the next count.
		uint64_t hostAt = ~0ull;
		void (*hostHook)(void*) = nullptr;
		void* hostArg = nullptr;

		// how often the instruction at an address went through the interpreter: handed over by translated code, and
		// run by the dispatcher
		const std::vector<uint32_t>& fallbackAt() const { return m_fallbackAt; }
		const std::vector<uint32_t>& interpretedAt() const { return m_interpretedAt; }
		void countFallback(TWord _pc) { if(_pc < m_sizeP) ++m_fallbackAt[_pc]; }
		void resetCounts();
		bool isCovered(TWord _pc) const { return _pc < m_sizeP && m_covered[_pc] != 0; }

		Stats stats;
		const Shared& shared() const { return m_shared; }
		uint32_t missCount(TWord _pc) const { return _pc < m_miss.size() ? m_miss[_pc] : 0; }

		// DebuggerInterface
		void onExec(TWord _addr) override;
		void onProgramMemWrite(TWord _addr) override;
		void onMemoryWrite(dsp56k::EMemArea _area, TWord _addr, TWord _value) override;

		// for the helpers that translated code calls
		void stepBody();
		void post();
		bool mustLeave();
		void pushFrame(uint32_t _stackCount, uint32_t _doPc);
		void popFrame();
		dsp56k::DSP& dsp() { return m_d; }
		Shared m_shared;

	private:
		void interpret(Reason _reason);
		bool enter(uint32_t _entry, uint64_t _budget);
		void invalidate(TWord _addr);
		bool isDo(TWord _pc, TWord _op);

		dsp56k::DSP& m_d;
		uint32_t m_sizeP;

		std::vector<uint32_t> m_pcmap;		// per P word: 0, or function + 1 in the high and block in the low 16 bits
		std::vector<uint8_t> m_covered;		// per P word: part of a translated instruction
		std::vector<uint8_t> m_endsNoCheck;	// per P word: a translated instruction ends here without a loop end check
		std::vector<uint16_t> m_owner;		// per P word: function + 1
		std::vector<std::vector<TWord>> m_entriesOfFunction;
		std::vector<TWord> m_coveredWords;
		std::vector<uint8_t> m_volatile;
		std::vector<uint32_t> m_miss;
		std::vector<uint32_t> m_fallbackAt, m_interpretedAt;
		std::vector<uint8_t> m_executed;
		std::vector<uint32_t> m_kindOp;		// the word isDo() looked at
		std::vector<uint8_t> m_kind;
		bool m_recordExecuted = false;
		bool m_trackVolatile = false;

		int m_tableBase = 0;
		uint32_t m_functions = 0;
		bool m_active = false;
		bool m_invalidated = false;
		void (*m_entryFunc)(dsp56k::DSP*) noexcept = nullptr;
		uint64_t m_entryTarget = 0;

		friend class Translator;
	};

	Engine* currentEngine();
}
