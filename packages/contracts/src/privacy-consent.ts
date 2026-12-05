import { z } from 'zod';

export const PRIVACY_VERSION = 'unified-2026-11-18';
export const AcceptPrivacy = z.object({ acceptPrivacy: z.literal(true), privacyVersion: z.string().min(1).max(80) }).strict();
export const PrivacyConsent = z.object({ version: z.string(), accepted: z.boolean(), acceptedAt: z.string().nullable() });
export const PrivacyConsentReceipt = z.object({ requestKey: z.string().uuid(), version: z.string(), acceptedAt: z.string() });
