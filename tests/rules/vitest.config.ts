import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // both files share one emulator; run them one after another so clears don't collide
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 30_000
  }
});
