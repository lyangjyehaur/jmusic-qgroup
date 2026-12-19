import { BetaDateField } from './beta-date-field';
import { BetaCount, BetaSelect, BetaSwitch } from './beta-fields';
import { BetaButton, BetaInput, BetaTextarea } from './beta-ui';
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

const visibilityOptions=[['public',uiText('公開')],['invitation',uiText('邀請可見')]] as const;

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
  preview: ReturnType<typeof schedulePreview>|null;
  countdown: string;
  advanced: boolean;
  toggleAdvanced: ()=>void;
  followEnd: ()=>void;
  submit: (kind:'save'|'publish')=>Promise<void>;
  saved?: boolean;
  published?: boolean;
  dirty?: boolean;
  owner?: boolean;
  onReasonChange?: (value:string)=>void;
  actions?: ReactNode;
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
      <BetaButton onClick={record.restore} disabled={record.busy||record.loading}>繼續編輯</BetaButton>
      <BetaButton variant="quiet" onClick={()=>setConfirm(true)} disabled={!record.canDiscard}>捨棄草稿</BetaButton>
    </div>
    {confirm&&<BetaDialog title="捨棄本機草稿？" closeLabel="關閉捨棄確認" locked={record.busy} onClose={()=>setConfirm(false)}
      footer={<><BetaButton onClick={()=>setConfirm(false)} disabled={record.busy}>保留草稿</BetaButton>
        <BetaButton variant="quiet" className="discard" disabled={!record.canDiscard} onClick={()=>void record.discard().then(()=>setConfirm(false))}>確認捨棄</BetaButton></>}>
      <p>這台裝置上未提交的內容會消失，已建立的活動草稿不受影響。</p>
    </BetaDialog>}
  </section>;
}

function DraftHistory({record}:{record:LocalRecord}){
  const [open,setOpen]=useState(false);
  if(!record.versions.length)return null;
  return <>
    <BetaButton variant="quiet" onClick={()=>setOpen(true)}><History className="icon"/>草稿版本（{record.versions.length}）</BetaButton>
    {open&&<BetaDialog title="本機草稿版本" closeLabel="關閉草稿版本" onClose={()=>setOpen(false)}>
      {record.versions.map(v=><div className="compose-version" key={v.id}>
        <b>{new Date(v.at).toLocaleString(displayLocale())}</b><p>{v.reason}</p>
        <BetaButton variant="secondary" disabled={record.busy||record.loading||!!record.readError||record.hasPending}
          onClick={async()=>{await record.restoreVersion(v.id);setOpen(false);}}>載入此原稿（保留目前版本）</BetaButton>
        <BetaButton variant="quiet" onClick={()=>{
          const url=URL.createObjectURL(new Blob([v.raw],{type:'application/json'}));
          const link=document.createElement('a');
          link.href=url;link.download='qgroup-draft-'+v.id+'.json';link.click();
          setTimeout(()=>URL.revokeObjectURL(url),1000);
        }}><Download className="icon"/>下載保全檔</BetaButton>
      </div>)}
    </BetaDialog>}
  </>;
}

