/** A lone Sonix instrument (.instr/.ss), or a folder of them, with no song: decoded and appended to the bank. */
import { notify } from '@/stores/useNotificationStore';

export async function addSonixInstruments(files: File[]): Promise<void> {
  const parsed = await Promise.all(
    files.map(async (f) => ({ name: f.name, buffer: await f.arrayBuffer() })),
  );
  const [{ buildSonixInstrumentConfigs }, { useInstrumentStore }] = await Promise.all([
    import('@/lib/import/formats/SonixInstrumentImport'),
    import('@/stores/useInstrumentStore'),
  ]);
  const { configs, skipped } = buildSonixInstrumentConfigs(parsed);
  const store = useInstrumentStore.getState();
  for (const cfg of configs) store.addInstrument(cfg);
  if (configs.length > 0) {
    notify.success(`Added ${configs.length} Sonix instrument${configs.length > 1 ? 's' : ''}`);
  }
  if (skipped.length > 0) {
    notify.warning(`Skipped ${skipped.length} unsupported file${skipped.length > 1 ? 's' : ''}`);
  }
  if (configs.length === 0 && skipped.length === 0) {
    notify.error('No Sonix instruments found in the file');
  }
}
