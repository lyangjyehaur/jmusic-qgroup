import { useState, type ReactNode } from 'react';
import { CalendarDays, Check, ChevronDown, Clock3, Download, FilePenLine, History, MapPin,
  Music2, NotebookText, SlidersHorizontal, Timer, UsersRound } from 'lucide-react';
import type { z } from 'zod';
import type { ActivityEditorDraft } from './activity-draft-record';
import type { useDurableRecord } from './durable-record';
import type { schedulePreview } from './activity-schedule';
import { activityCategories, activityCategoryLabel } from './activity-categories';
import { BetaDialog } from './beta-dialog';
import { DraftLeaveConfirmation } from './draft-navigation';
import { displayLocale, uiText } from './language';

type Draft = z.infer<typeof ActivityEditorDraft>;
type LocalRecord = ReturnType<typeof useDurableRecord<Draft>>;
type ComposerProps = {
  record: LocalRecord;
  locked: boolean;
  alreadyCreated: boolean;
  edit: (changes: Partial<Draft['form']>)=>void;
  limit: (value:string, max:number)=>string;
  notes: string;
  eventDate: string;
  startTime: string;
  night: string|null;
  chooseNight: ()=>void;
  preview: ReturnType<typeof schedulePreview>|null;
  countdown: string;
  advanced: boolean;
  toggleAdvanced: ()=>void;
  followEnd: ()=>void;
  submit: (kind:'save'|'publish')=>Promise<void>;
  children: ReactNode;
};

function LocalDraft({record,preview}:Pick<ComposerProps,'record'|'preview'>){
  const [confirm,setConfirm]=useState(false);
  const {form}=record.value;
  return <section className="sheet resume-event" aria-label="本機草稿">
    <div className="flex draft-origin"><FilePenLine className="icon"/>這台裝置有未完成的活動</div>
    <h1>{form.title.trim()||uiText('未命名活動')}</h1>
    <div className="flex"><Music2 className="icon"/>{activityCategoryLabel(form.category)}</div>
    <div className="flex"><CalendarDays className="icon"/><p>{preview?.text||uiText('時間待確認')}</p></div>
    {form.location&&<div className="flex"><MapPin className="icon"/>{form.location}</div>}
    <div className="resume-actions">
      <button className="btn" onClick={record.restore} disabled={record.busy||record.loading}>繼續編輯</button>
      <button className="quiet" onClick={()=>setConfirm(true)} disabled={!record.canDiscard}>捨棄草稿</button>
    </div>
    {confirm&&<BetaDialog title="捨棄本機草稿？" closeLabel="關閉捨棄確認" locked={record.busy} onClose={()=>setConfirm(false)}
      footer={<><button className="btn" onClick={()=>setConfirm(false)} disabled={record.busy}>保留草稿</button>
        <button className="quiet discard" disabled={!record.canDiscard} onClick={()=>void record.discard().then(()=>setConfirm(false))}>確認捨棄</button></>}>
      <p>這台裝置上未提交的內容會消失，已建立的活動草稿不受影響。</p>
    </BetaDialog>}
  </section>;
}

function DraftHistory({record}:{record:LocalRecord}){
  const [open,setOpen]=useState(false);
  if(!record.versions.length)return null;
  return <>
    <button className="quiet" onClick={()=>setOpen(true)}><History className="icon"/>草稿版本（{record.versions.length}）</button>
    {open&&<BetaDialog title="本機草稿版本" closeLabel="關閉草稿版本" onClose={()=>setOpen(false)}>
      {record.versions.map(v=><div className="compose-version" key={v.id}>
        <b>{new Date(v.at).toLocaleString(displayLocale())}</b><p>{v.reason}</p>
        <button className="btn secondary" disabled={record.busy||record.loading||!!record.readError||record.hasPending}
          onClick={async()=>{await record.restoreVersion(v.id);setOpen(false);}}>載入此原稿（保留目前版本）</button>
        <button className="quiet" onClick={()=>{
          const url=URL.createObjectURL(new Blob([v.raw],{type:'application/json'}));
          const link=document.createElement('a');
          link.href=url;link.download='qgroup-draft-'+v.id+'.json';link.click();
          setTimeout(()=>URL.revokeObjectURL(url),1000);
        }}><Download className="icon"/>下載保全檔</button>
      </div>)}
    </BetaDialog>}
  </>;
}

