# 成分詞條選擇版面

2026-12-02 11:48（Asia/Taipei；切換時間 `2026-12-02T03:48:20.472857+00:00`）完成正式發布，範圍 `web (frontend)`。歡迎引導的領域／細分改為卡片，原名、可用譯名、分類與選取標記分層排列；已選項目集中上方，喜歡程度放在同一張卡片，搜尋保留已選內容。鍵盤選取／取消後焦點跟隨詞條，滑鼠選取不強制捲回上方。成分編輯頁也整理分組、名稱、熟悉度及移除操作，空分組不佔版面，手機選項加寬。

選取上限、自建詞條、草稿、保存、既有詞條與成分資料契約不變；沒有 API、schema、outbox、bot 設定、投遞或深連結變更。只切換不可變前端包，未建置或重啟 API／bot。此輪功能提交為 `5792f4edd5489ac17583fbe327c2e593ff19c7bf`，已先合入 main 並雙推、核對 git.dan.tw 與 GitHub 的完整 SHA。

## 來源與實際版本

`deploy/frontend_release.py build` 執行完整 SHA 來源檢查，核准提交在遠端 origin/main 歷史內；只從該提交 archive 在新的乾淨目錄安裝依賴與建置。後端輸入指紋與實際 API 提交相同，沒有封存工作目錄或上傳本機測試資料。

| 項目 | 發布前 | 發布後 |
| --- | --- | --- |
| 前端來源 | `cd4b7d4367f6076f0ba0d8dd41776b5f4268b52f` | `5792f4edd5489ac17583fbe327c2e593ff19c7bf` |
| 前端 release | `cd4b7d4367f6076f0ba0d8dd41776b5f4268b52f-cbb8b72b9654763b` | `5792f4edd5489ac17583fbe327c2e593ff19c7bf-d3ca62e9ac2541ff` |
| API | `cd4b7d4367f6076f0ba0d8dd41776b5f4268b52f`／`sha256:36af183b7c9dbd34737522ea9000e3073180943de853edf24b251a0b7fe2f6e8` | 原版本不變 |
| TypeScript bot | `86b705445e98059e579137a26220e1ebb58a287d`／`sha256:b5396714d56e4fb7ff7efc262e58ba90875a2bac19477fbf0bb6c56eff338514` | 原版本不變 |

新前端 tree `7f43bb7e62eae62cfeb4cb3dfedb97f35a6fe015`，相容 API 綁定為上述 `cd4b7d4…` 完整 SHA。build ID `c549a0380be9c2b5abf81771090161d1208713a4b3344907274355053c8f615a`；manifest SHA-256 `d3ca62e9ac2541fff7efd60264de3217354378bb5d0cd3815f29bab3a248b6d4`；archive SHA-256 `2c176030622636c980c686e94ee13df5208cc30b1b3ee9abe33abfb5de8a2a65`。不可變前端保存於 `/opt/qgroup-frontend/releases/5792f4edd5489ac17583fbe327c2e593ff19c7bf-d3ca62e9ac2541ff`。

API 容器仍為 `8a2f63365238caa390e8eed696d400173d1c8e7c2674f6bb776b7e7784344576`，啟動時間 `2026-12-02T02:14:05.6428463Z`；bot 容器仍為 `b6fbfd56c0d6711eae14aa219d5c8c4449b3a1ae0afd0ad2e1e101d8a1b124f3`，啟動時間 `2026-12-01T05:37:47.464862962Z`。前後 container ID、image ID、啟動時間及 restart count 完全一致，兩者 healthy、restart count 0，bot poll／ACK 新鮮。

## 驗證

