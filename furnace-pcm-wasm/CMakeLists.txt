cmake_minimum_required(VERSION 3.13)
project(FurnacePCM C)

set(CMAKE_C_STANDARD 11)

set(SOURCES
    src/furnace_pcm.c
    ../hwui-common/src/hwui_common.c
)

set(OUTPUT_DIR "${CMAKE_SOURCE_DIR}/../public/furnace")
file(MAKE_DIRECTORY ${OUTPUT_DIR})

add_executable(FurnacePCM ${SOURCES})

target_include_directories(FurnacePCM PRIVATE
    src
    ../hwui-common/src
)

set_target_properties(FurnacePCM PROPERTIES
    OUTPUT_NAME "FurnacePCM"
    SUFFIX ".js"
    RUNTIME_OUTPUT_DIRECTORY "${OUTPUT_DIR}"
)

target_compile_options(FurnacePCM PRIVATE
    -O2
    "SHELL:-s USE_SDL=2"
)

target_link_options(FurnacePCM PRIVATE
    "SHELL:-s MODULARIZE=1" "SHELL:-s INCOMING_MODULE_JS_API=[wasmBinary,locateFile,print,printErr,instantiateWasm,onRuntimeInitialized,preRun,postRun,onAbort,noInitialRun,arguments]"
    "SHELL:-s EXPORT_NAME='createFurnacePCM'"
    "SHELL:-s ENVIRONMENT='web'"
    "SHELL:-s ALLOW_MEMORY_GROWTH=1"
    "SHELL:-s INITIAL_MEMORY=8388608"
    "SHELL:-s USE_SDL=2"
    "SHELL:-s EXPORTED_FUNCTIONS=['_furnace_pcm_init','_furnace_pcm_start','_furnace_pcm_shutdown','_furnace_pcm_load_config','_furnace_pcm_dump_config','_furnace_pcm_load_pcm','_malloc','_free']"
    "SHELL:-s EXPORTED_RUNTIME_METHODS=['ccall','cwrap','setValue','getValue','HEAPU8','HEAP8']"
)
