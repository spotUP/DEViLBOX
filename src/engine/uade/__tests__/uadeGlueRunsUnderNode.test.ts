// The UADE glue's minimum-Node check keys on `process` alone; a node-hosted worklet scope (tests, census) has one.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { forceUadeWorkerEnvironment } from '../uadeGlue';

it('pins the shipped UADE glue to worker with no node-version throw left', () => {
  const glue = forceUadeWorkerEnvironment(readFileSync(join(__dirname, '../../../../public/uade/UADE.js'), 'utf8'));
  expect(glue).not.toMatch(/typeof process\s*!==?\s*"undefined"\s*&&\s*!process\.versions\?\.bun/);
  expect(glue).toMatch(/ENVIRONMENT_IS_NODE\s*=\s*false/);
});
