# 番劇音樂分類勾選與新增查詢發布

本文件／狀態更新提交範圍為 `none`，只記錄已完成發布。實際切換於 `2026-11-30T01:37:41.497814+00:00`（Asia/Taipei 2026-11-30 09:37）完成；發布範圍 **`web`（frontend／api）**。schema 18／legacy 20 不變，沒有資料庫遷移；bot 容器保留且沒有重啟。

## 來源與版本組合

固定來源 `51f35989b6897b1c015c941f9cbb40abb87b5b89` 先整合並推送 origin（git.dan.tw）及 GitHub main。乾淨工作目錄執行 `prepare-image.ts --purpose release`，內部執行 `python3 deploy/check_release_source.py --commit 51f35989b6897b1c015c941f9cbb40abb87b5b89`；只封存核准 SHA，在新的私人目錄建置一次 linux/amd64 映像與獨立前端。Dockerfile 僅移除外部 syntax directive，原始／建置檔摘要保留。server2 載入後核對相同 image ID、Architecture、完整 Config 及 RootFS。

| 服務 | 發布前來源／實際映像 | 發布後來源／實際映像 |
| --- | --- | --- |
| web | `573107e44617bb458f43e6cff1b314efc07f1522` / `sha256:1aedebbfc0e101f7ca95ddf771778e36cd1b31813a0314593748efdf93e3d4c0` | `51f35989b6897b1c015c941f9cbb40abb87b5b89` / `sha256:8a48917a40906ce3ab3481ef15d99bc489d32275ead946f0bfd530c77ca3c45d` |
| bot | `0a81e69669da573eea4f9a14164cd4cb4ae1f3f3` / `sha256:29301e6ae7d2a46e86177c2432f6aa567411616b964540f0a823e2add98d3a1c` | 相同，容器未變 |

web 新容器 `c1464fb8c5940ad10526768aacfd9abac3ec30e6b301d17026251bbb111797d9`；bot 持續使用原容器 `53783ec1a6b65b0840104f08997192919a4cf9859bd79b73c130e54d30ae5e14`，起始時間 `2026-11-29T17:47:56.893761125Z`。兩者 healthy、restartCount=0。

前端來源／相容 API 均為 `51f35989b6897b1c015c941f9cbb40abb87b5b89`；PWA build ID `db8b256304f9a7cdd485fb09829d57f22b9601936643cae720ebf3ce6b830f2c`，manifest SHA-256 `4cee5c232c3eceec5b71ed801ea61a2c285701d8d6740e1de4e7f475db018072`。目錄 `/opt/qgroup-frontend/releases/51f35989b6897b1c015c941f9cbb40abb87b5b89-4cee5c232c3eceec`；上一包 `releases/91684b5e31a56fd39b8862cef8f7a3a5d53f47cf-d517bd3f5f05a29f` 保留。上一前端來源為 `91684b5e31a56fd39b8862cef8f7a3a5d53f47cf`。

發布包 `/opt/qgroup-releases/anime-selection-20261130-51f3598` 保存固定來源封存、映像、前端、操作腳本摘要、原設定與 manifest／前端指標及回退映像。runtime manifest 為 `/opt/qgroup/release-manifest.json`。應用與前端來自上述核准來源；部署腳本為依摘要保存的私人操作產物，不把環境檔、金鑰或個人資料寫入公開文件。

## 行為與契約

[分類勾選流程](../anime-music-selection.md)已正式啟用。新增公開番劇成功後自動查詢一次，結果依用途分類、預設不勾選，必須確認勾選才加入。既有作品、重複加入、重新整理、返回頁面及更新公開資料不自動檢索；管理員／建立者可手動啟動，前後端都檢查維護權限。新增交接按帳號、詞條及來源綁定，立即從導覽狀態清除，失敗只提供手動重試。

選曲可逐首或整類全選／清除，類別可收合，操作列捲動時保持可見；已加入用途停用勾選。草稿及未確認操作保留勾選與原 UUID。保存以作品、曲目欄位及來源網址的穩定識別比對檢索結果；來源改變或識別無效整次拒絕，缺少勾選在外部請求前拒絕。既有歌曲、觀看／會唱／分享及成分資料不批次重寫。

這是 web 契約更新：舊快取頁面的無勾選匯入會回傳 400，需重新整理使用新介面；新前端不可與舊 API 分開發布。沒有更改 schema、bot、公用核心、outbox、群政策或投遞格式。server4 快取反代、server2 imgproxy、簽名設定與備份 wrapper 全部保留。

## 驗證與切換

