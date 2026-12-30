# The lemus machines' own JUCE panels as WASM, drawn into a framebuffer. One target per machine: see lemus_ui() at the
# end. Links libjuce-wasm.a (juce-wasm/juce-lib/build).
#
#   emcmake cmake -S juce-wasm/lemus-ui -B <build folder> -DCMAKE_BUILD_TYPE=Release && cmake --build <build folder>
#
# Output: public/lemus-ui/<machine>.js and .wasm

cmake_minimum_required(VERSION 3.15)
project(LemusUIWASM CXX)

set(REPO "${CMAKE_SOURCE_DIR}/../..")
set(UPSTREAM "${REPO}/lemus-wasm/upstream")
set(JUCE_LIB_DIR "${REPO}/juce-wasm/juce-lib")
set(JUCE_MODULES_DIR "${REPO}/third-party/surge-xt/libs/JUCE/modules")
include("${JUCE_LIB_DIR}/RequireCurrentJuceLib.cmake")
find_package(Python3 REQUIRED COMPONENTS Interpreter)

# lemus_embed(<output variable> <namespace> <file>...): upstream's juce_add_binary_data
function(lemus_embed OUT NAMESPACE)
    set(DIR "${CMAKE_BINARY_DIR}/embedded/${NAMESPACE}")
    add_custom_command(OUTPUT "${DIR}/${NAMESPACE}.h" "${DIR}/${NAMESPACE}.cpp"
        COMMAND "${Python3_EXECUTABLE}" "${CMAKE_SOURCE_DIR}/embed.py" ${NAMESPACE} "${DIR}" ${ARGN}
        DEPENDS "${CMAKE_SOURCE_DIR}/embed.py" ${ARGN})
    set(${OUT} "${DIR}/${NAMESPACE}.cpp" "${DIR}/${NAMESPACE}.h" PARENT_SCOPE)
endfunction()

# lemus_ui(<machine> <factory> <source>...)
function(lemus_ui MACHINE FACTORY)
    set(TARGET "lemus-ui-${MACHINE}")
    add_executable(${TARGET} LemusUIBridge.cpp ${ARGN})
    # Before upstream's folder: machines/<machine>/PluginProcessor.h stands in for the plugin's own.
    target_include_directories(${TARGET} PRIVATE
        "${CMAKE_SOURCE_DIR}/machines/${MACHINE}" "${CMAKE_SOURCE_DIR}"
        "${UPSTREAM}/machines/${MACHINE}/plugin" "${UPSTREAM}" "${UPSTREAM}/machines"
        "${JUCE_MODULES_DIR}" "${JUCE_LIB_DIR}")
    foreach(SOURCE ${ARGN})
        if(SOURCE MATCHES "/embedded/.*\\.h$")
            get_filename_component(DIR "${SOURCE}" DIRECTORY)
            target_include_directories(${TARGET} PRIVATE "${DIR}")
        endif()
    endforeach()
    target_compile_definitions(${TARGET} PRIVATE NDEBUG=1 JUCE_GLOBAL_MODULE_SETTINGS_INCLUDED=1)
    target_compile_options(${TARGET} PRIVATE -O2 -std=c++20 -fexceptions
        "SHELL:-include ${JUCE_LIB_DIR}/JuceWasmConfig.h" -Wno-deprecated-declarations)
    target_link_libraries(${TARGET} PRIVATE "${JUCE_LIB_DIR}/build/libjuce-wasm.a")
    target_link_options(${TARGET} PRIVATE -O2
        "-Wl,--wrap=_ZThn32_N4juce14LookAndFeel_V232getParentComponentForMenuOptionsERKNS_9PopupMenu7OptionsE" # common/MenusInEditor.h
        "SHELL:-s WASM=1" "SHELL:-s EXPORT_ES6=0" "SHELL:-s MODULARIZE=1" "SHELL:-s EXPORT_NAME='${FACTORY}'"
        "SHELL:-s INCOMING_MODULE_JS_API=[wasmBinary,wasmMemory,ENVIRONMENT,arguments,canvas,dynamicLibraries,elementPointerLock,instantiateWasm,locateFile,monitorRunDependencies,noExitRuntime,noInitialRun,onAbort,onExit,onRuntimeInitialized,postRun,preInit,preRun,print,printErr,setStatus,statusMessage,stderr,stdin,stdout,thisProgram,wasm,websocket]"
        "SHELL:-s ALLOW_MEMORY_GROWTH=1" "SHELL:-s ENVIRONMENT='web'"
        "SHELL:-s EXPORTED_RUNTIME_METHODS=['ccall','HEAP32','HEAPU8','HEAPF32']"
        "SHELL:-s EXPORTED_FUNCTIONS=['_malloc','_free']" # the rest is EMSCRIPTEN_KEEPALIVE
        "SHELL:-s NO_EXIT_RUNTIME=1" "SHELL:-s INITIAL_MEMORY=67108864" "SHELL:-s ALLOW_TABLE_GROWTH=1"
        "SHELL:-s USE_FREETYPE=1" "SHELL:-s DISABLE_EXCEPTION_CATCHING=0")
    set_target_properties(${TARGET} PROPERTIES OUTPUT_NAME "${MACHINE}" SUFFIX ".js"
        RUNTIME_OUTPUT_DIRECTORY "${REPO}/public/lemus-ui")
