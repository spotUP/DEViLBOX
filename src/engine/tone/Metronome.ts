import * as Tone from 'tone';

export class MetronomeManager {
  private metronomeSynth: Tone.MembraneSynth | null = null;
  private metronomeVolume: Tone.Gain | null = null;
  private metronomeEnabled: boolean = false;
  private metronomePart: Tone.Part | null = null;
  private masterChannel: Tone.Channel;

  constructor(masterChannel: Tone.Channel) {
    this.masterChannel = masterChannel;
  }

  private initMetronome(): void {
    if (this.metronomeSynth) return;

    // Create a percussive click synth
    this.metronomeSynth = new Tone.MembraneSynth({
      pitchDecay: 0.008,
      octaves: 2,
      oscillator: { type: 'sine' },
      envelope: {
        attack: 0.001,
        decay: 0.1,
        sustain: 0,
        release: 0.1,
      },
    });

    // Create volume control for metronome
    this.metronomeVolume = new Tone.Gain(0.5);

    // Route through volume to master (bypassing master input to keep it separate)
    this.metronomeSynth.connect(this.metronomeVolume);
    this.metronomeVolume.connect(this.masterChannel);

  }

  public setMetronomeEnabled(enabled: boolean): void {
    this.metronomeEnabled = enabled;
    if (enabled) {
      this.initMetronome();
    }
  }

  public isMetronomeEnabled(): boolean {
    return this.metronomeEnabled;
  }

  public setMetronomeVolume(volume: number): void {
    if (!this.metronomeVolume) {
      this.initMetronome();
    }
    // Convert 0-100 to gain (0-1)
    const gain = Math.max(0, Math.min(1, volume / 100));
    this.metronomeVolume?.set({ gain });
  }

  /**
   * Trigger a metronome click at precise time
   * @param time Transport time for the click
   * @param isDownbeat True for accented beat (beat 1), false for regular beat
   */
  public triggerMetronomeClick(time: number, isDownbeat: boolean = false): void {
    if (!this.metronomeEnabled || !this.metronomeSynth) return;

    // Use different pitch for downbeat vs regular beat
    const note = isDownbeat ? 'C5' : 'C4';
    const velocity = isDownbeat ? 0.8 : 0.5;

    this.metronomeSynth.triggerAttackRelease(note, '32n', time, velocity);
  }

  /**
   * One bar of clicks before recording, downbeat first; works with the metronome switched off.
   * Returns the seconds until the downbeat of the song. `cancelCountIn` silences what is left.
   */
  public startCountIn(beats: number, bpm: number, volume: number): number {
    this.initMetronome();
    this.setMetronomeVolume(volume);
    const beatSeconds = 60 / bpm;
    const start = Tone.now();
    for (let i = 0; i < beats; i++) {
      this.metronomeSynth?.triggerAttackRelease(i === 0 ? 'C5' : 'C4', '32n', start + i * beatSeconds, i === 0 ? 0.8 : 0.5);
    }
    return start - Tone.immediate() + beats * beatSeconds;
  }

  public cancelCountIn(): void {
    // The clicks are already on the audio clock; dropping the synth is what silences them.
    this.metronomeSynth?.dispose();
    this.metronomeSynth = null;
    this.metronomeVolume?.dispose();
    this.metronomeVolume = null;
    if (this.metronomeEnabled) this.initMetronome();
  }

  public stopMetronome(): void {
    if (this.metronomePart) {
      this.metronomePart.stop();
      this.metronomePart.dispose();
      this.metronomePart = null;
    }
  }

  public dispose(): void {
    this.stopMetronome();
    if (this.metronomeSynth) {
      this.metronomeSynth.dispose();
      this.metronomeSynth = null;
    }
    if (this.metronomeVolume) {
      this.metronomeVolume.dispose();
      this.metronomeVolume = null;
    }
  }
}
