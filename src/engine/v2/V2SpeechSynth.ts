import { SamBufferSynth, type SamOptions } from '../sam/SamBufferSynth';

export interface V2SpeechConfig {
  text: string;
  speed: number;
  pitch: number;
  formantShift: number;
  singMode: boolean;
  vowelSequence?: string[];
  vowelLoopSingle?: boolean;
}

export class V2SpeechSynth extends SamBufferSynth<V2SpeechConfig> {
  public readonly name: string = 'V2SpeechSynth';
  /** The volume offset of V2 Speech fits Ronan; this voice is 7 dB louder on the same words (speechVoicesShareALevel.test.ts). */
  protected override readonly voiceGain = 10 ** (-7 / 20);

  constructor(config?: Partial<V2SpeechConfig>) {
    super({
      text: '!kwIH_k !fAA_ks',
      speed: 64,
      pitch: 64,
      formantShift: 64,
      singMode: true,
      ...config
    });
  }

  protected samOptions({ pitch, speed, formantShift, singMode }: V2SpeechConfig): SamOptions {
    const formantOffset = ((formantShift - 64) / 64) * 50;
    return {
      pitch: Math.round((pitch / 127) * 255),
      speed: Math.round((speed / 127) * 255),
      mouth: Math.round(Math.max(0, Math.min(255, 128 + formantOffset))),
      throat: Math.round(Math.max(0, Math.min(255, 128 - formantOffset))),
      singmode: singMode,
      phonetic: false,
    };
  }
}
