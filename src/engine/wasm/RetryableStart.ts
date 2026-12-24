/**
 * The start of a synth that loads its engine file by itself (WASMSingletonBase does the same for the singletons).
 * A start that fails rejects ready(), so nobody waits forever, and the next ready() starts again.
 */
export class RetryableStart {
  private promise!: Promise<void>;
  private resolve!: () => void;
  private reject!: (err: unknown) => void;
  private state: 'starting' | 'ready' | 'failed' | 'stopped' = 'starting';
  private readonly run: () => Promise<void>;
  private readonly dropNode: () => void;

  /** `run` loads and makes the node, `dropNode` ends the node a failed start left. Call begin() last in the constructor. */
  constructor(run: () => Promise<void>, dropNode: () => void) {
    this.run = run;
    this.dropNode = dropNode;
  }

  begin(): void {
    this.state = 'starting';
    this.promise = new Promise<void>((resolve, reject) => { this.resolve = resolve; this.reject = reject; });
    this.promise.catch(() => { /* logged by fail(); whoever waits on ready() gets it too */ });
    this.run().catch((err: unknown) => this.fail(err));
  }

  get isDone(): boolean { return this.state === 'ready'; }

  ready(): Promise<void> {
    if (this.state === 'failed') this.begin();
    return this.promise;
  }

  done(): void {
    if (this.state !== 'starting') return;
    this.state = 'ready';
    this.resolve();
  }

  /** Only a start can fail: an error the worklet reports later leaves the running node alone. */
  fail(err: unknown): void {
    if (this.state !== 'starting') return;
    this.state = 'failed';
    console.error('Synth start failed:', err);
    this.dropNode();
    this.reject(err);
  }

  /** The synth is disposed: free whoever waits, and never start again. */
  stop(): void {
    this.state = 'stopped';
    this.resolve();
  }
}
