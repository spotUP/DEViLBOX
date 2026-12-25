/**
 * Pack samples as sound the app can use. A sample of a SoundTracker disk (constants/stDiskPacks) is downloaded on
 * first use, decoded to WAV and kept in the browser cache; every other pack sample is a file the app serves.
 */
import { ST_DISK_BASE_URL } from '@constants/stDiskPacks';
import { arrayBufferToBase64, createWavFile } from '@lib/import/InstrumentConverter';
import { normalizeUrl } from '@utils/urlUtils';
import { isIFF8SVX, parseIFF8SVX } from './IFF8SVXParser';

export const ST_DISK_CACHE_NAME = 'st-disk-samples-v1';
/**
 * Rate of every disk sample: Amiga period 214, as in the WAV files of ST-01 and ST-02 that ship with the app.
 * A tracker plays by period and ignores the rate in an 8SVX header (8363 on these disks), so that rate is not used:
 * it would put the 8SVX samples an octave below the headerless ones.
 */
export const ST_DISK_RATE = 16726;
const DOWNLOAD_TIMEOUT_MS = 30_000;

export const isStDiskUrl = (url: string): boolean => url.startsWith(ST_DISK_BASE_URL);

/** Amiga sample file (IFF 8SVX, or headerless signed 8-bit) to WAV. */
export function amigaSampleToWav(file: ArrayBuffer): ArrayBuffer {
  let pcm = new Int8Array(file);
  if (isIFF8SVX(file)) {
    const svx = parseIFF8SVX(file);
    // Octaves follow each other, the highest (shortest) first, each twice as long.
    pcm = new Int8Array(svx.pcm.subarray(0, Math.floor(svx.pcm.length / (2 ** svx.octaves - 1))));
  }
  if (pcm.length === 0) throw new Error('The sample is empty');
  return createWavFile(Int16Array.from(pcm, (v) => v * 256), ST_DISK_RATE);
}

async function fetchOk(url: string, init?: RequestInit): Promise<ArrayBuffer> {
  const response = await fetch(url, init);
  if (!response.ok) throw new Error(`Failed to fetch sample: ${response.status}`);
  return response.arrayBuffer();
}

async function loadStDiskSample(url: string): Promise<ArrayBuffer> {
  // No cache (private window, full disk) only costs a new download.
  const cache = 'caches' in globalThis ? await caches.open(ST_DISK_CACHE_NAME).catch(() => null) : null;
  const cached = await cache?.match(url).catch(() => undefined);
  if (cached) return cached.arrayBuffer();
  const wav = amigaSampleToWav(await fetchOk(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) }));
  await cache?.put(url, new Response(wav.slice(0), { headers: { 'Content-Type': 'audio/wav' } })).catch(() => undefined);
  return wav;
}

const pending = new Map<string, Promise<ArrayBuffer>>();

/** The audio file behind a pack sample url. Rejects when it cannot be fetched or decoded. */
export async function fetchPackSample(url: string): Promise<ArrayBuffer> {
  if (!isStDiskUrl(url)) return fetchOk(normalizeUrl(url));
  let load = pending.get(url);
  if (!load) {
    load = loadStDiskSample(url).finally(() => pending.delete(url));
    pending.set(url, load);
  }
  // A copy per caller: decodeAudioData detaches the buffer it gets.
  return (await load).slice(0);
}

/** The url an instrument stores: a disk sample as a data url, so a saved song holds the sound itself. */
export async function packSampleInstrumentUrl(url: string): Promise<string> {
  return isStDiskUrl(url) ? `data:audio/wav;base64,${arrayBufferToBase64(await fetchPackSample(url))}` : url;
}
