cmake_minimum_required(VERSION 3.16)
project(VirusCheck LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

# The measuring tool behind /virus-check.html: the Virus A/B/C side of retromulator (GPL-3.0, see UPSTREAM)
# with its DSP56300 emulator as an interpreter, on one thread. No ROM, firmware or preset is part of this build:
# the user's own file is handed in at run time and stays in the browser.
# The source is not copied into this repository: it is a clone of upstream at the commit named in UPSTREAM, in
# third-party/retromulator (not tracked), where the other retromulator builds of this repository look for it too.
set(UP ${CMAKE_SOURCE_DIR}/../third-party/retromulator/source CACHE PATH "source/ of retromulator at the commit in UPSTREAM")
set(DSP ${UP}/dsp56300/source)

file(GLOB EMU ${DSP}/dsp56kEmu/*.cpp)
list(FILTER EMU EXCLUDE REGEX "unittests|optimizertests|assemblertest")
file(GLOB BASE ${DSP}/dsp56kBase/*.cpp)
list(FILTER BASE EXCLUDE REGEX "_test")
file(GLOB_RECURSE ASMJIT ${DSP}/asmjit/src/*.cpp)

set(VIRUS
  ${UP}/virusLib/deviceModel.cpp
  ${UP}/virusLib/dspSingle.cpp
  ${UP}/virusLib/hdi08List.cpp
  ${UP}/virusLib/hdi08MidiQueue.cpp
  ${UP}/virusLib/hdi08Queue.cpp
  ${UP}/virusLib/hdi08TxParser.cpp
  ${UP}/virusLib/microcontroller.cpp
  ${UP}/virusLib/microcontrollerTypes.cpp
  ${UP}/virusLib/romfile.cpp
  ${UP}/virusLib/unpacker.cpp)

add_executable(VirusCheck src/bridge.cpp src/compare.cpp src/xlate/engine.cpp src/xlate/translator.cpp src/xlate/ops.cpp
  ${VIRUS} ${EMU} ${BASE} ${ASMJIT})
target_include_directories(VirusCheck PRIVATE ${UP} ${DSP} ${DSP}/asmjit/src shim src/xlate)
# DSP56300_DEBUGGER switches on the two hooks the counts come from (onExec, onProgramMemWrite); the interpreter is
# forced because a browser cannot run the x64 or ARM code of the JIT.
target_compile_definitions(VirusCheck PRIVATE ASMJIT_STATIC DSP56K_FORCE_INTERPRETER=1 DSP56300_DEBUGGER=1)
target_compile_options(VirusCheck PRIVATE -O3 -w -flto -fwasm-exceptions -fconstexpr-steps=100000000
  "-D__builtin___clear_cache(a,b)=((void)0)")
# dspSingle.cpp would pull in upstream's debugger window with the hooks on
set_source_files_properties(${UP}/virusLib/dspSingle.cpp PROPERTIES COMPILE_OPTIONS "-UDSP56300_DEBUGGER;-DDSP56300_DEBUGGER=0")
set_source_files_properties(${DSP}/dsp56kBase/threadtools.cpp PROPERTIES COMPILE_OPTIONS "-include;${CMAKE_SOURCE_DIR}/shim/shim.h")
# For profiling: -DVC_OUT=<folder outside the repository> -DVC_LINK_EXTRA=--profiling-funcs keeps the function names
set(VC_OUT "${CMAKE_SOURCE_DIR}/../public/virus-check" CACHE PATH "where VirusCheck.js and .wasm go")
set(VC_LINK_EXTRA "" CACHE STRING "one more link option")
set_target_properties(VirusCheck PROPERTIES RUNTIME_OUTPUT_DIRECTORY "${VC_OUT}" SUFFIX ".js")
target_link_options(VirusCheck PRIVATE
  -O3 -flto -fwasm-exceptions
  "SHELL:-s MODULARIZE=1"
  "SHELL:-s EXPORT_NAME=createVirusCheck"
  "SHELL:-s EXPORTED_FUNCTIONS=[_malloc,_free]"
  "SHELL:-s EXPORTED_RUNTIME_METHODS=[HEAPU8,UTF8ToString]"
  "SHELL:-s ALLOW_MEMORY_GROWTH=1"
  "SHELL:-s ALLOW_TABLE_GROWTH=1"
  "SHELL:-s INITIAL_MEMORY=67108864"
  "SHELL:-s STACK_SIZE=4194304"
  "SHELL:-s ENVIRONMENT=web,worker"
  "SHELL:-s FILESYSTEM=0"
  ${VC_LINK_EXTRA}
  --no-entry)
