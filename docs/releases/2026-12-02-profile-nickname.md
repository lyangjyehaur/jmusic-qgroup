# 成分稱呼與活動名冊同步

2026-12-02 09:45（Asia/Taipei）完成正式發布，範圍為 `web (api + frontend)`。bot 先按 `both` 評估，隔離驗證證明現行 bot 可直接讀取更新後的帳號称呼，無須更新 bot。

歡迎頁、成分資料及站內稱呼設定共用改名邏輯。保存暱稱直接同步 `users.nickname` 與有效成分名稱；既有名冊、管理人及其他按帳號關聯的目前名稱取得新值，無須取消／重新報名。本人及同行保持原報名 ID、組序、正式／候補／出勤與付款歸屬。既有帳務及歷史原始快照保留，不按名稱替換身份；未關聯同行姓名不改動。

名稱規則統一為 1–24 個 Unicode codepoint；有效成分保留原等價重名檢查。兩入口修改會同步遞增帳號／成分版本，過期雙頁原稿須先核對；姓名、名冊歷史、成分欄位及請求結果在同一 transaction 保存，任一必要寫入失敗整筆回滾。精確重試只確認原結果，不覆蓋後來的新稱呼。

性別介面僅保留「不填／男／女」，去除自訂輸入，仍預設不公開。既有自訂性別及超長名稱可在其他欄位修改時保留，不做批次改寫；未保存的舊分離名稱不擅自合併。沒有 schema 遷移、outbox 格式、群政策或投遞契約修改。

驗證：相關 API、帳號、名冊、歷史、HTTP 邊界、語言及全部 TypeScript bot 回歸 340 項通過；33 項瀏覽器回歸通過，包括三個入口改名後另一個已開啟名冊頁自動更新。型別、HTTP 契約、完整 API／前端建置與手冊簡繁產物通過。

2026-12-02 09:11（Asia/Taipei）擷取正式最新一致性副本，包含 68 帳號、26 活動、148 報名；核對檔案 manifest、刪除紀錄並替換憑證、清除待送、停用通知及外部投遞。隔離副本以實際已有報名的會員驗證三個入口和 9 場既有名冊，報名、款項、QQ 關聯及同行姓名不變。實際線上 bot `86b705445e98059e579137a26220e1ebb58a287d`／`sha256:b5396714d56e4fb7ff7efc262e58ba90875a2bac19477fbf0bb6c56eff338514` 的匯出程式在改名前後各執行 675 組公開查詢，總計 2700 組，均與目前來源查詢一致且改名後取得新稱呼；未向真實 QQ 發送測試消息。

回退使用已驗證組合：已保存 API `eda11788071da959faa06b163279a478dc00ecab`／`sha256:af6abf59b9f322c2e7c83bb3cbfba9d4c3b02405e74f799c6ad590b48393a864`，前端 `81bbf494c9ffae2012d9bb3d0b16b22e2337fdbc-cd1c33658276f7ad`，bot 保持原版本。schema 18 不變，資料只使用既有欄位／歷史格式，舊版可讀；不得覆蓋或回退正式資料庫、刪除權威與固定檢查點。

## 正式版本與建置

功能提交 `ff88ade49ec5f75c8880821d6b4105335d61d1c0` 與舊個人操作回執補充 `0b62f7a6a4e591076ee1ad43cec31bb538078d72` 已整合並同步推送兩端 main，完整歷史保留。核准來源為後者，tree `f5a5ce9f5c1fbeec135a61872d18b96f301401ab`。乾淨目錄通過 `python3 deploy/check_release_source.py --commit 0b62f7a6a4e591076ee1ad43cec31bb538078d72`；映像與前端只從該提交 archive 在新暫存目錄建置，沒有上傳工作目錄或資料庫。

| 服務 | 發布前 | 發布後 |
| --- | --- | --- |
| API | `eda11788071da959faa06b163279a478dc00ecab`／`sha256:af6abf59b9f322c2e7c83bb3cbfba9d4c3b02405e74f799c6ad590b48393a864` | `0b62f7a6a4e591076ee1ad43cec31bb538078d72`／`sha256:722ad8b8cf1084c88d8dfd8d874b1ebe460be3caea7fe14b73629de1ae3b5c3c` |
| 前端 | `81bbf494c9ffae2012d9bb3d0b16b22e2337fdbc-cd1c33658276f7ad` | `0b62f7a6a4e591076ee1ad43cec31bb538078d72-9c3d7f113b73f3cf` |
| TypeScript bot | `86b705445e98059e579137a26220e1ebb58a287d`／`sha256:b5396714d56e4fb7ff7efc262e58ba90875a2bac19477fbf0bb6c56eff338514` | 原版本、容器及啟動時間完全不變 |

