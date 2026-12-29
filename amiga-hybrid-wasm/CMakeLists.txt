cmake_minimum_required(VERSION 3.13)
project(amiga-hybrid-wasm C)

# Amiga hybrid songs (.hyb) in wasm: the player's own 68k core
# amiga-hybrid/core/hy_core.s, the same bytes the Amiga runs, on Musashi's
# 68020 (musashi-host/). src/amiga_hybrid_wasm.c only hosts it: memory, calls,
# Paula's volumes and the output rate. Needs vasmm68k_mot.
# Plan: thoughts/shared/plans/2026-12-23-amiga-hybrid-synth-format.md, step 10
#
#   emcmake cmake -S amiga-hybrid-wasm -B amiga-hybrid-wasm/build && cmake --build amiga-hybrid-wasm/build
set(CMAKE_C_STANDARD 99)
set(CORE_DIR ${CMAKE_SOURCE_DIR}/../amiga-hybrid/core)
set(GEN_DIR ${CMAKE_BINARY_DIR}/gen)
file(MAKE_DIRECTORY ${GEN_DIR})
include(${CMAKE_SOURCE_DIR}/../musashi-host/MusashiHost.cmake)

find_program(VASM vasmm68k_mot PATHS /opt/homebrew/bin NO_CMAKE_FIND_ROOT_PATH REQUIRED)
# Configures again when the core changes, so the assembled bytes are never old.
set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS
    ${CORE_DIR}/hy_core.s ${CORE_DIR}/hy_waves.s ${CORE_DIR}/hy_freeze.s ${CORE_DIR}/hy_mix.s ${CORE_DIR}/hy_vowel.s ${CORE_DIR}/hy_vowel_tab.i ${CORE_DIR}/hy_tables.i ${CORE_DIR}/hy_correction.i)
execute_process(COMMAND ${VASM} -quiet -m68020 -no-opt -Fbin -o ${GEN_DIR}/hy_core.bin ${CORE_DIR}/hy_core.s
    WORKING_DIRECTORY ${CORE_DIR} RESULT_VARIABLE VASM_RESULT)
if(NOT VASM_RESULT EQUAL 0)
    message(FATAL_ERROR "vasm did not assemble hy_core.s")
endif()
file(READ ${GEN_DIR}/hy_core.bin CORE_HEX HEX)
string(REGEX REPLACE "([0-9a-f][0-9a-f])" "0x\\1," CORE_ARRAY ${CORE_HEX})
file(WRITE ${GEN_DIR}/hy_core_bin.h
  "/* generated from amiga-hybrid/core/hy_core.s */\nstatic const unsigned char g_hy_core[] = {${CORE_ARRAY}};\n")

add_executable(AmigaHybrid src/amiga_hybrid_wasm.c)
set_source_files_properties(src/amiga_hybrid_wasm.c PROPERTIES OBJECT_DEPENDS "${CMAKE_SOURCE_DIR}/src/mod_to_hyb.c;${CORE_DIR}/hy_double.c")
target_include_directories(AmigaHybrid PRIVATE ${GEN_DIR} ${CORE_DIR})
musashi_host_add(AmigaHybrid)
# Song, its samples and the work memory share the RAM.
target_compile_definitions(AmigaHybrid PRIVATE AH_RAM_SIZE=0x800000u)

set_target_properties(AmigaHybrid PROPERTIES
    SUFFIX ".js"
    RUNTIME_OUTPUT_DIRECTORY "${CMAKE_SOURCE_DIR}/../public/amiga-hybrid"
)

target_compile_options(AmigaHybrid PRIVATE -O2 -Wall -Wno-unused-variable -Wno-unused-function -Wno-sign-compare)

set(EXPORTED_FUNCS "_malloc,_free,_hy_wasm_check,_hy_wasm_describe,_hy_wasm_decode_cells,_hy_wasm_encode_cell,_hy_wasm_load,_hy_wasm_replace,_hy_wasm_set_mute_mask,_hy_wasm_set_pos,_hy_wasm_seek,_hy_wasm_tracks,_hy_wasm_scope,_hy_wasm_load_counts,_hy_wasm_note_on,_hy_wasm_note_off,_hy_wasm_render,_hy_wasm_order,_hy_wasm_row,_hy_wasm_mix_block,_hy_wasm_volume,_hy_wasm_read_block,_hy_wasm_write_block,_hy_wasm_add_text,_hy_wasm_reshape,_hy_wasm_sample,_hy_wasm_set_sample,_hy_wasm_wavetables,_hy_wasm_set_wavetables,_hy_wasm_from_mod,_hy_wasm_double,_hy_wasm_sum")

target_link_options(AmigaHybrid PRIVATE
    "SHELL:-s MODULARIZE=1" "SHELL:-s INCOMING_MODULE_JS_API=[wasmBinary,wasmMemory,ENVIRONMENT,arguments,canvas,dynamicLibraries,elementPointerLock,instantiateWasm,locateFile,monitorRunDependencies,noExitRuntime,noInitialRun,onAbort,onExit,onRuntimeInitialized,postRun,preInit,preRun,print,printErr,setStatus,statusMessage,stderr,stdin,stdout,thisProgram,wasm,websocket]"
    "SHELL:-s EXPORT_NAME=createAmigaHybrid"
    "SHELL:-s EXPORTED_FUNCTIONS=[${EXPORTED_FUNCS}]"
    "SHELL:-s EXPORTED_RUNTIME_METHODS=[HEAPU8,HEAPF32]"
    "SHELL:-s ALLOW_MEMORY_GROWTH=1"
    "SHELL:-s INITIAL_MEMORY=33554432"
    "SHELL:-s STACK_SIZE=131072"
    "SHELL:-s ENVIRONMENT=node,web,worker"
    "SHELL:-s FILESYSTEM=0"
    "SHELL:-s SINGLE_FILE=0"
    -O2
    --no-entry
)
