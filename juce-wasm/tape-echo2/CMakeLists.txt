cmake_minimum_required(VERSION 3.15)
project(TapeEcho2WASM VERSION 1.0.0)

# Tape Echo 2 WASM Effect Build
# Vendored DSP: ported/ from https://github.com/athousanddetails/schwung-tape-echo2
# (Dusk Audio Tape Echo 2, GPL-3.0, see LICENSE).

set(TAPEECHO2_SOURCES
    TapeEcho2Effect.cpp
    ported/core/TapeEchoDSP.cpp
)

add_executable(TapeEcho2WASM ${TAPEECHO2_SOURCES})

target_include_directories(TapeEcho2WASM PRIVATE
    ${CMAKE_CURRENT_SOURCE_DIR}
    ${CMAKE_CURRENT_SOURCE_DIR}/ported
    ${CMAKE_CURRENT_SOURCE_DIR}/ported/core
    ${CMAKE_CURRENT_SOURCE_DIR}/ported/shared-dpf/dsp
    ${CMAKE_CURRENT_SOURCE_DIR}/../common
)

set_target_properties(TapeEcho2WASM PROPERTIES
    OUTPUT_NAME "TapeEcho2"
    SUFFIX ".js"
    RUNTIME_OUTPUT_DIRECTORY "${CMAKE_CURRENT_SOURCE_DIR}/../../public/tape-echo2"
)

target_link_options(TapeEcho2WASM PRIVATE
    "SHELL:-s WASM=1"
    "SHELL:-s EXPORT_ES6=0"
    "SHELL:-s MODULARIZE=1"
    "SHELL:-s EXPORT_NAME='createTapeEcho2Module'"
    # Shared module: one WASM instance hosts every TapeEcho2Effect (dub bus +
    # insert slots). Each instance holds ~1.5 s of tape per head path at the
    # context rate, so growth is on and capped.
    "SHELL:-s ALLOW_MEMORY_GROWTH=1"
    "SHELL:-s INITIAL_MEMORY=16777216"
    "SHELL:-s MAXIMUM_MEMORY=134217728"
    "SHELL:-s ENVIRONMENT='web,worker'"
    "SHELL:-s EXPORTED_RUNTIME_METHODS=['ccall','cwrap','setValue','getValue']"
    "SHELL:-s EXPORTED_FUNCTIONS=['_malloc','_free']"
    "SHELL:-s NO_EXIT_RUNTIME=1"
    # Emscripten 7 no longer reads Module.wasmBinary by default; the worklet
    # cannot fetch, so the binary it posts must be accepted.
    "SHELL:-s INCOMING_MODULE_JS_API=['wasmBinary']"
    "SHELL:--bind"
    -O3
)

target_compile_options(TapeEcho2WASM PRIVATE -O3 -std=c++17)
