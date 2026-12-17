import { defineConfig } from 'vitest/config';
import { ForksPoolWorker } from 'vitest/node';
// Keep the normal isolated fork process and worker environment. Vitest's
// default fork transport writes every transformed module to TMPDIR even when
// fsModuleCache is false; its RPC transport can send the same code in memory.
class InMemoryForksPoolWorker extends ForksPoolWorker {
  override readonly cacheFs = false;
}
export default defineConfig({ test: {
  // Repeated isolated rehearsals must not accumulate persistent module copies.
  fsModuleCache: false,
  pool: { name: 'in-memory-forks', createPoolWorker: options => new InMemoryForksPoolWorker(options) },
  include: ['packages/**/*.test.ts', 'apps/api/**/*.test.ts', 'apps/bot/**/*.test.ts', 'apps/web/**/*.test.ts'],
} });
