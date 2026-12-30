/**
 * Generic MAME ROM Loader
 *
 * Loads ROM dumps for various MAME sound chips that require sample data.
 *
 * ROM files should be placed in: /public/roms/{chipname}/
 *
 * Supports both unzipped (.bin) and zipped (.zip) ROM files following MAME naming conventions.
 *
 * Supported chips:
 * - TR707: Roland TR-707 drum machine (128KB)
 * - SP0250: Speech synthesis (16KB)
 * - TMS5220: Speech synthesis (varies)
 * - Votrax: Speech synthesis (varies)
 * - ICS2115: Wavetable synth (varies)
 * - K054539: Konami PCM (varies)
 * - C352: Namco PCM (varies)
 * - RF5C400: Ricoh PCM (varies)
 */

import { normalizeUrl } from '@/utils/urlUtils';
import { loadROM as loadROMFromIDB, saveROM } from './MAMEROMStore';
import { LEMUS_ROM_CONFIGS } from '../lemus/lemusRom';
import { SynthRegistry } from '../registry/SynthRegistry';
import { TR707_USER_BANKS, romFileOffsets } from '../tr707/soundBanks';

export interface ROMFile {
  name: string;
  offset: number;
  size?: number;  // Expected size (optional validation)
  required?: boolean;  // If true, throw error if missing
  sha1?: string;  // User upload only: the file is recognised by this, whatever it is called
}

export interface ChipROMConfig {
  chipName: string;
  basePath: string;
  files: ROMFile[];
  combinedFile?: string;  // Optional single combined ROM file
  combinedSize?: number;  // Expected size of combined file
  zipFile?: string;  // Optional MAME-style .zip file containing all ROMs
  exact?: boolean;  // User upload only: a .zip with every file at its exact size, nothing else is accepted
}

/**
 * TR-707 ROM configuration
 */
export const TR707_ROM_CONFIG: ChipROMConfig = {
  chipName: 'TR707',
  basePath: '/roms/tr707',
  zipFile: 'tr707.zip',  // MAME-style ZIP (preferred)
  combinedFile: 'tr707_combined.bin',  // Or combined binary
  combinedSize: 128 * 1024,  // 128KB
  files: [
    { name: 'tr707_voices.bin', offset: 0x00000, size: 64 * 1024, required: true },
    { name: 'tr707_crash.bin', offset: 0x10000, size: 32 * 1024 },
    { name: 'tr707_ride.bin', offset: 0x18000, size: 32 * 1024 },
  ],
};

/**
 * SP0250 ROM configuration (GI Speech Chip)
 */
export const SP0250_ROM_CONFIG: ChipROMConfig = {
  chipName: 'SP0250',
  basePath: '/roms/sp0250',
  zipFile: 'sp0250.zip',
  combinedFile: 'sp0250.bin',
  combinedSize: 16 * 1024,  // 16KB
  files: [
    { name: 'sp0250.bin', offset: 0, size: 16 * 1024, required: true },
  ],
};

/**
 * TMS5220 ROM configuration (TI Speech Chip)
 */
export const TMS5220_ROM_CONFIG: ChipROMConfig = {
  chipName: 'TMS5220',
  basePath: '/roms/snspell',
  files: [
    { name: 'tmc0351n2l.vsm', offset: 0, size: 16384, required: true },
    { name: 'tmc0352n2l.vsm', offset: 16384, size: 16384, required: true },
  ],
};

/**
 * Votrax ROM configuration
 */
export const VOTRAX_ROM_CONFIG: ChipROMConfig = {
  chipName: 'Votrax',
  basePath: '/roms/votrax',
  zipFile: 'votrax.zip',
  files: [
    { name: 'votrax.bin', offset: 0, required: true },
  ],
};

/**
 * C352 ROM configuration (Namco 32-Voice PCM)
 * Game-specific sample ROMs vary by arcade game (System 11/12/22/23)
 */
export const C352_ROM_CONFIG: ChipROMConfig = {
  chipName: 'C352',
  basePath: '/roms/c352',
  zipFile: 'c352.zip',
  combinedFile: 'c352_samples.bin',
  combinedSize: 8388608, // 8MB
  files: [
    { name: 'c352_samples_0.bin', offset: 0, size: 4194304, required: true },
    { name: 'c352_samples_1.bin', offset: 4194304, size: 4194304, required: true },
  ],
};

/**
 * K054539 ROM configuration (Konami PCM/ADPCM)
 * Game-specific sample ROMs vary by Konami arcade game
 */
