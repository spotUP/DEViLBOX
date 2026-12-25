/**
 * Extensions the AdPlug WASM engine plays (from adplug.cpp's player registry).
 * Its own module: the parser used to import the whole UnifiedFileLoader to
 * read this one list, which put the app's largest module graph into every
 * parse (a cold parseModuleToSong spent 30-40 s importing in tests).
 * fmt, m, mus and sng are shared with other formats (Davey W Taylor's FM Tracker,
 * PMD, Karl Morton, GoatTracker, Zound Monitor): detectFormatFromContent answers 'adplug' only on AdPlug's own
 * header, so every opener's (byContent ?? adplug) === adplug rule keeps them apart.
 */
const ADPLUG_WASM_EXTS = /\.(adl|agd|a2m|a2t|amd|bam|bmf|cff|cmf|d00|dfm|dmo|dro|dtm|got|ha2|hsc|hsp|hsq|imf|jbm|laa|lds|mad|mdi|mkf|mkj|msc|mtk|mtr|mdy|pis|plx|rac|rad|rix|rol|sa2|sat|sci|sdb|sop|sqx|xad|xms|xsm|edl|fmf|ftf|d01|sig|lem|vib|as3m|adlib|wlf|raw|ksm|fmk|cal|fmt|sng|m|mus)$/i;

export function isAdPlugWasmFormat(filename: string): boolean {
  return ADPLUG_WASM_EXTS.test(filename);
}

/**
 * Files by the names AdPlug's shared module player (CmodPlayer) plays (adplug.cpp): their grid is decoded from the file, never captured. Faust Music
 * Creator shares .sng with other formats and is told by its header.
 */
export function isAdPlugModulePlayerFile(bytes: Uint8Array, filename: string): boolean {
  return /\.(a2m|amd|xms|cff|dfm|dtm|mad|mtr|sa2|sat)$/i.test(filename) || String.fromCharCode(...bytes.subarray(0, 4)) === 'FMC!';
}
