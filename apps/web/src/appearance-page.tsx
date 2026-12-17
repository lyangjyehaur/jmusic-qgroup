import './kimi/generated/account.css';
import { Link } from './router';
import { useQuery } from '@tanstack/react-query';
import { Failure, LoadingNotice } from './shared';
import { AppearanceControls } from './appearance-controls';
import { useAppearanceQuery } from './appearance';

export function AppearancePage(){
  const appearanceQuery=useAppearanceQuery();
  const walls=useQuery(appearanceQuery);
  return <><div className="settings-grid appearance-settings"><section className="form-section"><div className="section-heading"><span>外觀</span><div><h2>外觀設定</h2></div></div>
    <AppearanceControls/><p className="settings-help">偏好只保存在這個瀏覽器，套用至所有頁面。</p>
    {walls.isPending?<LoadingNotice>正在讀取壁紙設定…</LoadingNotice>:walls.error?<Failure error={walls.error} retry={()=>void walls.refetch()}/>:<p className="settings-help">{walls.data.items.length?'可用壁紙 '+walls.data.items.length+' 張 · 輪播間隔 '+walls.data.rotateSeconds+' 秒。':'目前沒有啟用的壁紙。'}系統要求減少動態效果時只顯示單張。</p>}
    </section><section className="form-section"><div className="section-heading"><span>隱私</span><div><h2>資料可見與同意</h2></div></div><div className="settings-navigation"><Link to="/me/music/details">成分資料與公開性別</Link><Link to="/me/music/contact">公開聯絡 QQ</Link><Link to="/me/privacy/consent">政策同意紀錄</Link><Link to="/me/privacy">隱私與資料刪除</Link></div></section></div><Link className="back" to="/me">回到我的</Link></>;

}
