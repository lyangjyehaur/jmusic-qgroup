# Bot 成分排行、消息排版與歡迎設定

發布識別：`20261206-bot-ranking-layout-c044f114`。最後唯讀核對：2026-12-06 23:53:32（Asia/Taipei）。發布範圍：`both`，包含 web API／frontend 及正式 TypeScript bot；保留 Python 原始碼同步，但沒有啟動舊 Python 投遞者。

應用來源：`c044f114e1331c0e155be48a784792cd8491f2ed`；tree：`938fb818055d23deca281bd63eeff29dc11c5c0d`。完整功能歷史已整合 main，兩個遠端 main SHA 一致，來源檢查通過，只從該提交的乾淨 archive 建置。後續紀錄及 PWA 驗證工具修正範圍為 `none`，不重新部署。

## 已發布行為

- `/排行`、領域／細分分類及既有命令接受簡繁輸入；排行顯示全站選擇人數各前十名，沿用網站排序及刪除排除規則。
- 44 個內容來源統一預設 Markdown 與按鈕排版，保留必要列表、權限提示及長消息退路；活動選擇按鈕顯示活動名稱。
- 歡迎標題與正文在後台自訂，通用預設不寫死群名；四個按鈕分兩排，包含使用幫助，文字連結與按鈕去重。既有管理員設定及自訂模板原文保留。
- 活動發起、變更、取消、新增／退出報名等全部 17 種通知已核查；時間變更保留 `~~舊時間~~ → **新時間**`。

## 實際版本

| 服務 | 發布前來源 | 發布後來源／程序 |
| --- | --- | --- |
| web API | `ed87af4bc1c243a9ac79960a42f5b5e350155942` | `c044f114e1331c0e155be48a784792cd8491f2ed`；PID 860516；active／healthy；restart 0 |
| 官方 bot | `05c57a6505f30e4727ac37efe47aaa4c2ae2c077` | `c044f114e1331c0e155be48a784792cd8491f2ed`；PID 859549；active／healthy；restart 0 |
| 前端 | `ed87af4bc1c243a9ac79960a42f5b5e350155942` | `c044f114e1331c0e155be48a784792cd8491f2ed`；API pin 為相同完整 SHA |

| 固定產物 | manifest SHA-256 |
| --- | --- |
| web 原生包 | `cec43efc1c15c1ec397681d9ec7a900722dc139ee304d0995ee10cbac3ec95f1` |
| bot 原生包 | `0db64becc0f4efc16f6500d4793a64377dcab8b0b93ccab5bb6bba3e213dfcef` |
| 前端靜態包 | `dc079c3a3630d0b607195d49b7a9509ebc9421c9a8dcb95365b34acaa45658f5` |

前端 PWA build ID：`040ab0a1838d38ec4ce3508f6003e9b4cdd282f647389b23a74f53a052a36620`。Node 固定 22.22.3、npm 10.9.8；Node 摘要 `e6ec2c188d83d813f81f2de8aea084d74dce603ac1abedd0a30ad941b10087b2`。原生包位於 `/opt/qgroup-native/releases/<service>-<完整來源SHA>-<manifest前16位>`，前端位於 `/opt/qgroup-frontend/releases/c044f114e1331c0e155be48a784792cd8491f2ed-dc079c3a3630d0b6`。

正式部署工具仍為已核准的 `b6e390e5838a7a843e34a0c63e19711cbfc3798f`，與應用来源分別記錄。

## 驗證與切換

- 最新隔離副本擷取於 2026-12-06 23:00:59：33 場活動、179 筆報名、74 位使用者、92 份有效成分及 164 個詞條；清除憑證／待送、停用通知，保留刪除紀錄與逐檔摘要。
- TypeScript 28 檔／307 項、Python bot 320 項、時間投票及簡繁 26 項、新後台 6 個瀏覽器情境通過；型別、245 個 HTTP 邊界與 106 個瀏覽器綁定通過。
- server4 限額建置並驗證實際 Linux 原生包，固定 Node／SQLite ABI／sharp、來源與全部逐檔摘要通過。bot 的 13 個編譯檔與副本驗證過的本機產物摘要完全相同。
- 實際產物隔離 smoke 通過 ACK／Resume、獨占 owner、待送與模擬／不確定狀態、SIGTERM、恢復候選阻擋，以及 API、SQLite／sharp、成套備份與恢復保護。靜態 HTTP 919 項及 PWA 299 個資源通過，每批最多 4 個，沒有強制啟用 worker。
- 測試 helper 與版本包原先載入兩份 SQLite binding，恢復保護斷言失敗；共用版本包 binding 後通過。舊 precache 驗證器將 PWA 編譯後生成的 `frontend-budget-*.json` 誤列為運行資源，已修正清單並通過完整 smoke；app 產物未改寫。
- 首次 bot 切換因解包根目錄 0700 被複製到正式包，CHDIR 遭拒；工具自動恢復舊 bot，web 未變。恢復程式包根目錄 0755，以正式服務帳號驗證後重試成功。私人 staging 父目錄及環境維持 0700／0600。
- bot 於 23:46:32 啟動，先接受舊設定；web／frontend 於 23:48:42 切換。網站切換期間 bot PID 始終為 859549，沒有第二個投遞者。
- 最後以實際 exe／cwd、帳號、Node／manifest 摘要、健康及公開版本 API 核對；公開活動、成分排行、後台入口與 Service Worker 均 200，前端 SHA／API pin／build ID 正確。bot gateway、poll、ACK 與政策套用正常。
- 在正式 bot mount namespace，以正式帳號及已發布產物執行唯讀查詢：164 個詞條排行符合網站統計，29 組簡繁指令結果一致，沒有外部 transport 或新增 outbox。

## 資料與保全

schema 維持 19，沒有遷移或資料庫覆蓋。私人環境除兩個受管理的版本定位欄位外原文一致，bot／site 設定與設定歷史摘要未變。265 筆原有 outbox 保留，256 筆終態投遞保護核對通過；最後為 pending 9、sent 238、skipped 18。模擬狀態没有轉成真送。

切換前後均完成 SQLite、圖片、刪除權威及檢查點的成套備份，完整摘要在伺服器 manifest。成功憑據保存於 `/var/backups/qgroup-unified/`，各步驟的 before／after marker 記錄在 `/opt/qgroup-releases/bot-ranking-c044f114/release-manifest.final.json` 的 `releaseSequence`。

私人證據與副本留在忽略版控目錄，不提交設定原文、資料庫或使用者內容。其他主機服務、imgproxy、parser、群名提醒及轉送程序未重啟。

## 回退與待驗收

web／frontend 回退保全：`/opt/qgroup-releases/bot-ranking-c044f114/web-preservation`，目標為原 web／frontend `ed87af4bc1c243a9ac79960a42f5b5e350155942`，保留新版 bot。bot 回退保全：`/opt/qgroup-releases/bot-ranking-c044f114/bot-preservation-retry`，目標 `05c57a6505f30e4727ac37efe47aaa4c2ae2c077`；首次失敗紀錄另在 `bot-preservation`。

若新後台已保存 `welcome_title`，回退舊 bot 前須經版本化設定流程恢復／投影相容設定並核對；舊 parser 拒絕該欄位。不能只換執行檔，也不能覆蓋資料庫或設定歷史。原固定包、前端資源及四份成功備份保留。

使用者已授權先部署再驗證。QQ 手機端的卡片外觀、刪除線／粗體、活動名稱按鈕與歡迎幫助回呼仍待正常使用時確認；沒有自行向群內發送測試消息，不把 HTML 或 mock 當成實機驗收。
