cmake_minimum_required(VERSION 3.13)
project(Lemus LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

# upstream/: lemus (AGPL-3.0), copied unchanged, see upstream/COMMIT. One module per machine: public/lemus/<id>.js + .wasm.
# -ffp-contract=off in both builds, so the native reference and the wasm run the same arithmetic.
add_compile_options(-O3 -ffp-contract=off)
# decimator.cpp uses std::fill without <algorithm>; Emscripten's library does not bring it in by the way
add_compile_options("SHELL:-include algorithm")
set(UP "${CMAKE_SOURCE_DIR}/upstream/machines")

file(GLOB PROONE_CORE CONFIGURE_DEPENDS "${UP}/proone/core/*.cpp")

function(lemus_machine id)
  if(EMSCRIPTEN)
    add_executable(${id} src/machines/${id}.cpp ${ARGN})
    set_target_properties(${id} PROPERTIES
      RUNTIME_OUTPUT_DIRECTORY "${CMAKE_SOURCE_DIR}/../public/lemus"
      SUFFIX ".js")
    # The ABI functions are EMSCRIPTEN_KEEPALIVE in lemus_abi.h
    target_link_options(${id} PRIVATE
      -O3
      "SHELL:-s MODULARIZE=1"
      "SHELL:-s INCOMING_MODULE_JS_API=[wasmBinary,wasmMemory,ENVIRONMENT,arguments,canvas,dynamicLibraries,elementPointerLock,instantiateWasm,locateFile,monitorRunDependencies,noExitRuntime,noInitialRun,onAbort,onExit,onRuntimeInitialized,postRun,preInit,preRun,print,printErr,setStatus,statusMessage,stderr,stdin,stdout,thisProgram,wasm,websocket]"
      "SHELL:-s EXPORT_NAME=createLemus"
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
  else()
    # Native reference for tools/compare.mjs
    add_executable(${id}-reference tools/reference.cpp src/machines/${id}.cpp ${ARGN})
    set_target_properties(${id}-reference PROPERTIES OUTPUT_NAME ${id}-reference)
    target_include_directories(${id}-reference PRIVATE src)
  endif()
endfunction()

include_directories("${UP}")
lemus_machine(proone ${PROONE_CORE})