- 型別、HTTP 契約、簡繁生成產物與完整前端建置通過。乾淨正式產物的 244 份 assets bytes 與回歸測試使用的建置相同。
- onboarding、music-workspace、music-level-picker、music-save-dock 共 55 項瀏覽器回歸通過；最後滑鼠焦點調整後，再核對 onboarding 13 項通過。個人卡片提示的舊測試定位修正為目前 dialog 內的 toast host，未改動提示功能。
- 2026-12-02 10:29:43（Asia/Taipei；UTC `2026-12-02T02:29:43.485887+00:00`）唯讀擷取正式最新一致性副本，包含 68 帳號、26 活動、148 報名。核對副本與刪除紀錄，替換憑證、清除待送工作，停用群通知及外部投遞；僅於本機隔離驗證。
- 最新副本的新帳號、已有成分及空成分帳號完整引導、番劇選填保存通過；目前線上 bot 的匯出程式在操作前後各執行 675 組公開查詢，結果一致，不產生正式待送工作或真實 QQ 測試消息。
- 360、390、1280px 的深／淺色及一般／緊湊密度共 12 組歡迎頁，以及 3 個寬度的成分編輯頁，沒有頁面、卡片或控制項橫向溢出，沒有頁面錯誤。
- 實際線上同版 API 映像在本機無外網、唯讀 rootfs、1 CPU、512MiB 記憶體且無額外 swap、128 PID 限額下，掛載新前端驗證啟動、schema 18、刪除權威鎖／唯讀 checkpoint、24 組 shell／語言、4 組錯誤顯示、319 組靜態 HTTP 檢查與原始 bytes、99 份完整 PWA precache、graceful stop 及清理，全部通過。這項空白 fixture 煙霧檢查只是補充，未單獨當成正式發布資格；業務與未更新 bot 的相容性另由上述最新副本驗證。

私有映像 harness 的 readiness 改為必須收到健康 JSON，並用正式 activate 工具初始化測試前端父目錄的完整 assets，修正初次提早取用服務與缺少父目錄資源的診斷；沒有修改 API 程式或放寬業務斷言。本機副本、圖片及測試身份未提交或公開。

## 切換、備份與回退

在 `/run/lock/qgroup-deploy.lock` 內核對原服務、來源及前端指標，保存 runtime manifest、activation、服務資訊，再完成前備份。使用已核准來源的 `frontend_release.py activate` 核對 archive、manifest、實際 API 與逐檔摘要後切換 `current`；runtime manifest 只有 frontend 欄位變動。schema 18、bot 設定 revision 7、integrity_check 及 foreign_key_check 前後通過，未遷移或回退業務資料。

公開 HTTPS 唯讀核對 `/frontend-version.json` 為本次前端 SHA／build ID，`/api/v2/version` 仍為現行 API SHA；`/welcome`、`/me/music`、`/music`、`/people`、`/activities`、`/guide` 均為 200、no-store 且不建立登入 Cookie。5 份相關 JS／CSS、Service Worker 與安裝 manifest 的原始 bytes 符合正式 manifest；沒有建立正式測試身份或寫入個人資料。

| 成套備份 | marker | marker SHA-256 |
| --- | --- | --- |
| 發布前 | `/var/backups/qgroup-unified/kanban-20261202-034819-160127.complete.json` | `bada9127d0ef955ea887fafe58bd53310cb1fd3fb1f94100eb2864bf069f1b4c` |
| 發布後 | `/var/backups/qgroup-unified/kanban-20261202-034820-972090.complete.json` | `4e4b8fc327fcef9eba525373397075142620acca306eee174fb805b804fe373f` |

兩套 SQLite、圖片包、刪除權威 manifest 與 checkpoint 摘要均通過。完整發布包與切換前後證據保存於 `/opt/qgroup-releases/term-selection-frontend-20261202-5792f4e`，實際版本組合記於 `/opt/qgroup/release-manifest.json`。

回退目標為已保存且與目前 API／bot 相容的前端 `releases/cd4b7d4367f6076f0ba0d8dd41776b5f4268b52f-cbb8b72b9654763b`，manifest SHA-256 `cbb8b72b9654763b24f805daab40c762c468794138d804466090291516cc4f34`，build ID `af0dab128c7134bd98d3e9999faf2603dda6f91d69e45226ea4cfdbc656700e8`。取得同一發布鎖、確認沒有後續發布並先備份，以保存的前端 artifact、上述 manifest 摘要及實際 API 完整 SHA 執行 activate；再核對版本 binding、shell、健康與兩容器未變。只恢復前端指標／manifest，不重啟 API／bot，不覆蓋正式資料庫、最新刪除權威、固定檢查點或使用者草稿。
