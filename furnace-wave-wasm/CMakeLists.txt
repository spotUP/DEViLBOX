cmake_minimum_required(VERSION 3.13)
project(FurnaceWave C)

set(CMAKE_C_STANDARD 11)

set(SOURCES
    src/furnace_wave.c
    ../hwui-common/src/hwui_common.c
)

set(OUTPUT_DIR "${CMAKE_SOURCE_DIR}/../public/furnace")
file(MAKE_DIRECTORY ${OUTPUT_DIR})

add_executable(FurnaceWave ${SOURCES})

target_include_directories(FurnaceWave PRIVATE
    src
    ../hwui-common/src
)

set_target_properties(FurnaceWave PROPERTIES
    OUTPUT_NAME "FurnaceWave"
    SUFFIX ".js"
    RUNTIME_OUTPUT_DIRECTORY "${OUTPUT_DIR}"
)

target_compile_options(FurnaceWave PRIVATE
    -O2
    "SHELL:-s USE_SDL=2"
)

target_link_options(FurnaceWave PRIVATE
    "SHELL:-s MODULARIZE=1" "SHELL:-s INCOMING_MODULE_JS_API=[wasmBinary,wasmMemory,ENVIRONMENT,arguments,canvas,dynamicLibraries,elementPointerLock,instantiateWasm,locateFile,monitorRunDependencies,noExitRuntime,noInitialRun,onAbort,onExit,onRuntimeInitialized,postRun,preInit,preRun,print,printErr,setStatus,statusMessage,stderr,stdin,stdout,thisProgram,wasm,websocket]"
    "SHELL:-s EXPORT_NAME='createFurnaceWave'"
    "SHELL:-s ENVIRONMENT='web'"
    "SHELL:-s ALLOW_MEMORY_GROWTH=1"
    "SHELL:-s INITIAL_MEMORY=8388608"
    "SHELL:-s USE_SDL=2"
    "SHELL:-s EXPORTED_FUNCTIONS=['_furnace_wave_init','_furnace_wave_start','_furnace_wave_shutdown','_furnace_wave_load_config','_furnace_wave_dump_config','_malloc','_free']"
    "SHELL:-s EXPORTED_RUNTIME_METHODS=['ccall','cwrap','setValue','getValue','HEAPU8','HEAP8']"
)
