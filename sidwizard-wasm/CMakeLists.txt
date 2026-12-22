cmake_minimum_required(VERSION 3.13)
project(SIDWizard C CXX)

# Without a build type the sources compile at -O0: the -O flag below reaches only the link step.
if(NOT CMAKE_BUILD_TYPE)
  set(CMAKE_BUILD_TYPE Release)
endif()

set(CMAKE_CXX_STANDARD 11)
set(CMAKE_C_STANDARD 11)

# SID-Maker (SID-Wizard's exporter) assembled by 64tass into a C header at build time
set(SW_DIR "${CMAKE_CURRENT_SOURCE_DIR}/../third-party/sid-wizard")
set(SM_HEADER "${CMAKE_CURRENT_BINARY_DIR}/gen/sidmaker_image.h")
file(GLOB SW_ASM "${SW_DIR}/sources/*.asm" "${SW_DIR}/sources/*.src" "${SW_DIR}/sources/*.cfg" "${SW_DIR}/sources/include/*")
add_custom_command(
    OUTPUT ${SM_HEADER}
    COMMAND ${CMAKE_COMMAND} -E make_directory "${CMAKE_CURRENT_BINARY_DIR}/gen"
    COMMAND sh "${SW_DIR}/build-sidmaker.sh" ${SM_HEADER}
    DEPENDS "${SW_DIR}/build-sidmaker.sh" ${SW_ASM}
)

# The 6502 core is shared with CheeseCutter
set(CPU_DIR "${CMAKE_CURRENT_SOURCE_DIR}/../cheesecutter-wasm/src")
add_executable(SIDWizard src/sidwiz_bridge.cpp ${CPU_DIR}/cpu6502.c ${SM_HEADER})
target_include_directories(SIDWizard PRIVATE ${CPU_DIR} "${CMAKE_CURRENT_BINARY_DIR}/gen")

set_target_properties(SIDWizard PROPERTIES
    SUFFIX ".js"
    RUNTIME_OUTPUT_DIRECTORY "${CMAKE_CURRENT_SOURCE_DIR}/../public/sidwizard"
)

target_link_options(SIDWizard PRIVATE
    "-sMODULARIZE=1"
    "-sEXPORT_NAME=createSIDWizard"
    "-sEXPORTED_FUNCTIONS=['_swm_to_sid','_swm_result_ptr','_swm_decode','_swm_set_cell','_swm_encode','_malloc','_free']"
    "-sEXPORTED_RUNTIME_METHODS=['HEAPU8']"
    "-sALLOW_MEMORY_GROWTH=1"
    "-sENVIRONMENT=web,worker"
    "SHELL:-s INCOMING_MODULE_JS_API=[wasmBinary,locateFile,print,printErr]"
    "-sNO_FILESYSTEM=1"
    "-O2"
)
