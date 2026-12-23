// Warps: the original Modulator behind the control laws of warps/cv_scaler.cc and warps/ui.cc.
#include <new>

#include "warps/dsp/modulator.h"
#include "unit.h"

namespace {

using namespace warps;

const int kBlock = 60;  // warps.cc: kBlockSize

enum Param {
  ALGORITHM, TIMBRE, LEVEL_1, LEVEL_2, CARRIER_SHAPE, FREQUENCY_SHIFTER, TRANSPOSE,
  INPUT_ROUTING, OUTPUT_ROUTING, NUM_PARAMS
};

enum InputRouting { INPUT_STEREO, INPUT_JACKS };
enum OutputRouting { OUTPUT_MAIN, OUTPUT_AUX, OUTPUT_SPLIT };

class WarpsUnit : public Unit {
 public:
  WarpsUnit() {
    const float defaults[NUM_PARAMS] = { 0.25f, 0.5f, 0.5f, 0.7f, 1, 0, 0, 0, 0 };
    memcpy(value_, defaults, sizeof(value_));
    for (int i = 0; i < 2; ++i) {
      // The members the firmware leaves unset are zero in its static memory; calloc gives the same.
      modulator_[i] = static_cast<Modulator*>(calloc(1, sizeof(Modulator)));
      modulator_[i]->Init(96000.0f);
    }
    for (int i = 0; i < 4; ++i) pot_[i] = value_[i];
    note_ = 60.0f * value_[LEVEL_1] + 12.0f;
  }

  ~WarpsUnit() {
    for (int i = 0; i < 2; ++i) free(modulator_[i]);
  }

  float rate() const { return 96000.0f; }
  int block() const { return kBlock; }

  void SetParam(int id, float value) {
    if (id >= 0 && id < NUM_PARAMS) value_[id] = value;
  }

  void Process(const float* in, float* out) {
    // cv_scaler.cc: pot smoothing per block; the levels are squared.
    for (int i = 0; i < 4; ++i) pot_[i] += 0.33f * 0.08f * (value_[i] - pot_[i]);
    note_ += 0.1f * (60.0f * value_[LEVEL_1] + 12.0f - note_);
    float algorithm = pot_[ALGORITHM];
    if (algorithm <= 0.125f) algorithm = Clamp(algorithm * 1.08f - 0.01f, 0.0f, 1.0f);

    const int shape = static_cast<int>(Clamp(value_[CARRIER_SHAPE], 0, 3));
    const bool jacks = value_[INPUT_ROUTING] > 0.5f;
    ShortFrame output[2][kBlock];
    for (int unit = 0; unit < (jacks ? 1 : 2); ++unit) {
      Parameters* p = modulator_[unit]->mutable_parameters();
      p->channel_drive[0] = pot_[LEVEL_1] * pot_[LEVEL_1];
      p->channel_drive[1] = pot_[LEVEL_2] * pot_[LEVEL_2];
      p->modulation_algorithm = algorithm;
      p->modulation_parameter = pot_[TIMBRE];
      p->frequency_shift_pot = p->phase_shift = pot_[ALGORITHM];
      p->frequency_shift_cv = 0.0f;
      p->note = note_ + 24.0f + value_[TRANSPOSE];
      p->carrier_shape = shape;
      modulator_[unit]->set_easter_egg(value_[FREQUENCY_SHIFTER] > 0.5f);

      ShortFrame input[kBlock];
      for (int i = 0; i < kBlock; ++i) {
        if (jacks) {
          input[i].l = ToShort(in[i * 2]);
          input[i].r = ToShort(in[i * 2 + 1]);
        } else {
          // One module per side. The carrier jack stays empty while the internal oscillator runs.
          input[i].r = ToShort(in[i * 2 + unit]);
          input[i].l = shape == 0 ? input[i].r : 0;
        }
      }
      modulator_[unit]->Process(input, output[unit], kBlock);
    }

    const int routing = static_cast<int>(Clamp(value_[OUTPUT_ROUTING], 0, 2));
    const ShortFrame* right = output[jacks ? 0 : 1];
    for (int i = 0; i < kBlock; ++i) {
      out[i * 2] = (routing == OUTPUT_AUX ? output[0][i].r : output[0][i].l) / 32768.0f;
      out[i * 2 + 1] = (routing == OUTPUT_MAIN ? right[i].l : right[i].r) / 32768.0f;
    }
  }

 private:
  Modulator* modulator_[2];
  float value_[NUM_PARAMS];
  float pot_[4];
  float note_;
};

}  // namespace

Unit* CreateWarps() { return new WarpsUnit(); }
