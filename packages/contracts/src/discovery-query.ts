import { z } from 'zod';

// Opt in from Beta; retained original pages keep their historical projections.
export const DiscoveryQuery = z.object({ excludeRemoved: z.literal('1').optional() }).passthrough();
