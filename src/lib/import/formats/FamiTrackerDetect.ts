/**
 * FamiTracker / 0CC-FamiTracker / Dn-FamiTracker module detection.
 *
 * The modules start "FamiTracker Module" (FamiTracker, 0CC, older Dn) or "DN-FamiTracker Module"; the extension
 * (.ftm .0cc .dnm) is not proof: .ftm is also Face the Music ("FTMN").
 */

const FT_MAGICS = ['FamiTracker Module', 'DN-FamiTracker Module'];

export function isFamiTrackerModule(data: Uint8Array | ArrayBuffer): boolean {
  const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : data;
  const head = String.fromCharCode(...bytes.subarray(0, 21));
  return FT_MAGICS.some((m) => head.startsWith(m));
}
