cmake_minimum_required(VERSION 3.16)
project(VirusTranslatorTest LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

# The proof of the translator (../src/xlate): a Node program with upstream's DSP56300 emulator, its unit tests and
# the translator. Every instruction runs in upstream's interpreter and as translated WebAssembly, and the state
# of the DSP after both is compared bit for bit. No ROM or firmware is involved: the programs are upstream's unit
# test cases and made-up ones.
#
#   emcmake cmake <this folder> -DUP=<retromulator>/source -DCMAKE_BUILD_TYPE=Release && make xlate-test
#   node xlate-test.cjs unit                      upstream's unit tests
#   node xlate-test.cjs random inline 300 <seed>  300 random cases of every instruction form
#   (second argument "fallback": nothing is translated inline, which tests the runtime alone)
set(UP ${CMAKE_SOURCE_DIR}/../../third-party/retromulator/source CACHE PATH "source/ of retromulator at the commit in UPSTREAM")
set(DSP ${UP}/dsp56300/source)

file(GLOB EMU ${DSP}/dsp56kEmu/*.cpp)
list(FILTER EMU EXCLUDE REGEX "optimizertests|assemblertest|jitunittests|interpreterunittests")
file(GLOB BASE ${DSP}/dsp56kBase/*.cpp)
list(FILTER BASE EXCLUDE REGEX "_test")
file(GLOB_RECURSE ASMJIT ${DSP}/asmjit/src/*.cpp)

set(FLAGS -O2 -w -fwasm-exceptions -fconstexpr-steps=100000000 "-D__builtin___clear_cache(a,b)=((void)0)")
set(DEFS ASMJIT_STATIC DSP56K_FORCE_INTERPRETER=1 DSP56300_DEBUGGER=1)

add_library(upstream STATIC ${EMU} ${BASE} ${ASMJIT})
target_include_directories(upstream PUBLIC ${UP} ${DSP} ${DSP}/asmjit/src ${CMAKE_SOURCE_DIR}/../shim)
target_compile_definitions(upstream PUBLIC ${DEFS})
target_compile_options(upstream PUBLIC ${FLAGS})
set_source_files_properties(${DSP}/dsp56kBase/threadtools.cpp PROPERTIES COMPILE_OPTIONS "-include;${CMAKE_SOURCE_DIR}/../shim/shim.h")

find_package(Python3 REQUIRED COMPONENTS Interpreter)
execute_process(COMMAND ${Python3_EXECUTABLE} ${CMAKE_SOURCE_DIR}/list-tests.py ${DSP}/dsp56kEmu/unittests.cpp ${CMAKE_BINARY_DIR}/tests.inc
  RESULT_VARIABLE LISTED)
if(NOT LISTED EQUAL 0)
  message(FATAL_ERROR "could not list upstream's unit tests")
endif()

add_executable(xlate-test
  main.cpp
  ../src/xlate/engine.cpp
  ../src/xlate/translator.cpp
  ../src/xlate/ops.cpp)
target_include_directories(xlate-test PRIVATE ../src/xlate ${CMAKE_BINARY_DIR})
target_link_libraries(xlate-test PRIVATE upstream)
set_target_properties(xlate-test PROPERTIES SUFFIX ".cjs")
target_link_options(xlate-test PRIVATE
  -O2 -fwasm-exceptions --profiling-funcs
  "SHELL:-s ALLOW_MEMORY_GROWTH=1"
  "SHELL:-s ALLOW_TABLE_GROWTH=1"
  "SHELL:-s INITIAL_MEMORY=268435456"
  "SHELL:-s STACK_SIZE=8388608"
  "SHELL:-s ENVIRONMENT=node"
  "SHELL:-s EXIT_RUNTIME=1")
