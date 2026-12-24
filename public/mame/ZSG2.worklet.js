import { MameChipProcessor } from './mameChipWorklet.js';

/**
 * ZOOM ZSG-2 Wavetable Synthesizer AudioWorklet Processor
 *
 * 48-channel wavetable synth with 2:1 compressed samples,
 * emphasis filter, IIR lowpass with ramping, volume ramping,
 * 4 output busses. Extracted from MAME's zsg2 emulator.
 */
class ZSG2Processor extends MameChipProcessor {
  chip = 'ZSG2';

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
          this.holdSample(data.data, (ptr, size) => {
            if (data.voice !== undefined && data.voice >= 0) this.synth.loadSample(data.voice, ptr, size);
            else this.synth.loadSampleAll(ptr, size);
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
          const statusPtr = this.module._malloc(48 * 4 * 4); // 48 voices x 4 ints x 4 bytes
          this.synth.getVoiceStatus(statusPtr, 48);
          const heap = new Int32Array(this.module.wasmMemory.buffer, statusPtr, 48 * 4);
          const status = new Int32Array(heap);
          this.module._free(statusPtr);
          this.port.postMessage({ type: 'voiceStatus', data: status.buffer }, [status.buffer]);
        }
        return true;
    }
    return false;
  }
}

registerProcessor('zsg2-processor', ZSG2Processor);
