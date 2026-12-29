cmake_minimum_required(VERSION 3.13)
project(up-rough-ting-wasm C)

# Up Rough Ting in wasm: the portable C of up-rough-ting/core, the same files the Amiga program compiles.
# The sound comes from amiga-hybrid/core/hy_core.s, the bytes the Amiga runs, on Musashi's 68020. Needs vasmm68k_mot (or HY_CORE_BIN, see below).
# Page: up-rough-ting/README.md
#
#   emcmake cmake -S up-rough-ting-wasm -B up-rough-ting-wasm/build && cmake --build up-rough-ting-wasm/build
set(CMAKE_C_STANDARD 99)
set(CORE_DIR ${CMAKE_SOURCE_DIR}/../up-rough-ting/core)
set(HYBRID_DIR ${CMAKE_SOURCE_DIR}/../amiga-hybrid/core)
set(GEN_DIR ${CMAKE_BINARY_DIR}/gen)
file(MAKE_DIRECTORY ${GEN_DIR})
include(${CMAKE_SOURCE_DIR}/../musashi-host/MusashiHost.cmake)

set(HYBRID_FILES hy_core.s hy_waves.s hy_freeze.s hy_mix.s hy_vowel.s hy_vowel_tab.i hy_tables.i hy_correction.i)
# Configures again when the core changes, so the assembled bytes are never old.
foreach(name ${HYBRID_FILES})
    set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS ${HYBRID_DIR}/${name})
endforeach()
# For a machine without vasmm68k_mot: takes the core as bytes that were assembled before, and only while the source is still the one
# they came from. hy_core_from_wasm.mjs takes them out of a built wasm. Off by default: the normal build assembles.
set(HY_CORE_BIN "" CACHE FILEPATH "Assembled hy_core.s to use instead of vasmm68k_mot; empty = assemble")
if(HY_CORE_BIN)
    # Assembled from amiga-hybrid/core at commit 1e5da497f5aca: the length and SHA-256 of the bytes, and the SHA-256 of the source's
    # own SHA-256 sums in the order of HYBRID_FILES. A normal build after a change of the core makes both old.
    set(HY_CORE_BIN_IS 230166 daf9eb7a0796beb23d0c34c3ad74921f52b05370e90ccec0bcd38e9f5d605fb2)
    set(HY_CORE_SOURCE_IS 3476404e6ab8db51d4aca81844c118d89cb1a2c96766e521ee27ccaa796a6588)
    set(SUMS "")
    foreach(name ${HYBRID_FILES})
        file(SHA256 ${HYBRID_DIR}/${name} SUM)
        string(APPEND SUMS ${SUM})
    endforeach()
    string(SHA256 SOURCE_SUM "${SUMS}")
    file(SHA256 ${HY_CORE_BIN} BIN_SUM)
    list(GET HY_CORE_BIN_IS 1 WANTED_SUM)
    if(NOT SOURCE_SUM STREQUAL HY_CORE_SOURCE_IS OR NOT BIN_SUM STREQUAL WANTED_SUM)
        message(FATAL_ERROR "HY_CORE_BIN does not belong to this hy_core.s (source ${SOURCE_SUM}, bytes ${BIN_SUM}): build with vasmm68k_mot")
    endif()
    configure_file(${HY_CORE_BIN} ${GEN_DIR}/hy_core.bin COPYONLY)
else()
    find_program(VASM vasmm68k_mot PATHS /opt/homebrew/bin NO_CMAKE_FIND_ROOT_PATH REQUIRED)
    execute_process(COMMAND ${VASM} -quiet -m68020 -no-opt -Fbin -o ${GEN_DIR}/hy_core.bin ${HYBRID_DIR}/hy_core.s
        WORKING_DIRECTORY ${HYBRID_DIR} RESULT_VARIABLE VASM_RESULT)
    if(NOT VASM_RESULT EQUAL 0)
        message(FATAL_ERROR "vasm did not assemble hy_core.s")
    endif()
endif()
file(READ ${GEN_DIR}/hy_core.bin CORE_HEX HEX)
string(REGEX REPLACE "([0-9a-f][0-9a-f])" "0x\\1," CORE_ARRAY ${CORE_HEX})
file(WRITE ${GEN_DIR}/hy_core_bin.h
  "/* generated from amiga-hybrid/core/hy_core.s */\nstatic const unsigned char g_hy_core[] = {${CORE_ARRAY}};\n")

