import type { SamConfig } from '@/types/instrument';
import { SamBufferSynth, type SamOptions } from './SamBufferSynth';

export class SAMSynth extends SamBufferSynth<SamConfig> {
  public readonly name: string = 'SAMSynth';

  constructor(config: SamConfig) {
    super({ ...config });
  }

  protected samOptions({ pitch, speed, mouth, throat, singmode, phonetic }: SamConfig): SamOptions {
    return { pitch, speed, mouth, throat, singmode, phonetic };
  }
}
