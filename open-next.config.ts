import type { OpenNextConfig } from '@opennextjs/aws/types/open-next.js';
export default {
  default: { override: { wrapper: async () => (await import('./infra/aws/wrapper')).default } },
  // All business pages use request-time authorization. Never share rendered staff pages.
  dangerous: { disableIncrementalCache: true },
  buildCommand: 'npm run build -- --webpack',
} satisfies OpenNextConfig;
