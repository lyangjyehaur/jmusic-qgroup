import './kimi/generated/account.css';
import { DraftFeedback } from './draft-feedback';
import { Link } from './router';
import { useQuery } from '@tanstack/react-query';
import { Heading, Surface, Text } from 'yahha-ui';
import { Button, Field, Select } from './kimi-ui';
import { PaymentKind, type Viewer } from '@qgroup/contracts';
import { loginLink } from './auth-session';
import { Failure, LoadingNotice, PageIntro, usePageSessionQuery } from './shared';
import { PaymentAssetImage } from './payment-image';
import { paymentKindLabels, usePaymentCodeLibrary } from './payment-code-library';
export { paymentKindLabels } from './payment-code-library';

export function PaymentCodesPage() {
  const sessionQuery=usePageSessionQuery();
  const session = useQuery(sessionQuery);
  return <><PageIntro title="我的收款碼" back={<Link className="back-link" to="/me/accounts">回到帳號</Link>}/>{session.isPending ? <LoadingNotice>正在確認帳號…</LoadingNotice> : session.error ? <Failure error={session.error} retry={() => void session.refetch()} /> : !session.data.authenticated ? <Link to={loginLink('/me/payment-codes')}>登入</Link> : <Library key={session.data.scope} viewer={session.data} />}</>;
}
function Library({ viewer }: { viewer: Viewer }) {
  const { library, record, draft, busy, blocked, dirty, error, message, remove, setRemove,
    requestedSource, importQuery, change, upload, send } = usePaymentCodeLibrary(viewer);
  return <>
    {draft.pending && <Surface role="status"><Text>有待確認的{draft.pending.input.command === 'create' ? '保存' : '移除'}操作。</Text><Button loading={busy} disabled={record.unavailable} onClick={() => void send()}>重試上傳</Button></Surface>}
    <DraftFeedback form={{...record,message:message||record.message}}/>
    {error && <Text role="alert">{error}</Text>}
    {requestedSource && <Surface className="detail"><Heading level={2}>從結算保存收款碼</Heading>{importQuery.isPending ? <LoadingNotice>正在核對原版收款碼…</LoadingNotice> : importQuery.error ? <Failure error={importQuery.error} retry={() => void importQuery.refetch()} /> : !importQuery.data?.can_save ? <Text role="alert">只能保存自己發布結算時使用的收款碼。</Text> : (() => { const code = importQuery.data.codes.find(code => code.kind === requestedSource.kind); return code ? <><Text>第 {requestedSource.version} 版 · {paymentKindLabels[code.kind]}{code.name ? ' · ' + code.name : ''}</Text><PaymentAssetImage url={code.url} scope={viewer.scope} label="原版收款碼" /><Button disabled={blocked || dirty} onClick={() => { change({ kind: code.kind, name: code.name, image: '', source: requestedSource }); }}>帶入原版收款碼</Button>{dirty && !draft.form.source && <Text>先完成或清除下方圖片草稿，再帶入原版收款碼。</Text>}</> : <Text role="alert">原版收款碼不存在，請重新選擇。</Text>; })()}<Link to={'/activities/' + encodeURIComponent(requestedSource.event_id) + '/settlement/images?version=' + requestedSource.version}>回到結算原圖</Link></Surface>}
    {library.isPending ? <LoadingNotice>正在讀取收款碼…</LoadingNotice> : library.error ? <Failure error={library.error} retry={() => void library.refetch()} /> : <Surface className="detail"><Heading level={2}>已保存（{library.data.codes.length}／30）</Heading>{library.data.codes.length ? <ul className="payment-library">{library.data.codes.map(code => <li key={code.id}><Heading level={3}>{paymentKindLabels[code.kind]}{code.name ? ' · ' + code.name : ''}</Heading><PaymentAssetImage url={code.url} scope={viewer.scope} label={paymentKindLabels[code.kind] + '收款碼' + (code.name ? ' ' + code.name : '')} /><Button variant="secondary" disabled={blocked} onClick={() => setRemove(code)}>移除 {code.name || paymentKindLabels[code.kind] + '收款碼'}</Button></li>)}</ul> : <Text>尚未保存收款碼，可在下方新增。</Text>}</Surface>}
    {remove && <Surface role="alert"><Heading level={2}>移除 {remove.name || paymentKindLabels[remove.kind] + '收款碼'}？</Heading><Text>已發布帳單及歷史圖片會保留。</Text><Button disabled={blocked} onClick={() => void send({ command: 'archive', id: remove.id, data: { confirm: true } })}>確認移除</Button><Button variant="secondary" onClick={() => setRemove(undefined)}>取消移除</Button></Surface>}
    <Surface className="detail"><Heading level={2}>新增收款碼</Heading><form className="form-layout" onSubmit={event => { event.preventDefault(); void send({ command: 'create', data: { kind: draft.form.kind, name: draft.form.name, confirm: true, ...(draft.form.source ? { source: draft.form.source } : { image: draft.form.image }) } }); }}>
      <fieldset className="form-fields form-fields-paired" disabled={blocked}><Field label="收款方式"><Select id="payment-kind" value={draft.form.kind} onChange={event => change({ ...draft.form, kind: PaymentKind.parse(event.target.value) })}>{Object.entries(paymentKindLabels).map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}</Select></Field>
      <Field className="account-field" label={<>名稱（選填）</>}><input value={draft.form.name} maxLength={80} onChange={event => change({ ...draft.form, name: event.target.value })} /></Field>
      <Field className="account-field" label={<>收款碼圖片</>}><input type="file" accept="image/png,image/jpeg,image/webp" onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void upload(file); }} /></Field>
      <Text>PNG、JPEG 或 WebP，原始檔最多 15 MB；在瀏覽器轉為最長邊 1600 像素、最多 2 MB 的 PNG。圖片只供本人與使用該碼的活動結算讀取。</Text>
      {draft.form.image && <div className="payment-asset"><img className="payment-asset-thumb" src={'data:image/png;base64,' + draft.form.image} alt="待保存收款碼" /><Button variant="secondary" onClick={() => change({ ...draft.form, image: '' })}>清除待保存圖片</Button></div>}
      {draft.form.source && <><Text>待保存原圖：結算第 {draft.form.source.version} 版 · {paymentKindLabels[draft.form.source.kind]}</Text><Button variant="secondary" onClick={() => change({ ...draft.form, source: undefined })}>清除原圖選擇</Button></>}
      <Button type="submit" disabled={!draft.form.image && !draft.form.source} loading={busy}>保存收款碼</Button></fieldset>
    </form></Surface>
  </>;
}
