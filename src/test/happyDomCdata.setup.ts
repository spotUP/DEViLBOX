/**
 * Vitest setup: happy-dom's XML parser stops at the first CDATA section (Renoise .xrns plugin chunks); real browsers do
 * not. Every test (and the editability census, which runs in this config) then saw a Song.xml with 1 instrument and 0
 * patterns. Turn CDATA into escaped text before parsing, so the DOM reads the same text a browser would.
 */
const Base = globalThis.DOMParser;
if (Base) {
  globalThis.DOMParser = class extends Base {
    parseFromString(s: string, type: DOMParserSupportedType): Document {
      const flat = s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;'));
      return super.parseFromString(flat, type);
    }
  } as typeof DOMParser;
}
