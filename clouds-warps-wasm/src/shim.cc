// C API for the worklet: a module at its own sample rate between two streaming sinc resamplers.
#include <cmath>
#include <vector>

#include <emscripten.h>

#include "unit.h"

namespace {

const int kLobes = 16;
const int kTableStep = 256;  // table points per zero crossing

double Bessel(double x) {
  double sum = 1.0, term = 1.0;
  for (int i = 1; i < 32; ++i) {
    term *= (x / (2.0 * i)) * (x / (2.0 * i));
    sum += term;
  }
  return sum;
}

// Kaiser windowed sinc, stereo interleaved.
class Resampler {
 public:
  void Init(double from, double to) {
    step_ = from / to;
    scale_ = 0.92 * (to < from ? to / from : 1.0);
    half_ = static_cast<int>(std::ceil(kLobes / scale_));
    table_.resize(kLobes * kTableStep + 2);
    for (size_t i = 0; i < table_.size(); ++i) {
      const double x = static_cast<double>(i) / kTableStep;
      const double r = x / kLobes;
      const double window = r < 1.0 ? Bessel(9.0 * std::sqrt(1.0 - r * r)) / Bessel(9.0) : 0.0;
      table_[i] = static_cast<float>(scale_ * window * (i ? std::sin(M_PI * x) / (M_PI * x) : 1.0));
    }
    buffer_.assign((half_ * 2 + 1024) * 2, 0.0f);
    count_ = half_;  // silence before the first sample
    position_ = half_;
  }

  int half() const { return half_; }

  void Push(float l, float r) {
    if ((count_ + 1) * 2 > static_cast<int>(buffer_.size())) {
      const int drop = static_cast<int>(position_) - half_;
      memmove(&buffer_[0], &buffer_[drop * 2], (count_ - drop) * 2 * sizeof(float));
      count_ -= drop;
      position_ -= drop;
    }
    buffer_[count_ * 2] = l;
    buffer_[count_ * 2 + 1] = r;
    ++count_;
  }

  bool Pull(float* l, float* r) {
    const int centre = static_cast<int>(position_);
    if (centre + half_ >= count_) return false;
    const float fraction = static_cast<float>(position_ - centre);
    float sum_l = 0.0f, sum_r = 0.0f;
    for (int i = 1 - half_; i <= half_; ++i) {
      const float at = std::fabs(i - fraction) * static_cast<float>(scale_ * kTableStep);
      const int index = static_cast<int>(at);
      if (index >= kLobes * kTableStep) continue;
      const float gain = table_[index] + (table_[index + 1] - table_[index]) * (at - index);
      sum_l += gain * buffer_[(centre + i) * 2];
      sum_r += gain * buffer_[(centre + i) * 2 + 1];
    }
    *l = sum_l;
    *r = sum_r;
    position_ += step_;
    return true;
  }

 private:
  double step_, scale_, position_;
  int half_, count_;
  std::vector<float> table_, buffer_;
};

struct Engine {
  Unit* unit;
  Resampler down, up;
  float in[kMaxUnitBlock * 2], out[kMaxUnitBlock * 2];
  int filled;
  std::vector<float> fifo;
  int read, write;  // frames; the ring size is a power of two
};

const int kFifo = 4096;

void PushOutput(Engine* e, float l, float r) {
  e->fifo[e->write * 2] = l;
  e->fifo[e->write * 2 + 1] = r;
  e->write = (e->write + 1) & (kFifo - 1);
}

}  // namespace

extern "C" {

// kind: 0 Clouds, 1 Warps
EMSCRIPTEN_KEEPALIVE Engine* mi_create(int kind, float sample_rate) {
  Engine* e = new Engine();
  e->unit = kind == 1 ? CreateWarps() : CreateClouds();
  e->down.Init(sample_rate, e->unit->rate());
  e->up.Init(e->unit->rate(), sample_rate);
  e->filled = e->read = e->write = 0;
  e->fifo.assign(kFifo * 2, 0.0f);
  // Enough silence to cover both filters and one block, so the output never runs dry.
  const double per_unit_frame = sample_rate / e->unit->rate();
  const int latency = static_cast<int>(
      e->down.half() + (e->up.half() + e->unit->block() + 2) * per_unit_frame) + 4;
  for (int i = 0; i < latency; ++i) PushOutput(e, 0.0f, 0.0f);
  return e;
}

EMSCRIPTEN_KEEPALIVE void mi_destroy(Engine* e) {
  if (!e) return;
  delete e->unit;
  delete e;
}

EMSCRIPTEN_KEEPALIVE void mi_set_param(Engine* e, int id, float value) {
  if (e && std::isfinite(value)) e->unit->SetParam(id, value);
}

EMSCRIPTEN_KEEPALIVE void mi_process(
    Engine* e, const float* in_l, const float* in_r, float* out_l, float* out_r, int size) {
  for (int i = 0; i < size; ++i) {
    e->down.Push(in_l[i], in_r[i]);
    float l, r;
    while (e->down.Pull(&l, &r)) {
      e->in[e->filled * 2] = l;
      e->in[e->filled * 2 + 1] = r;
      if (++e->filled < e->unit->block()) continue;
      e->filled = 0;
      e->unit->Process(e->in, e->out);
      for (int j = 0; j < e->unit->block(); ++j) {
        e->up.Push(e->out[j * 2], e->out[j * 2 + 1]);
        while (e->up.Pull(&l, &r)) PushOutput(e, l, r);
      }
    }
    out_l[i] = e->fifo[e->read * 2];
    out_r[i] = e->fifo[e->read * 2 + 1];
    e->read = (e->read + 1) & (kFifo - 1);
  }
}

}  // extern "C"
