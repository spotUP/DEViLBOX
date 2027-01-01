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

	// switches for measuring scripts, all 0 in normal use
	extern int g_tune[8];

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
		ReasonInside,			// inside a translated block, where the dispatcher cannot enter it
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
		uint64_t ports = 0;						// calls of the interrupt function from translated code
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
		bool entryEverywhere = false;	// every seed starts a block, so the dispatcher can enter at each of them
		uint32_t blockSize = 12;		// instructions in a block at most
		std::vector<TWord> leaders;		// addresses that start a block whatever the code looks like
		// A second translation with one instruction per block, entered where the dispatcher comes back inside a block:
		// for every instruction that does not start a block, or for those with a nonzero entry in stepFor
		bool stepAll = false;
		const std::vector<uint8_t>* stepFor = nullptr;
	};

	struct TranslateInfo
	{
		uint32_t instructions = 0;
		uint32_t inlined = 0;
		uint32_t again = 0;				// instructions with a second translation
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
		bool isCovered(TWord _pc) const { return _pc < m_sizeP && (m_covered[_pc] & 1) != 0; }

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
		uint32_t portFromCode(int32_t _remaining, int32_t _cycles);
		// where translated code came back to the dispatcher inside a block at least _min times: for TranslateOptions::leaders
		std::vector<TWord> insideAddresses(uint32_t _min) const;
		// per P word, not 0: worth a second translation (TranslateOptions::stepFor). Grows with what the dispatcher saw
		const std::vector<uint8_t>& stepWanted(uint32_t _min);
		bool oddAddressing() const;
		void pushFrame(uint32_t _stackCount, uint32_t _doPc);
		void popFrame();
		dsp56k::DSP& dsp() { return m_d; }
		Shared m_shared;

	private:
		void interpret(Reason _reason);
		void interpretBody(Reason _reason);
		uint32_t port();
		bool enter(uint32_t _entry, uint64_t _budget, uint64_t _cap);
		void invalidate(TWord _addr);
		bool isDo(TWord _pc, TWord _op);

		dsp56k::DSP& m_d;
		uint32_t m_sizeP;

		std::vector<uint32_t> m_pcmap;		// per P word: 0, or function + 1 in the high and block in the low 16 bits
		std::vector<uint8_t> m_covered;		// per P word: 1 part of a translated instruction, 2 ran in the interpreter or follows a word that did
		std::vector<uint8_t> m_endsNoCheck;	// per P word: a translated instruction ends here without a loop end check
		std::vector<uint16_t> m_owner;		// per P word: function + 1
		std::vector<uint16_t> m_ownerAgain;	// per P word: function + 1 of the second translation, 0 without one
		std::vector<uint8_t> m_stepWanted;	// per P word: the dispatcher came back to this word inside a block often enough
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
		bool m_portDone = false;		// port() ran the peripherals and left the instruction after them to the dispatcher
		bool m_fromCode = false;		// the last thing that ran was translated code
		uint64_t m_capEnd = 0;			// instruction count at which round() has to return
		std::vector<uint32_t> m_inside;	// per P word: how often translated code came back to the dispatcher at this word inside a block
		std::vector<uint32_t> m_insideAll;	// per P word: how often the dispatcher interpreted this word inside a block
		bool m_afterRti = false;		// the last interpreted instruction was an RTI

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
