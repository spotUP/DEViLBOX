# The spring reverb of Surge has 32 allpass delays with room for 262144 samples each, 256 MB for one reverb. The longest
# time it sets there is 3.35 ms: 1287 samples at 384 kHz. The panel ran out of memory on it, and the sound engine took the
# 256 MB in the audio thread. This writes a copy of the header with room for 4096 samples and puts it before
# SpringReverbProc.cpp, the only file that makes these delays; the include guard keeps the original out.
function(surge_small_spring_reverb surge_common_src)
    set(DIR "${surge_common_src}/dsp/effects/chowdsp")
    set(HEADER "${DIR}/spring_reverb/SchroederAllpass.h")
    set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS "${HEADER}")
    file(READ "${HEADER}" text)
    foreach(expected "delay{1 << 18}" "#include \"../shared/chowdsp_DelayLine.h\"")
        string(FIND "${text}" "${expected}" at)
        if(at EQUAL -1)
            message(FATAL_ERROR "SchroederAllpass.h changed, not found: ${expected}")
        endif()
    endforeach()
    string(REPLACE "delay{1 << 18}" "delay{1 << 12}" text "${text}")
    # The headers that SpringReverbProc.cpp has read by then, in its order: this one leans on them
    string(REPLACE "#include \"../shared/" "#include <random>\n#include <functional>\n#include \"${DIR}/shared/SmoothedValue.h\"\n#include \"${DIR}/shared/StateVariableFilter.h\"\n#include \"${DIR}/spring_reverb/ReflectionNetwork.h\"\n#include \"${DIR}/shared/" text "${text}")
    set(COPY "${CMAKE_CURRENT_BINARY_DIR}/SmallSchroederAllpass.h")
    file(CONFIGURE OUTPUT "${COPY}" CONTENT "@text@" @ONLY)
    set_source_files_properties("${DIR}/spring_reverb/SpringReverbProc.cpp" PROPERTIES
        COMPILE_OPTIONS "-include;${COPY}" OBJECT_DEPENDS "${COPY}")
endfunction()