- 功能的 41 項後端／provider／relay 測試、19 項番劇瀏覽器測試、strict TypeScript、前端與 API／bot 建置及 HTTP 契約檢查通過。新增涵蓋一次自動查詢、預設不匯入、刷新／返回不重查、重複作品不查詢及失敗手動重試；權限撤銷、分類勾選、穩定識別、來源變更原子拒絕、原稿與 UUID 恢復亦已核對。
- 最新唯讀一致性正式副本擷取時間 `2026-11-30T01:25:58.029064+00:00`，21 場活動、117 筆報名、65 個帳號、76 部番劇。清除正式登入／授權及待送工作、停用群通知／外部投遞，核對刪除紀錄；副本、身份、圖片及截圖存於忽略版控的私人目錄。
- 實際候選映像在副本核對 101 個靜態檔、schema 18、管理者／建立者／其他會員邊界、未勾選拒絕、原 UUID 重播、同源圖片與部分來源提示。以真實公開資料截取顯示 118 個曲目關聯，430×932／1440×1000 驗證分類／收合與勾選，只新增一首角色曲；原五首 OP／ED、個人資料、活動／成分／群設定完全保留。自動查詢在實際映像中以帳號綁定的新增導覽交接模擬驗證；完整建立流程另由 19 項隔離瀏覽器情境覆蓋。無 pageerror、橫向溢出或一般開頁自動查詢。
- 指定目前正式 bot 的**實際映像** `sha256:29301e6ae7d2a46e86177c2432f6aa567411616b964540f0a823e2add98d3a1c`，在同一副本與新版網站配合；180 項公開查詢在修改前後及網站回退時完全一致，五種隔離 outbox 狀態不變。此 bot 映像的 native CLI ownership／SIGTERM、transport／outbox／public／縮寫／dispatch／ACK／Resume／未確認及模擬／恢復阻擋 smoke 通過，沒有真實 QQ 測試投遞。
- 實際新舊 web 映像完成新版 → 原版 → 新版。新選曲、舊 API 保存的觀看進度、ledger 與固定 checkpoint 均保留；沒有還原資料庫。schema／資料格式沒有變動，與指定未更新 bot 的組合驗證通過，故發布範圍保持 web。
- 取得部署鎖後核對原服務、前端與產物摘要，備份設定、舊映像及前端指標。發布前完整備份 marker `/var/backups/qgroup-unified/kanban-20261130-013729-672603.complete.json`；SQLite／圖片包及保留權威／checkpoint 摘要通過。只允許 Compose 的 web image 改動，執行資源、唯讀 rootfs 與固定掛載檢查通過。
- 只停止 web，切換前端並啟動新版 web。核對名冊／結算／財務／群設定／歌單／番劇／歌曲／個人紀錄、已送／模擬／未確認工作、海報引用及 ledger／checkpoint；bot 容器、映像、來源、起始時間與健康紀錄完全一致。
- 發布後完整備份 marker `/var/backups/qgroup-unified/kanban-20261130-013741-848724.complete.json`，核對 SQLite、圖片包摘要及全部原圖內容；已有 76 張原圖引用。備份 timer active，gateway／policy／heartbeat 正常。外網 API／前端來源與 build ID、schema、七個深連結、101 個靜態檔摘要、匿名資料隱私及手機／桌面頁面載入檢查通過。

## 固定回退

只回退 web 至 `sha256:1aedebbfc0e101f7ca95ddf771778e36cd1b31813a0314593748efdf93e3d4c0`（來源 `573107e44617bb458f43e6cff1b314efc07f1522`），前端恢復 `releases/91684b5e31a56fd39b8862cef8f7a3a5d53f47cf-d517bd3f5f05a29f`，bot 維持本次相同的 `sha256:29301e6ae7d2a46e86177c2432f6aa567411616b964540f0a823e2add98d3a1c`。先取得部署鎖及新的完整備份，使用發布包保存的 runtime 設定、前端指標／activation receipt 與舊映像；只停止並重新建立 web，再核對版本組合及健康。schema 保持 18，**不得以舊庫覆蓋新寫入**、不覆蓋刪除權威／ledger，不重新啟動 bot。

此組合已在隔離副本以實際映像驗證，可讀取新選曲並保留回退期間的正常觀看寫入。回退會恢復舊 API 的自動音樂匯入行為，無法保留新勾選限制；客戶端需重新整理以配合回退 API。操作腳本 SHA-256 `c939b2d2f0ed93844cb67cac7f4a4a0fe8451dc46aebffea940b9d7b11af2ce4`，失敗會恢復原 web 設定與前端指標並核對 bot 未變；這是人工流程，沒有宣稱已有自動化相容性保證。