export const K054539_ROM_CONFIG: ChipROMConfig = {
  chipName: 'K054539',
  basePath: '/roms/k054539',
  zipFile: 'k054539.zip',
  combinedFile: 'k054539_samples.bin',
  combinedSize: 6291456, // ~6MB
  files: [
    { name: 'k054539_samples_0.bin', offset: 0, size: 2097152, required: true },
    { name: 'k054539_samples_1.bin', offset: 2097152, size: 1048576, required: true },
    { name: 'k054539_samples_2.bin', offset: 3145728, size: 1048576, required: true },
    { name: 'k054539_samples_3.bin', offset: 4194304, size: 2097152, required: true },
  ],
};

/**
 * ICS2115 ROM configuration (Wavetable Synthesizer)
 * Compatible with Gravis UltraSound ROMs
 */
export const ICS2115_ROM_CONFIG: ChipROMConfig = {
  chipName: 'ICS2115',
  basePath: '/roms/ics2115',
  zipFile: 'ics2115.zip',
  combinedFile: 'ics2115_wavetable.bin',
  combinedSize: 262144, // 256KB
  files: [
    { name: 'ics2115_wavetable_0.bin', offset: 0, size: 262144, required: true },
  ],
};

/**
 * RF5C400 ROM configuration (Ricoh 32-Voice PCM)
 * Sega Saturn/arcade sample ROMs
 */
export const RF5C400_ROM_CONFIG: ChipROMConfig = {
  chipName: 'RF5C400',
  basePath: '/roms/rf5c400',
  zipFile: 'rf5c400.zip',
  combinedFile: 'rf5c400_samples.bin',
  files: [
    { name: 'rf5c400_samples.bin', offset: 0, required: true },
  ],
};

/**
 * ES5503 ROM configuration (Ensoniq DOC)
 * Wavetable/sample data for Apple IIgs/Ensoniq Mirage
 */
export const ES5503_ROM_CONFIG: ChipROMConfig = {
  chipName: 'ES5503',
  basePath: '/roms/es5503',
  zipFile: 'es5503.zip',
  combinedFile: 'es5503_wavetable.bin',
  files: [
    { name: 'es5503_wavetable.bin', offset: 0, required: true },
  ],
};

/**
 * D50 ROM configuration (Roland D-50 Linear Arithmetic Synth)
 * The two PCM sample ROMs, 256 KB each; the common dumps hold each one twice
 */
export const D50_ROM_CONFIG: ChipROMConfig = {
  chipName: 'D50',
  basePath: '/roms/d50',
  zipFile: 'd50.zip',
  files: [
    { name: 'd50_ic30.bin', offset: 0, size: 512 * 1024, required: true },
    { name: 'd50_ic29.bin', offset: 512 * 1024, size: 512 * 1024, required: true },
  ],
};

/**
 * VFX ROM configuration (Ensoniq VFX/SD-1 Wavetable Synth)
 * Multiple firmware versions and sample ROM banks
 */
export const VFX_ROM_CONFIG: ChipROMConfig = {
  chipName: 'VFX',
  basePath: '/roms/vfx',
  zipFile: 'vfx.zip',
  files: [
    // Sample ROM banks (most important for sound generation)
    { name: 'u14.bin', offset: 0, size: 512 * 1024, required: true },
    { name: 'u15.bin', offset: 512 * 1024, size: 512 * 1024, required: true },
    { name: 'u16.bin', offset: 1024 * 1024, size: 512 * 1024, required: true },
    // Firmware ROMs (optional - various versions)
    { name: 'vfx210b-low.bin', offset: 1536 * 1024, size: 64 * 1024 },
    { name: 'vfx210b-high.bin', offset: 1600 * 1024, size: 64 * 1024 },
  ],
};

/**
 * Roland SA ROM configuration (Roland SA-series PCM samples)
 * 3 wave ROM banks (IC5, IC6, IC7)
 */
export const ROLANDSA_ROM_CONFIG: ChipROMConfig = {
  chipName: 'RolandSA',
  basePath: '/roms/roland_sa',
  zipFile: 'roland_sa.zip',
  files: [
    { name: 'ic5.bin', offset: 0, size: 128 * 1024, required: true },
    { name: 'ic6.bin', offset: 128 * 1024, size: 128 * 1024, required: true },
    { name: 'ic7.bin', offset: 256 * 1024, size: 128 * 1024, required: true },
  ],
};

const ROM_128K = 128 * 1024;