endfunction()

# ── Machines ──

lemus_embed(MS20_PANEL Ms20Panel "${UPSTREAM}/machines/ms20/docs/panel.json")
lemus_embed(MS20_FONTS Ms20Fonts
    "${UPSTREAM}/third_party/fonts/IBMPlexMono-Regular.ttf" "${UPSTREAM}/third_party/fonts/IBMPlexMono-Medium.ttf"
    "${UPSTREAM}/third_party/fonts/IBMPlexMono-SemiBold.ttf" "${UPSTREAM}/machines/ms20/fonts/NimbusSansNarrow-Regular.ttf")
# Its solver has an SSE2 path, which Emscripten turns into wasm SIMD, as in lemus-wasm/CMakeLists.txt
set_source_files_properties("${UPSTREAM}/machines/ms20/core/circuit.cpp" PROPERTIES COMPILE_OPTIONS "-msimd128;-msse2")
lemus_ui(ms20 createLemusMs20UI
    "${CMAKE_SOURCE_DIR}/machines/ms20/Ms20Adapter.cpp"
    "${UPSTREAM}/machines/ms20/plugin/HardwareView.cpp" "${UPSTREAM}/machines/ms20/plugin/Fonts.cpp"
    "${UPSTREAM}/machines/ms20/core/board.cpp" "${UPSTREAM}/machines/ms20/core/circuit.cpp"
    ${MS20_PANEL} ${MS20_FONTS})

set(PLEX "${UPSTREAM}/third_party/fonts/IBMPlexMono-Regular.ttf" "${UPSTREAM}/third_party/fonts/IBMPlexMono-Medium.ttf"
    "${UPSTREAM}/third_party/fonts/IBMPlexMono-SemiBold.ttf")

lemus_embed(BBE362_FONTS Bbe362Fonts ${PLEX} "${UPSTREAM}/machines/bbe362/fonts/NimbusSans-Regular.ttf")
lemus_ui(bbe362 createLemusBbe362UI
    "${CMAKE_SOURCE_DIR}/machines/bbe362/Bbe362Adapter.cpp"
    "${UPSTREAM}/machines/bbe362/plugin/HardwareView.cpp" "${UPSTREAM}/machines/bbe362/plugin/Fonts.cpp"
    ${BBE362_FONTS})

lemus_embed(RAT_FONTS RatFonts ${PLEX} "${UPSTREAM}/machines/rat/fonts/NimbusSans-Bold.ttf")
lemus_ui(rat createLemusRatUI
    "${CMAKE_SOURCE_DIR}/machines/rat/RatAdapter.cpp"
    "${UPSTREAM}/machines/rat/plugin/HardwareView.cpp" "${UPSTREAM}/machines/rat/plugin/Fonts.cpp"
    ${RAT_FONTS})

