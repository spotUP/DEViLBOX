/**
 * A key pressed while a pool voice is still being created waits for the voice instead of being dropped.
 * Runs `action` once `setup` settles, if the voice then exists. Calls run in the order they were queued,
 * so a release queued after an attack stays after it. The caller passes its original audio time through:
 * the worklet scheduler (public/worklets/scheduled-messages.js) applies a time already past at once.
 * A setup that failed has no voice: nothing runs, and whoever started the setup reports the failure.
 */
export function afterVoiceSetup(setup: Promise<void> | null, hasVoice: () => boolean, action: () => void): void {
  if (!setup) return;
  void setup.then(() => { if (hasVoice()) action(); }, () => {});
}

/**
 * A release must reach the engine after its attack. A synth whose attack waits for a promise (module
 * load, preview copy) and whose release is sent at once otherwise sends note-off first and the note hangs.
 * Pass the synth's last attack promise (null when the attack went out synchronously).
 */
export function releaseAfterAttack(attack: Promise<unknown> | null, release: () => void): void {
  if (attack) void attack.then(release, release);
  else release();
}

/** The keys of an engine with a voice per instrument. A key waits for its module, and its release follows it. */
export class InstrumentKeys {
  private readonly held = new Map<number, { attack: Promise<void> | null }>();
  private readonly errorLabel: string;

  constructor(errorLabel: string) { this.errorLabel = errorLabel; }

  /** `strike` runs once `ready` resolves, unless a newer key of the instrument came first. */
  down(instrument: number, ready: Promise<void>, strike: () => void): void {
    const key: { attack: Promise<void> | null } = { attack: null };
    this.held.set(instrument, key);
    key.attack = ready.then(() => {
      if (this.held.get(instrument) !== key) return;
      key.attack = null;
      strike();
    }, (err) => console.error(this.errorLabel, err));
  }

  /** Without `instrument`: every key. A newer key of the instrument is not ended by the release of the one before it. */
  up(instrument: number | undefined, release: (instrument: number) => void): void {
    for (const [i, key] of [...this.held]) {
      if (instrument !== undefined && i !== instrument) continue;
      releaseAfterAttack(key.attack, () => {
        if (this.held.get(i) !== key) return;
        this.held.delete(i);
        release(i);
      });
    }
  }
}
