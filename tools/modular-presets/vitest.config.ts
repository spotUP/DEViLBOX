/// <reference types="vitest" />
import { defineConfig } from 'vitest/config';
import { testCpuLimits } from '../../vitest.limits';
import path from 'path';

// Dedicated Vitest config for the modular preset measurement. It lives under
// tools/ and renders for minutes, so it runs on its own, not as part of `npm run test:ci`.
export default defineConfig({
  test: {
    ...testCpuLimits(),
    include: ['tools/modular-presets/*.test.ts'],
    environment: 'happy-dom',
    testTimeout: 600_000,
    hookTimeout: 20000,
    env: { TOKIO_WORKER_THREADS: '1' },
  },
  resolve: {
    alias: {
      '@components': path.resolve(__dirname, '../../src/components'),
      '@hooks': path.resolve(__dirname, '../../src/hooks'),
      '@stores': path.resolve(__dirname, '../../src/stores'),
      '@engine': path.resolve(__dirname, '../../src/engine'),
      '@typedefs': path.resolve(__dirname, '../../src/types'),
      '@utils': path.resolve(__dirname, '../../src/utils'),
      '@constants': path.resolve(__dirname, '../../src/constants'),
      '@lib': path.resolve(__dirname, '../../src/lib'),
      '@generated': path.resolve(__dirname, '../../src/generated'),
      '@contexts': path.resolve(__dirname, '../../src/contexts'),
      '@': path.resolve(__dirname, '../../src'),
    },
  },
});