前端 build ID `af0dab128c7134bd98d3e9999faf2603dda6f91d69e45226ea4cfdbc656700e8`，manifest SHA-256 `9c3d7f113b73f3cf486e96d6703ebffc92d01a79d7184e7c9083341f7840a29c`，保存於 `/opt/qgroup-frontend/releases/0b62f7a6a4e591076ee1ad43cec31bb538078d72-9c3d7f113b73f3cf`，綁定相容 API 為本次完整來源 SHA。映像 tar SHA-256 `9c5f051072792eddb8c385851e672a27c51bfc75a35e215bbb92f8953ec9d7de`；source archive `b10ff419abf2e9c1384bb75863d362be2080c0feca5353cb248bb2f0fce1ee0b`；前端 archive `ae865e0fa837af5de998c8aa5529ce96b7016999f1ecd6640b6e2f0cae90d746`。本機與正式機核對來源標籤、image ID、linux/amd64、非 root qgroupsvc 及全部傳輸摘要。

## 映像、混合版本與回退驗證

候選映像在無外網、唯讀 rootfs、受限 CPU／記憶體／PID 的本機 Docker 執行。正式 API bundle 搭配目前線上 bot 匯出程式，對另一份最新正式隔離資料驗證三個改名入口、9 場既有名冊、精確重試及 2700 組公開查詢；報名、原帳務與 QQ 關聯保全，不產生待送工作。實際未更新 bot 的 HTTP／WebSocket、ACK／Resume、outbox、公開查詢、縮寫、dispatch、原生 worker ownership 與 SIGTERM smoke 全部通過，未接觸正式 QQ。

通用映像驗證另確認 schema 18、刪除權威鎖、唯讀 checkpoint、24 組公開 shell／語言、4 組錯誤顯示、靜態資源 bytes、完整 PWA 清單與 graceful stop。既有通用工具的 schema 16 舊期望及 imgproxy 設定，在本輪獨立 harness 對應為 schema 18 和無外網的本機設定；沿用的 amd64 模擬原生 readiness 等待為 30 秒，未修改正式程式或業務斷言。

已保存的回退 API 映像 `eda1178…` 與相同線上 bot 對改名後的最新隔離資料實際執行：9 場名冊與成分均能讀取保存的新稱呼、原資料不變、無待送工作，公開查詢 1350 組前後一致。回退只恢復舊 API／前端組合，不覆蓋業務資料；舊版的分離編輯行為也會恢復。

## 切換與保全

發布鎖 `/run/lock/qgroup-deploy.lock` 內核對原容器、映像、前端指標、來源及摘要，先保存 runtime／manifest／activation 與完整成套備份。只停止 web，離線驗證並切換與新 API 綁定的前端包，再以 `--no-deps` 只重建 web；bot 全程運行。正式 API 及前端版本已從公開 HTTPS 核對；5 個入口 shell 與 4 份相關 JavaScript 原始 bytes 符合 manifest，新改名提示存在，自訂性別輸入已移除。

新 web 容器 `2f7837df9ad3c3a961f03349a25f2fccc613a3485b72d524cc76f5e1b34f0970`，啟動 `2026-12-02T01:45:28.38979642Z`；bot 容器仍為 `b6fbfd56c0d6711eae14aa219d5c8c4449b3a1ae0afd0ad2e1e101d8a1b124f3`，啟動仍為 `2026-12-01T05:37:47.464862962Z`。兩者 healthy、restart count 0，bot ACK／poll 新鮮；schema 18、設定 revision 7 不變，integrity_check 與 foreign_key_check 通過。沒有寫入正式測試成分或發送群測試消息。

發布前成套備份 marker `/var/backups/qgroup-unified/kanban-20261202-014524-564725.complete.json`，SHA-256 `dc0fb8ab35e158869afe66a8234068515719e9b71029a7e8af90555bbdccf199`。SQLite、圖片包、retained authority 與 checkpoint 摘要、完整性及 FK 均通過。

發布後成套備份 marker `/var/backups/qgroup-unified/kanban-20261202-014535-712764.complete.json`，SHA-256 `da0c550d497132105853b6ca66b29b4f9fcb5d1a1241c7610497ddc28f661da1`。SQLite、圖片包、retained authority 與 checkpoint 摘要、完整性及 FK 均通過。

實際版本組合記於 `/opt/qgroup/release-manifest.json`，完整發布包、切換前後設定、摘要及備份證據保存在 `/opt/qgroup-releases/profile-nickname-20261202-0b62f7a`。本機私人副本及圖片未提交或公開。

回退取得同一鎖、先核對沒有後續發布並完成新成套備份。只停止 web，恢復本次保存的 `runtime.env.before`、release manifest 與 frontend activation／指標，API 指回已驗證舊 image ID、前端指回 `releases/81bbf494c9ffae2012d9bb3d0b16b22e2337fdbc-cd1c33658276f7ad`，再只重建 web 並核對 API／前端 binding、健康與 bot 未變。保留正式資料庫、最新刪除權威及固定檢查點。
