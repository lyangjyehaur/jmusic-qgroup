# 未放行頁面與群組資格引導

發布範圍 `web`（frontend）。未放行狀態改為沿用拉黑提示頁的全頁樣式，隱藏一般面板介面，按未登入、未綁定 QQ、待確認、已退群、核對暫停及身份衝突顯示對應引導。入群後使用同一個 QQ 帳號，在群裡發送任意一條消息，再回網站重新核對；不要求 @ bot。已退群先重新入群，衝突聯絡管理員／營運者，核對暫停保留原資格。

提示頁提供入群連結、QQ 登入／綁定、重新核對，以及登入後的切換 QQ／登出；移除「管理員入口」，訪客不保留空按鈕區。登入、綁定及登出保留原 pathname、query、hash，核對失敗仍可重試；已有管理驗證路徑及拉黑優先順序保持。

## 實際發布

前端於 2026-12-16 08:03:28（Asia/Taipei）切換；公開 HTTPS 2026-12-16 08:04:04、完整唯讀核對 2026-12-16 08:04:23 通過。原始碼先整合並同步兩個遠端 main，固定完整 SHA 來源檢查通過後，從乾淨 Git archive 建置。前端工具來源 `de164f7e892df9c1932ecb89c9a445020d1bf6e3`，沒有重啟 API 或 bot。

| 產物 | 完整來源 commit | manifest SHA256 | 程序 |
| --- | --- | --- | --- |
| frontend | `ff43a142578b2f06c46aa47fe2945a2fbf214379`；API pin `de164f7e892df9c1932ecb89c9a445020d1bf6e3` | `155d5c887fff4259be1afa08761245fca8d9f64889325b2c14c5265dd4389084` | 靜態包 |
| API | `de164f7e892df9c1932ecb89c9a445020d1bf6e3` | `7906c8672dad45ec84c238050038f6820c901edc019824e836b735d6b2857d05` | PID 1552673（保持） |
| bot | `867e40008afbc4817bcfc62d06fa68cc080d096e` | `59a4c7d99a37f88c2f4c0d58605709042304646534af743912c3e524c30da0c3` | PID 1391792（保持） |

前端 build ID `a95127d77e04ab78c954ae46a59623b7d70bf722890fde5c72da4563388e4b9d`，安裝於 `/opt/qgroup-frontend/releases/ff43a142578b2f06c46aa47fe2945a2fbf214379-155d5c887fff4259`。新版與正在運行 API 的後端輸入指紋相同；沒有變更共用核心、schema、outbox、群資格規則或 bot 入口。固定 Node v22.22.3、schema 21、完整 manifest／檔案、exe／cwd／current、健康及唯一 bot 投遞程序核對通過。

## 驗證與保全

TypeScript、前端完整建置、35 項前端 HTTP／工作階段測試與 12 項瀏覽器測試通過。覆蓋六種狀態、320／390／1440 寬度、登入／綁定返回位置、重新核對失敗與恢復原頁、登出、既有管理驗證及拉黑優先。效果驗收使用 2026-12-16 07:45:32 的最新正式一致性副本：87 帳號、44 活動、237 報名；正式憑證及待送工作已清除，外部投遞停用。副本內訪客與未確認帳號引導、已放行原頁及真實拉黑帳號均通過；沒有對正式群發送測試消息。

正式六個匿名面板／成分 API 仍拒絕，群准入 enforce 與長期保存起點保持。唯讀核對 19 個長期放行帳號、838 條群事件；原始事件摘要與實測 ADD／REMOVE 保持。正式全群名單 API 仍未開放，離線漏收退群的限制沿用[原有規則](2026-12-16-group-admission-persistent.md)。

私人索引 `artifacts/private/group-access-guidance-20261216/stage-index.json` 保存固定來源、原成功／容量預檢失敗、資料摘要及發布核對。副本兩輪獨立還原後保留單份壓縮包；後續驗證在 bounded stage 按需還原。重複 builder／staging payload 核對正式安裝後退役，保留原 manifest／結果及摘要，原 gzip 不再本機還原；目前及必要上一版正式前端包保持。

## 回退

前一版 frontend `de164f7e892df9c1932ecb89c9a445020d1bf6e3`、manifest `fca6198c3bb2a67bde78916e900914e969c4b245cb5d11dceea0b445d7823afb`、API pin `de164f7e892df9c1932ecb89c9a445020d1bf6e3` 保留於 `/opt/qgroup-frontend/releases/de164f7e892df9c1932ecb89c9a445020d1bf6e3-fca6198c3bb2a67b`。使用固定工具的 frontend activate 及目前 API SHA 核對後僅切回靜態包；API／bot 與業務資料不動。原 release manifest／activation receipt 保全於 `/opt/qgroup-releases/group-access-guidance-ff43a142578b`。