export function BetaComposer(props:ComposerProps){
  const {record,edit,locked,limit,submit,eventDate,startTime,night,preview,advanced}=props;
  const {form:f,pending,legacySource}=record.value;
  const {busy,loading,readError,storageError,needsRestore}=record;
  const submitLocked=busy||props.alreadyCreated||record.unavailable||!!legacySource?.reviewRequired;
  const confirmPublish=pending?.kind==='create'&&pending.input.publish;
  return <>
    {loading&&<p className="hint" role="status">正在讀取本機原稿…</p>}
    {(readError||storageError)&&<section className="sheet compose-error" role="alert">
      {storageError&&<p>{storageError}</p>}
      {readError&&<><p>{readError}</p>{record.expired
        ?<button className="btn secondary" onClick={()=>window.location.reload()}>重新載入頁面</button>
        :<button className="btn secondary" disabled={busy||loading} onClick={()=>void record.recover()}>{record.conflict?'讀取已保存版本':'保全原稿後繼續'}</button>}</>}
    </section>}
    {!loading&&!readError&&(needsRestore?<LocalDraft record={record} preview={preview}/>:
      <form noValidate onSubmit={e=>{e.preventDefault();void submit('publish');}}>
        {legacySource&&<div className="sheet compose-error" role="alert">
          已帶入舊稿。原保存版本：{legacySource.baseRevision??'未記錄'}。{legacySource.reviewRequired?'請先核對目前安排，輸入仍保留。':''}
          {legacySource.notes.map((note,i)=><p key={i}>{note.field}：{note.original||'未填'}。{note.message}。請在對應欄位補齊。</p>)}
        </div>}
        <div className="beta-detail compose-grid">
          <fieldset className="compose-main sheet" disabled={locked} aria-label="活動安排">
            <div className="row compose-heading">
              <h1>發起活動</h1>
              <label className="category-picker"><Music2 className="icon"/>
                <select aria-label="活動類型" value={f.category} onChange={e=>edit({category:e.target.value})}>
                  {activityCategories.map(([key,label])=><option key={key} value={key}>{label}</option>)}
                </select><ChevronDown className="icon"/>
              </label>
            </div>
            <input className="compose-title" aria-label="活動名稱" required placeholder="活動名稱" maxLength={120}
              value={f.title} onChange={e=>edit({title:limit(e.target.value,60)})}/>
            <div className="schedule-block">
              <label><span><CalendarDays className="icon"/>活動日期</span>
                <input id="activity-date" type="date" required value={eventDate} onChange={e=>edit({eventDate:e.target.value,startTime})}/>
              </label>
              <label><span><Clock3 className="icon"/>開始時間</span>
                <input type="time" required step="1" value={startTime} onChange={e=>edit({startTime:e.target.value,eventDate})}/>
              </label>
              <label><span><Timer className="icon"/>持續時間</span>
                <select required value={f.durationHours} onChange={e=>edit({durationHours:e.target.value})}>
                  {Array.from({length:24},(_,i)=><option key={i+1} value={String(i+1)}>{i+1} 小時</option>)}
                </select>
              </label>
              {night!==null&&<button type="button" className="row compose-night" aria-haspopup="dialog" onClick={props.chooseNight}>
                <span>凌晨屬於哪一晚</span><span className="flex">{night}<ChevronDown className="icon"/></span>
              </button>}
              <div className="compose-summary" aria-live="polite">
                {preview?<><p>{preview.requiresConfirmation?preview.text:preview.range}</p><p>{props.countdown}</p></>:<p>{night!==null?'請選擇凌晨屬於哪一晚，核對完整開始與結束日期。':'請填寫有效的活動日期、時間與時長。'}</p>}
              </div>
            </div>
            <label className="compose-line"><MapPin className="icon"/>
              <input id="activity-location" aria-label="地點" placeholder="新增地點（必填）" required maxLength={240}
                value={f.location} onChange={e=>edit({location:limit(e.target.value,120)})}/>
            </label>
            <label className="compose-line"><NotebookText className="icon"/>
              <textarea aria-label="注意事項" placeholder="注意事項、費用或集合方式" rows={2} maxLength={8000}
                value={props.notes} onChange={e=>edit({description:e.target.value,feePolicy:''})}/>
            </label>
          </fieldset>
          <section className="sheet compose-signup">
            <h2 className="flex"><UsersRound className="icon"/>報名設定</h2>
            <fieldset disabled={locked}>
              <label className="row count-line"><span>人數上限<small>{f.capacity==='0'?'0 表示不限人數':'滿額後須確認加入候補'}</small></span>
                <input type="number" inputMode="numeric" min="0" max="500" step="1" aria-label="人數上限" value={f.capacity} onFocus={e=>e.target.select()} onChange={e=>edit({capacity:e.target.value})}/>
              </label>
              <label className="row count-line"><span>最低成團人數<small>{f.minimumParticipants==='0'?'0 表示不設門檻':'開始時未達人數會自動取消'}</small></span>
                <input type="number" inputMode="numeric" min="0" max="500" step="1" aria-label="最低成團人數" value={f.minimumParticipants} onFocus={e=>e.target.select()} onChange={e=>edit({minimumParticipants:e.target.value})}/>
              </label>
              <button type="button" className="row more-settings" aria-expanded={advanced} onClick={props.toggleAdvanced}>
                <span className="flex"><SlidersHorizontal className="icon"/>進階設定</span><ChevronDown className="icon"/>
              </button>
              {advanced&&<div className="compose-settings">
                <label>可見性<select value={f.visibility} onChange={e=>edit({visibility:e.target.value as Draft['form']['visibility'],botEnabled:e.target.value==='public'&&f.botEnabled})}>
                  <option value="public">公開</option><option value="invitation">邀請可見</option>
                </select></label>
                <label className="row sync-setting">發布後同步到 QQ 群<input type="checkbox" disabled={f.visibility!=='public'} checked={f.botEnabled} onChange={e=>edit({botEnabled:e.target.checked})}/></label>
                {f.visibility!=='public'&&<small>邀請可見活動不能同步到公開群。</small>}
                <label>報名截止<input id="activity-deadline" type="datetime-local" step="1" value={f.deadline} onChange={e=>edit({deadline:e.target.value})}/></label>
                <button type="button" className="flex follow-end" onClick={props.followEnd}>{f.deadlineFollowsEnd&&<Check className="icon"/>}截止跟隨活動結束</button>
                <label>退出期限<input id="activity-withdrawal" type="datetime-local" step="1" value={f.withdrawalDeadline} onChange={e=>edit({withdrawalDeadline:e.target.value})}/>
                  <small>留空依報名截止時間，發起者與管理員可修改。</small></label>
                <label>活動時區<input value={f.timezone} maxLength={100} placeholder="Asia/Shanghai" onChange={e=>edit({timezone:e.target.value})}/>
                  <small>日期與時間依此時區輸入。</small></label>
              </div>}
            </fieldset>
            <p className="compose-consent">{pending?'操作結果待確認':'發布即以本人報名，並接受以上安排與費用規則。'}</p>
            <button className="btn" type="submit" disabled={submitLocked} aria-busy={busy}>
              {pending?(confirmPublish?'確認發布結果':'確認草稿操作結果'):'發布活動'}
            </button>
            {!pending&&<button type="button" className="quiet" disabled={locked||!!legacySource?.reviewRequired} onClick={()=>void submit('save')}>建立活動草稿</button>}
          </section>
        </div>
      </form>)}
    <div className="compose-links"><DraftHistory record={record}/>{props.children}</div>
    <DraftLeaveConfirmation form={record}/>
  </>;
}
