import { z } from 'zod';

export const GroupReference = z.string().regex(/^[a-f0-9]{24}$/);
export const GroupAccessStatus = z.object({ mode: z.enum(['off','observe','enforce']), allowed: z.boolean(), reason: z.enum(['open','administrator','login_required','binding_required','left','revoked','unconfirmed','eligible']), groups: z.array(z.object({ ref: GroupReference, label: z.string(), bound: z.boolean(), qqTail: z.string(), state: z.enum(['unbound','present','left','revoked','unconfirmed']) })) });
export const GroupBindingStart = z.object({ groupRef: GroupReference, confirm: z.literal(true) }).strict();
export const GroupBindingChallenge = z.object({ code: z.string().optional(), codeHash: z.string(), groupRef: z.string(), expiresAt: z.string(), status: z.enum(['pending','observed','used','missing']), memberRef: z.string().nullable(), qqTail: z.string().nullable() });
export const GroupBindingConfirm = z.object({ codeHash: z.string().regex(/^[a-f0-9]{64}$/), memberRef: GroupReference, confirm: z.literal(true) }).strict();
export const GroupAccessRevoke = z.object({ userId: z.string().min(1).max(128), groupRef: GroupReference, revoked: z.boolean(), revision: z.number().int().min(0), confirm: z.literal(true) }).strict();
export const GroupAccessAdmin = z.object({ mode: z.string(), sources: z.array(z.object({ sequence: z.number(), updated_at: z.string(), online: z.number(), gap: z.number() })), bindings: z.array(z.object({ userId: z.string(), nickname: z.string(), groupRef: z.string(), qqTail: z.string(), revoked: z.boolean(), revision: z.number(), state: z.string() })), events: z.array(z.object({ sequence: z.number(), group_ref: z.string(), kind: z.string(), event_at: z.string(), member_ref: z.string() })), audit: z.array(z.object({ id: z.number(), user_id: z.string().nullable(), group_ref: z.string(), action: z.string(), actor: z.string(), created_at: z.string() })) });
const base = { sequence: z.number().int().positive().max(Number.MAX_SAFE_INTEGER), groupRef: GroupReference, eventAt: z.string().datetime({offset:true}), online: z.boolean() };
export const GroupAccessSync = z.discriminatedUnion('kind', [
  z.object({ ...base, kind: z.literal('heartbeat') }).strict(),
  z.object({ ...base, kind: z.enum(['join','leave']), memberRef: GroupReference }).strict(),
  z.object({ ...base, kind: z.literal('binding'), memberRef: GroupReference, codeHash: z.string().regex(/^[a-f0-9]{64}$/), qqTail: z.string().regex(/^[0-9]{1,4}$/) }).strict(),
  z.object({ ...base, kind: z.literal('snapshot'), authoritative: z.boolean(), members: z.array(GroupReference).max(10000) }).strict(),
]);
export const GroupAccessSyncResult = z.object({ sequence: z.number().int(), duplicate: z.boolean() });
