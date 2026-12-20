import {decodeViewerDraft} from './page-draft';
import {pageDraftKey,pageBinding} from './page-binding';
import './kimi/generated/music.css';
import { onboardingDraftKey } from './onboarding-record';
import { openDraft,DraftExpired } from './draft-store';
import { onboardingPath } from './onboarding-path';
import { useOperationMessage } from './operation-message';
import { errorText, uiText, displayLocale } from './language';
import { useEffect,useRef,useState } from 'react';
import { Link, useNavigate, useSearchParams } from './router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Heading, Surface, Text } from 'yahha-ui';
import { Button, Field, Checkbox } from './kimi-ui';
import { z } from 'zod';
import { MusicClaimStatus, StartMusicClaim, type Viewer } from '@qgroup/contracts';
import { ApiError } from './api';
import { authHttp } from './auth-session';
import {startMusicRecoveryAuthorization} from './music-recovery-http';
import { scopedHttp } from './http';
import { announceAccountChange } from './account-session';
import { Failure, InfoNotice, LoadingNotice, WarningNotice, PageIntro, useSession } from './shared';
import { MusicRecoveryRecord as Draft } from './music-recovery-record';
import { useDurableValue } from './durable-record';
import { DraftFeedback } from './draft-feedback';
export function MusicRecovery() {
  const session = useSession();
  const [params] = useSearchParams(), navigate = useNavigate();
  const from = params.get('from');
  const [storedWelcome, setStoredWelcome] = useState<string | null>(null);
  const viewer = session.data?.authenticated ? session.data : null;
  useEffect(() => {
    let active = true; setStoredWelcome(null);
    if (viewer) void Promise.resolve().then(()=>openDraft(pageDraftKey(viewer,onboardingDraftKey(viewer.scope, viewer.musicEpoch)), viewer.scope)).then(record => {
      if (!record.raw) return;
      const parsed = {success:true,data:decodeViewerDraft(record.raw,viewer,raw=>z.object({ returnTo: z.string(), viewStep: z.literal('identity') }).parse(JSON.parse(raw)),()=>true)};
      if (active && parsed.success) setStoredWelcome(onboardingPath(parsed.data.returnTo));
    }).catch(() => {});
    return () => { active = false; };
  }, [viewer?.scope, viewer?.musicEpoch]);
  useEffect(() => {
    if (!from && storedWelcome) navigate('/me/music/recover?' + new URLSearchParams({ from: storedWelcome }), { replace: true });
  }, [from, storedWelcome, navigate]);
  const welcome = from && /^\/(?:beta\/)?welcome\?/.test(from) ? from : storedWelcome;
  return <><PageIntro title="找回成分" /><Link className="back" to={welcome ?? '/me/music'}>{welcome ? '返回成分引導' : '回到我的成分'}</Link>{session.isPending ? <LoadingNotice>正在確認帳號…</LoadingNotice> : session.error ? <Failure error={session.error} retry={() => void session.refetch()} /> : <Recovery key={session.data.scope} viewer={session.data} welcome={welcome} />}</>;
}
function Recovery({ viewer, welcome }: { viewer: Viewer; welcome: string | null }) {
  const client = useQueryClient(); const key = 'qgroup:rebuild:music:claim:v1:' + viewer.scope,storedKey=pageBinding(viewer)?.client.draftKey(key)??key;
  const [legacyInvalid]=useState<string|null>(()=>{try{const raw=sessionStorage.getItem(storedKey);if(raw!==null)decodeViewerDraft(raw,viewer,v=>Draft.nullable().parse(JSON.parse(v)),()=>false);return null;}catch{try{return sessionStorage.getItem(storedKey);}catch{return null;}}});
  const record=useDurableValue<z.infer<typeof Draft>|null>({key,scope:viewer.scope,seed:()=>null,parse:raw=>Draft.nullable().parse(JSON.parse(raw)),dirty:value=>!!value,pending:value=>!!value,readOnlyPointer:true});
  const {value:pending,replace:setPending,busy,setBusy,active,persist,begin}=record;
  const [downloaded,setDownloaded]=useState(false),damaged=legacyInvalid??record.damagedRaw;
  const readError=record.readError||legacyInvalid!==null?uiText('無法讀取找回操作紀錄。'):'',blocked=record.unavailable||legacyInvalid!==null;
  const [legacyQQ,setQQ]=useState(''),[pin,setPin]=useState(''),[consent,setConsent]=useState(false),[privacy,setPrivacy]=useState(false),[confirm,setConfirm]=useState(false);
  const [uncertain,setUncertain]=useState(false),[message,setMessage]=useOperationMessage(),[denied,setDenied]=useState(false);
  const cancel=useRef(new AbortController());useEffect(()=>{cancel.current=new AbortController();return()=>cancel.current.abort();},[]);
  useEffect(()=>{setQQ(pending?.legacyQQ??'');setPin('');setConsent(false);setPrivacy(false);setConfirm(false);setUncertain(!!pending);setMessage('');},[record.epoch]);
  useEffect(()=>{setDownloaded(false);},[damaged]);
  useEffect(()=>{if(record.expired){setPin('');setConsent(false);setConfirm(false);}},[record.expired]);
  const queryKey=['private',viewer.scope,'music-claim',pending?.requestId??'current'];
  const claim=useQuery({queryKey,enabled:!blocked,queryFn:async({signal})=>{const result=await readClaim(signal);if(pending)check(result,pending);return result;},refetchOnWindowFocus:'always'});
  const status=claim.data;
  useEffect(()=>{if(status&&status.status!=='none'&&!pending?.action)setUncertain(false);},[claim.dataUpdatedAt]);
  function readClaim(signal?:AbortSignal){
    return record.read(()=>scopedHttp(viewer).requestContract('GET /api/v2/music/claim',{query:{requestId:pending?.requestId},signal}));
  }
  function check(result:z.infer<typeof MusicClaimStatus>,operation:z.infer<typeof Draft>){if(result.status!=='none'&&(result.claimId!==operation.requestId||operation.legacyQQ&&result.legacyQQ&&result.legacyQQ!==operation.legacyQQ))throw Error('找回結果與提交內容不符，請重新查詢。');}
  function failed(error:unknown){if(error instanceof DraftExpired||error instanceof ApiError&&(error.status===401||error.code==='ACCOUNT_CHANGED')){setDenied(true);void client.invalidateQueries({queryKey:['session']});}}
  function update(result:z.infer<typeof MusicClaimStatus>,id?:string){client.setQueryData(['private',viewer.scope,'music-claim',id??'current'],result);}
  async function complete(result:z.infer<typeof MusicClaimStatus>){
    if(!active.current)return false;
    const message=result.status==='completed'?uiText('找回成功。本機記錄保存失敗，請重新載入頁面。'):pending?.action==='cancel'?uiText('已取消找回。本機記錄保存失敗，請重新載入頁面。'):uiText('找回完成紀錄不存在。本機記錄保存失敗，請重新載入頁面。');
    // Group recovery can resolve an old-authority lookup pointer. Archive the
    // stored envelope in the same transaction before replacing it with null.
    if(!await persist(null,!!pageBinding(viewer),message)){if(active.current)setMessage(message,'success');return false;}
    if(!active.current)return false;
    update(result);setPending(null);setConfirm(false);setUncertain(false);setPin('');
    if(result.status==='completed'){announceAccountChange();void client.invalidateQueries({queryKey:['session']});void client.invalidateQueries({queryKey:['private',viewer.scope,'music']});}
    return true;
  }
  async function refresh(){
    if(blocked||denied||!begin())return;setPin('');setConfirm(false);setMessage('');
    try{
      const result=await readClaim(cancel.current.signal);
      if(!active.current)return;if(pending)check(result,pending);update(result,pending?.requestId);
      if(pending&&(result.status==='completed'||pending.action==='cancel'&&result.status==='none')){if(await complete(result))setMessage(result.status==='completed'?uiText("已關聯原成分。"):uiText("已取消找回，原成分與目前帳號均保留。"), 'success');}
      else{setUncertain(false);setMessage(uiText("已重新核對找回狀態；尚未建立關聯時可輸入原口令安全重試。"));}
    }catch(error){if(active.current){failed(error);setUncertain(true);setMessage(error instanceof Error?errorText(error):uiText("無法確認結果"), 'error');}}finally{if(active.current)setBusy(false);}
  }
  async function start(){
    if(blocked||denied||uncertain||pending?.action||status?.status!=='none')return;
    const operation=pending??{requestId:crypto.randomUUID(),legacyQQ:legacyQQ.trim()};
    const parsed=StartMusicClaim.safeParse({...operation,legacyQQ:operation.legacyQQ,pin,consent});
    if(!parsed.success){setMessage(uiText("請輸入舊 QQ 與原來的 4–6 位數字口令，並確認資料用途。"));return;}
    if(!begin())return;setMessage('');let accepted=false;
    try{
      if(!await persist(operation,false,uiText("無法保存找回操作編號，尚未送出口令。"))||!active.current)return;
      setPending(operation);
      const result=await authHttp(viewer).requestContract('POST /api/v2/music/claim/start',{body:parsed.data,signal:cancel.current.signal});accepted=true;
      if(!active.current)return;check(result,operation);if(result.status==='none')throw Error('missing claim');update(result,operation.requestId);setPin('');setConsent(false);setUncertain(false);
    }catch(error){if(!active.current)return;setPin('');setConsent(false);failed(error);
      if(!accepted&&error instanceof ApiError&&error.status<500&&![401,429].includes(error.status)&&error.code!=='ACCOUNT_CHANGED'){
        if(await persist(null,false,uiText("找回失敗。本機記錄保存失敗，請查詢找回進度。"))&&active.current)setPending(null);setMessage(errorText(error), 'error');
      }else{setUncertain(true);setMessage(error instanceof Error ? errorText(error) : uiText("未收到口令驗證的回覆。請查詢找回進度。"), 'error');}
    }finally{if(active.current)setBusy(false);}
  }
  async function authorize(){
    if(blocked||denied||uncertain||pending?.action||!status||status.status!=='pending'||!begin())return;setMessage('');
    const operation={requestId:status.claimId,legacyQQ:status.legacyQQ};
    try{
      if(pending)check(status,pending);
      if(!await persist(operation,true)||!active.current)return;setPending(operation);
      const result=await startMusicRecoveryAuthorization(viewer,{mode:viewer.authenticated?'bind':'login',confirm:true,musicClaimId:operation.requestId,returnTo:welcome ? '/me/music/recover?' + new URLSearchParams({from:welcome}) : '/me/music/recover',acceptPrivacy:privacy,privacyVersion:viewer.privacyVersion},cancel.current.signal);
      if(active.current)window.location.assign(result.authorizeUrl);
    }catch(error){if(active.current){failed(error);setMessage(error instanceof Error?errorText(error):uiText("無法開始 QQ 授權"), 'error');}}finally{if(active.current)setBusy(false);}
  }
  async function act(action:'finish'|'cancel'){
    if(blocked||denied||uncertain||!status||status.status==='none'||status.status==='unavailable'&&action==='finish'||pending?.action&&pending.action!==action||!begin())return;setMessage('');
    const operation=pending?.action?pending:{requestId:status.claimId,legacyQQ:pending?.legacyQQ||status.legacyQQ||undefined,action};
    try{
      if(pending)check(status,pending);
      if(!await persist(operation,true)||!active.current)return;setPending(operation);setConfirm(false);
      const result=await authHttp(viewer).requestContract(action==='finish'?'POST /api/v2/music/claim/finish':'POST /api/v2/music/claim/cancel',{body:{claimId:operation.requestId,confirm:true},signal:cancel.current.signal});
      if(!active.current)return;check(result,operation);
      if(action==='finish'&&result.status!=='completed'||action==='cancel'&&result.status!=='none'&&result.status!=='completed')throw Error('unexpected claim result');
      if(await complete(result))setMessage(result.status==='completed'?uiText("已關聯原成分。"):uiText("已取消找回，原成分與目前帳號均保留。"), 'success');
    }catch(error){if(active.current){failed(error);setUncertain(true);setMessage(error instanceof Error?errorText(error):uiText("未收到找回操作的回覆。請查詢找回進度。"), 'error');}}finally{if(active.current)setBusy(false);}
  }
  if(denied)return <WarningNotice announce actions={<><Button onClick={()=>window.location.reload()}>重新確認帳號</Button></>}>目前帳號已變更。</WarningNotice>;
  return <><DraftFeedback form={{...record,message:message||record.message,readError:damaged!==null&&!record.conflict&&!record.expired?'':record.readError}} navigation={false}/>{damaged!==null&&<Surface role="alert"><Text>找回操作紀錄格式無法辨識。請先下載保全檔，再清除紀錄；原文不會複製到保全版本。</Text><Button disabled={busy||record.loading||record.expired} onClick={()=>{const url=URL.createObjectURL(new Blob([damaged],{type:'application/json'})),link=document.createElement('a');link.href=url;link.download='qgroup-claim-operation-recovery.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);setDownloaded(true);}}>下載舊操作紀錄</Button><Button disabled={!downloaded||busy||record.loading||record.conflict||record.expired} onClick={()=>void(async()=>{if(busy||record.loading||record.conflict||record.expired)return;setBusy(true);try{if(legacyInvalid!==null){if(sessionStorage.getItem(storedKey)!==legacyInvalid)throw Error('原紀錄已有變更，請重新載入核對。');sessionStorage.removeItem(storedKey);}else if(!await persist(null))return;window.location.reload();}catch(error){setMessage(error instanceof Error?errorText(error):uiText("無法清除紀錄"), 'error');}finally{if(active.current)setBusy(false);}})()}>清除已下載的舊紀錄</Button></Surface>}{blocked?null:claim.isPending ? <LoadingNotice>正在讀取找回狀態…</LoadingNotice> : claim.error ? <Failure error={claim.error} retry={() => void refresh()} /> : <Surface className="detail auth-panel">
    {(status?.status === 'none'||status?.status === 'unavailable') && pending?.action ? <WarningNotice announce actions={<><Button disabled={busy||uncertain} onClick={()=>void(async()=>{if(!begin())return;try{if(await complete(status!))setMessage(uiText("已結束原操作核對；可重新找回。"), 'success');}finally{if(active.current)setBusy(false);}})()}>結束失效的原操作</Button></>}>{status.status==='none'?'原找回請求已不存在，請先核對我的成分。':'原找回請求已失效，請先核對我的成分。'}</WarningNotice> : status?.status === 'none' ? <form className="form-layout" onSubmit={event => { event.preventDefault(); void start(); }}>
      <Text>PIN 只用於找回成分；關聯須完成本次 QQ 授權，不會覆蓋目前帳號已有的成分。</Text>
      <Field className="account-field" label={<>舊 QQ</>}><input inputMode="numeric" autoComplete="off" value={legacyQQ} maxLength={12} disabled={busy || uncertain || !!readError || !!pending} onChange={event => setQQ(event.target.value)} /></Field>
      <Field className="account-field" label={<>原口令</>}><input type="password" inputMode="numeric" autoComplete="off" value={pin} maxLength={6} disabled={busy || uncertain || !!readError || !!pending?.action} onChange={event => setPin(event.target.value)} /></Field>
      <Text>4–6 位數字。口令不保存在瀏覽器；忘記口令請聯絡管理員。</Text>
      <Checkbox className="consent" checked={consent} disabled={busy || uncertain || !!readError || !!pending?.action} onChange={event => setConsent(event.target.checked)} label={<><span>確認以舊資料驗證取回權利，並將原成分關聯至完成 QQ 授權的帳號</span></>} />
      <div className="form-actions"><Button type="submit" loading={busy} disabled={busy || !consent || uncertain || !!readError || !!pending?.action || !/^[0-9]{4,12}$/.test(legacyQQ.trim()) || !/^[0-9]{4,6}$/.test(pin.trim())}>驗證原口令</Button></div>
    </form> : status && <>
      <Heading level={2}>{status.name || '原成分'}</Heading><Text>QQ：{status.legacyQQ}</Text>
      {status.status === 'completed' ? <><InfoNotice announce>已關聯原成分。</InfoNotice><Link to={welcome ?? '/me/music'}>{welcome ? '繼續成分引導' : '編輯原成分'}</Link></> : status.status === 'unavailable' ? <WarningNotice announce>找回已過期、成分已變更或已有關聯。取消後可重新找回；如有衝突請聯絡管理員。</WarningNotice> : <>
        <Text>有效至 {new Date(status.expiresAt).toLocaleString(displayLocale())}。</Text>
        {status.status === 'pending' ? <>
          <Text>{viewer.authenticated ? `${uiText("接著授權目前帳號「")}${viewer.nickname}${uiText("」的 QQ，不切換或合併帳號。")}` : '接著授權 QQ，確認登入帳號後再核對成分關聯。'}</Text>
          {!viewer.privacyAccepted && <Checkbox className="consent" checked={privacy} onChange={event => setPrivacy(event.target.checked)} label={<><span>我已閱讀並同意<Link to="/privacy" target="_blank" rel="noreferrer">隱私政策</Link></span></>} />}
          <Button loading={busy} disabled={busy || !!pending?.action || !viewer.qqEnabled || (!viewer.privacyAccepted && !privacy) || uncertain || !!readError} onClick={() => void authorize()}>前往 QQ 授權找回</Button>{!viewer.qqEnabled && <WarningNotice>QQ 登入尚未配置，請聯絡管理員。</WarningNotice>}
        </> : <>
          <Text>將原成分關聯至帳號「{status.targetNickname}」。原選擇、稱呼及聯絡資料會保留；報名與款項不合併。</Text>
          <Checkbox className="consent" checked={confirm} disabled={busy || uncertain || !!readError || !!pending?.action} onChange={event => setConfirm(event.target.checked)} label={<><span>確認這是我的原成分，關聯至目前帳號</span></>} />
          <Button loading={busy} disabled={busy || !confirm || uncertain || !!readError || !!pending?.action} onClick={() => void act('finish')}>確認關聯原成分</Button>
        </>}
      </>}
      {status.status !== 'completed' && !pending?.action && <Button variant="secondary" disabled={busy || uncertain || !!readError || !!pending?.action} onClick={() => void act('cancel')}>取消找回</Button>}
    </>}
    {pending?.action&&!uncertain&&status?.status!=='none'&&status?.status!=='unavailable'&&<Button disabled={busy||blocked} onClick={()=>void act(pending.action!)}>重試{pending.action==='finish'?'關聯':'取消'}</Button>}
    <Button variant="secondary" disabled={busy} onClick={() => void refresh()}>核對找回狀態</Button><Link to="/contact">忘記口令或關聯有誤，聯絡管理員</Link>

  </Surface>}</>;
}
