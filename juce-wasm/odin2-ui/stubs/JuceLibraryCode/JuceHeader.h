/*
 * JuceHeader.h for the Odin2 WASM builds (odin2-ui: the editor, odin2: the sound engine).
 *
 * WRITTEN AGAIN on 2026-12-30. The header the first Odin2 WASM files were built with lay in
 * third-party/odin2-master/JuceLibraryCode/, a folder the vendored .gitignore leaves out, so it
 * was never committed and the build could not be repeated from the repository. Upstream Odin2 has
 * no such file either: its own build generates one. This one names the JUCE modules the port
 * links (juce-wasm/juce-lib) and the generated BinaryData.h, as the Helm, Dexed and OB-Xf ports
 * do in their stubs/JuceLibraryCode/JuceHeader.h.
 *
 * Every Odin2 source includes "../JuceLibraryCode/JuceHeader.h"; Odin2Sources.cmake puts this
 * folder on the include path so that the relative name ends here.
 */
#pragma once

#include <juce_core/juce_core.h>
#include <juce_audio_basics/juce_audio_basics.h>
#include <juce_data_structures/juce_data_structures.h>
#include <juce_events/juce_events.h>
#include <juce_graphics/juce_graphics.h>
#include <juce_gui_basics/juce_gui_basics.h>
#include <juce_gui_extra/juce_gui_extra.h>
#include <juce_audio_processors/juce_audio_processors.h>
#include <juce_audio_formats/juce_audio_formats.h>
#include <juce_audio_devices/juce_audio_devices.h>
#include <juce_audio_utils/juce_audio_utils.h>
#include <juce_dsp/juce_dsp.h>

#include "BinaryData.h"

using namespace juce;
