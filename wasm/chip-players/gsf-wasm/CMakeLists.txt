cmake_minimum_required(VERSION 3.16)
project(gsf_wasm C)

set(CMAKE_C_STANDARD 11)
set(CMAKE_C_EXTENSIONS ON)

# mGBA 0.10.5 (third-party/mgba, unmodified): the folder holds only the files this build needs.
set(MGBA_DIR ${CMAKE_CURRENT_SOURCE_DIR}/../../../third-party/mgba)
file(GLOB_RECURSE MGBA_SOURCES ${MGBA_DIR}/src/*.c)

# The PSF container reader the QSF player already uses.
set(PSFLIB_DIR ${CMAKE_CURRENT_SOURCE_DIR}/../qsf-wasm/src/psflib)

add_executable(Gsf ${MGBA_SOURCES} ${PSFLIB_DIR}/psflib.c ${CMAKE_CURRENT_SOURCE_DIR}/src/gsf_wasm.c)

target_include_directories(Gsf PRIVATE ${MGBA_DIR}/include ${MGBA_DIR}/src ${PSFLIB_DIR})

target_compile_definitions(Gsf PRIVATE
    MINIMAL_CORE=2
    M_CORE_GBA
    DISABLE_THREADING
    _GNU_SOURCE
    NDEBUG
    HAVE_STRDUP
    HAVE_STRNDUP
    HAVE_STRLCPY
    HAVE_LOCALTIME_R
    HAVE_LOCALE
    HAVE_USELOCALE
)

target_compile_options(Gsf PRIVATE -w -O2 -sUSE_ZLIB=1)

set_target_properties(Gsf PROPERTIES
    RUNTIME_OUTPUT_DIRECTORY ${CMAKE_CURRENT_SOURCE_DIR}/../../../public/gsf
    SUFFIX ".js"
)

target_link_options(Gsf PRIVATE
    -sEXPORTED_FUNCTIONS=['_malloc','_free','_gsf_open','_gsf_close','_gsf_render','_gsf_error','_gsf_set_mute_mask','_gsf_length_ms','_gsf_fade_ms']
    -sEXPORTED_RUNTIME_METHODS=['UTF8ToString','HEAPU8','HEAPF32']
    -sMODULARIZE=1 -sINCOMING_MODULE_JS_API=[wasmBinary,wasmMemory,ENVIRONMENT,arguments,canvas,dynamicLibraries,elementPointerLock,instantiateWasm,locateFile,monitorRunDependencies,noExitRuntime,noInitialRun,onAbort,onExit,onRuntimeInitialized,postRun,preInit,preRun,print,printErr,setStatus,statusMessage,stderr,stdin,stdout,thisProgram,wasm,websocket]
    -sEXPORT_NAME='createGsf'
    -sALLOW_MEMORY_GROWTH=1
    -sINITIAL_MEMORY=33554432
    -sSTACK_SIZE=1048576
    -sUSE_ZLIB=1
    -sENVIRONMENT=web,worker
    -sINVOKE_RUN=0
    -sNO_EXIT_RUNTIME=1
    -sFILESYSTEM=0
    -O2
)
