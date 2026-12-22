cmake_minimum_required(VERSION 3.13)
project(Pumatracker C)

# Without a build type the sources compile at -O0: the -O flag below reaches only the link step.
if(NOT CMAKE_BUILD_TYPE)
  set(CMAKE_BUILD_TYPE Release)
endif()
# One software Paula for every replayer (never a local copy).
set(PAULA_RUNTIME_DIR "${CMAKE_CURRENT_SOURCE_DIR}/../tools/asm68k-to-c/runtime")

set(CMAKE_C_STANDARD 99)
set(OUTPUT_NAME "Pumatracker")
set(OUTPUT_DIR  "${CMAKE_SOURCE_DIR}/../public/pumatracker")
file(MAKE_DIRECTORY ${OUTPUT_DIR})

add_executable(${OUTPUT_NAME}
    src/pumatracker/pumatracker.c
    src/pumatracker/pumatracker_wrapper.c
    ${PAULA_RUNTIME_DIR}/paula_soft.c
)

target_include_directories(${OUTPUT_NAME} PRIVATE src/pumatracker ${PAULA_RUNTIME_DIR})
target_link_libraries(${OUTPUT_NAME} m)

if(EMSCRIPTEN)
    set(EXPORTED_FUNCTIONS
        "_malloc" "_free"
        "_player_init" "_player_load" "_player_render" "_player_stop"
        "_player_set_sample_rate"
        "_player_is_finished" "_player_get_subsong_count" "_player_set_subsong"
        "_player_get_title" "_player_detect_duration"
        "_player_get_channel_levels" "_player_get_note_start_counts" "_player_set_channel_gain"
        "_player_get_num_patterns" "_player_get_cell" "_player_set_cell"
        "_player_note_on" "_player_note_off" "_player_get_position"
    )
    string(JOIN "," EXPORT_STR ${EXPORTED_FUNCTIONS})
    target_link_options(${OUTPUT_NAME} PRIVATE
        -sEXPORTED_FUNCTIONS=[${EXPORT_STR}]
        -sEXPORTED_RUNTIME_METHODS=['ccall','cwrap','getValue']
        -sALLOW_MEMORY_GROWTH=1
        -sINITIAL_MEMORY=33554432
        -sMODULARIZE=1
        -sINCOMING_MODULE_JS_API=[wasmBinary,locateFile,print,printErr]
        -sEXPORT_NAME="createPumatracker"
        -O2
    )
    set_target_properties(${OUTPUT_NAME} PROPERTIES
        RUNTIME_OUTPUT_DIRECTORY "${OUTPUT_DIR}"
        SUFFIX ".js"
    )
endif()