add_executable(UpRoughTing src/up_rough_ting_wasm.c src/up_rough_ting_play.c src/up_rough_ting_voice.c ${CORE_DIR}/ur_kit.c ${CORE_DIR}/ur_fx.c ${CORE_DIR}/ur_live.c ${CORE_DIR}/ur_punch.c ${CORE_DIR}/ur_voice.c ${CORE_DIR}/ur_pack.c ${CORE_DIR}/ur_song_kit.c ${CORE_DIR}/tinfl.c)
target_include_directories(UpRoughTing PRIVATE ${CORE_DIR} ${GEN_DIR})
musashi_host_add(UpRoughTing)
# The kit is in the 68k's 2 MB, its samples are on the heap behind them, which grows with the kit (AH_HEAP_READS). That hides the
# custom chips and the CIAs from byte reads; this core never touches them. How much samples can take is written once, in the page.
set(KIT_TS ${CMAKE_SOURCE_DIR}/../src/engine/upRoughTing/upRoughTingKit.ts)
set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS ${KIT_TS})
file(STRINGS ${KIT_TS} TING_ROOM REGEX "^export const TING_ROOM = [0-9]+;$")
string(REGEX REPLACE "[^0-9]" "" TING_ROOM "${TING_ROOM}")
if(NOT TING_ROOM)
    message(FATAL_ERROR "no TING_ROOM in upRoughTingKit.ts")
endif()
target_compile_definitions(UpRoughTing PRIVATE AH_HEAP_READS TING_ROOM=${TING_ROOM}u)
set(UP_ROUGH_TING_OUT ${CMAKE_SOURCE_DIR}/../public/up-rough-ting CACHE PATH "Where the page's two files go")
set_target_properties(UpRoughTing PROPERTIES
    SUFFIX ".js"
    RUNTIME_OUTPUT_DIRECTORY "${UP_ROUGH_TING_OUT}"
)
target_compile_options(UpRoughTing PRIVATE -O2 -Wall)

set(EXPORTED_FUNCS "_malloc,_free,_ur_wasm_live,_ur_wasm_live_window,_ur_wasm_live_state,_ur_wasm_punch,_ur_wasm_pressure,_ur_wasm_modulation,_ur_wasm_bend,_ur_wasm_sustain,_ur_wasm_pack_open,_ur_wasm_pack_read,_ur_wasm_pack_close,_ur_wasm_kit_file,_ur_wasm_kit_length,_ur_wasm_kit_notices,_ur_wasm_start,_ur_wasm_set,_ur_wasm_load,_ur_wasm_clear,_ur_wasm_note_on,_ur_wasm_note_off,_ur_wasm_song_on,_ur_wasm_song_key_on,_ur_wasm_keys_on,_ur_wasm_keys_off,_ur_wasm_sounding,_ur_wasm_key_on,_ur_wasm_key_off,_ur_wasm_clock,_ur_wasm_song_stop,_ur_wasm_waiting,_ur_wasm_all_off,_ur_wasm_render,_ur_wasm_voice_presets,_ur_wasm_voice_start,_ur_wasm_voice_table,_ur_wasm_voice_apply,_ur_wasm_voice_sample,_ur_wasm_voice_trigger,_ur_wasm_voice_playing,_ur_wasm_voice_render")

target_link_options(UpRoughTing PRIVATE
    "SHELL:-s MODULARIZE=1"
    # emcc 7 takes only what is named here from the caller
    "SHELL:-s INCOMING_MODULE_JS_API=[wasmBinary,print,printErr]"
    "SHELL:-s EXPORT_NAME=createUpRoughTing"
    "SHELL:-s EXPORTED_FUNCTIONS=[${EXPORTED_FUNCS}]"
    "SHELL:-s EXPORTED_RUNTIME_METHODS=[HEAPU8,HEAPF32,UTF8ToString]"
    "SHELL:-s ALLOW_MEMORY_GROWTH=1"
    "SHELL:-s INITIAL_MEMORY=8388608"
    "SHELL:-s STACK_SIZE=131072"
    "SHELL:-s ENVIRONMENT=web,worker"
    "SHELL:-s FILESYSTEM=0"
    -O2
    --no-entry
)
