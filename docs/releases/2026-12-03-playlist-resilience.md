# 2026-12-03 歌單解析穩定性與故障提示

狀態：已正式發布。2026-12-03 11:10:34 切換 server5 parser，11:12:01 切換 server2 web，11:12:18 確認前端；11:17–11:22 完成公開網站、私人診斷、bot／轉送及資源核對（Asia/Taipei）。來源 `49b17e49867409a09eac98793c846b69aef2873f` 已雙遠端合入 main，來源檢查通過，在乾淨 archive 建置一次。

發布範圍：`web`（server5 parser、server2 api／frontend）。server4 Spotify 轉送與 bot 不改版、不重啟；沒有 schema 遷移、outbox、群政策、設定語意或 bot 深連結變更。網站只新增錯誤 header 及顯示，不改既有保存契約，可與原 parser 暫時並行；新版 parser 錯誤也可由舊網站接收為通用失敗。

## 變更

- 暫時 HTTP 網路／5xx 失敗最多重試一次，平台 4xx 不重試。一般完整結果快取 900 秒，部分或 Apple 網頁備援结果僅 60 秒；保留單 worker、8 個等待、75 秒硬期限與容器資源限制。
- Apple 曲目 API 失敗時使用同歌單／同地區的公開網頁備援，排除推薦區段與錯誤重新導向；數量不一致、未知總數及缺漏／不可用項目標為部分結果。
- 兩個匯入視窗顯示固定的可操作錯誤及 UUID 排查碼，保留連結，可重試；server2／server5 安全日誌關聯同一請求。授權診斷提供每平台結果、耗時、快取／備援和最近 20 次失敗，沒有新增資料庫、監控程序或自動通知。
- 排查與恢復方式見[故障排查](../playlist-parser-troubleshooting.md)。健康端點不代表平台當下可讀，診斷計數只從程序本次啟動累計。

## 發布前驗證

- parser 82 項；API／共用 HTTP client／UI HTTP 邊界及簡繁錯誤 95 項；原個人／活動歌單及匯入瀏覽器 20 項通過。
- 現有 bot 14 檔、144 項通過。一次與其他重型檢查並行時，縮寫投遞測試超過 5 秒；改為單 worker 完整重跑 144 項通過，未修改 bot 或放寬其逾時。
- strict TypeScript、241 個 HTTP 契約及身份邊界、建置與隔離 HTTP／WebSocket、ACK／Resume、縮寫、政策、回呼、outbox、投遞與正常停止 smoke 通過。重新核對 API error handler 只增加允許的排查 header、parser 只轉送公開網址與固定服務憑證後更新來源審核摘要。
- 正式唯讀副本：2026-12-03 10:29:29（Asia/Taipei），28 場活動、156 筆報名、69 個帳號。清除登入／授權憑證、待送與外部投遞，保存刪除紀錄並核對摘要；私人副本及畫面不提交。
- 新 parser 在本機使用實際公開資料與既有 server4 出口：網易雲 200／200、QQ 音樂 8／8、Spotify 50／50、Apple Music 50／50。Apple 中國地區網頁備援 74／74；美國網址網頁被重新導到中國首頁時拒絕，不冒充成功。API 正常讀取美國 50／50。
- 本機副本保存個人 2 首、活動正式 2 首、候選 1 首；其餘 101 張資料表、700 次 bot 公開查詢、原副本摘要及空 outbox 不變。360／390／768／1280px 無橫向溢出。
- 兩個頁面以正式副本展示注入的格式變更故障，再用真實 parser 重試，檢查連結、排查碼、恢復及未保存歌曲；API 故障注入測試另核對真實 header／安全日誌與無資料庫寫入。這不是正式環境故障演練或真實 QQ 投遞。

## 發布與回退

已先切 server5 parser，再切 server2 web／frontend。server5 整份私人環境、parser／relay 金鑰與轉送配置保持不變；server2 網站環境檔、bot 映像與正式資料保全。schema 19、完整性、外鍵及群設定摘要一致，未執行遷移，沒有建立正式測試歌曲或發送測試通知。正式待送工作繼續由原 bot 處理，沒有清空／重播。

