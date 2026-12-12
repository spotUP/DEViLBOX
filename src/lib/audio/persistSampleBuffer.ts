/**
 * Write an edited sample buffer onto an instrument: parameters.sampleUrl +
 * sampleInfo, sample.url (which wins in the engine's url resolution), and the
 * UADE chip RAM copy when the instrument plays from a UADE sample pointer.
 * Single path shared by the Sample Editor and batch sample processing.
 */
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { UADEEngine } from '@engine/uade/UADEEngine';
import type { InstrumentConfig } from '@typedefs/instrument';
import { bufferToDataUrl } from '@utils/audio/SampleProcessing';
import { viewLoopToSample, newSampleConfig, type SampleLoopView } from '@utils/audio/sampleLoopView';

interface SampleInfoLike { name?: string }

/**
 * Float buffer (channel 0; Paula is mono) as 8-bit signed Amiga PCM stored in unsigned bytes, stretched over
 * `length` frames: the chip sample's own byte count, so the edit spans the same time at the chip sample's
 * period. Shrinking averages each output frame's source span (a box filter against aliasing); growing
 * interpolates linearly.
 */
export function bufferToAmigaPcm8(buffer: AudioBuffer, length = buffer.length): Uint8Array {
  const f32 = buffer.getChannelData(0);
  const n = f32.length;
  const r = n / length;
  const pcm8 = new Uint8Array(length);
  for (let i = 0; i < length; i++) {
    let v: number;
    if (r === 1) v = f32[i];
    else if (r > 1) {
      const a = Math.floor(i * r), b = Math.max(a + 1, Math.min(n, Math.floor((i + 1) * r)));
      v = 0;
      for (let k = a; k < b; k++) v += f32[k];
      v /= b - a;
    } else {
      const t = Math.max(0, (i + 0.5) * r - 0.5), k = Math.min(n - 1, Math.floor(t)), k1 = Math.min(n - 1, k + 1);
      v = f32[k] + (f32[k1] - f32[k]) * (t - k);
    }
    const s8 = Math.round(Math.max(-1, Math.min(1, v)) * 127);
    pcm8[i] = s8 < 0 ? s8 + 256 : s8;
  }
  return pcm8;
}

export async function persistSampleBuffer(
  instrument: InstrumentConfig,
  buffer: AudioBuffer,
  label: string,
  loop?: Partial<SampleLoopView>,
): Promise<string> {
  const { updateInstrument } = useInstrumentStore.getState();
  const dataUrl = await bufferToDataUrl(buffer);
  const sampleInfo = (instrument.parameters?.sampleInfo as SampleInfoLike | undefined) ?? null;
  const updates: Parameters<typeof updateInstrument>[1] = {
    parameters: {
      ...instrument.parameters,
      sampleUrl: dataUrl,
      sampleInfo: {
        name: sampleInfo?.name
          ? sampleInfo.name.startsWith(label + '_')
            ? sampleInfo.name
            : label.replace(/\s+/g, '_') + '_' + sampleInfo.name
          : label,
        duration: buffer.duration,
        size: Math.round(((dataUrl.split(',')[1] || '').length * 3) / 4),
        sampleRate: buffer.sampleRate,
        channels: buffer.numberOfChannels,
      },
    },
  };
  // If instrument.sample?.url exists it takes priority in the engine's
  // sampleUrl resolution, so we must also update it here — otherwise the
  // engine recreates the Sampler with the original (pre-edit) sample.url.
  // CRITICAL: Clear audioBuffer — ToneEngine's case 'Sampler' checks
  // config.sample.audioBuffer BEFORE sample.url, so a stale audioBuffer
  // would cause the engine to play the original unedited sample.
  // A loop view (0-1) is written against the NEW buffer, so loop frames follow a length change.
  const loopFields = loop ? viewLoopToSample(loop, instrument.sample, buffer.duration, buffer.sampleRate) : null;
  if (instrument.sample || loopFields) {
    updates.sample = { ...(instrument.sample ?? newSampleConfig(dataUrl)), ...loopFields, url: dataUrl, audioBuffer: undefined };
  }
  updateInstrument(instrument.id, updates);

  // Write-back to UADE chip RAM when editing a UADE enhanced-mode sample: exactly the chip sample's byte
  // count, whatever rate and length the edited buffer has. A longer write overruns the next samples in chip RAM.
  // Without a stored chip length (instrument imported before it was recorded) the bound is unknown: skip.
  const samplePtr = instrument.sample?.uadeSamplePtr;
  const chipLength = instrument.sample?.uadeSampleLength;
  if (samplePtr && chipLength && UADEEngine.hasInstance()) {
    UADEEngine.getInstance().setInstrumentSample(samplePtr, bufferToAmigaPcm8(buffer, chipLength));
  }
  return dataUrl;
}
