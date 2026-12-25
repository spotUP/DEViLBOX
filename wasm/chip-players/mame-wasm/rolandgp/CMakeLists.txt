cmake_minimum_required(VERSION 3.10)
# Roland TC6116 "GP" WASM Build
# upstream/ holds Nuked-SC55's pcm.cpp and pcm.h unchanged (GPL-2.0-or-later, nukeykt,
# github.com/nukeykt/Nuked-SC55 @ 0410d614). compat/ supplies the few names they use.
# RolandGPSynth.cpp plays notes on the chip's real registers.

set(ROLANDGP_SOURCES
    RolandGPSynth.cpp
    upstream/pcm.cpp
)

add_executable(RolandGP_WASM ${ROLANDGP_SOURCES})

target_include_directories(RolandGP_WASM BEFORE PRIVATE
    ${CMAKE_CURRENT_SOURCE_DIR}/compat
    ${CMAKE_CURRENT_SOURCE_DIR}/upstream
)

set_source_files_properties(${ROLANDGP_SOURCES} PROPERTIES COMPILE_FLAGS
    "-O3 -std=c++17 -Wno-deprecated-declarations -Wno-unused-variable -Wno-sign-compare -DNDEBUG"
)

set_target_properties(RolandGP_WASM PROPERTIES
    OUTPUT_NAME "RolandGP"
    SUFFIX ".js"
    RUNTIME_OUTPUT_DIRECTORY "${CMAKE_SOURCE_DIR}/../../../public/mame"
)

target_link_options(RolandGP_WASM PRIVATE
    "SHELL:-s WASM=1"
    "SHELL:-s EXPORT_ES6=1"
    "SHELL:-s MODULARIZE=1" "SHELL:-s INCOMING_MODULE_JS_API=[wasmBinary,wasmMemory,ENVIRONMENT,arguments,canvas,dynamicLibraries,elementPointerLock,instantiateWasm,locateFile,monitorRunDependencies,noExitRuntime,noInitialRun,onAbort,onExit,onRuntimeInitialized,postRun,preInit,preRun,print,printErr,setStatus,statusMessage,stderr,stdin,stdout,thisProgram,wasm,websocket]"
    "SHELL:-s EXPORT_NAME='createRolandGPModule'"
    "SHELL:-s INITIAL_MEMORY=33554432"
    "SHELL:-s ALLOW_MEMORY_GROWTH=1"
    "SHELL:-s ENVIRONMENT='web,worker'"
    "SHELL:-s EXPORTED_RUNTIME_METHODS=['ccall','cwrap','setValue','getValue']"
    "SHELL:-s EXPORTED_FUNCTIONS=['_malloc','_free']"
    "SHELL:-s NO_EXIT_RUNTIME=1"
    "SHELL:--bind"
    "SHELL:-s STACK_SIZE=262144"
    -O3
)