/** RdPianoSynth (MKS-20 / MK-80): program ROM, then the wave ROMs. Without the MK-80 files the MKS-20 sounds still play. */
export const RDPIANO_ROM_CONFIG: ChipROMConfig = {
  chipName: 'RdPiano',
  basePath: '/rdpiano/roms',
  files: [
    { name: 'RD200_B.bin', offset: 0, size: 8192, required: true },
    ...['mks20_15179736.BIN', 'mks20_15179737.BIN', 'mks20_15179738.BIN', 'mks20_15179739.BIN', 'mks20_15179740.BIN',
      'mks20_15179741.BIN', 'mks20_15179757.BIN', 'MK80_IC5.bin', 'MK80_IC6.bin', 'MK80_IC7.bin', 'MK80_IC18.bin']
      .map((name, i) => ({ name, offset: 8192 + i * ROM_128K, size: ROM_128K, required: name.startsWith('mks20') })),
  ],
};

/**
 * Build the combined ROM image for a chip from the bytes of a MAME-style .zip,
 * placing each config.files entry at its offset. Returns null when the bytes are
 * not a ZIP or a required file is missing. Shared by the disk fetch and by the
 * upload dialog so both produce the layout loadChipROMs expects.
 */
export async function unpackRomZip(arrayBuffer: ArrayBuffer, config: ChipROMConfig): Promise<Uint8Array | null> {
  // Extra safety: check ZIP magic bytes (PK\x03\x04)
  if (arrayBuffer.byteLength < 4) {
    console.log(`[${config.chipName}] File too small to be a ZIP: ${arrayBuffer.byteLength} bytes`);
    return null;
  }
  const header = new Uint8Array(arrayBuffer, 0, 4);
  if (header[0] !== 0x50 || header[1] !== 0x4B) {  // 'PK'
    console.log(`[${config.chipName}] Not a ZIP file (magic: 0x${header[0].toString(16)}${header[1].toString(16)})`);
    return null;
  }

  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(arrayBuffer);

  // Calculate max size needed (only from files with known sizes)
  const knownSizes = config.files.filter(f => f.size).map(f => f.offset + f.size!);
  const initialSize = knownSizes.length > 0 ? Math.max(...knownSizes) :
                     (config.combinedSize || 4 * 1024 * 1024); // Default 4MB
  let combinedROM = new Uint8Array(initialSize);

  let loadedCount = 0;

  // Extract each file from the ZIP
  for (const file of config.files) {
    // Try exact match first, then search recursively for filename
    let zipEntry = zip.file(file.name);

    if (!zipEntry) {
      // Search for the filename in any subdirectory
      const allFiles = Object.keys(zip.files);
      const matchingFile = allFiles.find(path => path.endsWith('/' + file.name) || path === file.name);
      if (matchingFile) {
        zipEntry = zip.file(matchingFile);
      }
    }

    if (!zipEntry) {
      if (file.required) {
        console.error(`[${config.chipName}] Required file ${file.name} not found in ZIP`);
        return null;
      }
      console.warn(`[${config.chipName}] Optional file ${file.name} not found in ZIP`);
      continue;
    }

    const data = await zipEntry.async('uint8array');

    if (file.size && data.length !== file.size) {
      console.warn(
        `[${config.chipName}] ${file.name} size mismatch: ` +
        `expected ${file.size}, got ${data.length}`
      );
      if (config.exact) return null;
    }

    // Grow buffer if needed
    const requiredSize = file.offset + data.length;
    if (requiredSize > combinedROM.length) {
      console.log(`[${config.chipName}] Growing buffer from ${combinedROM.length} to ${requiredSize}`);
      const newROM = new Uint8Array(requiredSize);
      newROM.set(combinedROM);
      combinedROM = newROM;
    }

    combinedROM.set(data, file.offset);
    loadedCount++;
    console.log(`✓ Extracted ${file.name}:`, data.length, `bytes from ZIP`);
  }

  if (loadedCount === 0) return null;

  console.log(`✓ ${config.chipName} ROMs loaded from ZIP: ${loadedCount}/${config.files.length} files`);
  return combinedROM;
}

/**
 * Load ROMs from a MAME-style .zip file
 */
async function loadFromZip(zipPath: string, config: ChipROMConfig): Promise<Uint8Array | null> {
  try {
    const response = await fetch(normalizeUrl(zipPath));
    if (!response.ok) {
      console.log(`[${config.chipName}] ZIP file not found at ${zipPath} (HTTP ${response.status})`);
      return null;
    }

    // Validate response is actually a ZIP file, not HTML from Vite SPA fallback
    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('text/html')) {
      console.log(`[${config.chipName}] ZIP not found at ${zipPath} (got HTML - SPA fallback)`);
      return null;
    }

    const arrayBuffer = await response.arrayBuffer();
    return await unpackRomZip(arrayBuffer, config);
  } catch (error) {
    console.warn(`[${config.chipName}] Failed to load ZIP file:`, error);
    return null;
  }
}

