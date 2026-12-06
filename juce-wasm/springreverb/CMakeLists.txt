cmake_minimum_required(VERSION 3.15)
project(SpringReverbWASM VERSION 1.0.0)

# Spring Reverb WASM Effect Build
# Built from scratch for DEViLBOX - classic dub spring tank

set(SPRINGREVERB_SOURCES
    SpringReverbEffect.cpp
)

add_executable(SpringReverbWASM ${SPRINGREVERB_SOURCES})

target_include_directories(SpringReverbWASM PRIVATE
    ${CMAKE_CURRENT_SOURCE_DIR}
    ${CMAKE_CURRENT_SOURCE_DIR}/../common
)

set_target_properties(SpringReverbWASM PROPERTIES
    OUTPUT_NAME "SpringReverb"
    SUFFIX ".js"
    RUNTIME_OUTPUT_DIRECTORY "${CMAKE_SOURCE_DIR}/../public/springreverb"
)

target_link_options(SpringReverbWASM PRIVATE
    "SHELL:-s WASM=1"
    "SHELL:-s EXPORT_ES6=0"
    "SHELL:-s MODULARIZE=1" "SHELL:-s INCOMING_MODULE_JS_API=[wasmBinary,wasmMemory,ENVIRONMENT,arguments,canvas,dynamicLibraries,elementPointerLock,instantiateWasm,locateFile,monitorRunDependencies,noExitRuntime,noInitialRun,onAbort,onExit,onRuntimeInitialized,postRun,preInit,preRun,print,printErr,setStatus,statusMessage,stderr,stdin,stdout,thisProgram,wasm,websocket]"
    "SHELL:-s EXPORT_NAME='createSpringReverbModule'"
    # Shared module pattern: one WASM instance hosts every SpringReverbEffect C++
    # object across the whole app (all drumpads + effect slots). Each instance
    # carries ~324 KB of state (apBuf[4][8192] + combBuf[6][8192]). Growth is
    # enabled so the heap expands as the drumpad/effect graph loads instances
    # at startup, capped so we can't runaway-leak if something goes wrong.
    "SHELL:-s ALLOW_MEMORY_GROWTH=1"
    "SHELL:-s INITIAL_MEMORY=16777216"
    "SHELL:-s MAXIMUM_MEMORY=134217728"
    "SHELL:-s ENVIRONMENT='web,worker'"
    "SHELL:-s EXPORTED_RUNTIME_METHODS=['ccall','cwrap','setValue','getValue']"
    "SHELL:-s EXPORTED_FUNCTIONS=['_malloc','_free']"
    "SHELL:-s NO_EXIT_RUNTIME=1"
    "SHELL:--bind"
    -O3
)

target_compile_options(SpringReverbWASM PRIVATE -O3 -std=c++17)
