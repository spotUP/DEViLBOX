/** The panels of the packaged synths are fetched when first shown: a test that renders one has them loaded first. */
import { DEDICATED_UI_MAP } from '../HardwareUIWrapper';

export async function preloadPackagePanels(): Promise<void> {
  await Promise.all(Object.values(DEDICATED_UI_MAP).map((panel) => (panel as Partial<{ preload(): Promise<void> }>).preload?.()));
}
