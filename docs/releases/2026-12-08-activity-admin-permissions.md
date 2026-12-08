# 活動管理權限與快捷操作發布

發布識別：`20261208-activity-admin-c492f3a`。發布範圍：`both`（web API／frontend／官方 TypeScript bot）。2026-12-08 19:30:33 完成成套切換，2026-12-08 19:32:27 核對實際程序、健康、備份與唯讀 bot 查詢，2026-12-08 19:32:27 核對公開 HTTPS（Asia/Taipei）。後續文件同步為 `none`。

## 已發布行為

網站帳號管理員擁有發起者的完整活動管理權限，涵蓋私密活動、草稿、安排與設定、名冊、包間、帳務、取消／歸檔／移除、交接及通知操作。原發起者身份與稽核操作人保留，重要安排變更仍要求原因及逐人重新確認；個人報名、同意與付款責任依既有規則處理。救援憑證不等於網站帳號管理員，時間投票權限維持原規則。細節見[活動操作修正](../activity-simple-flow-2026-12-07.md)。

本輪一併發布 main 已整合的五個主要頁面標題／按鈕左右對齊、首頁路由邊距統一、更新提示直接套用最新版、報名操作直接顯示及只在「約 K」活動顯示歌單。更新按鈕使用既有次要小型樣式，提示靠左、按鈕靠右；未保存草稿、離線、失敗重試與其他分頁保全維持。

## 來源、產物與實際程序

應用及建置工具完整來源 `c492f3a8958ac8c22317f1187637c6ef98feef5c` 已同步 git.dan.tw 與 GitHub main。`python3 deploy/check_release_source.py --commit c492f3a8958ac8c22317f1187637c6ef98feef5c` 通過；只封存指定提交，在乾淨目錄建置。API／bot 在 server4 以 1.5 GiB／0 swap／1 CPU／128 tasks 限額建置；前端在本機使用相同固定 Node 22.22.3／npm 10.9.8 建置。正式部署工具維持 `b6e390e5838a7a843e34a0c63e19711cbfc3798f`；外層串接與驗收腳本留在私人發布目錄，與應用來源分開記錄。

| 服務 | 發布前來源 | 發布後來源／PID | manifest SHA-256 |
| --- | --- | --- | --- |
| web API | `d25b59afdb2939a6084349f01794e3a3f11d4286` | `c492f3a8958ac8c22317f1187637c6ef98feef5c`／1829696 | `e44de101a01277156a41bc4c0ab38626d2c0ab66036dd5959e636b86660f6db8` |
| 官方 bot | `057477b3a1281596654c150fd641a09870320c51` | `c492f3a8958ac8c22317f1187637c6ef98feef5c`／1830036 | `b042ccd960139c3aaf9e4fa30e3f9414b59e7f4f7ae82b2cfbade6e594d51a10` |
| 前端 | source／API pin `d25b59afdb2939a6084349f01794e3a3f11d4286` | source／API pin `c492f3a8958ac8c22317f1187637c6ef98feef5c` | `3cb1444a4d78359cd6479b410a7c4d53d5b4216eb2e923574ad80c5066d7b1b3` |

- API 包：`/opt/qgroup-native/releases/web-c492f3a8958ac8c22317f1187637c6ef98feef5c-e44de101a0127715`；archive SHA-256 `6ba1994b49d7bcbfd61b6bf82769a457994d4446706e4667d60e7cd93a559561`。
- bot 包：`/opt/qgroup-native/releases/bot-c492f3a8958ac8c22317f1187637c6ef98feef5c-b042ccd960139c3a`；archive SHA-256 `7a37534bbe143b2c34a167c3d2d498dd43f5c51a8902b2290d61d3dc0620f996`。
- 前端包：`/opt/qgroup-frontend/releases/c492f3a8958ac8c22317f1187637c6ef98feef5c-3cb1444a4d78359c`；archive SHA-256 `58d4b0da8c6f1cac48c99439374e1dc7d26fc7c8edbde3e9abd006b0c09edd59`。
- PWA build ID：`494607097623690617dc4f4497f2657ba3af52bc022cb1bfcb1507a63c2e19a3`。Node SHA-256：`e6ec2c188d83d813f81f2de8aea084d74dce603ac1abedd0a30ad941b10087b2`。

兩服務 active／healthy、restart 0；實際 exe／cwd 對應固定版本包，完整 manifest、逐檔摘要、原生模組與服務帳號執行檢查通過。既有 Docker／Python 投遞者保持停用；imgproxy 健康，備份及兩個健康 timer active。

## 驗證與保全

