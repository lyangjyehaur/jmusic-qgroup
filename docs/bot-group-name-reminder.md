# QQ 群名活動提醒試運行

既有輪詢版與前綴／96 位元組改動發布範圍：`bot`；即時通知及同步資格／地點 API 改動範圍：`both`（網站公開 API 與刷新觀察＋server5 提醒服務，正式官方 bot 保持原版）。這是 server5 的獨立 Python 服務，使用 server2 `/api/public/v1/events` 唯讀 API 與 server5 本機 OneBot 11。私人群號、固定群名與憑證不進 Git；不維護地點簡稱。2026-11-30 已啟用於使用者確認的測試群與正式群，實際版本與驗證見[發布紀錄](releases/2026-11-30-server5-group-name-reminder.md)。

## 群名規則

- 只計入公開、已發布、勾選 QQ 群同步且未取消／結束／刪除／歸檔的活動。未勾選同步的活動不影響名稱、場次或刷新排程。
- 固定群名保留原文。只加入活動時間、可完整放入的地點及同一優先層級的總場次，不加入活動標題、人數或成員資料。地點會出現在 QQ 群名及服務的私人持有狀態，但不複製到 journald。
- 日期統一按 `Asia/Shanghai`，範圍為今天、明天、後天三個日曆日，並非滾動 72 小時。
- 優先順序是進行中、今天、明天、後天，只顯示最高優先層級。有效活動到達計畫開始時間即視為進行中，不要求後台另行標記實際開始；單場依次使用 `进行中@华宇广场麦颂｜固定群名`、`今14:00@华宇广场麦颂｜固定群名`、`明14:00@华宇广场麦颂｜固定群名`。地點放不下時分別退回 `活动进行中｜固定群名`、`今14:00有活动｜固定群名`、`明14:00有活动｜固定群名`。
- 同一優先層級有多場時顯示實際活動總數及最早時間，例如 `今2场·14:00起@音乐派｜固定群名`、`明2场·14:00起@音乐派｜固定群名`；只有所有場次的完整地點完全相同且整個群名放得下，才追加地點。多場進行中使用 `2场进行中@音乐派｜固定群名`。相同開始時間的不同活動仍分別計數。
- 後天維持簡短的 `后天有活动｜固定群名`，不顯示時間、地點或場次，也不與明天提示拼接。午夜使用 `00:00`；跨日仍進行中的活動不因日期變更而清除。
- `max_name_bytes` 預設 96，按 UTF-8 位元組而非畫面字數計算；漢字通常占 3 位元組，ASCII 時間與 `@` 各按實際位元組計算。固定群名不截斷，地點只規範空白後使用完整原文；完整群名超過上限就完全省略地點，不截斷、不加省略號，也不維護地點簡稱。含 `@`／`｜` 的原地點為避免分隔歧義而省略。
- 取消、結束、歸檔或超過目前預計結束時間的活動不再提醒。預計結束時間未知的進行中活動保留到網站標記結束。結束後重新選擇其他活動，全部沒有時恢復固定群名。
- 報名關閉不等於活動取消，不因停止報名而移除活動提醒。

## 活動變更即時通知

2026-12-01 已於 server2 網站與 server5 提醒服務啟用，來源均為 `3abf036e651b455880853ad9792fb3c18ab40b2d`，見[即時通知發布紀錄](releases/2026-12-01-group-name-webhook.md)。正式群與測試群沿用既有私人配置；官方 bot 與 QQ runtime 保持原版。

同步資格與地點尾綴於 2026-12-01 更新至 `8e8913ad00713c9e6e66404aa10bce91ba9fc359`，先驗證測試群再啟用正式群；20 字、`@`、實際名稱讀回及下一輪五分鐘檢查均通過，見[發布紀錄](releases/2026-12-01-group-name-location-suffix.md)。

活動提醒前綴、完整地點與 UTF-8 96 位元組上限於 2026-12-01 更新至 `7772bb9237399162c58f9e707e5b7b72c537cefd`。地點簡稱配置已移除，先在測試群讀回再套用正式群；實際結果見[發布紀錄](releases/2026-12-01-group-name-prefix-byte-budget.md)。

