cmake_minimum_required(VERSION 3.13)
project(OberheimDMX LANGUAGES C CXX)

# The Oberheim DMX, ported from MAME's driver (BSD-3-Clause, see src/voice_card.h and src/dmx_machine.h). The Z80 is the
# core of aylet (GPL-2.0-or-later), used in place from third-party/aylet-0.5. No ROM of the unit is part of it.
#   emcmake cmake -S dmx-wasm -B <build folder> -DCMAKE_BUILD_TYPE=Release && cmake --build <build folder>
set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

add_executable(OberheimDMX src/dmx_bridge.cpp src/z80_core.c)
target_include_directories(OberheimDMX PRIVATE ${CMAKE_SOURCE_DIR}/../third-party/aylet-0.5)
target_compile_options(OberheimDMX PRIVATE -O3 -msimd128 -ffp-contract=off -fno-exceptions)
set_target_properties(OberheimDMX PROPERTIES RUNTIME_OUTPUT_DIRECTORY "${CMAKE_SOURCE_DIR}/../public/oberheim-dmx" SUFFIX ".js")
target_link_options(OberheimDMX PRIVATE
  -O3
  "SHELL:-s MODULARIZE=1"
  "SHELL:-s INCOMING_MODULE_JS_API=[wasmBinary,wasmMemory,ENVIRONMENT,arguments,canvas,dynamicLibraries,elementPointerLock,instantiateWasm,locateFile,monitorRunDependencies,noExitRuntime,noInitialRun,onAbort,onExit,onRuntimeInitialized,postRun,preInit,preRun,print,printErr,setStatus,statusMessage,stderr,stdin,stdout,thisProgram,wasm,websocket]"
  "SHELL:-s EXPORT_NAME=createOberheimDMX"
  "SHELL:-s EXPORTED_FUNCTIONS=[_malloc,_free]"
  "SHELL:-s EXPORTED_RUNTIME_METHODS=[HEAPF32,HEAPU8,wasmMemory]"
  "SHELL:-s FILESYSTEM=0"
  "SHELL:-s ALLOW_MEMORY_GROWTH=1"
  "SHELL:-s INITIAL_MEMORY=2097152"
  "SHELL:-s ENVIRONMENT=web,worker"
  "SHELL:-s SINGLE_FILE=0"
  "SHELL:-s WASM=1"
  --no-entry)