| 服務 | 發布前來源／實際映像 | 發布後來源／實際映像 |
| --- | --- | --- |
| server5 parser | `cc21877c2e26526221ad1d60ba9b619d0ebcc8a2`；`sha256:cfe36ef53a95814e16a81b46f320e3b530aa61407c301cba0d7ff6c629e44b56` | `49b17e49867409a09eac98793c846b69aef2873f`；`sha256:0b99a464657bf789de3243bf6fb30416be9266f8d6eb8f6c1c4140c6420f261b` |
| server2 web API | `39c5265e9eed83024afec80e2dcf42a8ef6312bd`；`sha256:2a476b5d9cd60516a140cf0f95f3798106ec07106a5377696c319dde6af5189f` | `49b17e49867409a09eac98793c846b69aef2873f`；`sha256:67b0131e869b6f71d39b4514a2c96ace45836f6873a6653e290b917f1c41cea8` |
| server2 bot | `05c57a6505f30e4727ac37efe47aaa4c2ae2c077`；`sha256:0dc8572b05f779aa44bcada26c626bc66bd3c72fe6dda5fae7d7014137bea80b` | 保持同一來源、映像與容器；啟動時間 `2026-12-02T08:47:48.745793564Z`、restart 0、healthy，官方連線與 ACK 正常 |
| server4 Spotify relay | `9e85b365b1753a18d9da76ba5c70c07faf639533` | 同一來源與 systemd 程序，啟動时间／NRestarts 不變 |

新 parser 容器 `05066b1dfcf66d28e171736e93431da5cb69ac6cf21f0207f9fafbe6c2f3c9cf`，web 容器 `48f47991101ef806b460650917ddba271114972892fe9b626f48ca1a9c53778d`。兩者 restart 0／healthy；parser 無 OOM、記憶體約 39.56 MiB、當次 CPU 0.28%，仍限制 512 MiB／1 CPU／64 PID。這是單次量測，不代表長期峰值或平台成功率。

前端從 `releases/39c5265e9eed83024afec80e2dcf42a8ef6312bd-f9c8b13c40fe59af` 切換到 `releases/49b17e49867409a09eac98793c846b69aef2873f-23cde084c9032f2e`；新 source／相容 API 同為本次完整 SHA，build ID `034f81103bf40a056793c1aadd582c3879b601bbdad68cf5e97f1c2269272a7c`，manifest SHA-256 `23cde084c9032f2eceb5153b529588c25d64018684ac6ad4f608b9c826f3b36e`。API／前端版本端點分別核對，靜態檔案摘要與前端來源绑定通過。

實際 parser 映像的隔離驗收通過四平台 `cached=false`、數量完整、Apple 中國網頁備援、授權／診斷／格式錯誤及正常停止；原 parser 在演練期間未改動。實際 web 映像的空資料庫、SQLite／sharp、24 次語言入口、4 次錯誤簡繁、靜態資產／worker、整批匯入／回執、schema、保留權威鎖與正常停止檢查通過，清理了所有演練容器／volume。本機等待檢查補核對健康正文，避免只憑執行退出碼誤判未就緒；沒有修改正式程式或重新建置映像。

正式網站容器使用既有私人設定解析四平台，網易雲 200／200、QQ 8／8、Spotify 50／50、Apple 50／50；新程序的診斷各平台成功 1、失敗 0、部分 0，非快取耗時分別約 1.66／1.32／3.14／2.24 秒。HTTPS API／前端 SHA 及頁面正常，匿名解析兩個入口均 401。隔離副本另以實際線上 bot 映像讀取匯入前後，700 次查詢 SHA-256 同為 `15eef1f26f5961f5a22858deeb9766acfdff08fc66aecf3d3a63bc8f1da6943b`。

server2 imgproxy 及 server5 QQ runtime／群名提醒未更新。server5 其餘容器映像與 runtime 保持不變，除了原有 Hindsight 自行重啟：驗證前已 restart 109832，觀察到 109833，未改其映像或操作該服務。此異常屬原有其他工作負載，不算 parser 的重啟或已修復問題。

前後備份標記分別為 `kanban-20261203-031157-856296.complete.json` 與 `kanban-20261203-031218-479489.complete.json`；標記、資料庫、圖片、保留權威與檢查點摘要均核對，SQLite 完整性／外鍵正常，backup timer active。各主機 manifest 記錄固定版本、前一環境、映像與回退路徑；私人證據在忽略版控目錄，不提交金鑰、資料副本或使用者畫面。

回退目標：原 parser `cc21877c2e26526221ad1d60ba9b619d0ebcc8a2`、網站 API／前端 `39c5265e9eed83024afec80e2dcf42a8ef6312bd`；bot 保留 `05c57a6505f30e4727ac37efe47aaa4c2ae2c077`，轉送保留 `9e85b365b1753a18d9da76ba5c70c07faf639533`。schema 19 與既有保存契約相容；新診斷功能在舊 parser 不存在，舊網站無細分錯誤／排查碼。

發布後的本紀錄、README 與服务总览更新範圍 `none`，只同步文件，沒有再次部署或重啟。