網站在成功提交後觀察已勾選 QQ 群同步的公開活動投影：同步開關、發布、地點、時間／時長、實際開始／結束、取消、歸檔、刪除與公開性變更。原生與相容入口均涵蓋；15 秒成團任務自動開始／取消也觸發觀察。交易回滾、草稿、私人活動、未勾選同步活動的其他修改、僅改標題或名冊不產生通知。

通知只包含版本與隨機識別碼，接收端只喚醒同一個群名服務，重新讀取完整唯讀 API 與 QQ 現名；不接受群號、群名或改名指令。網站異步發送，連續異動合併約 750 ms，網路不阻塞操作或回滾業務；名稱相同不重複改。服務每秒最多開始一輪刷新，保留人工暫停規則。

網站的 `group-name-notification.json` 和 server5 的 `webhook-state.json` 原子保存／同步到磁碟，獨立於業務資料庫與官方 bot outbox。通知保存後才發送／ACK；失敗最短 1 秒重試，上限 60 秒，重啟重新觀察最新資料。接收後 API／QQ 暫時故障保留待處理訊號，最長每 30 秒重試；原 300 秒輪詢及時間邊界仍保留。

雙方使用同一個隨機 64 位十六進位密鑰。請求標頭 `X-Reminder-Timestamp`、`X-Reminder-Signature` 使用 HMAC-SHA256，簽名內容為秒級 Unix 時間、換行及原始 JSON；時間差不超過 60 秒。ACK 簽名額外前置 `ack\n`，防止偽造成功回覆。重複識別碼返回有效 ACK 而不重複喚醒；近期 128 個識別碼跨重啟保留。請求最多 128 bytes、3 秒 socket 逾時，拒絕重複關鍵標頭、分塊編碼、額外欄位及未授權來源。

可使用 HTTPS；跨機以 HTTP 傳送時也必須雙向驗簽，內容不含業務資料或任何權杖。專用埠由 `qgroup-group-name-webhook-access.service` 建立獨立 IPv4 防火牆鏈，只允許私人配置中的來源 IP，其他來源丟棄；不改其他服務的規則。OneBot 繼續只在本機回環監聽。網站配置見 `deploy/group-name-webhook.env.example`，密鑰保存在私人 web 環境檔；接收端配置增加 `webhook_host`、`webhook_port`、`webhook_secret`、`webhook_sources`，`webhook_port=0` 可停用接收。

## 輪詢與失敗處理

每 300 秒讀取最新活動、確認登入帳號與讀取群列表；同時排定午夜、活動計畫開始／預計結束的額外讀取。到達計畫開始時間時重新讀取最新活動，仍有效就顯示進行中；不把舊排程的群名直接送出。尚未啟用即時通知或通知鏈路不可用時，資料異動由輪詢補救；夜間也運行。

每轮只讀一次活動資料與群列表，多群共用。名稱不變不呼叫改名；改名成功後必須讀回相同名稱才能記錄成功。已有一個進程鎖住狀態時第二個進程不能啟動。網路／資料錯誤保留現名，錯誤只記錄種類與代碼，不記錄 Authorization、帳號憑證或回應原文。

完整讀取所有分頁，核對 API v1、總數與 ID 唯一性；分頁不完整或異動导致重复／漏项時跳過本輪。每個請求有逾時，分頁亦有總期限。失敗按 5、10、20 分鐘等退避，上限一小時；新一輪重新計算最新群名，不重播舊操作。

改名前原子保存可能的目標名；逾時或重啟後先讀 QQ。若群名已是可能的目標名，確認持有該名稱後重新計算最新安排；不立即重送。QQ 沒有條件改名的 compare-and-set 介面，讀取與改名之間仍存在短暫競態。

管理員把群名改成服務持有名稱以外的文字時暫停該群，包含手動恢復固定群名。暫停跨重啟保存；不自動爭奪群名。需要恢復時，先停止服務並核對私人配置，再以同一服務身份執行 `--once --resume-group <QQ_GROUP_ID>`，之後啟動服務。

## 部署與維運

