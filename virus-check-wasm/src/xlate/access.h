// Upstream's DSP with its private members open. The translator mirrors the interpreter's state exactly, down to
// the lazily updated condition codes and the instruction counter, and upstream is not to be changed for it.
// The standard headers come first, so that only upstream's own classes are opened.
#pragma once

#include <algorithm>
#include <array>
#include <atomic>
#include <cassert>
#include <cstdint>
#include <cstring>
#include <functional>
#include <map>
#include <memory>
#include <mutex>
#include <set>
#include <sstream>
#include <string>
#include <thread>
#include <vector>
#include <condition_variable>
#include <list>
#include <deque>
#include <iostream>
#include <iomanip>
#include <fstream>
#include <unordered_map>
#include <unordered_set>
#include <type_traits>

#define private public
#define protected public
#include "dsp56kEmu/dsp.h"
#include "dsp56kEmu/memory.h"
#include "dsp56kEmu/peripherals.h"
#undef private
#undef protected

namespace dsp56k
{
	void dspExecNop(DSP*) noexcept;
	void dspExecInterrupts(DSP* _dsp) noexcept;
	void dspExecDefaultPreventInterrupt(DSP* _dsp) noexcept;
}
