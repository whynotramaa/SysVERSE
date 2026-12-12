import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/*/test/**/*.test.ts', 'apps/*/test/**/*.test.ts'],
    testTimeout: 60_000,
    hookTimeout: 60_000,
    // The simulator is synchronous and CPU bound. In worker threads it starves the reporter RPC and
    // vitest reports a spurious "Timeout calling onTaskUpdate"; separate processes don't.
    pool: 'forks',
  },
});
