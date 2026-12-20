import { z } from 'zod';

export const AdminLogin = z.object({ key: z.string().refine(value => Array.from(value).length >= 32 && Array.from(value).length <= 256), confirm: z.literal(true) }).strict();
export const AdminSession = z.object({ authenticated: z.literal(true), authMethod: z.enum(['account', 'credential']), scope: z.string(), adminCsrf: z.string(), currentUserId: z.string().nullable(), rescueEnabled: z.boolean() });
export const AdminUser = z.object({ id: z.string(), nickname: z.string(), createdAt: z.string(), isAdmin: z.boolean(), blocked: z.boolean(), blockRevision: z.number().int().min(0), revision: z.number().int(), note: z.string(), manualQQ: z.string(), metadataRevision: z.number().int(), metadataUpdatedAt: z.string().nullable(), identities: z.array(z.object({ provider: z.string(), displayName: z.string(), unionidBound: z.boolean() })), groupConfirmedAt: z.string().nullable().optional(), blacklistedAt: z.string().nullable().optional(), accessReason: z.enum(['blacklisted','qq_required','pending','removed','conflict']).optional() });
export const AdminUsers = z.object({ users: z.array(AdminUser), total: z.number().int(), offset: z.number().int(), limit: z.literal(20), admission: z.object({ mode: z.enum(['off','observe','enforce']), available: z.boolean(), checkedAt: z.string(), authoritySince: z.string().nullable() }).optional() });
export const SaveAdminRole = z.object({ isAdmin: z.boolean(), revision: z.number().int().min(0), confirm: z.literal(true) }).strict();
export const SaveAdminMetadata = z.object({ note: z.string().trim().refine(value => Array.from(value).length <= 1000), manualQQ: z.string().trim().refine(value => !value || /^[1-9][0-9]{4,11}$/.test(value)), revision: z.number().int().min(0), confirm: z.literal(true) }).strict();
export const AdminRoleHistory = z.object({ history: z.array(z.object({ id: z.number().int(), before: z.boolean(), after: z.boolean(), revision: z.number().int(), createdAt: z.string(), actor: z.string() })), nextCursor: z.number().int().nullable() });

export const SavePanelBlacklist = z.object({ blocked: z.boolean(), revision: z.number().int().min(0), confirm: z.literal(true) }).strict();
export const BlockedVisitKind = z.enum(['denied', 'status', 'login', 'page']);
const BlockedVisit = z.object({ id: z.number().int().positive(), kind: BlockedVisitKind, method: z.string(), path: z.string(), address: z.string(), firstAt: z.string(), lastAt: z.string(), count: z.number().int().positive() });
export const BlockedVisits = z.object({ visits: z.array(BlockedVisit), nextCursor: z.number().int().nullable(), retention: z.literal('permanent') });
export const AllBlockedVisits = BlockedVisits.extend({ visits: z.array(BlockedVisit.extend({ userId: z.string(), nickname: z.string(), blocked: z.boolean() })) });