lemus_embed(A3630_PANEL A3630Panel "${UPSTREAM}/machines/a3630/docs/panel.json")
lemus_embed(A3630_FONTS A3630Fonts ${PLEX} "${UPSTREAM}/machines/a3630/fonts/Michroma-Regular.ttf"
    "${UPSTREAM}/machines/a3630/fonts/NimbusSansNarrow-Bold.ttf")
lemus_ui(a3630 createLemusA3630UI
    "${CMAKE_SOURCE_DIR}/machines/a3630/A3630Adapter.cpp"
    "${UPSTREAM}/machines/a3630/plugin/HardwareView.cpp" "${UPSTREAM}/machines/a3630/plugin/Fonts.cpp"
    "${UPSTREAM}/machines/a3630/plugin/Scales.cpp" ${A3630_PANEL} ${A3630_FONTS})

lemus_embed(PROONE_PANEL ProOnePanel "${UPSTREAM}/machines/proone/docs/panel.json")
lemus_embed(PROONE_FONTS ProOneFonts ${PLEX} "${UPSTREAM}/machines/proone/fonts/Michroma-Regular.ttf")
lemus_ui(proone createLemusProOneUI
    "${CMAKE_SOURCE_DIR}/machines/proone/ProOneAdapter.cpp"
    "${UPSTREAM}/machines/proone/plugin/HardwareView.cpp" "${UPSTREAM}/machines/proone/plugin/Fonts.cpp"
    ${PROONE_PANEL} ${PROONE_FONTS})

# The SH-101 and the TB-303 ask the computer for Helvetica Neue and Times New Roman: SystemFonts.h, fonts/README.md
set(NIMBUS_SANS_BOLD "${UPSTREAM}/machines/rat/fonts/NimbusSans-Bold.ttf")
set(NIMBUS_SANS_REGULAR "${UPSTREAM}/machines/bbe362/fonts/NimbusSans-Regular.ttf")

lemus_embed(SH101_FONTS SH101Fonts ${PLEX})
lemus_embed(SH101_SYSTEM_FONTS Sh101SystemFonts ${NIMBUS_SANS_BOLD})
lemus_ui(sh101 createLemusSh101UI
    "${CMAKE_SOURCE_DIR}/machines/sh101/Sh101Adapter.cpp"
    "${UPSTREAM}/machines/sh101/plugin/HardwareView.cpp" "${UPSTREAM}/machines/sh101/plugin/Fonts.cpp"
    ${SH101_FONTS} ${SH101_SYSTEM_FONTS})

lemus_embed(TB303_FONTS TB303Fonts ${PLEX})
lemus_embed(TB303_SYSTEM_FONTS Tb303SystemFonts ${NIMBUS_SANS_REGULAR} ${NIMBUS_SANS_BOLD}
    "${CMAKE_SOURCE_DIR}/fonts/NimbusRoman-Bold.ttf" "${CMAKE_SOURCE_DIR}/fonts/NimbusRoman-BoldItalic.ttf")
lemus_ui(tb303 createLemusTb303UI
    "${CMAKE_SOURCE_DIR}/machines/tb303/Tb303Adapter.cpp"
    "${UPSTREAM}/machines/tb303/plugin/HardwareView.cpp" "${UPSTREAM}/machines/tb303/plugin/HardwareService.cpp"
    "${UPSTREAM}/machines/tb303/plugin/Fonts.cpp"
    "${UPSTREAM}/machines/tb303/core/voice.cpp" "${UPSTREAM}/machines/tb303/core/oversampler.cpp" # SERVICE's instruments
    ${TB303_FONTS} ${TB303_SYSTEM_FONTS})

