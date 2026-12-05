import { z } from 'zod';

export const ApiFailure = z.object({ code: z.string(), message: z.string(), messageDisplay: z.object({hans:z.string(),hant:z.string()}).strict().optional() });