/**
 * Load ROM files for a specific chip.
 *
 * Resolution order:
 * 1. Disk: .zip file (MAME standard) -> combined .bin -> individual .bin files
 * 2. IndexedDB: previously user-uploaded ROM (via ROMUploadPrompt)
 * 3. Returns null if not found anywhere — caller should show ROMUploadPrompt
 *
 * On successful disk load, the result is automatically cached to IndexedDB
 * so future sessions can fall back to it even if the public/ files move.
 */
export async function loadChipROMs(config: ChipROMConfig): Promise<Uint8Array | null> {
  console.log(`[${config.chipName}] Loading ROMs from ${config.basePath}...`);

  // ── 1. Try disk sources ──────────────────────────────────────────────────

  let diskData: Uint8Array | null = null;

  try {
    // Try ZIP file first (MAME standard format)
    if (config.zipFile) {
      const zipPath = `${config.basePath}/${config.zipFile}`;
      const zipData = await loadFromZip(zipPath, config);
      if (zipData) {
        console.log(`✓ Loaded ${config.chipName} from ZIP:`, zipData.length, 'bytes');
        diskData = zipData;
      } else {
        console.log(`[${config.chipName}] ZIP not found, trying other formats...`);
      }
    }

    // Try combined ROM if specified
    if (!diskData && config.combinedFile) {
      try {
        const response = await fetch(normalizeUrl(`${config.basePath}/${config.combinedFile}`));
        const ct = response.headers.get('content-type') || '';
        if (response.ok && !ct.includes('text/html')) {
          const buffer = await response.arrayBuffer();
          const data = new Uint8Array(buffer);

          if (config.combinedSize && data.length !== config.combinedSize) {
            console.warn(
              `[${config.chipName}] Combined ROM size mismatch: ` +
              `expected ${config.combinedSize}, got ${data.length}`
            );
          }

          console.log(`✓ Loaded ${config.chipName} combined ROM:`, data.length, 'bytes');
          diskData = data;
        }
      } catch {
        console.log(`[${config.chipName}] Combined ROM not found, trying individual files...`);
      }
    }

    // Try individual ROM files
    if (!diskData) {
      const maxSize = Math.max(...config.files.map(f => f.offset + (f.size || 0)));
      const combinedROM = new Uint8Array(maxSize || 1024 * 1024);

      let loadedCount = 0;
      const results = await Promise.allSettled(
        config.files.map(async (file) => {
          try {
            const response = await fetch(normalizeUrl(`${config.basePath}/${file.name}`));
            const ct = response.headers.get('content-type') || '';
            if (!response.ok || ct.includes('text/html')) {
              if (file.required) {
                throw new Error(`${file.name} not found (HTTP ${response.status}, type: ${ct})`);
              }
              console.warn(`[${config.chipName}] Optional ROM ${file.name} not found`);
              return;
            }

            const buffer = await response.arrayBuffer();
            const data = new Uint8Array(buffer);

            if (file.size && data.length !== file.size) {
              console.warn(
                `[${config.chipName}] ${file.name} size mismatch: ` +
                `expected ${file.size}, got ${data.length}`
              );
            }

            combinedROM.set(data, file.offset);
            loadedCount++;
            console.log(`✓ Loaded ${file.name}:`, data.length, `bytes at offset 0x${file.offset.toString(16)}`);
          } catch (error) {
            if (file.required) {
              throw error;
            }
            console.warn(`[${config.chipName}] Failed to load ${file.name}:`, error);
          }
        })
      );

      if (loadedCount > 0) {
        const requiredFailed = results.find((r, i) =>
          r.status === 'rejected' && config.files[i].required
        );
        if (!requiredFailed) {
          console.log(`✓ ${config.chipName} ROMs loaded: ${loadedCount}/${config.files.length} files`);
          diskData = combinedROM;
        }
      }
    }
  } catch (error) {
    console.warn(`[${config.chipName}] Disk ROM load error:`, error);
  }

  // If disk load succeeded, cache to IDB for future sessions and return.
  if (diskData) {
    saveROM(config.chipName, diskData).catch((err) => {
      console.warn(`[${config.chipName}] Failed to cache ROM to IndexedDB:`, err);
    });
    return diskData;
  }

  // ── 2. Try IndexedDB (user-uploaded in a previous session) ───────────────

  try {
    const idbData = await loadROMFromIDB(config.chipName);
    if (idbData) {
      console.log(`✓ ${config.chipName} ROM loaded from IndexedDB:`, idbData.length, 'bytes');
      return idbData;
    }
  } catch (error) {
    console.warn(`[${config.chipName}] IndexedDB ROM load error:`, error);
  }

  // ── 3. Not found anywhere — caller should show ROMUploadPrompt ───────────

  console.warn(
    `[${config.chipName}] ROM not found on disk or in IndexedDB.\n` +
    `Expected location: ${config.basePath}/\n` +
    `Required files: ${config.files.filter(f => f.required).map(f => f.name).join(', ')}`
  );
  return null;
}

