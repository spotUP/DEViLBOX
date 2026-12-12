// DEViLBOX adapter: what bbmp_adlib_shim.cpp records of one run of an engine.
#pragma once

#include <cstdint>
#include <map>
#include <string>
#include <vector>

#include "adlib/common.h"

namespace adlib {

struct Capture {
  static constexpr uint16_t kInit = 0xFFFF;   // a chip init() among the writes
  std::vector<uint16_t> reg;                  // chip << 8 | register, or kInit
  std::vector<uint8_t> val;
  uint32_t pre = 0;                           // writes before the first tick
  std::vector<uint32_t> tickEnd;              // end of each tick's writes
  double hz = 0;
  Info info;
  std::string error;
};

Capture& capture();
// readFile() serves these paths; the engines never touch a file system.
std::map<std::string, std::vector<uint8_t>>& memoryFiles();

}  // namespace adlib
