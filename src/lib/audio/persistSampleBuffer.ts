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

/** Float buffer (channel 0; Paula is mono) as 8-bit signed Amiga PCM stored in unsigned bytes. */
export function bufferToAmigaPcm8(buffer: AudioBuffer): Uint8Array {
  const f32 = buffer.getChannelData(0);
  const pcm8 = new Uint8Array(f32.length);
  for (let i = 0; i < f32.length; i++) {
    const s8 = Math.round(Math.max(-1, Math.min(1, f32[i])) * 127);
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

  // Write-back to UADE chip RAM when editing a UADE enhanced-mode sample.
  const samplePtr = instrument.sample?.uadeSamplePtr;
  if (samplePtr && UADEEngine.hasInstance()) {
    UADEEngine.getInstance().setInstrumentSample(samplePtr, bufferToAmigaPcm8(buffer));
  }
  return dataUrl;
}
