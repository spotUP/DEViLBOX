/**
 * PS1 SPU AudioWorklet Processor
 * PlayStation SPU: 24 voices of 4-bit ADPCM (Sony, 1994)
 */

import { MameChipProcessor } from './mameChipWorklet.js';

class PS1SPUProcessor extends MameChipProcessor {
  chip = 'PS1SPU';
  deleteSynthOnCleanup = true;

  handleChipMessage(data) {
    if (data.type !== 'loadSample') return false;
    // 16-bit mono samples; the chip code encodes them to ADPCM and keeps its own copy
    this.holdSample(data.data, (ptr, size) =>
      this.synth.loadSample(ptr, size >> 1, data.sampleRate, data.baseNote, data.loop));
    return true;
  }
}

registerProcessor('ps1spu-processor', PS1SPUProcessor);
