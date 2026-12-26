/** Regression for src/test/happyDomObserver.setup.ts: a MutationObserver went silent at the first garbage collection. */
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { expect, it } from 'vitest';

it('a MutationObserver still reports after a garbage collection', async () => {
  setFlagsFromString('--expose-gc');
  const collect = runInNewContext('gc') as () => void;
  const root = document.createElement('div');
  let calls = 0;
  const observer = new MutationObserver(() => { calls++; });
  observer.observe(root, { childList: true, subtree: true });
  await new Promise((r) => setTimeout(r, 20));
  collect();
  root.append(document.createElement('p'));
  await new Promise((r) => setTimeout(r, 20));
  expect(calls).toBe(1);
  observer.disconnect();
});
