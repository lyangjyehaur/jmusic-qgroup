import { useId, useRef, useState } from 'react';
import { ChevronDown, Copy, Link2, MonitorSmartphone, RefreshCw, ShieldCheck } from 'lucide-react';
import { Link } from './router';
import type { Member } from './member-access';
import { useDeviceManager, actionLabels, displayTime } from './device-manager';
import { errorText } from './language';
import { BetaPersonalPage } from './beta-personal-page';
import { BetaDialog } from './beta-dialog';
import { BetaButton, BetaTextarea } from './beta-ui';
import { BetaCheckbox } from './beta-fields';
import './beta-devices.css';

export default function BetaDevices() {
  return <BetaPersonalPage title="登入裝置" legacy="/me/devices">
    {viewer => <DeviceList viewer={viewer}/>}
  </BetaPersonalPage>;
}

type Manager = ReturnType<typeof useDeviceManager>;

function DeviceList({viewer}:{viewer:Member}) {
  const manager = useDeviceManager(viewer);
  const {devices, history, refresh, busy, selected, setSelected, setMessage, message, revoke, record} = manager;
  const trigger = useRef<HTMLElement>(null);
  const target = devices.data?.devices.find(item => !item.current && item.id === selected);
  const locked = busy || !record.ready || !!record.error;
  return <>
    <section className="beta-devices">
      <div className="row">
        <h2>{viewer.nickname}</h2>
        <BetaButton variant="icon" aria-label="重新讀取裝置與紀錄" disabled={busy || devices.isFetching || history.isFetching}
          onClick={() => void refresh()}><RefreshCw className="icon"/></BetaButton>
      </div>
      <div className="sheet personal-list">
        {devices.isPending ? <p className="personal-empty" role="status">正在讀取裝置…</p> : devices.error ?
          <div className="personal-row"><p role="alert" className="personal-copy">{errorText(devices.error)}</p>
            <BetaButton variant="quiet" onClick={() => void devices.refetch()}>重新讀取</BetaButton></div> :
          <ul>{devices.data.devices.map((device, index) => <li className="personal-row" key={device.id}>
            {device.current ? <ShieldCheck className="icon device-current" aria-hidden="true"/> : <MonitorSmartphone className="icon" aria-hidden="true"/>}
            <div className="personal-copy">
              <strong className={device.current?'device-current':undefined}>{device.current ? '目前裝置' : <>其他裝置 {index}</>}</strong>
              <small>授權於 <time dateTime={device.createdAt}>{displayTime(device.createdAt)}</time></small>
            </div>
            {device.current ? <Link className="quiet" to="/me/accounts">前往登出</Link> :
              <BetaButton variant="quiet" aria-label={'撤銷其他裝置 '+index} disabled={locked}
                onClick={event => {trigger.current=event.currentTarget;setSelected(device.id);setMessage('');}}>撤銷</BetaButton>}
          </li>)}</ul>}
        <LinkPanel manager={manager} nickname={viewer.nickname}/>
      </div>
    </section>
    <AccountHistory history={history}/>
    {target && <BetaDialog title="撤銷裝置授權？" closeLabel="關閉撤銷確認" returnFocus={trigger}
      locked={busy} onClose={() => setSelected(null)} footer={<>
        <BetaButton variant="secondary" disabled={busy} onClick={() => setSelected(null)}>保留授權</BetaButton>
        <BetaButton variant="secondary" className="discard" disabled={locked} onClick={() => void revoke(target.id)}>確認撤銷</BetaButton>
      </>}>
      <p>將撤銷「{viewer.nickname}」於 {displayTime(target.createdAt)} 授權的裝置。該裝置上的其他帳號會保留。</p>
      {(record.error || message) && <p role="alert">{record.error || message}</p>}
    </BetaDialog>}
  </>;
}

function LinkPanel({manager, nickname}:{manager:Manager; nickname:string}) {
  const {record, busy, issued, authorize, setAuthorize, issue, revoke, copy, link, clearDamaged, message} = manager;
  const [expanded, setExpanded] = useState(false);
  const panel = useId();
  const locked = busy || !record.ready || !!record.error;
  return <div className="device-link-panel">
    <BetaButton variant="plain" className="device-link-toggle" disabled={busy} aria-expanded={expanded} aria-controls={panel}
      onClick={() => {setAuthorize(false);setExpanded(!expanded);}}>
      <Link2 className="icon" aria-hidden="true"/>
      {issued ? '查看限時連結' : record.value ? '管理未使用連結' : '連接另一臺裝置'}
      <ChevronDown className="icon" aria-hidden="true"/>
    </BetaButton>
    {record.error && <div className="device-link-content">
      <p role="alert">{record.error}</p>
      <BetaButton variant="secondary" onClick={() => void record.refresh()}>重新讀取裝置連結</BetaButton>
      {record.damaged && <BetaButton variant="quiet" onClick={() => void clearDamaged()}>清除損壞的本機連結</BetaButton>}
    </div>}
    {record.expired && <p role="status" className="device-warning">本機連結已到期，請重新產生。</p>}
    {record.value && !busy && !issued && <p role="alert" className="device-warning">上次未能顯示裝置連結。請先撤銷未使用連結，再重新產生。</p>}
    <div id={panel} hidden={!expanded} className="device-link-content">
      {expanded && <>
        <p>「{nickname}」的連結 10 分鐘內限用一次。持有者可管理帳號與帳務，只能傳給自己的裝置。產生新連結會撤銷舊連結。</p>
        {!record.value && <>
          <BetaCheckbox label="只授權自己的另一臺裝置" value={authorize} disabled={locked} onChange={setAuthorize}/>
          <BetaButton disabled={locked || !authorize} onClick={() => void issue()}>產生限時連結</BetaButton>
        </>}
        {issued && <>
          <BetaTextarea readOnly rows={3} aria-label="裝置連結（可手動複製）" value={link} onFocus={event => event.target.select()}/>
          <small>有效至 {displayTime(new Date(issued.expiresAt).toISOString())}</small>
          <BetaButton disabled={locked} onClick={() => void copy()}><Copy className="icon"/>複製裝置連結</BetaButton>
        </>}
        <BetaButton variant="quiet" disabled={locked} onClick={() => void revoke()}>撤銷未使用連結</BetaButton>
        {message && <BetaButton variant="quiet" disabled={busy} onClick={() => void record.refresh()}>重新讀取本機連結</BetaButton>}
      </>}
    </div>
  </div>;
}

function AccountHistory({history}:{history:Manager['history']}) {
  return <section className="beta-device-history">
    <h2>帳號紀錄</h2>
    {history.isPending ? <p role="status">正在讀取紀錄…</p> : history.error ?
      <div className="personal-row"><p className="personal-copy" role="alert">{errorText(history.error)}</p>
        <BetaButton variant="quiet" onClick={() => void history.refetch()}>重新讀取</BetaButton></div> :
      history.data.pages[0]?.history.length ? <>
        <ol className="sheet personal-list">{history.data.pages.flatMap(page => page.history).map(row =>
          <li key={row.id} className="personal-row">
            <span>{actionLabels[row.action] ?? '帳號操作'}</span>
            <time dateTime={row.createdAt}>{displayTime(row.createdAt)}</time>
          </li>)}</ol>
        {history.hasNextPage && <BetaButton variant="quiet" disabled={history.isFetchingNextPage}
          onClick={() => void history.fetchNextPage()}>較早的紀錄</BetaButton>}
      </> : <p className="sheet personal-empty">尚無帳號操作紀錄。</p>}
  </section>;
}
