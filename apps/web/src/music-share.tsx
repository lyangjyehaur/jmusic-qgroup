import './kimi/generated/music.css';
import { useOperationMessage } from './operation-message';
import { errorText, uiText } from './language';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from './router';
import { useQuery } from '@tanstack/react-query';
import { Surface, Text } from 'yahha-ui';
import { Button, Field, Select, Checkbox } from './kimi-ui';
import { Download } from 'lucide-react';

import { musicSharePicks, musicSelectionText } from '@qgroup/domain';
import { useMusicMatchSort } from './music-match-sort';
import { scopedHttp } from './http';
import { Failure, EmptyNotice, LoadingNotice, WarningNotice, PageIntro } from './shared';
import { loginLink } from './auth-session';
import { useMusicWorkspace, type MusicSelection } from './music-selection';
import {BetaButton,BetaTextarea} from './beta-ui';
import {BetaCheckbox,BetaSelect} from './beta-fields';
import {betaMyMusic} from './beta-personal-navigation';
import { drawMusicShare, musicShareBlob, type ShareCard } from './music-share-canvas';
const filename = uiText('我的音樂成分.png');
export function MusicSharePage() {
  const workspace = useMusicWorkspace(), location = useLocation();
  return <><PageIntro title="分享成分" back={<Link className="back-link" to={'/me/music' + location.search}>回到我的成分</Link>}/>
    {workspace.state === 'ready' ? <MusicShareContent selection={workspace.selection} /> : workspace.state === 'guest'
      ? <WarningNotice>請先<Link to={loginLink(location.pathname + location.search)}>登入</Link>。</WarningNotice> : <LoadingNotice>正在確認成分…</LoadingNotice>}
  </>;
}
export function MusicShareContent({ selection, beta=false }: { selection: MusicSelection; beta?:boolean }) {
  const [params] = useSearchParams(), { sort, change } = useMusicMatchSort();
  const viewer = selection.viewer;
  const context = useQuery({ queryKey: ['private', viewer.scope, 'music-share', viewer.musicEpoch, sort],
    queryFn: ({ signal }) => scopedHttp(viewer).requestContract('GET /api/v2/me/music/share', { signal, query: { sort } }),
    refetchOnMount: 'always', refetchOnWindowFocus: 'always', staleTime: 0, refetchInterval: 10000 });
  const picks = musicSharePicks(selection.draft.selections, selection.entries), text = musicSelectionText(picks);
  const [contact, setContact] = useState(false), [topMatch, setTopMatch] = useState(!beta), [topContact, setTopContact] = useState(false), [dark, setDark] = useState(true);
  if (selection.unavailable) return <WarningNotice announce>請先在本機原稿提示中完成恢復或保全，再產生分享內容。</WarningNotice>;
  if (selection.readError || selection.draft.requestKey) return <WarningNotice announce>{selection.readError ? '請回到我的成分保全原稿，再產生分享內容。' : '請回到「我的成分」重試保存。'}</WarningNotice>;
  if (!picks.length) return <EmptyNotice>尚未選擇可分享的詞條，請<Link to={(beta?betaMyMusic:'/me/music')+'?'+params}>選擇成分</Link>。</EmptyNotice>;
  const current = context.data && context.isFetchedAfterMount && !context.error ? context.data : undefined;
  const stale = current && (current.profileId !== selection.draft.profileId || current.musicEpoch !== selection.draft.musicEpoch);
  const input: ShareCard | null = current && !stale ? { context: current, picks, origin: window.location.origin,
    contact, topMatch, topContact, dark, draft: selection.dirty || !selection.saved } : null;
  if(beta)return <div className="beta-music-share">
    {selection.dirty&&<p role="status">使用目前草稿產生分享，不會自動保存；推薦同好依已保存成分計算。</p>}
    {picks.length!==selection.draft.selections.length&&<p role="status">{selection.draft.selections.length-picks.length} 個已移除詞條不包含在分享中，原草稿保留。</p>}
    <details className="sheet"><summary>圖片選項</summary><div className="beta-music-share-options">
      <BetaCheckbox label="包含我的聯絡 QQ" value={contact} disabled={!current?.contactQQ} onChange={setContact}/>
      <BetaCheckbox label="包含推薦同好" value={topMatch} disabled={false} onChange={setTopMatch}/>
      {topMatch&&<><BetaSelect label="分享推薦排序" value={sort} disabled={false} options={[["rare","共同項／冷門優先"],["familiar","我的熟悉度優先"]]} onChange={change}/>
        <BetaCheckbox label="包含同好的聯絡 QQ" value={topContact} disabled={!current?.topMatch?.contactQQ} onChange={setTopContact}/></>}
      <BetaSelect label="圖片配色" value={dark?'dark':'light'} options={[["light","淺色"],["dark","深色"]]} disabled={false} onChange={value=>setDark(value==='dark')}/>
      <p>圖片包含稱呼、詞條與選用人數；聯絡 QQ 和推薦同好依勾選加入，不包含私人留言與性別。</p>
    </div></details>
    {context.isPending||!context.isFetchedAfterMount?<LoadingNotice>正在讀取分享資料…</LoadingNotice>:context.error?<Failure error={context.error} retry={()=>void context.refetch()}/>:stale?<WarningNotice announce>目前成分已刪除、重建或移交；請回到我的成分核對並保留原稿。</WarningNotice>:null}
    {input&&<ShareImage signature={JSON.stringify(input)} beta/>}
    <SelectionText key={viewer.scope+':'+text} text={text} beta/>
  </div>;
  return <>
    {selection.dirty && <WarningNotice>使用目前草稿產生分享，不會自動保存。推薦同好仍依已保存成分計算。</WarningNotice>}
    {picks.length !== selection.draft.selections.length && <WarningNotice announce>{selection.draft.selections.length - picks.length} 個已移除詞條不會包含在分享中；原草稿仍保留。</WarningNotice>}
    <div className="share-layout"><Surface className="form-section music-share-options"><div className="section-heading"><span>分享</span><div><h2>分享圖片</h2></div></div><Checkbox className="consent" checked={contact} disabled={!current?.contactQQ} onChange={event => setContact(event.target.checked)} label={<><span>包含我的聯絡 QQ</span></>} />
      <Checkbox className="consent" checked={topMatch} onChange={event => setTopMatch(event.target.checked)} label={<><span>包含推薦同好</span></>} />
      {topMatch && <><Field label="分享推薦排序"><Select aria-label="分享推薦排序" value={sort} onChange={event => change(event.target.value === 'familiar' ? 'familiar' : 'rare')}><option value="rare">共同項／冷門優先</option><option value="familiar">我的熟悉度優先</option></Select></Field>
        <Checkbox className="consent" checked={topContact} disabled={!current?.topMatch?.contactQQ} onChange={event => setTopContact(event.target.checked)} label={<><span>包含同好的聯絡 QQ</span></>} /></>}
      <Field label="圖片配色"><Select aria-label="圖片配色" value={dark ? 'dark' : 'light'} onChange={event => setDark(event.target.value === 'dark')}><option value="light">淺色</option><option value="dark">深色</option></Select></Field>
      <Text>圖片包含成分稱呼、詞條與選用人數；勾選後也會包含推薦同好或聯絡 QQ。不包含私人留言與性別。</Text>
    </Surface>
    {context.isPending || !context.isFetchedAfterMount ? <LoadingNotice>正在讀取分享資料…</LoadingNotice> : context.error ? <Failure error={context.error} retry={() => void context.refetch()} />
      : stale ? <WarningNotice announce>目前成分已刪除、重建或移交；請回到我的成分核對並保留原稿。</WarningNotice> : null}
    {input && <ShareImage signature={JSON.stringify(input)} />}</div>
    <SelectionText key={viewer.scope + ':' + text} text={text} />
  </>;
}
function SelectionText({ text, beta=false }: { text: string; beta?:boolean }) {
  const [, setMessage] = useOperationMessage(), active = useRef(true),field=useRef<HTMLTextAreaElement>(null),[expanded,setExpanded]=useState(false);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  async function copy() {
    try { await navigator.clipboard.writeText(text); if (active.current) setMessage(uiText("已複製詞條清單。"), 'success'); }
    catch { if (active.current) {if(beta){setExpanded(true);requestAnimationFrame(()=>{field.current?.focus();field.current?.select();});}setMessage(uiText("無法自動複製，請選取下方詞條清單手動複製。"), 'error');} }
  }
  if(beta)return <section className="sheet beta-music-share-text"><div className="beta-music-share-actions"><BetaButton variant="secondary" onClick={()=>void copy()}>複製詞條清單</BetaButton><BetaButton variant="quiet" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>{expanded?'收起詞條清單':'查看詞條清單'}</BetaButton></div>
    {expanded&&<BetaTextarea textareaRef={field} aria-label="詞條清單" rows={5} readOnly value={text}/>}
  </section>;
  return <Surface className="form-section share-text"><Field label="詞條清單"><textarea rows={5} readOnly value={text} /></Field>
    <Button variant="secondary" onClick={() => void copy()}>複製詞條清單</Button></Surface>;
}
function ShareImage({ signature, beta=false }: { signature: string; beta?:boolean }) {
  const active = useRef(true), latest = useRef(signature); latest.current = signature;
  const [attempt, setAttempt] = useState(0), [ready, setReady] = useState<{ signature: string; url: string; file: File }>(), [error, setError] = useState(''), [, setMessage] = useOperationMessage(), [busy, setBusy] = useState(false);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  useEffect(() => {
    let live = true, url: string | undefined; const stop=new AbortController(); setReady(undefined); setError(''); setMessage(''); setBusy(false);
    if (!signature) return;
    // Each conversion owns its bitmap. Cancelling an earlier draw must not
    // resize the canvas used by a newer asynchronous PNG conversion.
    const canvas = document.createElement('canvas');
    try {
      drawMusicShare(canvas, JSON.parse(signature) as ShareCard);
      void musicShareBlob(canvas,stop.signal).then(blob => {
        if (!live) return; url = URL.createObjectURL(blob);
        setReady({ signature, url, file: new File([blob], filename, { type: 'image/png' }) });
      }).catch(failure => { if (live) setError(failure instanceof Error ? errorText(failure) : uiText("圖片產生失敗，請重試。")); });
    } catch (failure) { setError(failure instanceof Error ? errorText(failure) : uiText("圖片產生失敗，請重試。")); }
    return () => { live = false; stop.abort(); if (url) URL.revokeObjectURL(url); canvas.width = 0; canvas.height = 0; };
  }, [signature, attempt]);
  const image = ready?.signature === signature ? ready : undefined;
  function download(url: string) { const link = document.createElement('a'); link.href = url; link.download = filename; link.click(); }
  async function share() {
    if (!image || busy) return; const expected = signature, valid = () => active.current && latest.current === expected;
    setBusy(true); setMessage('');
    try {
      // File conversion already completed: preserve the click's native-share activation.
      if (navigator.canShare?.({ files: [image.file] }) && navigator.share) {
        await navigator.share({ files: [image.file], title: uiText('我的音樂成分') }); if (valid()) setMessage(uiText("已完成圖片分享。"), 'success');
      } else if (valid()) { download(image.url); setMessage(uiText("此瀏覽器不支援圖片分享，已改為下載。"), 'success'); }
    } catch (failure) {
      if (!valid()) return;
      if (failure instanceof Error && failure.name === 'AbortError') setMessage(uiText("已取消分享。"), 'success');
      else { download(image.url); setMessage(uiText("圖片分享失敗，已改為下載。"), 'success'); }
    } finally { if (valid()) setBusy(false); }
  }
  return <section aria-label="分享圖片" className={beta?"beta-music-share-preview":"music-share-preview"}>
    {signature && (error ? <div role="alert"><Text>{error}</Text>{beta?<BetaButton variant="secondary" onClick={()=>setAttempt(value=>value+1)}>重新產生圖片</BetaButton>:<Button variant="secondary" onClick={() => setAttempt(value => value + 1)}>重新產生圖片</Button>}</div>
      : image ? <><img src={image.url} onError={() => setError(uiText("圖片無法顯示，請重新產生；仍可複製詞條清單。"))} alt="音樂成分分享圖片；完整詞條可見下方清單" /><div className={beta?"beta-music-share-actions":"page-actions"}><a className="text-link" href={image.url} download={filename}><Download size={16}/>下載圖片</a>{beta?<BetaButton variant="secondary" disabled={busy} onClick={()=>void share()}>{busy?"正在分享…":"分享圖片"}</BetaButton>:<Button variant="secondary" loading={busy} onClick={() => void share()}>分享圖片</Button>}</div></> : <LoadingNotice>正在產生圖片…</LoadingNotice>)}

  </section>;
}
