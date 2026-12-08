/**
 * A standalone Actionamics instrument (a bank preset made in an empty song, no .ast loaded) plays
 * through the same WASM replayer a loaded song uses: a key loads the shipped template module with
 * every row emptied except one note of instrument 1 on row 0, and the preset's numeric parameters
 * are written into instrument 0 (act_set_instrument_param) before play.
 */
import { decodeActionamicsModule } from '@/lib/import/formats/ActionamicsModule';
import { walkActionamicsSong, applyActionamicsGridEdits, type AstGridEdit } from '@/lib/import/formats/actionamicsGrid';

export const ACTIONAMICS_TEMPLATE_URL = '/templates/actionamics.ast';

let cached: Promise<Uint8Array> | null = null;

/** Fetch the template module once per page. */
export function loadActionamicsTemplate(): Promise<Uint8Array> {
  cached ??= fetch(ACTIONAMICS_TEMPLATE_URL)
    .then((r) => {
      if (!r.ok) throw new Error(`Actionamics template fetch failed: ${r.status}`);
      return r.arrayBuffer();
    })
    .then((b) => new Uint8Array(b));
  cached.catch(() => { cached = null; });
  return cached;
}

const EMPTY = { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };

/** The template with only `trackerNote` of instrument 1 on step 0, voice 0, row 0. */
export function buildActionamicsPreviewModule(template: Uint8Array, trackerNote: number): Uint8Array {
  const mod = decodeActionamicsModule(template);
  if (!mod) throw new Error("Actionamics template does not decode");
  const walk = walkActionamicsSong(mod);
  const edits: AstGridEdit[] = [];
  walk.steps.forEach((step, pattern) => {
    step.voices.forEach((rows, channel) => {
      rows.forEach((_c, row) => { if (pattern || channel || row) edits.push({ pattern, row, channel, cell: { ...EMPTY } }); });
    });
  });
  // Last, so a track the other steps share still holds the note.
  edits.push({ pattern: 0, row: 0, channel: 0, cell: { ...EMPTY, note: Math.max(1, Math.min(96, trackerNote)), instrument: 1 } });
  return applyActionamicsGridEdits(template, edits);
}
