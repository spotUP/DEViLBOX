cmake_minimum_required(VERSION 3.15)
project(MoogFiltersWASM VERSION 1.0.0)

# MoogFilters WASM Effect Build
# 6 analog-modeled Moog ladder filter implementations

set(MOOGFILTERS_SOURCES
    MoogFiltersEffect.cpp
)

add_executable(MoogFiltersWASM ${MOOGFILTERS_SOURCES})

target_include_directories(MoogFiltersWASM PRIVATE
    ${CMAKE_CURRENT_SOURCE_DIR}
    ${CMAKE_CURRENT_SOURCE_DIR}/../common
)

set_target_properties(MoogFiltersWASM PROPERTIES
    OUTPUT_NAME "MoogFilters"
    SUFFIX ".js"
    RUNTIME_OUTPUT_DIRECTORY "${CMAKE_SOURCE_DIR}/../public/moogfilters"
)

target_link_options(MoogFiltersWASM PRIVATE
    "SHELL:-s WASM=1"
    "SHELL:-s EXPORT_ES6=0"
    "SHELL:-s MODULARIZE=1" "SHELL:-s INCOMING_MODULE_JS_API=[wasmBinary,wasmMemory,ENVIRONMENT,arguments,canvas,dynamicLibraries,elementPointerLock,instantiateWasm,locateFile,monitorRunDependencies,noExitRuntime,noInitialRun,onAbort,onExit,onRuntimeInitialized,postRun,preInit,preRun,print,printErr,setStatus,statusMessage,stderr,stdin,stdout,thisProgram,wasm,websocket]"
    "SHELL:-s EXPORT_NAME='createMoogFiltersModule'"
    "SHELL:-s ALLOW_MEMORY_GROWTH=0"
    "SHELL:-s INITIAL_MEMORY=4194304"
    "SHELL:-s ENVIRONMENT='web,worker'"
    "SHELL:-s EXPORTED_RUNTIME_METHODS=['ccall','cwrap','setValue','getValue']"
    "SHELL:-s EXPORTED_FUNCTIONS=['_malloc','_free']"
    "SHELL:-s NO_EXIT_RUNTIME=1"
    "SHELL:--bind"
    -O3
)

target_compile_options(MoogFiltersWASM PRIVATE -O3 -std=c++17)
