cmake_minimum_required(VERSION 3.10)
# Sony PlayStation SPU WASM Build
# upstream/ holds MAME's spu.cpp, spu_tables.cpp and spureverb.cpp unchanged
# (BSD-3-Clause, pSXAuthor and R. Belmont). compat/ supplies the few MAME types
# they use. PS1SPUSynth.cpp plays notes on the device's real registers.

set(PS1SPU_SOURCES
    PS1SPUSynth.cpp
    upstream/spu.cpp
    upstream/spu_tables.cpp
    upstream/spureverb.cpp
)

add_executable(PS1SPU_WASM ${PS1SPU_SOURCES})

target_include_directories(PS1SPU_WASM BEFORE PRIVATE
    ${CMAKE_CURRENT_SOURCE_DIR}/compat
    ${CMAKE_CURRENT_SOURCE_DIR}/upstream
)

set_source_files_properties(${PS1SPU_SOURCES} PROPERTIES COMPILE_FLAGS
    "-O3 -std=c++17 -Wno-deprecated-declarations -Wno-unused-variable -Wno-sign-compare -DNDEBUG"
)

set_target_properties(PS1SPU_WASM PROPERTIES
    OUTPUT_NAME "PS1SPU"
    SUFFIX ".js"
    RUNTIME_OUTPUT_DIRECTORY "${CMAKE_SOURCE_DIR}/../../../public/mame"
)

target_link_options(PS1SPU_WASM PRIVATE
    "SHELL:-s WASM=1"
    "SHELL:-s EXPORT_ES6=1"
    "SHELL:-s MODULARIZE=1" "SHELL:-s INCOMING_MODULE_JS_API=[wasmBinary,wasmMemory,ENVIRONMENT,arguments,canvas,dynamicLibraries,elementPointerLock,instantiateWasm,locateFile,monitorRunDependencies,noExitRuntime,noInitialRun,onAbort,onExit,onRuntimeInitialized,postRun,preInit,preRun,print,printErr,setStatus,statusMessage,stderr,stdin,stdout,thisProgram,wasm,websocket]"
    "SHELL:-s EXPORT_NAME='createPS1SPUModule'"
    "SHELL:-s ALLOW_MEMORY_GROWTH=1"
    "SHELL:-s ENVIRONMENT='web,worker'"
    "SHELL:-s EXPORTED_RUNTIME_METHODS=['ccall','cwrap','setValue','getValue']"
    "SHELL:-s EXPORTED_FUNCTIONS=['_malloc','_free']"
    "SHELL:-s NO_EXIT_RUNTIME=1"
    "SHELL:--bind"
    "SHELL:-s STACK_SIZE=262144"
    -O3
)
