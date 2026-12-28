import { useRef } from 'react';
import { Trash2 } from 'lucide-react';
import type { Member } from './member-access';
import { Link, useLocation } from './router';
import { BetaPersonalPage } from './beta-personal-page';
import { BetaButton, BetaInput } from './beta-ui';
import { BetaSelect } from './beta-fields';
import { BetaDialog } from './beta-dialog';
import { DraftFeedback } from './draft-feedback';
import { Failure, LoadingNotice } from './shared';
import { PaymentAssetImage } from './payment-image';
import { paymentKindLabels, usePaymentCodeLibrary } from './payment-code-library';
import { betaPersonalReturn } from './beta-personal-navigation';
import './beta-payment-codes.css';

function Library({ viewer }: { viewer: Member }) {
  const { library, record, draft, busy, blocked, dirty, error, message, remove, setRemove,
    requestedSource, importQuery, invalidSource, change, upload, send } = usePaymentCodeLibrary(viewer);
  const location = useLocation(), removeTrigger = useRef<HTMLElement | null>(null);
  const sourceCode = importQuery.data?.codes.find(code => code.kind === requestedSource?.kind);
  const sourcePath = requestedSource && '/beta/activities/' + encodeURIComponent(requestedSource.event_id);
  const sourceReturn = requestedSource && betaPersonalReturn(location.state?.betaFrom,
    sourcePath + '?' + new URLSearchParams({ view: 'settlement', version: String(requestedSource.version), assets: '1' }));
  return <div className="beta-payment-codes">
    {draft.pending && <div className="beta-payment-notice" role="status">
      <p>有待確認的{draft.pending.input.command === 'create' ? '保存' : '移除'}操作。</p>
      <BetaButton disabled={busy || record.unavailable} onClick={() => void send()} aria-busy={busy}>
        {busy ? '正在確認…' : '重試上傳'}
      </BetaButton>
    </div>}
    <DraftFeedback form={{ ...record, message: message || record.message }} placement="inline"/>
    {error && <p role="alert">{error}</p>}
    {invalidSource && <p role="alert">結算來源格式不正確，請從原版結算重新選擇收款碼。</p>}
    {requestedSource && <section className="sheet beta-payment-section" aria-label="從結算保存收款碼">
      <h2>從結算保存收款碼</h2>
      {importQuery.isPending ? <LoadingNotice>正在核對原版收款碼…</LoadingNotice>
        : importQuery.error ? <Failure error={importQuery.error} retry={() => void importQuery.refetch()}/>
        : !importQuery.data?.can_save ? <p role="alert">只能保存自己發布結算時使用的收款碼。</p>
        : sourceCode ? <>
          <p>第 {requestedSource.version} 版 · {paymentKindLabels[sourceCode.kind]}{sourceCode.name ? ' · ' + sourceCode.name : ''}</p>
          <PaymentAssetImage url={sourceCode.url} scope={viewer.scope} label="原版收款碼"/>
          <BetaButton disabled={blocked || dirty} onClick={() => change({ kind: sourceCode.kind, name: sourceCode.name, image: '', source: requestedSource })}>帶入原版收款碼</BetaButton>
          {dirty && !draft.form.source && <p>先完成或清除下方圖片草稿，再帶入原版收款碼。</p>}
        </> : <p role="alert">原版收款碼不存在，請重新選擇。</p>}
      <Link className="quiet" to={sourceReturn!}>回到結算原圖</Link>
    </section>}
    {library.isPending ? <LoadingNotice>正在讀取收款碼…</LoadingNotice>
      : library.error ? <Failure error={library.error} retry={() => void library.refetch()}/>
      : <section className="sheet beta-payment-section" aria-label="已保存的收款碼">
        <h2>已保存（{library.data.codes.length}／30）</h2>
        {library.data.codes.length ? <ul className="beta-payment-library">
          {library.data.codes.map(code => <li key={code.id}>
            <div className="beta-payment-heading">
              <h3>{paymentKindLabels[code.kind]}{code.name ? ' · ' + code.name : ''}</h3>
              <BetaButton variant="icon" aria-label={'移除 ' + (code.name || paymentKindLabels[code.kind] + '收款碼')} disabled={blocked}
                onClick={event => { removeTrigger.current = event.currentTarget; setRemove(code); }}><Trash2 className="icon" aria-hidden="true"/></BetaButton>
            </div>
            <PaymentAssetImage url={code.url} scope={viewer.scope} label={paymentKindLabels[code.kind] + '收款碼' + (code.name ? ' ' + code.name : '')}/>
          </li>)}
        </ul> : <p>尚未保存收款碼，可在下方新增。</p>}
      </section>}
    <section className="sheet beta-payment-section" aria-label="新增收款碼">
      <h2>新增收款碼</h2>
      <form onSubmit={event => {
        event.preventDefault();
        void send({ command: 'create', data: { kind: draft.form.kind, name: draft.form.name, confirm: true,
          ...(draft.form.source ? { source: draft.form.source } : { image: draft.form.image }) } });
      }}>
        <fieldset disabled={blocked}>
          <div className="beta-payment-field"><span>收款方式</span><BetaSelect label="收款方式" value={draft.form.kind}
            options={Object.entries(paymentKindLabels).map(([kind, label]) => [kind as typeof draft.form.kind, label] as const)}
            disabled={blocked} onChange={kind => change({ ...draft.form, kind })}/></div>
          <label className="beta-payment-field">名稱（選填）<BetaInput value={draft.form.name} maxLength={80}
            onChange={event => change({ ...draft.form, name: event.target.value })}/></label>
          <label className="beta-payment-field">收款碼圖片<input type="file" accept="image/png,image/jpeg,image/webp"
            aria-describedby="beta-payment-image-hint" onChange={event => {
              const file = event.target.files?.[0]; event.target.value = ''; if (file) void upload(file);
            }}/></label>
          <p id="beta-payment-image-hint" className="beta-payment-hint">PNG、JPEG 或 WebP，原始檔最多 15 MB。圖片只供本人與使用該碼的活動結算讀取。</p>
          {draft.form.image && <div className="payment-asset">
            <img className="payment-asset-thumb" src={'data:image/png;base64,' + draft.form.image} alt="待保存收款碼"/>
            <BetaButton variant="quiet" onClick={() => change({ ...draft.form, image: '' })}>清除待保存圖片</BetaButton>
          </div>}
          {draft.form.source && <div className="beta-payment-notice">
            <p>待保存原圖：結算第 {draft.form.source.version} 版 · {paymentKindLabels[draft.form.source.kind]}</p>
            <BetaButton variant="quiet" onClick={() => change({ ...draft.form, source: undefined })}>清除原圖選擇</BetaButton>
          </div>}
          <div className="beta-payment-actions"><BetaButton type="submit" disabled={blocked || !draft.form.image && !draft.form.source} aria-busy={busy}>
            {busy ? '正在保存…' : '保存收款碼'}
          </BetaButton></div>
        </fieldset>
      </form>
    </section>
    {remove && <BetaDialog title={'移除 ' + (remove.name || paymentKindLabels[remove.kind] + '收款碼') + '？'}
      closeLabel="取消移除" onClose={() => setRemove(undefined)} locked={busy} returnFocus={removeTrigger}
      footer={<><BetaButton variant="secondary" disabled={busy} onClick={() => setRemove(undefined)}>取消</BetaButton>
        <BetaButton disabled={blocked} onClick={() => void send({ command: 'archive', id: remove.id, data: { confirm: true } })}>確認移除</BetaButton></>}>
      <p>已發布帳單及歷史圖片會保留。</p>
    </BetaDialog>}
  </div>;
}

export default function BetaPaymentCodes() {
  const location = useLocation();
  return <BetaPersonalPage title="我的收款碼" legacy={'/me/payment-codes' + location.search}>
    {viewer => <Library viewer={viewer}/>}
  </BetaPersonalPage>;
}
