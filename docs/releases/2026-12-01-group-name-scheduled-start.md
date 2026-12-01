# QQ 群名按計畫時間進入進行中

本次發布範圍為 `bot`，只修改 server5 獨立群名提醒服務的名稱判定。2026-12-01 14:18:06（Asia/Taipei）完成切換並讀回兩個已授權群；server2 web API／刷新通知、正式 TypeScript bot、QQ runtime、schema、outbox 與前端均未修改或重啟。

## 核准規則

- 公開、已發布、勾選 QQ 群同步，且未取消、結束、刪除、歸檔或超過預計結束時間的活動，均屬群名提醒的有效活動。
- 有效活動到達計畫開始時間即顯示 `进行中`，不再要求後台另行保存實際開始；後台已明確進入進行中的活動仍沿用相同行為。
- 已知預計結束時間的活動到點後停止顯示；未知結束時間的活動持續顯示，直到網站標記結束、取消、刪除或歸檔。
- 前綴、完整地點、96 UTF-8 位元組、多場計數、優先級、人工改名暫停及只納入 QQ 群同步活動的規則均不變。

## 來源與相容性

功能提交 `9f5981e40e6eedcd99fab03b5405735bf4017478`、tree `8a746b0636a0b0a6ea761e6c3724bd9c37390e66` 先快進整合並推送到 git.dan.tw 與 GitHub 的 `main`，兩邊完整 SHA 核對一致。`deploy/check_release_source.py` 通過後，只從該提交的乾淨 archive 建立 server5 Python／systemd 封包。

封包 SHA-256 為 `c1cda3d114eb7b8050fe9eb9cc47922046a2dab80200216635959cfb0e5ec328`，部署到 `/opt/qgroup-group-name-reminder/releases/9f5981e40e6eedcd99fab03b5405735bf4017478`，`current` 固定指向該目錄。切換前配置、持有狀態、webhook 狀態、unit、群名、QQ runtime 及原 release 保存於 server5 `/data/data1/qq-account-bot/reminder-scheduled-start-20261201-9f5981e`，權限維持受限。

現行 server2 API 已同時提供原始 `lifecycle` 與按計畫時間計算的 `phase`。本次只讓提醒服務以已讀取的計畫時間判定開始，不改 API 契約、資料庫狀態、webhook 格式或私人配置，可與線上 server2 及正式 TypeScript bot 並行。部署時的 server2 web／bot 來源均為 `86b705445e98059e579137a26220e1ebb58a287d`，映像 ID 均為 `sha256:b5396714d56e4fb7ff7efc262e58ba90875a2bac19477fbf0bb6c56eff338514`；兩個容器保持原 ID、啟動時間、健康狀態及零重啟。獨立前端仍為 `2431edda336b752e3f6c9fcb2f007c1bc3d640f9`。

## 驗證與實機結果

- Python 群名／webhook 測試 35 項及 TypeScript webhook／真實 Python 接收循環／公開 API 測試 25 項通過；`npm run typecheck:rebuild`、Python 語法檢查、來源 manifest 摘要及 `git diff --check` 通過。server5 的 `systemd-analyze verify` 對本次兩個 unit 通過；輸出的其他 1Panel unit 警告與本次無關。
- 14:08 從正式 API 唯讀確認唯一勾選同步的當日活動：計畫開始 14:00、預計結束 19:00、原始 `lifecycle=scheduled`、計算 `phase=ongoing`、未取消或歸檔。新版規則預覽兩群目標分別為 `进行中@华宇广场麦颂｜飯糰、KK、蛋`（48 UTF-8 位元組）與 `进行中@华宇广场麦颂｜雾都日音约K`（47 位元組）。
- server5 停止舊提醒服務後，以新版固定 release 執行 `--once --dry-run`；完整讀取 25 個公開活動，兩群皆為 `preview`、`reason=ongoing`、整輪 `healthy=true`。dry-run 不呼叫改名。
- 14:18:06 正式啟動後依序改名並由 OneBot 讀回上述兩個完整名稱，兩群狀態均為 `renamed`、`reason=ongoing`。群均未暫停，沒有 `pending_name` 或錯誤；webhook `pending_id=null`。提醒服務 active、`NRestarts=0`。
- 14:23:07 的下一輪五分鐘輪詢再次完整讀取 25 個公開活動，兩群均為 `unchanged`、`reason=ongoing`，整輪 `healthy=true`，沒有重複改名；下一個排程邊界為 19:00。輪詢後服務仍 active、`NRestarts=0`，webhook pending 仍為空。

server5 QQ runtime 保持容器 `703b3d4a216f560da1c5fa691e7d109bde1fd3aec37458d89fefebe6ccb79b06`、映像 `sha256:3266d0f29e00f069eb1428d2062ebffdd69201d7586c37b564759d519444ffb5`、原啟動時間及零重啟。server2 `/opt/qgroup/release-manifest.json` 只補記本 auxiliary service 的新來源與實機讀回結果，沒有切換 server2 服務。

## 回退

停止提醒服務，把 `current` 恢復為備份記錄的 `7772bb9237399162c58f9e707e5b7b72c537cefd`，保留最新私人配置、持有狀態及人工暫停狀態，重新核對兩群現名後只重啟提醒服務。不要用舊狀態盲目覆蓋現在群名。server2、正式 bot、QQ runtime 與資料庫均不跟隨回退。