配置範例：`deploy/group-name-reminder.config.example.json`。實際配置保存在 `/etc/qgroup-group-name-reminder/config.json`，root 0600，systemd `LoadCredential` 交給 DynamicUser；憑證不放環境變數、命令列或 Git。配置只保留 UTF-8 位元組上限，不保存或維護地點簡稱。QQ 帳號與群號只存私人配置，必須明確列出每個要管理的 QQ 群號，不能沿用官方 bot 的群 OpenID。只對配置中的群呼叫 `set_group_name`。

程式由正式核准 SHA 的乾淨 archive 部署至 `/opt/qgroup-group-name-reminder/releases/<SHA>`，`current` 指向已驗證版本。狀態放在 systemd StateDirectory `/var/lib/qgroup-group-name-reminder`，包含 `state.json`（持有／可能的名稱與人工暫停）和 `status.json`（最近檢查結果）。QQ 容器只需要本機帶權杖的 HTTP 接口，不需要重啟 QQ 或公開該埠。服務限制 128 MiB RAM、無 swap、10% CPU、32 tasks，systemd 自動啟動與失敗重啟。

```sh
systemctl status qgroup-group-name-reminder.service
journalctl -u qgroup-group-name-reminder.service --since '1 hour ago' --no-pager
cat /var/lib/qgroup-group-name-reminder/status.json
```

只列入已獲使用者授權並核對的群。配置私人檔案的變更須重新啟動提醒服務，QQ 容器與 server2 服務不跟隨重啟。停用用 `systemctl disable --now qgroup-group-name-reminder.service`；停用保留最後群名，需恢復固定群名時另作明確操作，避免停用誤覆蓋管理員的新名稱。版本回退保留狀態／配置，固定已保存 SHA 後只重啟提醒服務。

## 驗證範圍

單元測試使用隔離狀態與模擬 API，涵蓋同步資格、三日範圍、午夜、跨年、時區、UTF-8 位元組上限、完整地點與整段省略、前綴格式、同／不同地點多場優先規則、超時活動狀態、取消／結束／歸檔、剩餘活動、重啟、人工改名、帳號核對、錯誤保留現名、可能已成功的改名、舊 API 缺欄位及分頁完整性。實際發布另核對最新公開活動一致性副本；96 位元組、`@`、完整地點與前綴格式先在獲授權的測試群讀回確認，再套用正式群。未經實機觀察，不宣稱所有午夜或跨日行為已在 QQ 長期驗收。

## 多群版本：本機實作，尚未發布

更新日期 2026-12-07，發布範圍 `both`：網站群服務 API、grant 保全與刷新來源，以及獨立提醒 worker 的設定／狀態契約。上文記錄的 server5 運行版本與 v1 共用來源仍屬正式現況；本節不表示已切換。完整 schema 20 API／bot runtime 仍拒絕啟動，`releaseEligible:false` 保持。群名 worker 可供隔離測試，不構成正式啟用許可。

新合作方入口為 `/api/public/v2/groups/{groupId}`，只接受單一 Authorization Bearer。`group_service_grants` 以 SHA-256 credential、群與用途綁定，`partner_read` 只讀該群宣告公開且非 draft／deleted 的活動、公開名冊及分房；`group_name` 只讀 `/group-name/events`。群 admin cookie、公開政策及舊 `KANBAN_PUBLIC_API_KEYS` 均不能代替 service grant。這是明確授權的群內服務投影，與匿名 `publicActivities` 政策分開；關閉匿名公開仍可保留明確 service grant，但不公開 invitation 活動。沒有預設全群通行或自動把舊全域金鑰轉成群 grant；正式 grant 的核准、離線配置與輪換仍需完成切換驗收。

合作方 `/events` 保留 limit／offset／lifecycle／status。回應帶 `api_version:2`、`group_id` 和 `snapshot`；offset 大於零必須回傳上一頁 snapshot，資料、群／grant／policy revision 或 filter 改變時回 409，重新從第一頁讀取。不同群的 snapshot 不互通；時間相關衍生欄位仍以各次請求時刻計算。成員名稱使用本群 profile 或同活動保留名稱，沒有共用 nickname 回退；實際分房保留本群結算快照的凍結名稱，payer／款項欄位不回傳。

