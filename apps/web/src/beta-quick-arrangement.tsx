import { useQuery } from '@tanstack/react-query';
import type { Member } from './member-access';
import { scopedHttp } from './http';
import { durationOptions, extensionWindow } from './beta-extension';
import { uiText } from './language';
import { useEffect, useState, useRef, type RefObject } from 'react';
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
  extend: {title:'延長活動', label:'時間', fields:['durationHours','deadline','deadlineFollowsEnd']},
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

export function BetaQuickArrangementForm({viewer,quick,record,locked,canEdit,edit,submit,rebase,baseline,comparison,showRebase,latestTime,preview,message}:{
  viewer:Member; quick:BetaQuickEdit; record:ReturnType<typeof useDurableRecord<Draft>>; locked:boolean; canEdit:boolean;
  edit:(patch:Partial<Form>,reason?:string)=>void; submit:()=>Promise<void>; rebase:()=>Promise<void>;
  baseline:Form; comparison:boolean; showRebase:boolean; latestTime:string; preview:string; message:string;
}) {
  const form=useRef<HTMLFormElement>(null),focused=useRef(false);
  const {field}=quick,{value:draft,busy,saving}=record,f=draft.form;
  const extending=field==='extend';
  const clock=useQuery({
    queryKey:['private',viewer.scope,'inbox-todos',draft.id],enabled:extending&&!!draft.id,
    retry:false,refetchOnMount:'always',refetchInterval:30000,
    queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/me/todos',{query:{event:draft.id??undefined},signal}),
  });
  const windowTime=extending&&clock.isSuccess&&clock.isFetchedAfterMount?
    extensionWindow(baseline.startsAt,baseline.timezone,baseline.durationHours,Date.parse(clock.data.serverTime)):null;
  const [custom,setCustom]=useState(false);
  const minutes=Math.round(Number(f.durationHours)*60);
  const allowed=!extending||!!windowTime&&minutes>windowTime.base&&minutes<=1440;
  function choose(extra:number){
    if(!windowTime||extra>windowTime.remaining||extra<1)return;
    edit({durationHours:String((windowTime.base+extra)/60)},quick.hasParticipants&&!draft.reason?uiText('延長活動時間'):undefined);
  }
  const otherChanges=betaQuickHasOtherChanges(field,f,baseline);
  useEffect(()=>{
    if(record.needsRestore&&!record.loading&&!record.readError)record.restore();
  },[record.needsRestore,record.loading,record.readError,record.restore]);
  useEffect(()=>{
    if(extending||record.loading||locked||focused.current)return;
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
  const saveLabel=pending?(pending.kind==='save'&&pending.result?'重新讀取已保存安排':'重試保存安排'):extending?'確認延長':'保存';
  return <BetaDialog title={betaQuickFields[field].title} closeLabel="關閉快捷修改" returnFocus={quick.returnFocus}
    locked={busy||record.loading} onClose={()=>void close()} footer={<>
      <BetaButton type="submit" form="beta-quick-arrangement" disabled={busy||record.unavailable||!!draft.legacySource?.reviewRequired||otherChanges||(!pending&&(locked||!record.dirty||!allowed||needsReason&&!draft.reason.trim()&&extending))}
        aria-busy={busy}>{saveLabel}</BetaButton>
      <BetaButton variant="secondary" disabled={busy||record.loading} onClick={()=>void close()}>關閉</BetaButton>
    </>}>
    {record.loading?<p role="status">正在讀取本機原稿…</p>:<form ref={form} id="beta-quick-arrangement" className="beta-quick-form" noValidate onSubmit={e=>{e.preventDefault();if(!otherChanges&&(pending||!locked&&record.dirty&&allowed))void submit();}}>
      <fieldset disabled={locked}>
        {field==='title'&&<label>活動名稱<BetaInput value={f.title} maxLength={120} onChange={e=>edit({title:limit(e.target.value,60)})}/></label>}
        {field==='location'&&<label>地點<BetaInput value={f.location} maxLength={240} onChange={e=>edit({location:limit(e.target.value,120)})}/></label>}
        {field==='description'&&<label>活動說明<BetaTextarea value={f.description} rows={6} maxLength={6000} onChange={e=>edit({description:limit(e.target.value,3000)})}/></label>}
        {extending&&(windowTime?<div className="beta-extend">
          <div>原定結束 <b>{windowTime.local(windowTime.old)}</b></div>
          {windowTime.remaining<1?<p>已達 24 小時上限，無法繼續延長。</p>:<>
            {windowTime.base>windowTime.old&&<small>已超時，從現在起算。</small>}
            <div className="extension-options" role="group" aria-label="延長時間">
              {([30,60,120] as const).map(m=><BetaButton variant="quiet" key={m} disabled={locked||m>windowTime.remaining}
                aria-pressed={!custom&&minutes===windowTime.base+m} onClick={()=>{setCustom(false);choose(m);}}>
                {m===30?'+30 分鐘':m===60?'+1 小時':'+2 小時'}</BetaButton>)}
              <BetaButton variant="quiet" aria-pressed={custom} disabled={locked} onClick={()=>setCustom(true)}>自訂</BetaButton>
            </div>
            {custom&&<BetaSelect label="延長分鐘數" disabled={locked} value={allowed?String(minutes-windowTime.base):''}
              options={Array.from({length:Math.ceil(windowTime.remaining/5)},(_,i)=>{
                const m=Math.min(windowTime.remaining,(i+1)*5);
                return [String(m),windowTime.local(windowTime.base+m)+'（+'+m+uiText(' 分鐘）')] as const;
              })} onChange={v=>choose(Number(v))}/>}
            {windowTime.remaining<120&&<small>最多還可延長 {windowTime.remaining} 分鐘。</small>}
          </>}
          {minutes>windowTime.old&&<div aria-live="polite">延長至 <b>{windowTime.local(minutes)}</b>
            {!allowed&&<p>所選時間已過，請重新選擇。</p>}</div>}
          {allowed&&<small>報名截止{f.deadlineFollowsEnd?'跟隨活動結束':'維持原設定'}。</small>}
        </div>:clock.isError?<BetaButton variant="quiet" onClick={()=>void clock.refetch()}>重新讀取時間</BetaButton>:<p role="status">正在核對活動時間…</p>)}
        {field==='time'&&<>
          <div className="setting-field">日期<BetaDateField kind="date" label="日期" value={f.eventDate??f.startsAt.slice(0,10)} zone={f.timezone} disabled={locked} onChange={eventDate=>edit({eventDate})}/></div>
          <div className="setting-field">開始時間<BetaDateField kind="time" label="開始時間" value={f.startTime??f.startsAt.slice(11)} sessionDate={f.eventDate??f.startsAt.slice(0,10)} dayOffset={f.startDayOffset} zone={f.timezone} disabled={locked} onChange={(startTime,startDayOffset)=>edit({startTime,startDayOffset})}/></div>
          <div className="setting-field">持續時間<BetaSelect label="持續時間" options={durationOptions(f.durationHours,durations)} value={f.durationHours} disabled={locked} onChange={durationHours=>edit({durationHours})}/></div>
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
    {comparison&&<section aria-label="目前已保存的安排"><p>目前已保存的{betaQuickFields[field].label}</p><p className="para">{field==='time'||extending?latestTime:baseline[field]||'未填寫'}</p><small>輸入仍保留，請核對後再保存。</small></section>}
    {!pending&&showRebase&&<BetaButton variant="quiet" disabled={busy||record.unavailable||saving} onClick={()=>void rebase()}>核對目前安排，保留輸入</BetaButton>}
    <DraftFeedback placement="inline" showProgress form={{...record,message:message||record.message}}/>
  </BetaDialog>;
}