export function BetaComposer(props:ComposerProps){
  const {record,edit,locked,limit,submit,eventDate,startTime,preview,advanced}=props;
  const {form:f,pending,legacySource}=record.value;
  const {busy,loading,readError,storageError,needsRestore}=record;
  const submitLocked=busy||props.alreadyCreated||record.unavailable||!!legacySource?.reviewRequired;
  const confirmPublish=pending?.kind==='publish'||pending?.kind==='create'&&pending.input.publish;
  return <>
    {loading&&<p className="hint" role="status">正在讀取本機原稿…</p>}
    {(readError||storageError)&&<section className="sheet compose-error" role="alert">
      {storageError&&<p>{storageError}</p>}
      {readError&&<><p>{readError}</p>{record.expired
        ?<BetaButton variant="secondary" onClick={()=>window.location.reload()}>重新載入頁面</BetaButton>
        :<BetaButton variant="secondary" disabled={busy||loading} onClick={()=>void record.recover()}>{record.conflict?'讀取已保存版本':'保全原稿後繼續'}</BetaButton>}</>}
    </section>}
    {!loading&&!readError&&(needsRestore?<LocalDraft record={record} preview={preview}/>:
      <form noValidate onSubmit={e=>{e.preventDefault();void submit(props.saved?'save':'publish');}}>
        {legacySource&&<div className="sheet compose-error" role="alert">
          已帶入舊稿。原保存版本：{legacySource.baseRevision??'未記錄'}。{legacySource.reviewRequired?'請先核對目前安排，輸入仍保留。':''}
          {legacySource.notes.map((note,i)=><p key={i}>{note.field}：{note.original||'未填'}。{note.message}。請在對應欄位補齊。</p>)}
        </div>}
        <div className="beta-detail compose-grid">
          <fieldset className="compose-main sheet" disabled={locked} aria-label="活動安排">
            <div className="row compose-heading">
              <h1>{props.published?'編輯活動':props.saved?'編輯草稿':'發起活動'}</h1>
              <BetaSelect label="活動類型" value={f.category} options={activityCategories} icon={<Music2 className="icon"/>}
                disabled={locked} onChange={category=>edit({category})}/>
            </div>
            <BetaInput className="compose-title" aria-label="活動名稱" required placeholder="活動名稱" maxLength={120}
              value={f.title} onChange={e=>edit({title:limit(e.target.value,60)})}/>
            <div className="schedule-block">
              <div className="schedule-row"><span><CalendarDays className="icon"/>活動日期</span>
                <BetaDateField id="activity-date" label="活動日期" kind="date" value={eventDate} zone={f.timezone}
                  disabled={locked} onChange={eventDate=>edit({eventDate,startTime})}/>
              </div>
              <div className="schedule-row"><span><Clock3 className="icon"/>開始時間</span>
                <BetaDateField label="開始時間" kind="time" value={startTime} zone={f.timezone}
                  disabled={locked} sessionDate={eventDate} dayOffset={f.startDayOffset??'0'}
                  onChange={(startTime,startDayOffset)=>edit({startTime,eventDate,startDayOffset})}/>
              </div>
              <div className="schedule-row"><span><Timer className="icon"/>持續時間</span>
                <BetaSelect label="持續時間" value={f.durationHours} disabled={locked} onChange={durationHours=>edit({durationHours})}
                  options={Array.from({length:24},(_,i)=>[String(i+1),String(i+1)+uiText(' 小時')] as const)}/>
              </div>
              <div className="compose-summary" aria-live="polite">
                {preview?<><p>{preview.requiresConfirmation?preview.text:preview.range}</p><p>{props.countdown}</p></>:<p>{f.startDayOffset===''?'請在開始時間選擇凌晨屬於哪一晚。':'請填寫有效的活動日期、時間與時長。'}</p>}
              </div>
            </div>
            <label className="compose-line"><MapPin className="icon"/>
              <BetaInput id="activity-location" aria-label="地點" placeholder="新增地點（必填）" required maxLength={240}
                value={f.location} onChange={e=>edit({location:limit(e.target.value,120)})}/>
            </label>
            <label className="compose-line"><NotebookText className="icon"/>
              <BetaTextarea aria-label="注意事項" placeholder="注意事項、費用或集合方式" rows={2} maxLength={8000}
                value={props.notes} onChange={e=>edit(props.saved?{description:limit(e.target.value,3000)}:{description:e.target.value,feePolicy:''})}/>
            </label>
          </fieldset>
          <section className="sheet compose-signup">
            <h2 className="flex"><UsersRound className="icon"/>報名設定</h2>
            <fieldset disabled={locked}>
              <div className="row count-line"><span>人數上限<small>{f.capacity==='0'?'0 表示不限人數':'滿額後須確認加入候補'}</small></span>
                <BetaCount label="人數上限" max={500} value={f.capacity} disabled={locked} onChange={capacity=>edit({capacity})}/>
              </div>
              <div className="row count-line"><span>最低成團人數<small>{f.minimumParticipants==='0'?'0 表示不設門檻':'開始時未達人數會自動取消'}</small></span>
                <BetaCount label="最低成團人數" max={500} value={f.minimumParticipants} disabled={locked} onChange={minimumParticipants=>edit({minimumParticipants})}/>
              </div>
              <BetaButton variant="plain" className="row more-settings" aria-expanded={advanced} onClick={props.toggleAdvanced}>
                <span className="flex"><SlidersHorizontal className="icon"/>進階設定</span><ChevronDown className="icon"/>
              </BetaButton>
              {advanced&&<div className="compose-settings">
                <div className="setting-field">可見性
                  <BetaSelect label="可見性" value={f.visibility} options={visibilityOptions} disabled={locked||props.owner===false}
                    onChange={visibility=>edit({visibility,botEnabled:visibility==='public'&&f.botEnabled})}/>
                </div>
                <div className="row sync-setting">發布後同步到 QQ 群
                  <BetaSwitch label="發布後同步到 QQ 群" value={f.botEnabled} disabled={locked||props.owner===false||f.visibility!=='public'} onChange={botEnabled=>edit({botEnabled})}/>
                </div>
                {f.visibility!=='public'&&<small>邀請可見活動不能同步到公開群。</small>}
                <div className="setting-field">報名截止
                  <BetaDateField id="activity-deadline" label="報名截止" kind="datetime" value={f.deadline}
                    fallback={eventDate+'T'+startTime} zone={f.timezone} disabled={locked} onChange={deadline=>edit({deadline})}/>
                </div>
                <BetaButton variant="plain" className="flex follow-end" onClick={props.followEnd}>{f.deadlineFollowsEnd&&<Check className="icon"/>}截止跟隨活動結束</BetaButton>
                <div className="setting-field">退出期限
                  <BetaDateField id="activity-withdrawal" label="退出期限" kind="datetime" value={f.withdrawalDeadline}
                    fallback={f.deadline} zone={f.timezone} disabled={locked||props.owner===false} clearable onChange={withdrawalDeadline=>edit({withdrawalDeadline})}/>
                  <small>留空依報名截止時間，發起者與管理員可修改。</small>
                </div>
                <label>活動時區<BetaInput value={f.timezone} maxLength={100} placeholder="Asia/Shanghai" onChange={e=>edit({timezone:e.target.value})}/>
                  <small>日期與時間依此時區輸入。</small></label>
                {props.saved&&<label>費用規則<BetaTextarea aria-label="費用規則" value={f.feePolicy} rows={2} maxLength={1000} disabled={locked||props.owner===false} onChange={e=>edit({feePolicy:limit(e.target.value,1000)})}/></label>}
                {props.saved&&<label>修改原因（選填）<BetaInput aria-label="修改原因（選填）" value={record.value.reason} maxLength={400} onChange={e=>props.onReasonChange?.(limit(e.target.value,200))}/><small>{props.published?'重要安排變更須填寫原因，原報名仍保留。最多 200 字。':'最多 200 字。'}</small></label>}
              </div>}
            </fieldset>
            {!pending&&<p className="compose-consent">{props.published?(props.dirty?'有未保存修改。':'目前活動安排已保存。'):props.saved?(props.dirty?'有未保存修改，請先保存再發布。':'草稿尚未發布，尚未開放報名。'):'發布即以本人報名，並接受以上安排與費用規則。'}</p>}
            <BetaButton type="submit" disabled={submitLocked||!pending&&(locked||props.saved&&!props.dirty)} aria-busy={busy}>
              {pending?(props.published?(pending.kind==='save'&&pending.result?'重新讀取已保存安排':'重試保存安排'):pending.kind==='remove'?'重試刪除草稿':confirmPublish?'重試發布':'重試保存草稿'):props.published?'保存活動安排':props.saved?'保存活動草稿':'發布活動'}
            </BetaButton>
            {!pending&&!props.saved&&<BetaButton variant="quiet" disabled={locked||!!legacySource?.reviewRequired} onClick={()=>void submit('save')}>建立活動草稿</BetaButton>}
            {props.actions}
          </section>
        </div>
      </form>)}
    <div className="compose-links"><DraftHistory record={record}/>{props.children}</div>
    <DraftLeaveConfirmation form={record}/>
  </>;
}
