/**
 * Stereo separation of a channel or group the user has panned. The whole mix passes ToneEngine.masterSeparation, which
 * narrows everything in it: a pan set in front of it never reached the side its knob shows, and did nothing at
 * separation 0. Such a source takes its separation here, in front of its own pan, and joins the mix after the master one.
 */
import { StereoSeparationNode } from './StereoSeparationNode';

let songPercent = 100;
const stages = new Set<SongSeparationStage>();

export class SongSeparationStage extends StereoSeparationNode {
  private active: boolean;

  constructor(active = true) {
    super();
    // A splitter gives a mono source no right side; explicit stereo copies it to both.
    this.inputTone.channelCount = 2;
    this.inputTone.channelCountMode = 'explicit';
    this.active = active;
    stages.add(this);
    this.follow();
  }

  /** Off: the sound passes unchanged. */
  setActive(active: boolean): void {
    this.active = active;
    this.follow();
  }

  follow(): void { this.setSeparation(this.active ? songPercent : 100); }

  dispose(): void {
    stages.delete(this);
    super.dispose();
  }
}

/** The song's separation, 0-200 (100 = unchanged), for every stage now and later. */
export function setSongSeparation(percent: number): void {
  songPercent = percent;
  for (const stage of stages) stage.follow();
}
