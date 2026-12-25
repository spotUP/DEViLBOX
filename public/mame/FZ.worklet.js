import { MameChipProcessor } from './mameChipWorklet.js';

/**
 * Casio FZ Series PCM AudioWorklet Processor
 *
 * 8-voice 16-bit PCM playback with fractional pitch stepping,
 * loop modes, and reverse playback. Extracted from MAME's fz_pcm.
 */
class FZProcessor extends MameChipProcessor {
  chip = 'FZ';

  initializeSynth(data) {
    this.synth.setSampleRate(data.sampleRate);
  }

  handleChipMessage(data) {
    switch (data.type) {
      case 'writeRegister':
        if (this.synth) this.synth.writeRegister(data.offset, data.value);
        return true;
      case 'loadSample':
        if (this.synth && this.module && data.data) {
          // `sampleRate` samples per second sound as MIDI note `baseNote`
          const { sampleRate: rate = 44100, baseNote = 60 } = data;
          this.holdSample(data.data, (ptr, size) => {
            if (data.voice !== undefined && data.voice >= 0) this.synth.loadSample(data.voice, ptr, size, rate, baseNote);
            else this.synth.loadSampleAll(ptr, size, rate, baseNote);
          });
        }
        return true;
      case 'loadROM':
        if (this.synth && this.module && data.data) {
          this.holdSample(data.data, (ptr, size) => this.synth.loadROM(ptr, size));
        }
        return true;
      case 'getVoiceStatus':
        if (this.synth && this.module) {
          const statusPtr = this.module._malloc(8 * 4 * 4); // 8 voices × 4 ints × 4 bytes
          this.synth.getVoiceStatus(statusPtr, 8);
          const heap = new Int32Array(this.module.wasmMemory.buffer, statusPtr, 32);
          const status = new Int32Array(heap);
          this.module._free(statusPtr);
          this.port.postMessage({ type: 'voiceStatus', data: status.buffer }, [status.buffer]);
        }
        return true;
    }
    return false;
  }
}

registerProcessor('fz-processor', FZProcessor);
