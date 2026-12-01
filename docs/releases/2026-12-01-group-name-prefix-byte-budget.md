# QQ 群名提醒前綴與 96 位元組上限

本次發布範圍為 `bot`，只更新 server5 獨立群名提醒服務。2026-12-01 09:41:58（Asia/Taipei）完成切換，測試群先單獨讀回完整前綴後才恢復正式群。server2 web API／刷新通知、正式 TypeScript bot、QQ runtime、schema、outbox 與前端均未修改或重啟。

## 核准規則

- 把活動資訊移到固定群名前，避免 QQ 群列表只顯示名稱開頭時把提醒截成省略號。單場今天的完整格式為 `今14:00@华宇广场麦颂｜固定群名`，進行中、明天、多場及後天使用指南中的對應格式。
- 不再維護或套用地點簡稱。地點只規範空白後使用完整原文；完整名稱放不下就省略整個 `@地點`，不截斷、不加省略號。
- 上限改為 `max_name_bytes=96`，使用 UTF-8 實際位元組計算。固定群名與必要的無地點提醒必須完整放得下，否則配置拒絕啟動並保留現行服務。
- 活動資格、進行中／今天／明天／後天優先、多場實際數量、最早時間、共同地點及人工改名暫停規則均不變。

## 來源與產物

功能提交 `7772bb9237399162c58f9e707e5b7b72c537cefd`、tree `6084795381d2c77869b858be95581c2fff6188e7` 先快進整合並推送到 git.dan.tw 與 GitHub 的 `main`，兩邊完整 SHA 核對一致。正式來源檢查通過後，只封存該提交，在乾淨暫存目錄建立 server5 Python／systemd 封包。

封包 SHA-256 為 `e70e2a6e65717b9a51b4be28ec65f30562a3e4b090f23c8e4386846bf9a75352`，部署至 `/opt/qgroup-group-name-reminder/releases/7772bb9237399162c58f9e707e5b7b72c537cefd`，`current` 固定指向該目錄。切換前的私人配置、狀態、unit 與原 release 保存在 server5 `/data/data1/qq-account-bot/reminder-prefix-20261201-7772bb9`；配置及備份權限維持受限。

現行 server2 公開 API 已提供布林 `bot_enabled`，刷新指紋也已涵蓋同步活動地點；新版服務仍拒絕缺少同步布林值的舊快照，因此與未更新的 server2 相容。server2 `/opt/qgroup/release-manifest.json` 只補記此 auxiliary service 的來源；web 實際運行來源仍是 `8e8913ad00713c9e6e66404aa10bce91ba9fc359`，未切換映像。

## 驗證與實機結果

- Python 群名與 webhook 測試 35 項、TypeScript 群名 webhook／真實 Python 接收循環／公開 API 測試 25 項通過；`npm run typecheck:rebuild`、Python 語法檢查與 `git diff --check` 通過。倉庫完整測試仍有既有 HTTP 操作數量寫死的無關斷言，不以本次結果宣稱全套測試全綠。
- 09:39:13 從正式 API 唯讀預覽兩個已授權群。測試群目標為 `今14:00@华宇广场麦颂｜飯糰、KK、蛋`，UTF-8 47 位元組；正式群目標為 `今14:00@华宇广场麦颂｜雾都日音约K`，46 位元組。預覽只讀，不呼叫改名；私人結果保存在忽略版控的 `artifacts/private/group-name-location/production-events-prefix-20261201.json`。
- server5 配置移除 `location_aliases` 與 `max_name_chars`，改用 `max_name_bytes=96`。09:41:53 暫時只管理測試群，實際改名並讀回完整前綴；09:41:57 恢復兩群後，正式群實際改名並讀回。兩群的 `@`、完整地點、分隔符及固定群名均未被 QQ 改寫。
- 部署日誌只有上述兩次預期 `renamed`，沒有 `rename_failed`、`manual_name_change` 或 `cycle_failed`。兩群均未暫停，沒有 `pending_name` 或錯誤；webhook `pending_id=null`。提醒服務 active、`NRestarts=0`，QQ runtime 未重啟。
- 09:46:58 的下一輪五分鐘輪詢完整讀取 25 個公開活動，整輪 `healthy=true`，兩群均為 `unchanged`，沒有重複改名；下一個排程邊界為當日 14:00。輪詢後服務仍 active、`NRestarts=0`，webhook pending 仍為空。

server2 web、正式 TypeScript bot、server5 QQ runtime、資料庫與 outbox 都沒有重建或重啟。本次只替換獨立提醒服務，已驗證版本組合為 server2 web `8e8913ad00713c9e6e66404aa10bce91ba9fc359` 配 server5 reminder `7772bb9237399162c58f9e707e5b7b72c537cefd`。

## 回退

停止提醒服務後，把 `current` 與私人配置恢復至備份中的上一版，保留最新持有／人工暫停狀態並重新核對兩群現名，再只重啟提醒服務。不要用舊狀態盲目覆蓋現在群名。server2、正式官方 bot、QQ runtime 與資料庫均不跟隨回退。