- API／權限矩陣等 504 項、Python 活動／API／包間／outbox 95 項、Python bot 324 項及 TypeScript bot 16 檔／182 項通過。45 個瀏覽器情境與先前實際副本效果核對通過，包含快捷修改、候補、連續改期、保存及 PWA 保全。
- 最新正式一致副本擷取於 2026-12-08 18:36:57，36 場活動、190 筆報名、77 位使用者；清除憑證／待送，停用外部投遞並保留刪除紀錄。真正唯讀的原始副本經 45 項操作核對後，117 個檔案摘要保持不變。
- 實際 Linux 版本包在 server4 的私人網路與限額環境驗證 35 場未刪除活動的管理權限、費用／私密設定、連續改期、撤銷權限、原發起者及同意版本保全；922 項靜態 HTTP 與 300 個 PWA 資源通過。撤銷管理員後保留原有報名／邀請查看權，但管理能力與管理提交停止。隔離副本驗收目錄於 19:45:06 清除，證據與固定版本包保留。
- 原生 bot smoke 通過 inert imports、HTTP／WebSocket、ACK／Resume、唯讀查詢、獨占 owner、待送／不確定／模擬狀態、恢復阻擋及 SIGTERM。保留 Python 相容性演練另涵蓋 532 次 HTTP、71 次 Python、9 次 TypeScript worker 呼叫。測試沒有使用正式 worker 或外部 QQ 投遞。
- 正式新 bot 的實際 namespace／服務帳號唯讀核對 8 個星期日期及 20 個排行人數連結；未發送人工 QQ 測試消息，不把此核對記成手機排版／點擊驗收。
- schema 維持 19，無遷移；285 筆原有 outbox 的 ID、內容、去重鍵、收件及時間保留，257 sent／19 skipped 終態不變，pending 9，沒有 sending／failed。設定、歷史及私人環境非版本欄位摘要不變，正式資料未作驗收寫入。

| 階段 | 成套備份 marker | marker SHA-256 |
| --- | --- | --- |
| web／after | `/var/backups/qgroup-unified/kanban-20261208-112945-528919.complete.json` | `169302001a12e68bfec49ff5da14e7b700dc7a6f1aac8103b4bf5dea6edcd779` |
| web／before | `/var/backups/qgroup-unified/kanban-20261208-112920-130552.complete.json` | `1b0a2579a9c4b9214ab5536661a25d37b841a2e1acd297fa2083d436dd0c9f2c` |
| bot／after | `/var/backups/qgroup-unified/kanban-20261208-113032-672635.complete.json` | `626302755e69ffde25e9de0a94c2732b9c5b7e237fa84b95b46eeb03e0db06c0` |
| bot／before | `/var/backups/qgroup-unified/kanban-20261208-113006-057974.complete.json` | `44e40558777b32b354c49354b307cf69b58e0ae8d8c8eb2766196c337cde6d53` |

四份備份的 SQLite、圖片、刪除權威及 checkpoint 摘要由 preservation manifest 保存，成功 marker 另行核對。正式 manifest `/opt/qgroup/release-manifest.json`；私人證據與回退資料在 `/opt/qgroup-releases/activity-admin-c492f3a/`，本機副本在忽略版控的 `artifacts/private/activity-admin-release-20261208/`。

## 失敗處理與空間

server4 前端型別檢查因 1 GiB Node heap 不足而失敗，改用固定版本的本機乾淨封存建置通過；產物未手工改寫。初次副本驗收使用的舊腳本未真正唯讀，改變了副本 SQLite journal header；修正後重新擷取並驗證原始檔案摘要，正式資料沒有被寫入。

首次正式切換因 server2 根磁碟耗盡，web 健康檢查無法寫入紀錄而失敗，工具自動恢復 d25 API／前端，bot 保持原版。清除本輪重複的解包暫存及傳輸副本，再讓本輪版本包共用 16,863 個內容與 mode 完全一致的不可變檔案，節省 569,299,070 bytes；完整 manifest／逐檔摘要及執行能力不變，原生 archive 保存在本機與建置機，前端 archive 保存在本機。重新核對兩服務原版健康後，於同一發布鎖內成功依序切 API／前端、bot。失敗輪保全保留於 `preservation-web`；成功輪為 `preservation-web-retry`、`preservation-bot`。

最後根磁碟可用約 566 MiB；下次發布前須先核對可用空間與備份需求。未清除既有回退版本，服務位置、端口與限額維持。

## 回退

先用 `preservation-bot` 回退至已保存的 057 bot，再用 `preservation-web-retry` 回退至 d25 API／前端。每一步核對固定 Node、完整 manifest、實際程序、健康及 schema／版本組合；兩個投遞者不能並行。保留發布後資料與最新刪除權威，不回退資料庫或待送工作。

```sh
python3 /opt/qgroup-native/tools/deploy/native_deploy.py rollback \
  --preservation-directory /opt/qgroup-releases/activity-admin-c492f3a/preservation-bot
python3 /opt/qgroup-native/tools/deploy/native_deploy.py rollback \
  --preservation-directory /opt/qgroup-releases/activity-admin-c492f3a/preservation-web-retry
```
