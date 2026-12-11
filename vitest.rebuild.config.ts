import { defineConfig } from 'vitest/config';
export default defineConfig({ test: {
  // Repeated isolated rehearsals must not accumulate persistent module copies.
  fsModuleCache: false,
  include: ['packages/**/*.test.ts', 'apps/api/**/*.test.ts', 'apps/bot/**/*.test.ts', 'apps/web/**/*.test.ts'],
} });
