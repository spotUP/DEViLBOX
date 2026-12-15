/**
 * A file the loader recognises and refuses on purpose (no player for it), with the reason as the message.
 * Kept apart from parse failures so tools (editability census) can tell an intended refusal from a broken load.
 */
export class FormatRefusedError extends Error {
  override name = 'FormatRefusedError';
}