/**
 * Helper: Load TR-707 ROMs
 */
export async function loadTR707ROMs(): Promise<Uint8Array | null> {
  return loadChipROMs(TR707_ROM_CONFIG);
}

/**
 * Helper: Load SP0250 ROMs
 */
export async function loadSP0250ROMs(): Promise<Uint8Array | null> {
  return loadChipROMs(SP0250_ROM_CONFIG);
}

/**
 * Helper: Load TMS5220 ROMs
 */
export async function loadTMS5220ROMs(): Promise<Uint8Array | null> {
  return loadChipROMs(TMS5220_ROM_CONFIG);
}

/**
 * Helper: Load Votrax ROMs
 */
export async function loadVotraxROMs(): Promise<Uint8Array | null> {
  return loadChipROMs(VOTRAX_ROM_CONFIG);
}

/**
 * Helper: Load C352 ROMs
 */
export async function loadC352ROMs(): Promise<Uint8Array | null> {
  return loadChipROMs(C352_ROM_CONFIG);
}

/**
 * Helper: Load K054539 ROMs
 */
export async function loadK054539ROMs(): Promise<Uint8Array | null> {
  return loadChipROMs(K054539_ROM_CONFIG);
}

/**
 * Helper: Load ICS2115 ROMs
 */
export async function loadICS2115ROMs(): Promise<Uint8Array | null> {
  return loadChipROMs(ICS2115_ROM_CONFIG);
}

/**
 * Helper: Load RF5C400 ROMs
 */
export async function loadRF5C400ROMs(): Promise<Uint8Array | null> {
  return loadChipROMs(RF5C400_ROM_CONFIG);
}

/**
 * Helper: Load ES5503 ROMs
 */
export async function loadES5503ROMs(): Promise<Uint8Array | null> {
  return loadChipROMs(ES5503_ROM_CONFIG);
}


/**
 * The D-50's two PCM ROMs out of a combined image, or null when it is too short. They are its last megabyte: an image
 * cached before 2026-12-25 starts with 64 KB of firmware.
 */
export function splitD50ROMs(image: Uint8Array): { ic30: Uint8Array; ic29: Uint8Array } | null {
  const chip = 512 * 1024;
  if (image.length < 2 * chip) return null;
  return { ic30: image.slice(-2 * chip, -chip), ic29: image.slice(-chip) };
}

/**
 * Helper: Load the D50 PCM ROMs, or null if not found.
 */
export async function loadD50ROMs(): Promise<{ ic30: Uint8Array; ic29: Uint8Array } | null> {
  const image = await loadChipROMs(D50_ROM_CONFIG);
  return image && splitD50ROMs(image);
}

/**
 * Helper: Load VFX ROMs
 * Returns array of sample ROM banks for VFX's loadSampleROM() method, or null if not found.
 */
export async function loadVFXROMs(): Promise<Uint8Array[] | null> {
  const combinedROM = await loadChipROMs(VFX_ROM_CONFIG);
  if (!combinedROM) return null;

  // Split into sample ROM banks (u14, u15, u16)
  const banks = [
    combinedROM.slice(0, 512 * 1024),           // Bank 0: u14
    combinedROM.slice(512 * 1024, 1024 * 1024), // Bank 1: u15
    combinedROM.slice(1024 * 1024, 1536 * 1024), // Bank 2: u16
  ];

  return banks;
}

/**
 * The VFX operating system (OS 2.10B, two 64 KB halves) out of the combined image. It holds the effect programs and
 * the effect menu; the user supplies it in vfx.zip. Null when the zip has no firmware: the synth then plays dry.
 */
export function splitVFXFirmware(image: Uint8Array): { high: Uint8Array; low: Uint8Array } | null {
  const low = image.slice(1536 * 1024, 1600 * 1024);
  const high = image.slice(1600 * 1024, 1664 * 1024);
  if (high.length < 64 * 1024 || !high.some(Boolean) || !low.some(Boolean)) return null;
  return { high, low };
}

export async function loadVFXFirmware(): Promise<{ high: Uint8Array; low: Uint8Array } | null> {
  const image = await loadChipROMs(VFX_ROM_CONFIG);
  return image && splitVFXFirmware(image);
}

/**
 * Helper: Load Roland SA ROMs
 * Returns combined 384KB ROM buffer (IC5, IC6, IC7)
 */