群名 `/group-name/events` 是單一讀取交易的完整快照，帶 `api_version:2`、`group_id`、`snapshot` 和 events。每個 event 只有 `group_id`、id、location、starts_at、ends_at、lifecycle、status、archived_at、bot_enabled，沒有 title、姓名、名冊或結算資料。只有 bot_enabled 的公開活動可見。兩種服務最多 10,000 個符合條件的活動；回應上限 4 MiB，超限拒絕，不截斷或把不完整快照當空清單。合作方頁面大小仍最多 100。

網站私人配置由 `REBUILD_GROUP_NAME_SCOPED_CONFIG` 指向絕對路徑的 0600 JSON，範例 [group-name-webhook.scoped.config.example.json](../deploy/group-name-webhook.scoped.config.example.json)。每群明確指定 groupId、group_name credential、獨立 HMAC secret、接收 URL 和獨立 stateFile；群、secret、stateFile 不可重複。通知目錄 0700、檔案 0600。state v2 綁定群、DB lineage、URL 與憑證摘要；舊 v1、不同綁定或損壞 state 會阻擋，必須離線保留與核對，不能覆蓋恢復。

刷新 body 為 `{version:2,groupId,id}`，id 是該次刷新訊號的 UUID，不是活動主鍵；timestamp／body HMAC 及 ACK HMAC 規則沿用 v1。接收端以 groupId 選擇該群 secret，錯群簽名、未知群、舊版本、重複 JSON key 或嵌入命令均拒絕。每群 fingerprint、pending、ACK、失敗重試與 128 筆 dedupe 獨立；A 群舊 ACK 不清掉 B 群或 A 群較新的訊號。發送前再次確認 grant，撤銷後保留待核對狀態並停止網路送出。

worker 私人配置範例 [group-name-reminder.scoped.config.example.json](../deploy/group-name-reminder.scoped.config.example.json)，明確 `version:2`。頂層 API URL 必須是 HTTPS `/api/public/v2`；不能帶舊全域 api_key／webhook_secret。每項指定 source_group_id、本群 api_key／secret 與 numeric OneBot group_id；這兩種 ID 含義不同，不能用官方 group_openid 代替。來源群及 QQ 目的地一對一且唯一，各群 HMAC secret 獨立。接收器仍使用私人 3002 埠與原來源 IP 限制，OneBot 仍只在 loopback。

v2 狀態使用同一 StateDirectory 的 `scoped-state.json`、`scoped-status.json`、`scoped-webhook-state.json`，保留原 `state.json`／`status.json`／`webhook-state.json`。改名持有、人工暫停與可能成功的 pending_name 按 source_group_id 保存並綁定 numeric QQ ID、API 來源及登入帳號；不自動承接 v1 持有或重播舊 pending。更改來源／目的地／登入帳號、處理舊 pending 或回退前須停 worker、保留私人檔案並對帳；新目錄或人工重新接管不等於已驗證安全回退。

webhook 觸發時只讀該群來源並處理其 QQ 目的地；300 秒輪詢及活動時間邊界仍檢查各群。某群來源、資格或改名失敗不阻擋其他群；只有該群讀取／讀回成功才清除 pending。暫停狀態持續保留，`--resume-group` 仍使用 numeric QQ ID、搭配 `--once`；未知改名結果先讀回再重新計算，不重播舊名稱。dry-run 不改名、不修改持有狀態，也不消耗刷新 pending。

舊 v1 服務／通知器保留 schema 19 契約，遇到群 DB 拒絕。新 service grant 禁止刪除後重建，撤銷與恢復須增加 revision；較早的 schema 20 草稿候選缺少 retention trigger 時，新服務亦拒絕。應從已清理來源重建新候選，不能在正式 DB 補裝草稿 schema。本批本機測試及副本比對見[隔離進展](multi-group-isolation-progress.md)；完整 runtime、非空待送／不確定投遞承接、維運配置、真 QQ 與實際版本組合仍阻擋正式切換。
