cmake_minimum_required(VERSION 3.13)
project(RetroDX7 LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

# upstream/: dx7Lib of retromulator (GPL-3.0), see upstream/COMMIT. No firmware and no factory voice is part of it.
file(GLOB CORE CONFIGURE_DEPENDS upstream/dx7Lib/clean/*.cpp)
add_executable(RetroDX7 src/retrodx7_bridge.cpp ${CORE})
target_include_directories(RetroDX7 PRIVATE upstream/dx7Lib upstream)
# OPS.h sums the sixteen voices with SSE2 intrinsics, which Emscripten maps to wasm SIMD
target_compile_options(RetroDX7 PRIVATE -O3 -msimd128 -msse2 -ffp-contract=off -fno-exceptions -fno-rtti)
set_target_properties(RetroDX7 PROPERTIES RUNTIME_OUTPUT_DIRECTORY "${CMAKE_SOURCE_DIR}/../public/retrodx7" SUFFIX ".js")
target_link_options(RetroDX7 PRIVATE
  -O3
  "SHELL:-s MODULARIZE=1"
  "SHELL:-s INCOMING_MODULE_JS_API=[wasmBinary,wasmMemory,ENVIRONMENT,arguments,canvas,dynamicLibraries,elementPointerLock,instantiateWasm,locateFile,monitorRunDependencies,noExitRuntime,noInitialRun,onAbort,onExit,onRuntimeInitialized,postRun,preInit,preRun,print,printErr,setStatus,statusMessage,stderr,stdin,stdout,thisProgram,wasm,websocket]"
  "SHELL:-s EXPORT_NAME=createRetroDX7"
  "SHELL:-s EXPORTED_FUNCTIONS=[_malloc,_free]"
  "SHELL:-s EXPORTED_RUNTIME_METHODS=[HEAPF32,HEAPU8,wasmMemory,UTF8ToString]"
  "SHELL:-s FILESYSTEM=0"
  "SHELL:-s ALLOW_MEMORY_GROWTH=1"
  "SHELL:-s INITIAL_MEMORY=8388608"
  "SHELL:-s STACK_SIZE=262144"
  "SHELL:-s ENVIRONMENT=web,worker"
  "SHELL:-s SINGLE_FILE=0"
  "SHELL:-s WASM=1"
  --no-entry)