export async function loadRolandSAROMs(): Promise<Uint8Array | null> {
  return await loadChipROMs(ROLANDSA_ROM_CONFIG);
}

/**
 * ZSG-2 (ZOOM ZSG-2) ROM configuration
 * Used in ZOOM GFX-8, Studio 1201 effects processors
 * ROM contains 4-bit ADPCM compressed sample data
 */
export const ZSG2_ROM_CONFIG: ChipROMConfig = {
  chipName: 'ZSG2',
  basePath: '/roms/zsg2',
  zipFile: 'zsg2.zip',
  combinedFile: 'zsg2_samples.bin',
  combinedSize: 2 * 1024 * 1024,  // 2MB (Taito Capriccio Cyclone e69-02.ic3)
  files: [
    { name: 'e69-02.ic3', offset: 0, required: true },
  ],
};

/**
 * KS0164 (Samsung KS0164) ROM configuration
 * Samsung GM wavetable synth — used in OEM sound cards
 */
export const KS0164_ROM_CONFIG: ChipROMConfig = {
  chipName: 'KS0164',
  basePath: '/roms/ks0164',
  zipFile: 'ks0164.zip',
  combinedFile: 'ks0164_samples.bin',
  combinedSize: 4 * 1024 * 1024,  // 4MB (dgPIX Funky Ball flash.u3)
  files: [
    { name: 'flash.u3', offset: 0, required: true },
  ],
};

/**
 * SWP00 (Yamaha MU50 AWM2) ROM configuration
 * Yamaha XG wave ROM for MU50 tone generator
 */
export const SWP00_ROM_CONFIG: ChipROMConfig = {
  chipName: 'SWP00',
  basePath: '/roms/swp00',
  zipFile: 'swp00.zip',
  combinedFile: 'swp00_wave.bin',
  combinedSize: 4 * 1024 * 1024,  // 4MB (Yamaha MU50: xq057c0.ic18 + xq058c0.ic19)
  files: [
    { name: 'xq057c0.ic18', offset: 0, required: true },
    { name: 'xq058c0.ic19', offset: 2 * 1024 * 1024, required: true },
  ],
};

/**
 * SWP20 (Yamaha MU80 AWM2) ROM configuration
 * Yamaha XG wave ROM for MU80 tone generator (same AWM2 family as SWP00)
 */
export const SWP20_ROM_CONFIG: ChipROMConfig = {
  chipName: 'SWP20',
  basePath: '/roms/swp20',
  zipFile: 'swp20.zip',
  combinedFile: 'swp20_wave.bin',
  combinedSize: 8 * 1024 * 1024,  // 8MB (Yamaha MU80: 4×2MB)
  files: [
    { name: 'xq012b0-822.bin', offset: 0, required: true },
    { name: 'xq013b0-823.bin', offset: 2 * 1024 * 1024, required: true },
    { name: 'xq089b0-824.bin', offset: 4 * 1024 * 1024, required: true },
    { name: 'xq090b0-825.bin', offset: 6 * 1024 * 1024, required: true },
  ],
};

/**
 * RolandGP (Roland TC6116) ROM configuration
 * Roland JV-80 / JV-880 wave ROMs (MAME set jv880)
 */
export const ROLANDGP_ROM_CONFIG: ChipROMConfig = {
  chipName: 'RolandGP',
  basePath: '/roms/rolandgp',
  zipFile: 'rolandgp.zip',
  combinedFile: 'rolandgp_wave.bin',
  combinedSize: 4 * 1024 * 1024,  // 4MB (Roland JV-880: roland-a + roland-b)
  files: [
    { name: 'roland-a_r15209312_lh5375n2.ic27', offset: 0, required: true },
    { name: 'roland-b_r15209313_lh5375n3.ic25', offset: 2 * 1024 * 1024, required: true },
  ],
};


/**
 * Helper: Load ZSG2 ROMs
 */
export async function loadZSG2ROMs(): Promise<Uint8Array | null> {
  return loadChipROMs(ZSG2_ROM_CONFIG);
}

/**
 * Helper: Load KS0164 ROMs
 */
export async function loadKS0164ROMs(): Promise<Uint8Array | null> {
  return loadChipROMs(KS0164_ROM_CONFIG);
}

/**
 * Helper: Load SWP00 ROMs
 */
export async function loadSWP00ROMs(): Promise<Uint8Array | null> {
  return loadChipROMs(SWP00_ROM_CONFIG);
}

/**
 * Helper: Load SWP20 ROMs
 */
export async function loadSWP20ROMs(): Promise<Uint8Array | null> {
  return loadChipROMs(SWP20_ROM_CONFIG);
}

