/**
 * Roland GP AudioWorklet Processor
 * Roland TC6116 "GP": 28 voices of delta-coded samples from the JV-80 / JV-880 wave ROMs (Nuked-SC55, GPL-2.0-or-later)
 */

import { MameChipProcessor } from './mameChipWorklet.js';

class RolandGPProcessor extends MameChipProcessor {
  chip = 'RolandGP';
  deleteSynthOnCleanup = true;

  handleChipMessage(data) {
    if (data.type !== 'loadROM') return false;
    // The ROMs as they come out of the instrument; the chip code puts their lines in order and keeps its own copy
    this.holdSample(data.data, (ptr, size) => this.synth.loadRom(ptr, size));
    return true;
  }
}

registerProcessor('rolandgp-processor', RolandGPProcessor);
