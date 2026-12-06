import {z} from 'zod';
import {GroupId} from '@qgroup/contracts';
import type {DB} from '@qgroup/database';
import {decodeErasureJournal,openErasureJournal,type StoredIntent} from './erasure-journal';
const id=z.string().min(1).max(128),digest=z.string().regex(/^[a-f0-9]{64}$/);
export const GroupMusicErasureIntent=z.object({
 version:z.literal(4),kind:z.literal('group_music'),lineageId:z.string().regex(/^[a-f0-9]{32}$/),groupId:GroupId,
 actorRef:id,audience:z.enum(['owner','admin']),command:z.enum(['delete_profile','reset_music']),
 profiles:z.array(z.object({id,userId:id.nullable()}).strict()),entries:z.array(id),shouts:z.array(id),authors:z.array(id),
 documents:z.array(z.object({kind:z.enum(['shouts','shoutHistory','trend','trend_sample']),position:z.number().int().nonnegative(),digest}).strict()),
 requestId:z.string().uuid(),createdAt:z.iso.datetime(),secretHash:digest,signature:digest,
}).strict().superRefine((entry,ctx)=>{
 if(new Set(entry.profiles.map(p=>p.id)).size!==entry.profiles.length||new Set(entry.entries).size!==entry.entries.length||new Set(entry.shouts).size!==entry.shouts.length||new Set(entry.authors).size!==entry.authors.length||new Set(entry.documents.map(d=>d.kind+':'+d.position)).size!==entry.documents.length||entry.command==='delete_profile'&&(entry.profiles.length!==1||entry.entries.length!==0||entry.shouts.length!==0||entry.authors.length!==0||entry.documents.length!==0)||entry.audience==='owner'&&(entry.command!=='delete_profile'||entry.actorRef!=='account:'+entry.profiles[0]?.userId))ctx.addIssue({code:'custom',message:'Invalid group erasure scope'});
});
export type GroupMusicIntent=z.infer<typeof GroupMusicErasureIntent>;
export type GroupStoredIntent=StoredIntent|GroupMusicIntent;
export interface GroupErasureJournal{read():GroupStoredIntent[];append(entry:GroupMusicIntent):void;assertReadable?():void}
export function decodeGroupErasureJournal(source:string):GroupStoredIntent[]{
 if(source&&!source.endsWith('\n'))throw Error('Incomplete erasure journal line');
 return source.split('\n').filter(line=>line.trim()).map(line=>{const value:unknown=JSON.parse(line);return value&&typeof value==='object'&&'version'in value&&value.version===4?GroupMusicErasureIntent.parse(value):decodeErasureJournal(line+'\n')[0]!;});
}
export function groupErasureJournal(db:DB):GroupErasureJournal{return openErasureJournal(db,decodeGroupErasureJournal,entry=>GroupMusicErasureIntent.parse(entry));}
export const groupErasureMarker=(entry:GroupMusicIntent)=>'group:'+entry.groupId+':'+entry.requestId;
