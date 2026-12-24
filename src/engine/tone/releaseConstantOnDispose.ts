/**
 * Tone feeds CrossFade's panner and StereoWidener's subtract from one constant source per context, and their
 * dispose() never takes that connection away. The source runs forever, so each disposed effect left a panner that the
 * audio thread kept computing: after an evening of songs, 366 of them held it at 98% with nothing loaded.
 */
import * as Tone from 'tone';

interface FedByConstant {
  disposed: boolean;
  context: { getConstant(value: number): AudioNode };
  dispose(): unknown;
}

function releaseBeforeDispose(cls: { prototype: unknown }, fed: string): void {
  const proto = cls.prototype as FedByConstant & { _releasesConstant?: boolean };
  if (proto._releasesConstant) return;
  proto._releasesConstant = true;
  const dispose = proto.dispose;
  proto.dispose = function (this: FedByConstant) {
    if (!this.disposed) {
      Tone.disconnect(this.context.getConstant(1), (this as unknown as Record<string, Tone.InputNode>)[fed]);
    }
    return dispose.call(this);
  };
}

/** Patch the two Tone classes once, before the first effect is disposed. */
export function installReleaseConstantOnDispose(): void {
  releaseBeforeDispose(Tone.CrossFade, '_panner');
  releaseBeforeDispose(Tone.StereoWidener, '_oneMinusWidth');
}
