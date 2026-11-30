# QQ 群名活動提醒試運行

發布範圍：`bot`。這是 server5 的獨立 Python 服務，使用 server2 現有 `/api/public/v1/events` 唯讀 API 與 server5 本機 OneBot 11；不修改網站 API、schema、outbox、官方 bot 或現有群政策。首版配置放在伺服器私人檔案，後台設定頁尚未整合。2026-11-30 已啟用於使用者確認的測試群與正式群，實際版本與驗證見[發布紀錄](releases/2026-11-30-server5-group-name-reminder.md)。

## 群名規則

- 固定群名保留原文。只加入活動存在與時間提示，不加入活動標題、地點、人數、場次或成員資料；原始活動文字不進群名與執行日誌。
- 日期統一按 `Asia/Shanghai`，範圍為今天、明天、後天三個日曆日，並非滾動 72 小時。
- 進行中的活動優先顯示 `｜活动进行中`。以 API 的實際 `lifecycle=ongoing` 判定，不用 API 推算的 `phase` 冒充已開始。
- 沒有進行中活動時，今天的活動顯示 `｜今天14:00、19:00有活动`；相同開始時間去重。不自行截斷群名；QQ 拒絕時保留原名並記錄失敗。
- 沒有今天活動時，顯示 `｜明天有活动`、`｜后天有活动` 或 `｜明天、后天有活动`。
- 未到當天的午夜活動用明確日期：`｜12/1 00:00有活动`。午夜後依實際狀態顯示今天時間或進行中；跨日仍進行中的活動不因日期變更而清除。
- 取消、結束、歸檔或超過目前預計結束時間的活動不再提醒。預計結束時間未知的進行中活動保留到網站標記結束。結束後重新選擇其他活動，全部沒有時恢復固定群名。
- 報名關閉不等於活動取消，不因停止報名而移除活動提醒。

## 輪詢與失敗處理

每 300 秒讀取最新活動、確認登入帳號與讀取群列表；同時排定午夜、活動開始／預計結束的額外讀取。不推測未確認的開始狀態，也不把舊排程的群名直接送出。一般資料異動最多等待約一個輪詢間隔；夜間也運行。

每轮只讀一次活動資料與群列表，多群共用。名稱不變不呼叫改名；改名成功後必須讀回相同名稱才能記錄成功。已有一個進程鎖住狀態時第二個進程不能啟動。網路／資料錯誤保留現名，錯誤只記錄種類與代碼，不記錄 Authorization、帳號憑證或回應原文。

完整讀取所有分頁，核對 API v1、總數與 ID 唯一性；分頁不完整或異動导致重复／漏项時跳過本輪。每個請求有逾時，分頁亦有總期限。失敗按 5、10、20 分鐘等退避，上限一小時；新一輪重新計算最新群名，不重播舊操作。

改名前原子保存可能的目標名；逾時或重啟後先讀 QQ。若群名已是可能的目標名，確認持有該名稱後重新計算最新安排；不立即重送。QQ 沒有條件改名的 compare-and-set 介面，讀取與改名之間仍存在短暫競態。

管理員把群名改成服務持有名稱以外的文字時暫停該群，包含手動恢復固定群名。暫停跨重啟保存；不自動爭奪群名。需要恢復時，先停止服務並核對私人配置，再以同一服務身份執行 `--once --resume-group <QQ_GROUP_ID>`，之後啟動服務。

## 部署與維運

配置範例：`deploy/group-name-reminder.config.example.json`。實際配置保存在 `/etc/qgroup-group-name-reminder/config.json`，root 0600，systemd `LoadCredential` 交給 DynamicUser；憑證不放環境變數、命令列或 Git。QQ 帳號與群號只存私人配置，必須明確列出每個要管理的 QQ 群號，不能沿用官方 bot 的群 OpenID。只對配置中的群呼叫 `set_group_name`。

程式由正式核准 SHA 的乾淨 archive 部署至 `/opt/qgroup-group-name-reminder/releases/<SHA>`，`current` 指向已驗證版本。狀態放在 systemd StateDirectory `/var/lib/qgroup-group-name-reminder`，包含 `state.json`（持有／可能的名稱與人工暫停）和 `status.json`（最近檢查結果）。QQ 容器只需要本機帶權杖的 HTTP 接口，不需要重啟 QQ 或公開該埠。服務限制 128 MiB RAM、無 swap、10% CPU、32 tasks，systemd 自動啟動與失敗重啟。

```sh
systemctl status qgroup-group-name-reminder.service
journalctl -u qgroup-group-name-reminder.service --since '1 hour ago' --no-pager
cat /var/lib/qgroup-group-name-reminder/status.json
```

只列入已獲使用者授權並核對的群。配置私人檔案的變更須重新啟動提醒服務，QQ 容器與 server2 服務不跟隨重啟。停用用 `systemctl disable --now qgroup-group-name-reminder.service`；停用保留最後群名，需恢復固定群名時另作明確操作，避免停用誤覆蓋管理員的新名稱。版本回退保留狀態／配置，固定已保存 SHA 後只重啟提醒服務。

## 驗證範圍

單元測試使用隔離狀態與模擬 API，涵蓋三日範圍、午夜、跨年、時區、超時活動狀態、取消／結束／歸檔、多時段、剩餘活動、重啟、人工改名、帳號核對、錯誤保留現名、可能已成功的改名與分頁完整性。實際發布另核對最新公開活動一致性副本；真實試運行只使用獲授權的測試群。未經實機觀察，不宣稱所有午夜或跨日行為已在 QQ 長期驗收。
