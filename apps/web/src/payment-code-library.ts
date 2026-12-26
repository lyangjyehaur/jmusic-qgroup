import { useState } from 'react';
import { useSearchParams } from './router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { ArchivePaymentCode, CreatePaymentCode, PaymentCode, PaymentCodeId, PaymentCodeLibrary, PaymentCodeName, PaymentCodeSource, PaymentKind, type Viewer } from '@qgroup/contracts';
import { ApiError } from './api';
import { scopedHttp } from './http';
import { authHttp } from './auth-session';
import { useDurableRecord } from './durable-record';
import { useOperationMessage } from './operation-message';
import { reportOperationFailure } from './operation-failure';
import { errorText, uiText } from './language';
import { preparePaymentImage } from './payment-image';

export const paymentKindLabels = { wechat: uiText("微信"), alipay: uiText("支付寶"), other: uiText("其他") };
const Form = z.object({ kind: PaymentKind, name: z.string().max(160), image: z.string().max(2800000), source: PaymentCodeSource.optional() }).strict();
const Operation = z.discriminatedUnion('command', [
  z.object({ command: z.literal('create'), data: CreatePaymentCode }).strict(),
  z.object({ command: z.literal('archive'), id: PaymentCodeId, data: ArchivePaymentCode }).strict(),
]);
const Draft = z.object({ form: Form, pending: z.object({ key: z.string().uuid(), input: Operation }).strict().optional() }).strict().transform(value => value.pending?.input.command === 'create' && 'image' in value.pending.input.data && !value.form.image ? { ...value, form: { ...value.form, image: value.pending.input.data.image } } : value).refine(value => {
  if (value.form.source && value.form.image) return false;
  if (!value.pending || value.pending.input.command !== 'create') return true;
  const input = value.pending.input.data;
  const name = PaymentCodeName.safeParse(value.form.name);
  return name.success && input.kind === value.form.kind && input.name === name.data && ('image' in input ? input.image === value.form.image && !value.form.source : JSON.stringify(input.source) === JSON.stringify(value.form.source) && !value.form.image);
});
type DraftValue = z.infer<typeof Draft>;
const blank = (): DraftValue => ({ form: { kind: 'wechat', name: '', image: '' } });
// Store one image copy so a valid 2 MB PNG does not require twice the browser quota.
const serialize = (value: DraftValue) => JSON.stringify(value.pending?.input.command === 'create' ? { ...value, form: { ...value.form, image: '' } } : value);
/** Both interfaces share the original account draft, request IDs and frozen image sources. */
export function usePaymentCodeLibrary(viewer: Viewer) {
  const [search] = useSearchParams();
  const source = PaymentCodeSource.safeParse({ event_id: search.get('event'), version: Number(search.get('version')), kind: search.get('kind') });
  const queryClient = useQueryClient(), key = 'qgroup:rebuild:payment-codes:v1:' + viewer.scope, queryKey = ['private', viewer.scope, 'payment-codes'];
  const library = useQuery({ queryKey, queryFn: () => scopedHttp(viewer).requestContract('GET /api/v2/me/payment-codes', {  }) });
  const record = useDurableRecord({ sharedAccount:true,key, scope:viewer.scope, seed:blank, parse:raw=>Draft.parse(JSON.parse(raw)), serialize,
    dirty:value=>!!value.form.image||!!value.form.name||!!value.form.source, pending:value=>!!value.pending });
  const {value:draft,replace:setDraft,busy,setBusy,active,dirty} = record;
  const [error,setError]=useState(''),[message,setMessage]=useOperationMessage(),[remove,setRemove]=useState<z.infer<typeof PaymentCode>>();
  const blocked=record.locked;
  const requestedSource = source.success ? source.data : undefined;
  const importQuery = useQuery({ queryKey: ['private', viewer.scope, 'payment-code-import', requestedSource], queryFn: () => scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/settlement/history/:version/assets', { params: { id: requestedSource!.event_id, version: String(requestedSource!.version) } }), enabled: !!requestedSource });
  function change(form: DraftValue['form']) { record.change({ form }); setError(''); setMessage(''); }
  async function upload(file: File) {
    if (blocked) return; setBusy(true); setError('');
    try { const image = await preparePaymentImage(file); if (active.current) { setBusy(false); change({ ...draft.form, image, source: undefined }); } }
    catch (failure) { if (active.current) setError(failure instanceof Error ? errorText(failure) : uiText("圖片無法讀取")); }
    finally { if (active.current) setBusy(false); }
  }
  async function send(operation?: z.infer<typeof Operation>) {
    if (busy || record.unavailable) return;
    const parsed = Operation.safeParse(operation ?? draft.pending?.input); if (!parsed.success) { setError(uiText("請選擇圖片，名稱最多 40 字。")); return; }
    const pending = draft.pending ?? { key: crypto.randomUUID(), input: parsed.data }, next = { ...draft, pending };
    if (!record.begin()) return;
    if (!await record.persist(next) || !active.current) { if (active.current) setBusy(false); return; }
    setDraft(next); setBusy(true); setError(''); setMessage(''); setRemove(undefined);
    let accepted=false;
    try {
      const input = pending.input;
      const result = input.command === 'create' ? await authHttp(viewer).requestContract('POST /api/v2/me/payment-codes', { body: input.data, requestId: pending.key, requestScope: viewer.scope }) : await authHttp(viewer).requestContract('DELETE /api/v2/me/payment-codes/:codeId', { params: { codeId: input.id }, body: input.data, requestId: pending.key, requestScope: viewer.scope });
      accepted=true;
      if (!active.current) return;
      const cleared = input.command === 'create' ? blank() : { form: draft.form };
      if (!await record.persist(cleared,false,uiText("操作已成功，但本機未能記錄結果；請重新讀取結果。"))) throw Error('storage'); setDraft(cleared);
      if ('id' in result) queryClient.setQueryData(queryKey, (previous: z.infer<typeof PaymentCodeLibrary> | undefined) => previous ? { codes: [result, ...previous.codes.filter(code => code.id !== result.id)] } : undefined);
      else if (input.command === 'archive') queryClient.setQueryData(queryKey, (previous: z.infer<typeof PaymentCodeLibrary> | undefined) => previous ? { codes: previous.codes.filter(code => code.id !== input.id) } : undefined);
      void queryClient.invalidateQueries({ queryKey }); setMessage(input.command === 'create' ? uiText("收款碼已保存。") : uiText("已從我的收款碼移除。"), 'success');
    } catch (failure) {
      if (!active.current) return;
      if (!accepted && failure instanceof ApiError && failure.status < 500 && failure.status !== 429) { const cleared={form:draft.form}; if(await record.persist(cleared)) setDraft(cleared); setError(errorText(failure)); }
      else reportOperationFailure(accepted ? setMessage : setError, failure, accepted, uiText('重試上傳'));
    } finally { if (active.current) setBusy(false); }
  }
  return { library, record, draft, busy, blocked, dirty, error, message, remove, setRemove,
    requestedSource, importQuery, change, upload, send,
    invalidSource: ['event', 'version', 'kind'].some(key => search.has(key)) && !source.success };
}

export type PaymentCodeLibraryController = ReturnType<typeof usePaymentCodeLibrary>;
