/** One notice for everything a song changed over (ownPlugins.ts), however many chains and instruments it has. */
import { notify } from '@stores/useNotificationStore';

type Change = 'same' | 'differs' | 'gone';

const waiting = new Map<string, Change>();
let timer: ReturnType<typeof setTimeout> | undefined;
/** A song enters in several steps (instruments, mixer, master chain), some of them asynchronous. */
const GATHER_MS = 1500;

const list = (change: Change): string => [...waiting].filter(([, c]) => c === change).map(([name]) => name).join(', ');

export function ownPluginMessage(): string {
  const same = list('same');
  const differs = list('differs');
  const gone = list('gone');
  return [
    'This song used plugins from another server.',
    same && `Built in now: ${same}.`,
    differs && `Built in now, with a slightly different sound: ${differs}.`,
    gone && `No longer there: ${gone}.`,
    'Save the song to keep the change.',
  ].filter(Boolean).join(' ');
}

export function reportOwnPlugin(name: string, change: Change): void {
  waiting.set(name, change);
  clearTimeout(timer);
  timer = setTimeout(() => {
    const message = ownPluginMessage();
    waiting.clear();
    notify.info(message, 12000);
  }, GATHER_MS);
}
