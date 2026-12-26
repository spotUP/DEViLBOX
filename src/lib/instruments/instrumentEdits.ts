/**
 * Editor writes to a sample instrument's envelopes, note map and .xi file, each as one undo step. They use the
 * metadata fields the FastTracker 2 view and the playing engine read, so every view shows the same envelope.
 */
import type { InstrumentConfig, InstrumentMetadata } from '@typedefs/instrument';
import type { EnvelopePoints } from '@typedefs/tracker';
import { readXI } from '@lib/import/formats/XIParser';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useTrackerStore } from '@stores/useTrackerStore';
import { DEFAULT_SHAPES, SHAPE_COUNT, type EnvelopeKind, type StoredShape } from './envelopeTools';

type EditedMetadata = Pick<InstrumentMetadata, 'originalEnvelope' | 'panningEnvelope' | 'sampleMap'>;

/** Write metadata fields as one undo step. Only those fields are recorded: naming the sample would reload it. */
export function commitInstrumentMetadata(id: number, label: string, change: EditedMetadata): void {
  const inst = useInstrumentStore.getState().instruments.find((i) => i.id === id);
  if (!inst) return;
  const keys = Object.keys(change) as (keyof EditedMetadata)[];
  const old = Object.fromEntries(keys.filter((k) => inst.metadata?.[k] !== undefined).map((k) => [k, inst.metadata![k]]));
  const part = (metadata: object): InstrumentConfig => ({ id, name: inst.name, metadata }) as InstrumentConfig;
  useTrackerStore.getState().multiPatternEdit(label, () => {}, [{ id, before: part(old), after: part(change) }]);
}

/** Replace the instrument with an .xi file's, as one undo step. Throws with a message for the user. */
export function loadXIFile(id: number, buffer: ArrayBuffer): void {
  const before = useInstrumentStore.getState().instruments.find((i) => i.id === id);
  if (!before) return;
  useTrackerStore.getState().multiPatternEdit('Load .xi instrument', () => {}, [{ id, before, after: readXI(buffer, id) }]);
}

/** The envelope Copy took; any instrument and either envelope can paste it. */
let _copied: EnvelopePoints | null = null;
export const copyEnvelope = (env: EnvelopePoints): void => { _copied = structuredClone(env); };
export const copiedEnvelope = (): EnvelopePoints | null => _copied && structuredClone(_copied);

const SHAPES_KEY = 'devilbox-envelope-shapes-v1';

/** The ten stored shapes; the built-in ones where the user stored none. */
export function loadShapes(kind: EnvelopeKind): StoredShape[] {
  let own: (StoredShape | null)[] = [];
  try {
    own = (JSON.parse(localStorage.getItem(SHAPES_KEY) ?? '{}') as Partial<Record<EnvelopeKind, (StoredShape | null)[]>>)[kind] ?? [];
  } catch { /* unreadable storage: the built-in shapes */ }
  return DEFAULT_SHAPES[kind].map((builtIn, i) => (own[i]?.env?.points?.length ? own[i] : builtIn));
}

export function storeShape(kind: EnvelopeKind, slot: number, shape: StoredShape): void {
  if (slot < 0 || slot >= SHAPE_COUNT) return;
  const shapes = { volume: loadShapes('volume'), panning: loadShapes('panning') };
  shapes[kind][slot] = structuredClone(shape);
  localStorage.setItem(SHAPES_KEY, JSON.stringify(shapes));
}