lemus_embed(MINIMOOG_PANEL MinimoogPanel "${UPSTREAM}/machines/minimoog/docs/panel.json")
lemus_embed(MINIMOOG_FONTS MinimoogFonts ${PLEX} "${UPSTREAM}/machines/minimoog/fonts/JostMedium.ttf"
    "${UPSTREAM}/machines/minimoog/fonts/JostBold.ttf")
lemus_embed(MINIMOOG_SYSTEM_FONTS MinimoogSystemFonts ${NIMBUS_SANS_BOLD})
lemus_ui(minimoog createLemusMinimoogUI
    "${CMAKE_SOURCE_DIR}/machines/minimoog/MinimoogAdapter.cpp"
    "${UPSTREAM}/machines/minimoog/plugin/HardwareView.cpp" "${UPSTREAM}/machines/minimoog/plugin/Fonts.cpp"
    ${MINIMOOG_PANEL} ${MINIMOOG_FONTS} ${MINIMOOG_SYSTEM_FONTS})

lemus_embed(TR808_PANEL TR808Panel "${UPSTREAM}/machines/tr808/docs/panel.json")
lemus_embed(TR808_BOARDS TR808Boards "${UPSTREAM}/machines/tr808/docs/boards.json")
lemus_embed(TR808_FONTS TR808Fonts ${PLEX})
lemus_embed(TR808_SYSTEM_FONTS Tr808SystemFonts ${NIMBUS_SANS_REGULAR} ${NIMBUS_SANS_BOLD})
# SERVICE's scope runs the voicing board: its netlists, as in lemus-wasm/CMakeLists.txt
function(lemus_ui_netlists MACHINE)
    file(GLOB NETLISTS CONFIGURE_DEPENDS "${UPSTREAM}/machines/${MACHINE}/core/netlists/*.cir")
    set(NAMES)
    foreach(F ${NETLISTS})
        get_filename_component(N ${F} NAME_WE)
        list(APPEND NAMES ${N})
    endforeach()
    string(REPLACE ";" "," NAMES "${NAMES}")
    set(HEADER "${CMAKE_BINARY_DIR}/generated/${MACHINE}/netlists.h")
    file(MAKE_DIRECTORY "${CMAKE_BINARY_DIR}/generated/${MACHINE}")
    add_custom_command(OUTPUT ${HEADER}
        COMMAND ${CMAKE_COMMAND} "-DDIR=${UPSTREAM}/machines/${MACHINE}/core/netlists" "-DOUT=${HEADER}" "-DNAMES=${NAMES}"
            -P "${UPSTREAM}/machines/${MACHINE}/tools/cmake/netlists.cmake"
        DEPENDS ${NETLISTS} VERBATIM)
    target_sources(lemus-ui-${MACHINE} PRIVATE ${HEADER})
    target_include_directories(lemus-ui-${MACHINE} PRIVATE "${CMAKE_BINARY_DIR}/generated")
    set_source_files_properties("${UPSTREAM}/machines/${MACHINE}/core/circuit.cpp" PROPERTIES COMPILE_OPTIONS "-msimd128;-msse2")
endfunction()
file(GLOB TR808_CORE CONFIGURE_DEPENDS "${UPSTREAM}/machines/tr808/core/*.cpp")
lemus_ui(tr808 createLemusTr808UI
    "${CMAKE_SOURCE_DIR}/machines/tr808/Tr808Adapter.cpp"
    "${UPSTREAM}/machines/tr808/plugin/HardwareView.cpp" "${UPSTREAM}/machines/tr808/plugin/HardwareService.cpp"
    "${UPSTREAM}/machines/tr808/plugin/Fonts.cpp" ${TR808_CORE}
    ${TR808_PANEL} ${TR808_BOARDS} ${TR808_FONTS} ${TR808_SYSTEM_FONTS})
lemus_ui_netlists(tr808)

