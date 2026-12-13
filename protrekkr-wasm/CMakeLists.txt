cmake_minimum_required(VERSION 3.16)
project(protrekkr-wasm CXX)

# ProTrekkr / NoiseTrekker replayer (see PROVENANCE.md). Two builds of the same code:
# ProTrekkr for the AudioWorklet, ProTrekkrGrid (ES module) for the import and tests.
set(OUTPUT_DIR "${CMAKE_SOURCE_DIR}/../public/protrekkr")
set(P ${CMAKE_SOURCE_DIR}/protrekkr)

add_library(ptk OBJECT
    ${P}/editors/patterns_blocks.cpp
    ${P}/files/303s.cpp
    ${P}/files/files.cpp
    ${P}/files/reverbs.cpp
    ${P}/files/synths.cpp
    ${P}/replay/replay.cpp
    ${P}/replay/samples_unpack.cpp
    ${P}/replay/spline.cpp
    ${P}/replay/synth.cpp
    ${P}/replay/tb_303.cpp
    ${P}/replay/wavpack.cpp
    bbmp/ptk_engine.cpp
    ptk_shim.cpp
)
set_source_files_properties(${P}/replay/wavpack.cpp PROPERTIES COMPILE_DEFINITIONS __GCC__)
target_include_directories(ptk PRIVATE ${P} bbmp/ptk_win bbmp)
target_compile_definitions(ptk PRIVATE
    __STAND_ALONE__ __WINAMP__ DEVILBOX_SAVE __REPLAYER__ __MP3_CODEC__ __GSM_CODEC__ __AT3_CODEC__)
target_compile_options(ptk PRIVATE -O2 -std=gnu++17 -w -sUSE_ZLIB=1)

set(LINK_COMMON
    -O2
    "SHELL:-s MODULARIZE=1"
    "SHELL:-s INCOMING_MODULE_JS_API=[wasmBinary,locateFile,instantiateWasm,print,printErr,onAbort]"
    "SHELL:-s EXPORTED_FUNCTIONS=['_malloc','_free']"
    "SHELL:-s EXPORTED_RUNTIME_METHODS=['HEAPU8','HEAP32','HEAPF32','UTF8ToString','wasmMemory']"
    "SHELL:-s ALLOW_MEMORY_GROWTH=1"
    "SHELL:-s INITIAL_MEMORY=67108864"
    "SHELL:-s STACK_SIZE=1048576"
    "SHELL:-s NO_EXIT_RUNTIME=1"
    "SHELL:-s USE_ZLIB=1"
)

file(WRITE ${CMAKE_BINARY_DIR}/empty.cpp "")
foreach(tgt ProTrekkr ProTrekkrGrid)
    add_executable(${tgt} ${CMAKE_BINARY_DIR}/empty.cpp $<TARGET_OBJECTS:ptk>)
    set_target_properties(${tgt} PROPERTIES RUNTIME_OUTPUT_DIRECTORY "${OUTPUT_DIR}" SUFFIX ".js")
    target_link_options(${tgt} PRIVATE ${LINK_COMMON})
endforeach()
target_link_options(ProTrekkr PRIVATE
    "SHELL:-s EXPORT_NAME='createProTrekkr'" "SHELL:-s ENVIRONMENT='web,worker'")
target_link_options(ProTrekkrGrid PRIVATE
    "SHELL:-s EXPORT_ES6=1" "SHELL:-s EXPORT_NAME='createProTrekkrGrid'"
    "SHELL:-s ENVIRONMENT='web,worker,node'")
