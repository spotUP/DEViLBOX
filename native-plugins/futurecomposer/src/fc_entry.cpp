#include <clap/clap.h>

extern "C" {
bool fcplug_init(const char* path);
void fcplug_deinit();
const void* fcplug_get_factory(const char* id);

extern const CLAP_EXPORT clap_plugin_entry clap_entry = {
  CLAP_VERSION_INIT, fcplug_init, fcplug_deinit, fcplug_get_factory,
};
}