/**
 * Helper: Load RolandGP ROMs
 */
export async function loadRolandGPROMs(): Promise<Uint8Array | null> {
  return loadChipROMs(ROLANDGP_ROM_CONFIG);
}

// ============================================================================
// Speech Synth ROM Configs
// ============================================================================

/**
 * S14001A ROM configuration (Berzerk speech)
 * Two 2KB voice ROMs concatenated = 4KB
 */
export const S14001A_ROM_CONFIG: ChipROMConfig = {
  chipName: 'S14001A',
  basePath: '/roms/berzerk',
  zipFile: 'berzerk.zip',
  combinedFile: 's14001a_speech.bin',
  combinedSize: 4096,
  files: [
    { name: 'berzerk_r_vo_1c.1c', offset: 0, size: 2048, required: true },
    { name: 'berzerk_r_vo_2c.2c', offset: 2048, size: 2048, required: true },
  ],
};

/**
 * VLM5030 ROM configuration (Track & Field speech)
 * Single 8KB speech ROM
 */
export const VLM5030_ROM_CONFIG: ChipROMConfig = {
  chipName: 'VLM5030',
  basePath: '/roms/trackfld',
  zipFile: 'trackfldc.zip',
  combinedFile: 'c9_d15.bin',
  combinedSize: 8192,
  files: [
    { name: 'c9_d15.bin', offset: 0, size: 8192, required: true },
  ],
};

/**
 * HC55516 ROM configuration (Sinistar speech)
 * Four 4KB speech ROMs in address order: IC7($B000), IC5($C000), IC6($D000), IC4($E000)
 */
export const HC55516_ROM_CONFIG: ChipROMConfig = {
  chipName: 'HC55516',
  basePath: '/roms/sinistar',
  zipFile: 'sinistar.zip',
  combinedFile: 'sinistar_speech.bin',
  combinedSize: 16384,
  files: [
    { name: 'speech.ic7', offset: 0, size: 4096, required: true },
    { name: 'speech.ic5', offset: 4096, size: 4096, required: true },
    { name: 'speech.ic6', offset: 8192, size: 4096, required: true },
    { name: 'speech.ic4', offset: 12288, size: 4096, required: true },
  ],
};

export async function loadS14001AROMs(): Promise<Uint8Array | null> {
  return loadChipROMs(S14001A_ROM_CONFIG);
}

export async function loadVLM5030ROMs(): Promise<Uint8Array | null> {
  return loadChipROMs(VLM5030_ROM_CONFIG);
}

export async function loadHC55516ROMs(): Promise<Uint8Array | null> {
  return loadChipROMs(HC55516_ROM_CONFIG);
}

/**
 * Synth type -> ROM config, for every synth whose ROM loading goes through loadChipROMs
 * (the load*ROMs helpers above). The upload dialog uses it to cache an uploaded ROM under
 * the key loadChipROMs reads back.
 */
export const ROM_CONFIG_BY_SYNTH_TYPE: Readonly<Record<string, ChipROMConfig>> = {
  MAMETR707: TR707_ROM_CONFIG,
  MAMESP0250: SP0250_ROM_CONFIG,
  MAMETMS5220: TMS5220_ROM_CONFIG,
  MAMEVotrax: VOTRAX_ROM_CONFIG,
  MAMEC352: C352_ROM_CONFIG,
  MAMEK054539: K054539_ROM_CONFIG,
  MAMEICS2115: ICS2115_ROM_CONFIG,
  MAMERF5C400: RF5C400_ROM_CONFIG,
  MAMEES5503: ES5503_ROM_CONFIG,
  D50: D50_ROM_CONFIG,
  MAMEVFX: VFX_ROM_CONFIG,
  MAMERSA: RDPIANO_ROM_CONFIG,
  MAMEZSG2: ZSG2_ROM_CONFIG,
  MAMEKS0164: KS0164_ROM_CONFIG,
  MAMESWP00: SWP00_ROM_CONFIG,
  MAMESWP20: SWP20_ROM_CONFIG,
  MAMERolandGP: ROLANDGP_ROM_CONFIG,
  MAMES14001A: S14001A_ROM_CONFIG,
  MAMEVLM5030: VLM5030_ROM_CONFIG,
  MAMEHC55516: HC55516_ROM_CONFIG,
  // Optional CPU ROMs of the lemus machines, from the user
  ...LEMUS_ROM_CONFIGS,
  // Sound banks of the TR-707 from the user's own EPROM images: stored in this browser, never fetched from public/
  ...Object.fromEntries(TR707_USER_BANKS.map((bank): [string, ChipROMConfig] => {
    const offsets = romFileOffsets(bank);
    return [bank.rom, {
      chipName: bank.chipName,
      basePath: '',
      exact: true,
      files: Object.entries(bank.files).map(([name, size]) => ({ name, offset: offsets[name], size, required: true })),
    }];
  })),
};

