/** All pad programs with their samples, to and from a .dvbpads file. */
import { getAudioContext } from '../../audio/AudioContextSingleton';
import { useDrumPadStore } from '../../stores/useDrumPadStore';

export async function exportPadConfigs(name: string): Promise<void> {
  const url = URL.createObjectURL(await useDrumPadStore.getState().exportAllConfigs());
  const a = document.createElement('a');
  a.href = url;
  a.download = `${name || 'drumpad'}.dvbpads`;
  a.click();
  URL.revokeObjectURL(url);
}

export function importPadConfigs(): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.dvbpads';
  input.onchange = async () => {
    const file = input.files?.[0];
    if (!file) return;
    try {
      await useDrumPadStore.getState().importConfigs(file, getAudioContext());
    } catch (err) {
      console.error('[padConfigFile] Import failed:', err);
    }
  };
  input.click();
}
