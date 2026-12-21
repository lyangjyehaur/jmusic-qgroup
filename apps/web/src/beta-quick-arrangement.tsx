import { useEffect, useRef, type RefObject } from 'react';
import { Link } from 'react-router-dom';
import type { z } from 'zod';
import type { ActivityEditorDraft } from './activity-draft-record';
import type { useDurableRecord } from './durable-record';
import { BetaDialog } from './beta-dialog';
import { BetaButton, BetaInput, BetaTextarea } from './beta-ui';
import { BetaDateField } from './beta-date-field';
import { BetaSelect } from './beta-fields';
import { DraftFeedback } from './draft-feedback';
import { betaActivities } from './beta-navigation';

type Draft = z.infer<typeof ActivityEditorDraft>;
type Form = Draft['form'];
export const betaQuickFields = {
  title: {title:'修改標題', label:'活動名稱', fields:['title']},
  time: {title:'修改時間', label:'時間', fields:['startsAt','eventDate','startTime','startDayOffset','durationHours','deadline','deadlineFollowsEnd']},
  location: {title:'修改地點', label:'地點', fields:['location']},
  description: {title:'修改說明', label:'活動說明', fields:['description']},
} satisfies Record<string,{title:string;label:string;fields:(keyof Form)[]}>;
export type BetaQuickField = keyof typeof betaQuickFields;
export type BetaQuickEdit = {
  field:BetaQuickField; hasParticipants:boolean; returnFocus:RefObject<HTMLElement|null>;
  onClose:()=>void; onSaved:()=>void;
};
export const betaQuickHasOtherChanges = (field:BetaQuickField,form:Form,baseline:Form) =>
  Object.entries(form).some(([key,value])=>!(betaQuickFields[field].fields as readonly string[]).includes(key)&&value!==baseline[key as keyof Form]);

const durations=Array.from({length:24},(_,i)=>[String(i+1),(i+1)+' 小時'] as const);
const limit=(value:string,max:number)=>Array.from(value).slice(0,max).join('');

