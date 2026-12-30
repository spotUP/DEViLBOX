/**
 * The rendered hits of one drum instrument. All channels of the instrument share it: they join with their processor, and one of
 * them hands the samples to the kit that their processors share (public/shared/hitKit.js), so a hit is held once.
 *
 * A moved control renders only the hits it changes. Until a new hit is there the old one plays; the first strike of every hit
 * comes first, its variants after that.
 */
import { trackRender } from '@engine/audio/pendingRenders';
import type { LemusMachine } from '../machine';
import type { HitPlan } from './plan';
import { renderInPool, type EngineFiles, type RenderPool } from './renderPool';

/** A turning knob renders when it rests this long, or this often while it turns */
const REST_MS = 30;
/** Rendered sound one instrument may hold; beyond it hits get fewer variants */
export const MAX_KIT_BYTES = 24 * 1024 * 1024;

export interface KitMember { post(message: object, transfer: Transferable[]): void }
// Counted over all kits: a new kit of an instrument may meet the samples of the one before in the worklet
let generations = 0;

interface Kept { settings: string; generation: number; bytes: number }

export class HitKit {
  private readonly members: KitMember[] = [];
  private readonly kept = new Map<number, Kept>();
  private values: readonly number[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** Time from the change to the new sound of each hit, ms; read by the tests and the measurements */
  readonly took = new Map<number, number>();
  private files: EngineFiles | null = null;

  readonly id: string;
  private readonly machine: LemusMachine;
  private readonly plan: HitPlan;
  private readonly rate: number;
  private readonly render: RenderPool;
  private readonly gone: () => void;

  constructor(id: string, machine: LemusMachine, plan: HitPlan, rate: number, render: RenderPool = renderInPool, gone: () => void = () => { /* nobody keeps it */ }) {
    this.id = id;
    this.machine = machine;
    this.plan = plan;
    this.rate = rate;
    this.render = render;
    this.gone = gone;
  }

  /** Resolves when every hit of these settings has its first strike */
  async join(member: KitMember, files: EngineFiles, values: readonly number[]): Promise<void> {
    this.members.push(member);
    this.files ??= files;
    this.values = values;
    await this.renderNow();
  }

  leave(member: KitMember): void {
    const at = this.members.indexOf(member);
    if (at >= 0) this.members.splice(at, 1);
    if (this.members.length > 0) return;
    clearTimeout(this.timer);
    this.kept.clear();
    this.gone();
  }

  get bytes(): number {
    return [...this.kept.values()].reduce((sum, k) => sum + k.bytes, 0);
  }

  update(values: readonly number[]): void {
    this.values = values;
    if (this.timer !== undefined || !this.files) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      trackRender(this.renderNow());
    }, REST_MS);
  }

  /** The controls as this hit hears them: the others at their defaults, so moving them renders nothing */
  private settingsOf(hit: number, accent: boolean): number[] {
    const heard = new Set([...this.plan.hits[hit].controls, ...(accent ? this.plan.accentControls : [])]);
    return this.machine.params.map((p, i) => (heard.has(p.key) ? this.values[i] ?? p.def : p.def));
  }

  private readonly inWork = new Map<number, { settings: string; first: Promise<void> }>();

  private async renderNow(): Promise<void> {
    const waits: Array<Promise<void>> = [];
    this.plan.hits.forEach((_, hit) => {
      for (const accent of [false, true]) {
        const key = hit * 2 + (accent ? 1 : 0);
        const values = this.settingsOf(hit, accent);
        const settings = values.join();
        const working = this.inWork.get(key);
        if (working) {
          if (working.settings === settings) { waits.push(working.first); continue; }
        } else if (this.kept.get(key)?.settings === settings) continue;
        waits.push(this.renderOne(key, values, settings));
      }
    });
    await Promise.all(waits);
  }

  private renderOne(key: number, values: readonly number[], settings: string): Promise<void> {
    const spec = this.plan.hits[key >> 1], accent = (key & 1) === 1;
    const generation = ++generations, started = performance.now();
    const job = { values, notes: spec.notes, bits: spec.bits, velocity: this.plan.velocities[accent ? 1 : 0], seconds: spec.seconds };
    const wanted = () => this.members.length > 0 && this.inWork.get(key)?.settings === settings;
    const strike = (variant: number) => new Promise<void>((resolve) => {
      this.render({
        machine: this.machine.id, files: this.files!, rate: this.rate, job,
        // A first strike that began is stored even if the knob has moved on: while it turns, the sound follows it
        wanted: () => wanted() && (variant === 0 || this.bytes < MAX_KIT_BYTES),
        done: (hit) => {
          if (hit && this.members.length > 0 && (this.kept.get(key)?.generation ?? 0) <= generation) {
            const before = variant === 0 ? 0 : this.kept.get(key)!.bytes;
            this.kept.set(key, { settings, generation, bytes: before + hit.samples.byteLength });
            if (variant === 0) this.took.set(key, performance.now() - started);
            this.members[0].post({ type: 'hit', hit: key >> 1, accent, generation, gains: hit.gains, samples: hit.samples }, [hit.samples.buffer]);
          }
          resolve();
        },
      }, variant === 0);
    });
    // In work before the pool has it: with a free worker the pool asks `wanted` at once
    const work = { settings, first: Promise.resolve() };
    this.inWork.set(key, work);
    const first = work.first = strike(0);
    void first.then(async () => {
      // Without a first strike (it failed) there is nothing to vary; the next change tries again
      for (let variant = 1; variant < spec.variants && wanted() && this.kept.get(key)?.generation === generation; variant++) await strike(variant);
      if (this.inWork.get(key)?.settings === settings) this.inWork.delete(key);
    });
    return first;
  }
}

const kits = new Map<string, HitKit>();

/** The kit of an instrument, made for its first channel */
export function hitKitOf(id: string, machine: LemusMachine, plan: HitPlan, rate: number): HitKit {
  let kit = kits.get(id);
  if (!kit) {
    const made: HitKit = new HitKit(id, machine, plan, rate, renderInPool, () => { if (kits.get(id) === made) kits.delete(id); });
    kits.set(id, kit = made);
  }
  return kit;
}
