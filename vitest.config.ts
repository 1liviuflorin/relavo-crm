import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';
export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: { include: ['tests/**/*.test.ts', 'src/**/*.test.ts'], globalSetup: ['tests/helpers/global-setup.ts'], testTimeout: 20000, fileParallelism: false },
});