lemus_embed(TR909_PANEL TR909Panel "${UPSTREAM}/machines/tr909/docs/panel.json")
lemus_embed(TR909_BOARDS TR909Boards "${UPSTREAM}/machines/tr909/docs/boards.json")
lemus_embed(TR909_FONTS TR909Fonts ${PLEX})
lemus_embed(TR909_SYSTEM_FONTS Tr909SystemFonts ${NIMBUS_SANS_REGULAR} ${NIMBUS_SANS_BOLD} "${CMAKE_SOURCE_DIR}/fonts/NimbusRoman-Bold.ttf")
file(GLOB TR909_CORE CONFIGURE_DEPENDS "${UPSTREAM}/machines/tr909/core/*.cpp" "${UPSTREAM}/machines/tr909/core/upd7810/*.cpp")
lemus_ui(tr909 createLemusTr909UI
    "${CMAKE_SOURCE_DIR}/machines/tr909/Tr909Adapter.cpp"
    "${UPSTREAM}/machines/tr909/plugin/HardwareView.cpp" "${UPSTREAM}/machines/tr909/plugin/HardwareService.cpp"
    "${UPSTREAM}/machines/tr909/plugin/Fonts.cpp" ${TR909_CORE}
    ${TR909_PANEL} ${TR909_BOARDS} ${TR909_FONTS} ${TR909_SYSTEM_FONTS})
lemus_ui_netlists(tr909)

lemus_embed(TR606_PANEL TR606Panel "${UPSTREAM}/machines/tr606/docs/panel.json" "${UPSTREAM}/machines/tr606/docs/boards.json")
lemus_embed(TR606_FONTS TR606Fonts ${PLEX})
lemus_embed(TR606_SYSTEM_FONTS Tr606SystemFonts ${NIMBUS_SANS_REGULAR} ${NIMBUS_SANS_BOLD} "${CMAKE_SOURCE_DIR}/fonts/NimbusRoman-Bold.ttf")
file(GLOB TR606_CORE CONFIGURE_DEPENDS "${UPSTREAM}/machines/tr606/core/*.cpp")
lemus_ui(tr606 createLemusTr606UI
    "${CMAKE_SOURCE_DIR}/machines/tr606/Tr606Adapter.cpp"
    "${UPSTREAM}/machines/tr606/plugin/HardwareView.cpp" "${UPSTREAM}/machines/tr606/plugin/HardwareService.cpp"
    "${UPSTREAM}/machines/tr606/plugin/Fonts.cpp" ${TR606_CORE}
    ${TR606_PANEL} ${TR606_FONTS} ${TR606_SYSTEM_FONTS})
lemus_ui_netlists(tr606)

lemus_embed(TR707_PANEL TR707Panel "${UPSTREAM}/machines/tr707/docs/panel.json" "${UPSTREAM}/machines/tr707/docs/boards.json")
lemus_embed(TR707_FONTS TR707Fonts ${PLEX})
lemus_embed(TR707_SYSTEM_FONTS Tr707SystemFonts ${NIMBUS_SANS_REGULAR} ${NIMBUS_SANS_BOLD} "${CMAKE_SOURCE_DIR}/fonts/NimbusRoman-Bold.ttf")
file(GLOB TR707_CORE CONFIGURE_DEPENDS "${UPSTREAM}/machines/tr707/core/*.cpp")
lemus_ui(tr707 createLemusTr707UI
    "${CMAKE_SOURCE_DIR}/machines/tr707/Tr707Adapter.cpp"
    "${UPSTREAM}/machines/tr707/plugin/HardwareView.cpp" "${UPSTREAM}/machines/tr707/plugin/HardwareService.cpp"
    "${UPSTREAM}/machines/tr707/plugin/Fonts.cpp" ${TR707_CORE}
    ${TR707_PANEL} ${TR707_FONTS} ${TR707_SYSTEM_FONTS})

