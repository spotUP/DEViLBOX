/**
 * The rendered hits of one drum instrument. All channels of the instrument share it: they join with their processor, and one of
 * them hands the samples to the kit that their processors share (public/shared/hitKit.js), so a hit is held once.
 *
 * A moved control renders only the hits it changes. Until a new hit is there the old one plays; the first strike of every hit
 * comes first, its variants after that.
 */
import { trackRender } from '@engine/audio/pendingRenders';
import type { LemusMachine } from '../machine';
import type { HitPlan, RenderedHit } from './plan';
import { shippedHit, type Shipped } from './shipped';
import { renderInPool, type EngineFiles, type HitRoms, type RenderPool } from './renderPool';

/** A turning knob renders when it rests this long, or this often while it turns */
const REST_MS = 30;
/** Rendered sound one instrument may hold; beyond it hits get fewer variants */
export const MAX_KIT_BYTES = 32 * 1024 * 1024;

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
  private roms: HitRoms = [];
  private romSet = 0;

  readonly id: string;
  private readonly machine: LemusMachine;
  private readonly plan: HitPlan;
  private readonly rate: number;
  private readonly render: RenderPool;
  private readonly gone: () => void;
  private readonly shipped: Shipped;

  constructor(id: string, machine: LemusMachine, plan: HitPlan, rate: number, render: RenderPool = renderInPool, gone: () => void = () => { /* nobody keeps it */ }, shipped: Shipped = shippedHit) {
    this.id = id;
    this.machine = machine;
    this.plan = plan;
    this.rate = rate;
    this.render = render;
    this.gone = gone;
    this.shipped = shipped;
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

  /** The user's ROMs: the hits made of them are rendered */
  setRoms(roms: HitRoms): void {
    // The CPU's program stays out: a worker strikes single voices
    this.roms = roms.filter(([index]) => this.plan.hits.some((h) => h.rom === index));
    if (this.roms.length === 0) return;
    this.romSet++;
    if (this.files) trackRender(this.renderNow());
  }

  /** The controls as this hit hears them: the others at their defaults, so moving them renders nothing */
  private settingsOf(hit: number, layer: number): number[] {
    const heard = new Set([...this.plan.hits[hit].controls, ...(layer > 0 ? this.plan.accentControls : [])]);
    return this.machine.params.map((p, i) => (heard.has(p.key) ? this.values[i] ?? p.def : p.def));
  }

  private readonly inWork = new Map<number, { settings: string; first: Promise<void> }>();

  private async renderNow(): Promise<void> {
    const waits: Array<Promise<void>> = [];
    const layers = this.plan.velocities.length;
    this.plan.hits.forEach(({ rom }, hit) => {
      if (rom !== undefined && !this.roms.some(([index]) => index === rom)) return;
      for (let layer = 0; layer < layers; layer++) {
        const key = hit * layers + layer;
        const values = this.settingsOf(hit, layer);
        const settings = `${rom === undefined ? '' : `rom ${this.romSet}:`}${values.join()}`;
        const awaited = this.plan.first?.includes(layer) ?? true;
        const working = this.inWork.get(key);
        if (working) {
          if (working.settings === settings) { if (awaited) waits.push(working.first); continue; }
        } else if (this.kept.get(key)?.settings === settings) continue;
        const first = this.renderOne(key, values, settings, awaited);
        if (awaited) waits.push(first);
      }
    });
    await Promise.all(waits);
  }

  private renderOne(key: number, values: readonly number[], settings: string, awaited: boolean): Promise<void> {
    const layers = this.plan.velocities.length, layer = key % layers, hit = (key - layer) / layers, spec = this.plan.hits[hit];
    const generation = ++generations, started = performance.now();
    const job = { values, notes: spec.notes, bits: spec.bits, velocity: this.plan.velocities[layer], seconds: spec.seconds, stereo: this.plan.stereo };
    const wanted = () => this.members.length > 0 && this.inWork.get(key)?.settings === settings;
    const take = (made: RenderedHit | null, variant: number) => {
      if (!made || this.members.length === 0 || (this.kept.get(key)?.generation ?? 0) > generation) return;
      const before = variant === 0 ? 0 : this.kept.get(key)!.bytes;
      this.kept.set(key, { settings, generation, bytes: before + made.samples.byteLength });
      if (variant === 0) this.took.set(key, performance.now() - started);
      this.members[0].post({ type: 'hit', hit, layer, generation, gains: made.gains, loudness: made.loudness, samples: made.samples }, [made.samples.buffer]);
    };
    const strike = (variant: number) => new Promise<void>((resolve) => {
      this.render({
        machine: this.machine.id, files: this.files!, rate: this.rate, roms: this.roms, job,
        // A first strike that began is stored even if the knob has moved on: while it turns, the sound follows it
        wanted: () => wanted() && (variant === 0 || this.bytes < MAX_KIT_BYTES),
        done: (made) => { take(made, variant); resolve(); },
      }, variant === 0 && awaited);
    });
    // Only strikes a song waits for are shipped, and never one of a user's ROM
    const opening = async () => {
      const made = await this.shipped(this.machine.id, this.files!.wasm, this.rate, job);
      if (made) take(made, 0); else await strike(0);
    };
    // In work before the pool has it: with a free worker the pool asks `wanted` at once
    const work = { settings, first: Promise.resolve() };
    this.inWork.set(key, work);
    const first = work.first = this.plan.shipped && awaited && spec.rom === undefined ? opening() : strike(0);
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
