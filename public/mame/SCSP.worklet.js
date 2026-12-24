import { MameChipProcessor } from './mameChipWorklet.js';

/**
 * SCSP AudioWorklet Processor
 * Sega Saturn YMF292-F Sound Processor for DEViLBOX
 */
class SCSPProcessor extends MameChipProcessor {
  chip = 'SCSP';

  handleChipMessage(data) {
    switch (data.type) {
      case 'loadSample':
        if (this.synth && this.module) {
          // Copy sample data to WASM memory
          const samplePtr = this.module._malloc(data.size);
          // wasmMemory, not HEAPU8: this build does not export its heap views
          const sampleArray = new Uint8Array(this.module.wasmMemory.buffer, samplePtr, data.size);
          sampleArray.set(new Uint8Array(data.data));
          this.synth.loadSample(data.offset, samplePtr, data.size);
          this.module._free(samplePtr);
        }
        return true;
      case 'setFeedback':
        if (this.synth) this.synth.setFeedback(data.value);
        return true;
      case 'configureSlot':
        if (this.synth) {
          // format: 0 = 16-bit, 1 = 8-bit; loop points in samples
          this.synth.configureSlot(data.slot, data.sampleAddr, data.loopStart, data.loopEnd, data.loop, data.format === 1);
        }
        return true;
    }
    return false;
  }
}

registerProcessor('scsp-processor', SCSPProcessor);
