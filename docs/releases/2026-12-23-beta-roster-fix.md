# Beta 退群報名標識修正

發布範圍 **web（API＋frontend）**。於 **2026-12-23 16:31:55（Asia/Taipei）**切換，**2026-12-23 16:35:47**完成公開 HTTPS 與實際程序核對。應用來源 `e26ba8f0460ea09556e7e0a484829ae7017d4fc9` 已先整合並同步 git.dan.tw／GitHub main。本文及服務文件同步範圍 `none`，不重新部署。

修正 Beta 活動詳情報名列表未顯示「已退群」：原群預設 API 曾為保全既有讀取而省略資格欄位。Beta 以 `includeAccess=1` 另外取得目前資格，只將同一報名 ID 的狀態補到列表。預設名冊、排序、付款、分房與原群歷史成分查看保持；其他群的成分隔離保持。詳見 [資格標識](../beta-roster-membership.md)。

| 服務 | 完整來源 | Manifest SHA256 | 運行狀態 |
| --- | --- | --- | --- |
| API | `e26ba8f0460ea09556e7e0a484829ae7017d4fc9` | `e86fd40d7f856ea88758fe4e338d983165724d128f926d70c4d9b9a37cb1944a` | PID 1195238，active/running，NRestarts 0 |
| frontend | `e26ba8f0460ea09556e7e0a484829ae7017d4fc9` | `62bfa978b9f7d630fc264b73473f992733a4d0033b4be72324745e6427795a96` | API pin 同 SHA；PWA build ID `76e2505a8cd5fe09417cdcdf570fc64bb352e630cd64abe9d8ff4eb0f7ba4ea1` |
| bot | `c87c3a2d164aa858cb8cdbc994d5ac643186851d` | `a45292e05cd87ff80986e47bfa1894a28dc5e87848849329f36359a7df5c5505` | PID 88359，healthy，未重啟 |

schema 保持 22，沒有遷移；outbox、投遞、憑證及 managed 版本欄位以外的設定保持。原群直播仍未啟用。固定 Node 22.22.3／npm 10.9.8，API／frontend 在 server4／server5 的乾淨固定 Git archive 建置，逐 member bytes／mode 及 manifest 核對通過。API 高峰 480,890,880 bytes，frontend 513,417,216 bytes，均低於單階段 512 MiB。部署工具仍為 `b6e390e5838a7a843e34a0c63e19711cbfc3798f`。

57 項 API／契約案例與 33 項報名／成分／分房瀏覽器案例通過，完整 frontend 建置及 runtime typecheck 通過。使用 2026-12-23 14:53:12（Asia/Taipei）的最新清理一致性副本：51 場活動、286 筆報名、92 個帳號。與固定線上 F7 版本比較 4,743 次預設名冊及 12,932 次成分回應，零差異；2,598 份可讀列表的補充狀態保持全部原報名欄位。有實際退群報名者的頁面顯示標識、成分對話框與焦點返回，320／390／1440px 明暗六種情境通過。業務表沒有變更；拒絕存取稽核紀錄是原有預期寫入，兩個版本完全一致。原 C87 bot 的已驗證混合組合，經 bot／database／domain／runtime／qgroup_core 輸入差異核對及本輪預設 API 對照確認保持；沒有正式 QQ 測試投遞。

公開及本機 health／版本、54 份 Beta JS／CSS bytes、新舊 shell、原匿名存取限制、實際 exe／cwd／current／Node 摘要與成套備份通過。正式效果不以 main 版本代替：線上 API／frontend 明確為 E26，bot 明確為 C87。

前端首次建置因 SDK 父目錄不可進入而失敗；修正建置目錄群組權限後以同 SHA 與原流程重建成功。首次切換在前置備份驗證器 60 秒逾時，當時 web 未切換、bot 不變。同一份原備份、固定驗證器及原限額獨立唯讀重驗 2.24 秒通過；原正式備份流程及完整切換重試成功，未放寬期限或驗收。原始失敗及後續診斷保持，沒有將原失敗改記成功。

回退使用已驗證的前一版 F7 API／frontend 包，bot 保持 C87；不覆蓋發布後資料庫、待送或最新刪除權威。保全目錄 `/opt/qgroup-releases/beta-roster-fix-20261223-retry-e26ba8f0460e`，包含切換前後 manifest、成套備份及驗證結果。固定發布 archive 保留，已逐 byte／mode 兩輪實際還原驗證後退役 builder 展開副本，server5 臨時 SDK／checkout 及 server2 重複 frontend staging 退役；失敗備份與原結果保留。

私人索引：`artifacts/private/beta-roster-fix-20261223/` 的 `source-approval.json`、`checks-index.json`、`browser-index.json`、`actual-index.json`、`bot-compatibility.json`、`build-results.json` 與 `deploy/live-verification.json`。資料副本、身份、憑證及原失敗內容不公開。