/**
 * Synth types whose engine takes the uploaded ROM files one bank per file (loadROM(bank, data)) rather
 * than as the combined image. They are still cached in the combined layout.
 */
const BANKED_UPLOAD_SYNTH_TYPES: ReadonlySet<string> = new Set(['MAMEVFX']);

/** True when the engine receives the uploaded ROM as one combined buffer at offset 0. */
export function usesCombinedRomUpload(synthType: string): boolean {
  if (SynthRegistry.packageOf(synthType)?.rom) return true;
  return synthType in ROM_CONFIG_BY_SYNTH_TYPE && !BANKED_UPLOAD_SYNTH_TYPES.has(synthType);
}

/** The files a config knows by SHA-1, from a .zip or a loose file, each at its offset. */
export async function romBySha1(config: ChipROMConfig, fileName: string, bytes: ArrayBuffer): Promise<Uint8Array> {
  let given: Uint8Array[] = [new Uint8Array(bytes)];
  if (fileName.toLowerCase().endsWith('.zip')) {
    const JSZip = (await import('jszip')).default;
    const zip = await JSZip.loadAsync(bytes);
    given = await Promise.all(Object.values(zip.files).filter((f) => !f.dir).map((f) => f.async('uint8array')));
  }
  const digests = await Promise.all(given.map(async (data) =>
    Array.from(new Uint8Array(await crypto.subtle.digest('SHA-1', data as BufferSource)), (b) => b.toString(16).padStart(2, '0')).join('')));
  const image = new Uint8Array(Math.max(...config.files.map((f) => f.offset + (f.size ?? 0))));
  // Files that may come one at a time go beside those that are stored already
  const optional = config.files.some((f) => !f.required);
  if (optional) {
    const stored = await loadROMFromIDB(config.chipName).catch(() => null);
    if (stored?.length === image.length) image.set(stored);
    if (!config.files.some((f) => digests.includes(f.sha1!))) {
      throw new Error(`${fileName} has none of the ROMs this synth can use: ${config.files.map((f) => `${f.name}, ${f.size} bytes, SHA-1 ${f.sha1}`).join('; ')}`);
    }
  }
  for (const file of config.files) {
    const found = given[digests.indexOf(file.sha1!)];
    if (!found && !file.required) continue;
    if (!found) throw new Error(`${fileName} is not the ROM that is needed: ${file.name}, ${file.size} bytes, SHA-1 ${file.sha1}`);
    image.set(found, file.offset);
  }
  return image;
}

/**
 * Turn an uploaded file into the combined ROM image loadChipROMs expects: a .zip is unpacked at the
 * config offsets, any other file is taken as the combined image as-is. Null when the synth type has no
 * loadChipROMs-based config; throws when the zip lacks a required file. A packaged synth reads its own files.
 */
export async function resolveUploadedRom(synthType: string, fileName: string, bytes: ArrayBuffer): Promise<Uint8Array | null> {
  const packageRom = SynthRegistry.packageOf(synthType)?.rom;
  if (packageRom) return packageRom.read(fileName, bytes);
  const config = ROM_CONFIG_BY_SYNTH_TYPE[synthType];
  if (!config) return null;
  if (config.files.every((f) => f.sha1)) return romBySha1(config, fileName, bytes);
  if (!fileName.toLowerCase().endsWith('.zip')) {
    if (config.exact) throw new Error(`${fileName} is not a .zip with the ROM files ${config.chipName} needs`);
    return new Uint8Array(bytes);
  }
  const data = await unpackRomZip(bytes, config);
  if (!data) throw new Error(`${fileName} does not contain the ROM files ${config.chipName} needs`);
  return data;
}

/** Store a combined ROM image so later sessions load it without another upload. */
export async function cacheRomImage(synthType: string, data: Uint8Array): Promise<void> {
  const key = SynthRegistry.packageOf(synthType)?.rom?.key ?? ROM_CONFIG_BY_SYNTH_TYPE[synthType]?.chipName;
  if (key) await saveROM(key, data);
}

/**
 * Cache a ROM the user uploaded so later sessions load it without another upload.
 * Resolves false when the synth type has no loadChipROMs-based config (nothing to cache).
 */
export async function cacheUploadedRom(synthType: string, fileName: string, bytes: ArrayBuffer): Promise<boolean> {
  const data = await resolveUploadedRom(synthType, fileName, bytes);
  if (!data) return false;
  await cacheRomImage(synthType, data);
  return true;
}
