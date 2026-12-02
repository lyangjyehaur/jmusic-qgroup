# 成分提醒判定與橫幅樣式修正

2026-12-02 13:04（Asia/Taipei；切換時間 `2026-12-02T05:04:11.793456+00:00`）完成正式發布，範圍 `web (frontend)`。原橫幅只看引導狀態，已保存詞條但引導仍停在 `main`／`sub` 的帳號會收到「成分尚未填完」提醒。現在直接核對目前成分的已保存詞條，至少一項領域或細分即隱藏提醒；未保存原稿仍不算完成，QQ、性別、番劇等選填項目不影響判定。引導步驟保留，會員仍可自行返回續填。

一般成分編輯頁保存後使引導快取失效；引導保存透過既有分頁通知更新其他已開啟的活動頁。橫幅採淡色背景、提示圖示、單一續填主操作及兩個次要操作；按鈕高度統一 40px、移除重陰影，手機提示與操作分行，錯誤文字獨立換行。只調整前端判定、快取與樣式，不修改 API、資料契約、schema、outbox、bot 設定、投遞或深連結，不重寫正式帳號的引導紀錄。

## 來源與版本組合

來源 `8d6deb7281ff9c896fc96c7e83a311eb3ded5a38`，tree `09b6eddc1f45a45cfaacdcc7ef14584c3432504e`，已先合入 main，雙推 git.dan.tw／GitHub 並核對 SHA。`deploy/frontend_release.py build` 執行完整 SHA 來源檢查，確認在 origin/main 歷史內；僅從核准提交 archive 在新乾淨目錄建置。後端輸入指紋與實際 API 相同。

| 項目 | 發布前 | 發布後 |
| --- | --- | --- |
| 前端 | `5792f4edd5489ac17583fbe327c2e593ff19c7bf-d3ca62e9ac2541ff` | `8d6deb7281ff9c896fc96c7e83a311eb3ded5a38-30e0d0e0e9c3a59b` |
| API | `cd4b7d4367f6076f0ba0d8dd41776b5f4268b52f`／`sha256:36af183b7c9dbd34737522ea9000e3073180943de853edf24b251a0b7fe2f6e8` | 原版本不變 |
| TypeScript bot | `86b705445e98059e579137a26220e1ebb58a287d`／`sha256:b5396714d56e4fb7ff7efc262e58ba90875a2bac19477fbf0bb6c56eff338514` | 原版本不變 |

新前端綁定上述實際 API 完整 SHA；build ID `bc6a40a0499d863f3fc86118197ca14dd0f652e1120d576b9e18260b7b9ec090`，manifest SHA-256 `30e0d0e0e9c3a59b6050ca201de1c8ba9915b59e4090afa6a7c97ce06e8cb9bc`，archive SHA-256 `06b95763000875c2fcd0aafe90bdacf9878f5b548e04a291911ed075209bbae4`。不可變前端保存於 `/opt/qgroup-frontend/releases/8d6deb7281ff9c896fc96c7e83a311eb3ded5a38-30e0d0e0e9c3a59b`。

API 容器仍為 `8a2f63365238caa390e8eed696d400173d1c8e7c2674f6bb776b7e7784344576`，啟動 `2026-12-02T02:14:05.6428463Z`；bot 容器仍為 `b6fbfd56c0d6711eae14aa219d5c8c4449b3a1ae0afd0ad2e1e101d8a1b124f3`，啟動 `2026-12-01T05:37:47.464862962Z`。兩服務的來源、image ID、container ID、啟動時間及 restart count 前後完全一致，均 healthy、restart count 0。

## 驗證

