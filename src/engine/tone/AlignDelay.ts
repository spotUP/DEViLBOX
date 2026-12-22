import * as Tone from 'tone';
import { MAX_ALIGN_DELAY_SEC } from '@/lib/mixer/mixerRouting';

/**
 * An existing `from -> to` connection that gets a delay in the middle only
 * while one is needed: at zero there is no extra node (mixer delay compensation).
 */
export class AlignDelay {
  private delay: Tone.Delay | null = null;
  private readonly from: Tone.ToneAudioNode;
  private readonly to: Tone.ToneAudioNode;

  constructor(from: Tone.ToneAudioNode, to: Tone.ToneAudioNode) {
    this.from = from;
    this.to = to;
  }

  set(seconds: number): void {
    const sec = Math.min(Math.max(seconds, 0), MAX_ALIGN_DELAY_SEC);
    if (this.delay) {
      if (sec > 0) { this.delay.delayTime.value = sec; return; }
      this.from.disconnect(this.delay);
      this.from.connect(this.to);
      this.dispose();
    } else if (sec > 0) {
      this.delay = new Tone.Delay({ delayTime: sec, maxDelay: MAX_ALIGN_DELAY_SEC });
      this.from.disconnect(this.to);
      this.from.connect(this.delay);
      this.delay.connect(this.to);
    }
  }

  dispose(): void {
    this.delay?.dispose();
    this.delay = null;
  }
}
