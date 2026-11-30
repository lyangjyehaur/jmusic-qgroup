# server5 QQ 群名提醒試運行發布

本文件與指南更新範圍為 `none`，記錄已完成的 `bot` 發布。2026-11-30 23:01:54（Asia/Taipei）啟動 `qgroup-group-name-reminder.service`，23:01:58 測試群首次改名並讀回確認成功。23:27:02 將使用者授權的正式群加入私人配置，只重啟提醒服務；23:27:05 正式群首次改名並讀回確認成功。目前正式群與三人測試群一起運行。實際群號、固定群名、帳號與憑證只保存在私人配置與部署紀錄。

## 來源與部署

來源 `73290a0b99efcb2a8233d6a50abc71c554220386`，功能在 `codex/group-name-reminder` 分支開發，整合 main 後 git.dan.tw 與 GitHub 的 main 均核對為相同完整 SHA。乾淨工作目錄執行 `python3 deploy/check_release_source.py --commit 73290a0b99efcb2a8233d6a50abc71c554220386` 通過，僅封存該提交的提醒程式、unit、配置範例、指南與測試，在新私人暫存目錄解包並檢查 Python 語法，生成逐檔 SHA-256 manifest。

正式產物是 Python 標準庫程式與 systemd unit，不是新的容器映像。壓縮封包 12,592 bytes，SHA-256 `06618f57dc820204638fd624773770716a63712033e71e83f337204f7e7e7afc`。server5 驗證封包、完整來源 commit 及每一個檔案摘要後部署到 `/opt/qgroup-group-name-reminder/releases/73290a0b99efcb2a8233d6a50abc71c554220386`；`current` 指向此版本。`systemd-analyze verify` 通過。

配置位於 `/etc/qgroup-group-name-reminder/config.json`，root 0600，透過 `LoadCredential` 傳給 DynamicUser。使用已存在的唯讀 API 金鑰與本機 OneBot 權杖，沒有修改 server2 的金鑰設定；本機私人傳輸檔不加入版控。服務狀態位於 `/var/lib/qgroup-group-name-reminder`；私人部署紀錄位於 server5 `/data/data1/qq-account-bot/group-name-reminder-deployment.json`。

## 實際運行組合

| 服務 | 來源 | 實際 image ID／產物 |
| --- | --- | --- |
| server5 提醒服務（新增） | `73290a0b99efcb2a8233d6a50abc71c554220386` | 上述 Python/systemd 固定封包 |
| server5 QQ runtime（保留） | Napuketto CLI 0.15.1，`c823c7d8c8190bc9b9361a8f53a302f94bfdb471` | `sha256:3266d0f29e00f069eb1428d2062ebffdd69201d7586c37b564759d519444ffb5` |
| server2 web API（保留） | `51f35989b6897b1c015c941f9cbb40abb87b5b89` | `sha256:8a48917a40906ce3ab3481ef15d99bc489d32275ead946f0bfd530c77ca3c45d` |
| server2 官方 bot（保留） | `0a81e69669da573eea4f9a14164cd4cb4ae1f3f3` | `sha256:29301e6ae7d2a46e86177c2432f6aa567411616b964540f0a823e2add98d3a1c` |

server2 的 web／官方 bot 在發布前後 image ID、StartedAt 與 restart count 相同，均 healthy；server5 QQ runtime image ID 與 StartedAt 相同。沒有重新建置／重啟這三個既有服務，也沒有變更網站前端、schema、outbox、群政策、業務資料或既有通知功能。

## 驗證與限制

- 本機 Python 3.9 執行 20 項隔離測試通過，包含真實 loopback HTTP 的 OneBot POST 格式、帶權杖、拒絕重新導向與資源釋放；其餘業務／改名狀態使用模擬 API，沒有向真實群發送測試消息。
- 2026-11-30 22:30:56（Asia/Taipei）擷取 server2 公開活動 API 的最新完整單頁一致性副本，共 25 筆，只保存活動 ID、開始／結束時間、狀態及歸檔標記；排除原始文字、成員、憑證與待送工作。本機副本置於版控外 0700 私人目錄、JSON 0600。依此副本核對三日規則，預期測試群顯示「明天有活動」，較早且已過時間的 scheduled／ongoing 活動不入選。
- server5 Python 3.11 只讀預覽通過：同一公開 API v1 可用、登入帳號符合設定、群名符合部署前已確認名稱，目標名與本機副本結果相同。預覽沒有呼叫改名。
- 正式首次執行只對配置中的測試群呼叫 `set_group_name`，返回成功並讀回相同名稱。狀態 `healthy=true`、服務 active、NRestarts=0，初期記憶體約 14 MiB，限制 128 MiB／無 swap、10% CPU、32 tasks。
- 23:06:58 第二輪檢查 `healthy=true`、`status=unchanged`，日誌只有最初一次 `renamed`，群名不變時沒有再次呼叫改名。這是初期短時間觀察，不代表已驗證長期頻控或所有活動狀態。
- 正式群加入前重新讀取群列表確認固定名稱，群成員查詢仍返回框架錯誤，無法用該介面核對管理員角色。23:26:16 使用現有持有狀態副本及兩群配置做只讀預覽通過；正式執行改名與讀回成功，證明此帳號在正式群具備實際改名權限。配置變更前的完整私人檔案已保全在 server5 受限目錄。首個兩群檢查 `healthy=true`，測試群 `unchanged`、正式群 `renamed`，沒有重啟 QQ runtime 或 server2 服務。
- 五分鐘為兜底；額外的下一個時間點是 2026-12-01 00:00（Asia/Shanghai）。這是已排定的刷新，不代表午夜／整場活動已完成長期 QQ 實機驗收。午夜、跨年、進行中及結束切換已在隔離測試驗證，後續依正常活動繼續觀察實機效果。
- 首版設定使用私人配置檔，後台設定頁與專用提醒計畫 API 尚未整合；試運行直接讀取既有唯讀活動 API。QQ 改名頻控沒有已確認的公開門檻；API 錯誤採退避，HTTP／QQ 錯誤不當成活動清空。讀取與改名之間沒有 QQ 原子條件更新保證，人工改名會在讀取發現後暫停該群。

## 停用與回退

`systemctl disable --now qgroup-group-name-reminder.service` 停止新增改名行為，保留現名與狀態。需要恢復固定群名時先核對目前名稱與管理員意圖，不用停用腳本盲目覆蓋人工名稱。初版沒有歷史提醒產物需要回退；未來回退固定已保存 release SHA、保留 v1 狀態與配置、驗證相容後只重啟提醒服務。既有 QQ runtime／server2 web／官方 bot 的映像與資料庫均不跟隨回退。