- 修正前瀏覽器回歸重現：保存領域後引導停在細分，活動頁仍顯示提醒。修正後 onboarding／music-workspace 25 項通過；最後樣式調整後，新增的保存判定、一般編輯頁及跨分頁更新、手機錯誤排版 3 項再次通過。型別、HTTP 契約、生成產物與完整前端建置通過；正式乾淨產物的 244 份 assets bytes 與測試產物相同。
- 2026-12-02 12:16:47（Asia/Taipei；UTC `2026-12-02T04:16:47.344931+00:00`）唯讀擷取正式最新一致性副本，包含 68 帳號、27 活動、151 報名。核對 manifest、刪除紀錄、憑證替換、清除待送及停用投遞後，只在本機隔離測試。
- 副本中實際有已保存詞條且引導仍在 `main` 的帳號。活動列表／詳情不再誤提醒，返回引導仍保留步驟；開啟頁面前後帳號、活動、報名、帳務、引導歷史及 bot 設定相同。另驗證新帳號未保存選擇仍提醒，保存後其他活動分頁立即隱藏。
- 360、390、768、1280px，深／淺色及一般／緊湊密度共 16 組檢查，橫幅與操作均無溢出、操作高度均為 40px；手機錯誤文字完整，無頁面錯誤。截圖只保存於私人忽略目錄。
- 目前線上 bot 的實際匯出程式在本機副本前後各執行 700 組公開查詢，結果摘要一致，待送維持為空；未向正式 QQ 發送測試消息。
- 現行 API 映像掛載新前端，在本機無外網、唯讀 rootfs、1 CPU／512MiB 記憶體且無額外 swap／128 PID 限額下通過啟動、schema 18、刪除權威鎖／唯讀 checkpoint、24 組 shell／語言、4 組錯誤顯示、319 組靜態 HTTP 與原始 bytes、99 份 PWA precache、graceful stop 及清理。空白 fixture 煙霧檢查僅作補充，業務與現行 bot 相容性另由上述最新副本驗證。

## 切換、保全與回退

在 `/run/lock/qgroup-deploy.lock` 內核對原容器、前端指標、來源與摘要，保存切換前 manifest／activation／服務資訊並完成成套備份。以已核准工具 activate 安裝完整包並原子切換 `current`，runtime manifest 只有 frontend 欄位變動；未重啟任何服務。schema 18、bot 設定 revision 7 不變，integrity_check／foreign_key_check 通過，bot poll／ACK 新鮮。

公開 HTTPS 唯讀核對前端 SHA／build ID、API SHA、6 個 shell、4 份相關 JS／CSS、Service Worker 與安裝 manifest 原始摘要，均通過；shell、版本及 PWA 為 no-store，公開 shell 不建立登入 Cookie。沒有正式測試身份、個人資料測試寫入或真實 QQ 測試投遞。

| 成套備份 | marker | marker SHA-256 |
| --- | --- | --- |
| 發布前 | `/var/backups/qgroup-unified/kanban-20261202-050410-361785.complete.json` | `f0760a4bb647593f1906cbbc5bad2f3323d2cce0b81dd8e7c9fb2677a7e7a23c` |
| 發布後 | `/var/backups/qgroup-unified/kanban-20261202-050412-283917.complete.json` | `85c70d1191e3d5d89bdb1d704baf85a7a6778a10977034914e3f98dbe13cb63e` |

兩套 SQLite、圖片包、刪除權威 manifest 與 checkpoint 摘要均通過。完整發布包與切換證據保存於 `/opt/qgroup-releases/onboarding-banner-frontend-20261202-8d6deb7`，實際版本組合記於 `/opt/qgroup/release-manifest.json`。

回退使用已保存且與上述 API／bot 相容的前端 `releases/5792f4edd5489ac17583fbe327c2e593ff19c7bf-d3ca62e9ac2541ff`，manifest SHA-256 `d3ca62e9ac2541fff7efd60264de3217354378bb5d0cd3815f29bab3a248b6d4`，build ID `c549a0380be9c2b5abf81771090161d1208713a4b3344907274355053c8f615a`。取得同一發布鎖、確認沒有後續發布並先備份，以舊 artifact／manifest 摘要及實際 API 完整 SHA 執行 activate；核對版本 binding、shell、健康與兩容器未變。回退會恢復原提醒判定，只恢復前端指標／manifest，不重啟 API／bot，不覆蓋資料庫、刪除權威、固定檢查點或使用者草稿。