lemus_embed(DRUMULATOR_PANEL DrumulatorPanel "${UPSTREAM}/machines/drumulator/docs/panel.json" "${UPSTREAM}/machines/drumulator/docs/board.json")
lemus_embed(DRUMULATOR_FONTS DrumulatorFonts ${PLEX} "${UPSTREAM}/machines/drumulator/fonts/LiberationSans-Bold.ttf")
file(GLOB DRUMULATOR_CORE CONFIGURE_DEPENDS "${UPSTREAM}/machines/drumulator/core/*.cpp" "${UPSTREAM}/machines/drumulator/core/z80/*.cpp")
lemus_ui(drumulator createLemusDrumulatorUI
    "${CMAKE_SOURCE_DIR}/machines/drumulator/DrumulatorAdapter.cpp"
    "${UPSTREAM}/machines/drumulator/plugin/HardwareView.cpp" "${UPSTREAM}/machines/drumulator/plugin/HardwareService.cpp"
    "${UPSTREAM}/machines/drumulator/plugin/Fonts.cpp" ${DRUMULATOR_CORE}
    ${DRUMULATOR_PANEL} ${DRUMULATOR_FONTS})

lemus_embed(SP12_PANEL SP12Panel "${UPSTREAM}/machines/sp12/docs/panel.json")
lemus_embed(SP12_FONTS SP12Fonts ${PLEX} "${UPSTREAM}/machines/sp12/fonts/NimbusSans-Regular.ttf" "${UPSTREAM}/machines/sp12/fonts/NimbusSans-Bold.ttf" "${UPSTREAM}/machines/sp12/fonts/P052-Roman.ttf")
file(GLOB SP12_CORE CONFIGURE_DEPENDS "${UPSTREAM}/machines/sp12/core/*.cpp" "${UPSTREAM}/machines/sp12/core/z80/*.cpp")
lemus_ui(sp12 createLemusSp12UI
    "${CMAKE_SOURCE_DIR}/machines/sp12/Sp12Adapter.cpp"
    "${UPSTREAM}/machines/sp12/plugin/HardwareView.cpp" "${UPSTREAM}/machines/sp12/plugin/Fonts.cpp" ${SP12_CORE}
    ${SP12_PANEL} ${SP12_FONTS})

lemus_embed(HR16_PANEL HR16Panel "${UPSTREAM}/machines/hr16/docs/panel.json")
lemus_embed(HR16_FONTS HR16Fonts ${PLEX})
lemus_ui(hr16 createLemusHr16UI
    "${CMAKE_SOURCE_DIR}/machines/hr16/Hr16Adapter.cpp"
    "${UPSTREAM}/machines/hr16/plugin/HardwareView.cpp" "${UPSTREAM}/machines/hr16/plugin/Fonts.cpp"
    ${HR16_PANEL} ${HR16_FONTS})

lemus_embed(RY30_PANEL RY30Panel "${UPSTREAM}/machines/ry30/docs/panel.json")
lemus_embed(RY30_FONTS RY30Fonts ${PLEX})
lemus_ui(ry30 createLemusRy30UI
    "${CMAKE_SOURCE_DIR}/machines/ry30/Ry30Adapter.cpp"
    "${UPSTREAM}/machines/ry30/plugin/HardwareView.cpp" "${UPSTREAM}/machines/ry30/plugin/Fonts.cpp"
    ${RY30_PANEL} ${RY30_FONTS})

lemus_embed(R100_PANEL R100Panel "${UPSTREAM}/machines/r100/docs/panel.json" "${UPSTREAM}/machines/r100/docs/board.json")
lemus_embed(R100_FONTS R100Fonts ${PLEX})
lemus_ui(r100 createLemusR100UI
    "${CMAKE_SOURCE_DIR}/machines/r100/R100Adapter.cpp"
    "${UPSTREAM}/machines/r100/plugin/HardwareView.cpp" "${UPSTREAM}/machines/r100/plugin/HardwareRear.cpp"
    "${UPSTREAM}/machines/r100/plugin/HardwareService.cpp" "${UPSTREAM}/machines/r100/plugin/Fonts.cpp"
    ${R100_PANEL} ${R100_FONTS})