export function BetaQuickArrangementForm({quick,record,locked,canEdit,edit,submit,rebase,baseline,comparison,showRebase,latestTime,preview,message}:{
  quick:BetaQuickEdit; record:ReturnType<typeof useDurableRecord<Draft>>; locked:boolean; canEdit:boolean;
  edit:(patch:Partial<Form>)=>void; submit:()=>Promise<void>; rebase:()=>Promise<void>;
  baseline:Form; comparison:boolean; showRebase:boolean; latestTime:string; preview:string; message:string;
}) {
  const form=useRef<HTMLFormElement>(null),focused=useRef(false);
  const {field}=quick,{value:draft,busy,saving}=record,f=draft.form;
  const otherChanges=betaQuickHasOtherChanges(field,f,baseline);
  useEffect(()=>{
    if(record.needsRestore&&!record.loading&&!record.readError)record.restore();
  },[record.needsRestore,record.loading,record.readError,record.restore]);
  useEffect(()=>{
    if(record.loading||locked||focused.current)return;
    const frame=requestAnimationFrame(()=>{
      // The user may already be typing in the reason field before this frame.
      if(!form.current?.contains(document.activeElement)){
        form.current?.querySelector<HTMLElement>('input,textarea,.beta-control')?.focus({preventScroll:true});
      }
      focused.current=true;
    });
    return ()=>cancelAnimationFrame(frame);
  },[record.loading,locked]);
  async function close(){if(await record.canLeave())quick.onClose();}
  const changed=betaQuickFields[field].fields.some(key=>f[key]!==baseline[key]);
  const needsReason=field!=='title'&&quick.hasParticipants&&changed;
  const pending=draft.pending;
  const saveLabel=pending?(pending.kind==='save'&&pending.result?'重新讀取已保存安排':'重試保存安排'):'保存';
  return <BetaDialog title={betaQuickFields[field].title} closeLabel="關閉快捷修改" returnFocus={quick.returnFocus}
    locked={busy||record.loading} onClose={()=>void close()} footer={<>
      <BetaButton type="submit" form="beta-quick-arrangement" disabled={busy||record.unavailable||!!draft.legacySource?.reviewRequired||otherChanges||(!pending&&(locked||!record.dirty))}
        aria-busy={busy}>{saveLabel}</BetaButton>
      <BetaButton variant="secondary" disabled={busy||record.loading} onClick={()=>void close()}>關閉</BetaButton>
    </>}>
    {record.loading?<p role="status">正在讀取本機原稿…</p>:<form ref={form} id="beta-quick-arrangement" className="beta-quick-form" noValidate onSubmit={e=>{e.preventDefault();if(!otherChanges&&(pending||!locked&&record.dirty))void submit();}}>
      <fieldset disabled={locked}>
        {field==='title'&&<label>活動名稱<BetaInput value={f.title} maxLength={120} onChange={e=>edit({title:limit(e.target.value,60)})}/></label>}
        {field==='location'&&<label>地點<BetaInput value={f.location} maxLength={240} onChange={e=>edit({location:limit(e.target.value,120)})}/></label>}
        {field==='description'&&<label>活動說明<BetaTextarea value={f.description} rows={6} maxLength={6000} onChange={e=>edit({description:limit(e.target.value,3000)})}/></label>}
        {field==='time'&&<>
          <div className="setting-field">日期<BetaDateField kind="date" label="日期" value={f.eventDate??f.startsAt.slice(0,10)} zone={f.timezone} disabled={locked} onChange={eventDate=>edit({eventDate})}/></div>
          <div className="setting-field">開始時間<BetaDateField kind="time" label="開始時間" value={f.startTime??f.startsAt.slice(11)} sessionDate={f.eventDate??f.startsAt.slice(0,10)} dayOffset={f.startDayOffset} zone={f.timezone} disabled={locked} onChange={(startTime,startDayOffset)=>edit({startTime,startDayOffset})}/></div>
          <div className="setting-field">持續時間<BetaSelect label="持續時間" options={durations} value={f.durationHours} disabled={locked} onChange={durationHours=>edit({durationHours})}/></div>
          {preview&&<p className="para" aria-live="polite">{preview}</p>}
          <small>報名截止{f.deadlineFollowsEnd?'跟隨活動結束':'維持 '+f.deadline.replace('T',' ')}；退出期限維持原設定。</small>
        </>}
        {(needsReason||!!draft.reason)&&<label>修改原因{needsReason?'（必填）':'（選填）'}<BetaInput aria-label={needsReason?'修改原因（必填）':'修改原因（選填）'} value={draft.reason} maxLength={400} onChange={e=>record.change({...draft,reason:limit(e.target.value,200)})}/>
          {needsReason&&<small>參加者需重新確認安排，原報名仍保留。</small>}</label>}
      </fieldset>
    </form>}
    {otherChanges&&<p role="status">本機原稿還有其他安排的修改，請開啟完整編輯核對{pending?'原保存請求':'後再保存'}。<Link className="quiet" to={betaActivities+'/'+encodeURIComponent(draft.id??'')+'/edit'} state={{betaFrom:betaActivities+'/'+encodeURIComponent(draft.id??'')}}>開啟完整編輯</Link></p>}
    {draft.legacySource?.reviewRequired&&<p>請先核對目前安排與原稿，再保存。</p>}
    {!canEdit&&<p>目前不能修改活動安排；請核對活動狀態與管理權限。</p>}
    {pending&&<p role="status">{pending.kind==='save'&&pending.result?'保存已完成，重新讀取即可更新畫面。':'保存結果尚未確認，重試會沿用原請求。'}</p>}
    {comparison&&<section aria-label="目前已保存的安排"><p>目前已保存的{betaQuickFields[field].label}</p><p className="para">{field==='time'?latestTime:baseline[field]||'未填寫'}</p><small>輸入仍保留，請核對後再保存。</small></section>}
    {!pending&&showRebase&&<BetaButton variant="quiet" disabled={busy||record.unavailable||saving} onClick={()=>void rebase()}>核對目前安排，保留輸入</BetaButton>}
    <DraftFeedback placement="inline" showProgress form={{...record,message:message||record.message}}/>
  </BetaDialog>;
}
