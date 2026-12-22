cmake_minimum_required(VERSION 3.13)
project(Quartet C)

# Without a build type the sources compile at -O0: the -O flag below reaches only the link step.
if(NOT CMAKE_BUILD_TYPE)
  set(CMAKE_BUILD_TYPE Release)
endif()

set(CMAKE_C_STANDARD 11)
set(OUTPUT_NAME "Quartet")
set(OUTPUT_DIR  "${CMAKE_SOURCE_DIR}/../public/quartet")
file(MAKE_DIRECTORY ${OUTPUT_DIR})

add_executable(${OUTPUT_NAME} src/quartet_psg_instr.c)

if(EMSCRIPTEN)
    target_link_options(${OUTPUT_NAME} PRIVATE
        -sEXPORTED_FUNCTIONS=[_malloc,_free,_qpsg_decode_instrument]
        -sEXPORTED_RUNTIME_METHODS=['HEAPU8','HEAP32']
        -sALLOW_MEMORY_GROWTH=1
        -sMODULARIZE=1 -sINCOMING_MODULE_JS_API=[wasmBinary,print,printErr]
        -sEXPORT_NAME="createQuartet"
        -O2
    )
    set_target_properties(${OUTPUT_NAME} PROPERTIES
        RUNTIME_OUTPUT_DIRECTORY "${OUTPUT_DIR}"
        SUFFIX ".js"
    )
endif()
