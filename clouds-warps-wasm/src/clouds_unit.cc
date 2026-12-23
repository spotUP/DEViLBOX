// Clouds: the original GranularProcessor behind the control laws of clouds/cv_scaler.cc and clouds/ui.cc.
#include <new>

#include "clouds/dsp/granular_processor.h"
#include "unit.h"

namespace {

using namespace clouds;

const int kBlock = 32;                       // clouds.cc: kMaxBlockSize
const size_t kLargeBuffer = 118784;          // clouds.cc: block_mem
const size_t kSmallBuffer = 65536 - 128;     // clouds.cc: block_ccm
const int kNumMemories = 4;                  // settings.h: 4 sample memories
const size_t kMemoryBytes = kLargeBuffer + kSmallBuffer + 64;
const int kRecordedEnough = 1000;            // blocks: 1 s of audio, the shortest buffer (stereo, 16 bit)

enum Param {
  POSITION, SIZE, PITCH, DENSITY, TEXTURE, DRY_WET, STEREO_SPREAD, FEEDBACK, REVERB,
  FREEZE, TRIGGER, PLAYBACK, QUALITY, TRANSPOSE, INPUT_GAIN, MEMORY, SAVE, LOAD, NUM_PARAMS
};

class CloudsUnit : public Unit {
 public:
  CloudsUnit() {
    processor_ = static_cast<GranularProcessor*>(calloc(1, sizeof(GranularProcessor)));
    large_ = calloc(1, kLargeBuffer);
    small_ = calloc(1, kSmallBuffer);
    for (int i = 0; i < kNumMemories; ++i) memory_[i] = NULL;
    const float defaults[NUM_PARAMS] = {
      0.5f, 0.5f, 0, 0.7f, 0.5f, 0.5f, 0, 0, 0, 0, 0, 0, 0, 0, 1.0f, 0, 0, 0 };
    memcpy(value_, defaults, sizeof(value_));
    // The members the firmware leaves unset are zero in its static memory; calloc gives the same.
    processor_->Init(large_, kLargeBuffer, small_, kSmallBuffer);
    Parameters* p = processor_->mutable_parameters();
    p->position = p->size = p->texture = 0.5f;
    p->density = 0.7f;
    trigger_ = false;
    recorded_ = 0;
    ApplyModes();
    processor_->Prepare();
  }

  ~CloudsUnit() {
    for (int i = 0; i < kNumMemories; ++i) free(memory_[i]);
    free(small_);
    free(large_);
    free(processor_);
  }

  float rate() const { return 32000.0f; }
  int block() const { return kBlock; }

  void SetParam(int id, float value) {
    if (id < 0 || id >= NUM_PARAMS) return;
    const bool rising = value > 0.5f && value_[id] <= 0.5f;
    value_[id] = value;
    if (id == TRIGGER && rising) trigger_ = true;
    if (id == SAVE && rising) Save();
    if (id == LOAD && rising) Load();
  }

  void Process(const float* in, float* out) {
    Parameters* p = processor_->mutable_parameters();
    ApplyModes();

    // cv_scaler.cc: one pole per block on every pot.
    Smooth(&p->position, value_[POSITION], 0.05f);
    Smooth(&p->size, value_[SIZE], 0.01f);
    Smooth(&p->density, value_[DENSITY], 0.01f);
    Smooth(&p->texture, value_[TEXTURE], 0.01f);
    Smooth(&p->pitch, Clamp(value_[PITCH] + value_[TRANSPOSE], -48.0f, 48.0f), 0.05f);
    Smooth(&p->dry_wet, Clamp(value_[DRY_WET] * 1.05f - 0.025f, 0.0f, 1.0f), 0.05f);
    Smooth(&p->stereo_spread, value_[STEREO_SPREAD], 0.05f);
    Smooth(&p->feedback, value_[FEEDBACK], 0.05f);
    Smooth(&p->reverb, value_[REVERB], 0.05f);

    // Freeze on an empty buffer holds silence: a rebuilt chain first records one second.
    if (recorded_ < kRecordedEnough) ++recorded_;
    p->freeze = value_[FREEZE] > 0.5f && recorded_ >= kRecordedEnough;
    p->trigger = trigger_;
    p->gate = value_[TRIGGER] > 0.5f;
    trigger_ = false;

    ShortFrame input[kBlock];
    ShortFrame output[kBlock];
    for (int i = 0; i < kBlock; ++i) {
      input[i].l = ToShort(in[i * 2] * value_[INPUT_GAIN]);
      input[i].r = ToShort(in[i * 2 + 1] * value_[INPUT_GAIN]);
    }
    processor_->Process(input, output, kBlock);
    processor_->Prepare();
    for (int i = 0; i < kBlock; ++i) {
      out[i * 2] = output[i].l / 32768.0f;
      out[i * 2 + 1] = output[i].r / 32768.0f;
    }
  }

 private:
  static void Smooth(float* state, float target, float amount) { *state += amount * (target - *state); }

  void ApplyModes() {
    const PlaybackMode mode = static_cast<PlaybackMode>(static_cast<int>(Clamp(value_[PLAYBACK], 0, 3)));
    const int quality = static_cast<int>(Clamp(value_[QUALITY], 0, 3));
    const bool was_spectral = processor_->playback_mode() == PLAYBACK_MODE_SPECTRAL;
    if (quality != processor_->quality() || was_spectral != (mode == PLAYBACK_MODE_SPECTRAL)) {
      recorded_ = 0;  // Prepare() clears the recording buffer
    }
    processor_->set_playback_mode(mode);
    processor_->set_quality(quality);
  }

  int slot() const { return static_cast<int>(Clamp(value_[MEMORY], 0, kNumMemories - 1)); }

  // settings.cc: every block is written as tag, size, data.
  void Save() {
    PersistentBlock block[4];
    size_t count;
    processor_->PreparePersistentData();
    processor_->GetPersistentData(block, &count);
    uint8_t*& memory = memory_[slot()];
    if (!memory) memory = static_cast<uint8_t*>(malloc(kMemoryBytes));
    if (!memory) return;
    uint8_t* write = memory;
    for (size_t i = 0; i < count; ++i) {
      memcpy(write, &block[i].tag, 4);
      memcpy(write + 4, &block[i].size, 4);
      memcpy(write + 8, block[i].data, block[i].size);
      write += 8 + block[i].size;
    }
  }

  // The recording comes back frozen, with the quality it was saved with. An empty memory does nothing.
  void Load() {
    const uint8_t* memory = memory_[slot()];
    if (!memory || !processor_->LoadPersistentData(reinterpret_cast<const uint32_t*>(memory))) return;
    value_[QUALITY] = processor_->quality();
    value_[PLAYBACK] = processor_->playback_mode();
    value_[FREEZE] = 1.0f;
    recorded_ = kRecordedEnough;
  }

  GranularProcessor* processor_;
  void* large_;
  void* small_;
  uint8_t* memory_[kNumMemories];
  float value_[NUM_PARAMS];
  bool trigger_;
  int recorded_;
};

}  // namespace

Unit* CreateClouds() { return new CloudsUnit(); }
