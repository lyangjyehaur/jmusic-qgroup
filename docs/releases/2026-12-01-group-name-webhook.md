# 活動異動即時刷新 QQ 群名

本文件與指南更新範圍為 `none`，記錄已完成的 `both` 發布：server2 網站 API 與 server5 獨立群名提醒服務；前端靜態產物同步更新相容 API 版本綁定。server5 接收端於 2026-12-01 01:52:31、server2 網站於 02:13:38（Asia/Taipei，對應 UTC 2026-11-30 17:52:31、18:13:38）完成切換。正式群與測試群沿用既有配置，官方 bot 與 QQ runtime 沒有重新建置或重啟。

網站在公開活動發布、改期、時長變更、實際開始／結束、取消、歸檔、刪除或公開性變更提交成功後，異步發送簽名刷新訊號。server5 收到後重新讀取公開活動與 QQ 現名，套用既有三日、當天時間、進行中及結束恢復規則。名稱相同不重複改名。通知不含活動文字、群號、群名或登入憑證；草稿、私人活動、回滾及僅修改標題／名冊不觸發。原 300 秒輪詢與午夜／開始／結束時間邊界刷新保留。

## 來源與實際版本

功能提交 `cbc92d2bd3802c038eaa343978eb335735691a97` 與 HTTP 存取邊界覆核提交 `3abf036e651b455880853ad9792fb3c18ab40b2d` 均先整合 main，再推送 git.dan.tw 與 GitHub、核對兩邊完整 SHA。正式來源固定為 `3abf036e651b455880853ad9792fb3c18ab40b2d`，tree `1a0b57d6b02659ce04198d5bbd7b6e672a9ced61`；乾淨工作目錄執行來源檢查通過後，只封存該提交，在隔離乾淨目錄建置。

| 服務 | 發布前來源 | 發布後來源 | 發布後實際 image ID／產物 |
| --- | --- | --- | --- |
| server2 web API | `51f35989b6897b1c015c941f9cbb40abb87b5b89` | `3abf036e651b455880853ad9792fb3c18ab40b2d` | `sha256:20051cce0b70d52e91c79679246e693a54c850432df70e7d7b68e8a1cb696610` |
| server2 官方 bot | `0a81e69669da573eea4f9a14164cd4cb4ae1f3f3` | 同左 | `sha256:29301e6ae7d2a46e86177c2432f6aa567411616b964540f0a823e2add98d3a1c` |
| server5 群名提醒 | `73290a0b99efcb2a8233d6a50abc71c554220386` | `3abf036e651b455880853ad9792fb3c18ab40b2d` | Python 標準庫程式、systemd unit 與逐檔 manifest |
| server5 QQ runtime | Napuketto CLI 0.15.1，`c823c7d8c8190bc9b9361a8f53a302f94bfdb471` | 同左 | `sha256:3266d0f29e00f069eb1428d2062ebffdd69201d7586c37b564759d519444ffb5` |

原 web image ID 為 `sha256:8a48917a40906ce3ab3481ef15d99bc489d32275ead946f0bfd530c77ca3c45d`。新映像固定標籤 `qgroup-unified:name-webhook-20261201-3abf036`，傳輸封包 SHA-256 `d8f3e0032e2c83e4c87080b1e68d76fd0c7768db2c684d3c8380a64a3e85014d`；本機與 server2 載入後核對實際 amd64 image ID、Config、RootFS 及來源標籤。提醒封包 SHA-256 `c5eda2b9acaa64eb110b8a8984705e73be993df3f5a6f68ba967740dfe3ff8d6`，部署到 `/opt/qgroup-group-name-reminder/releases/3abf036e651b455880853ad9792fb3c18ab40b2d`。

server2 前端 source 與相容 API commit 均為上述新來源，PWA build ID `db8b256304f9a7cdd485fb09829d57f22b9601936643cae720ebf3ce6b830f2c`，manifest SHA-256 `03c3cc4a9dddcb7465f69c09a3a43c932d2b03d23a25b071b83d599943d033d6`，174 個檔案，目錄 `/opt/qgroup-frontend/releases/3abf036e651b455880853ad9792fb3c18ab40b2d-03c3cc4a9dddcb74`。前端封包 SHA-256 `121d858cde4fc0658eefb7c828820d96e9450bdb402b1b5f657b20c08c14e5d8`。既有 UI 內容保留，僅更新嚴格 API 版本綁定。

## 提交、重試與存取

原生與相容 HTTP 操作在提交後比較公開活動投影，15 秒成團任務提交後也執行相同比較。網站將待送識別碼保存到獨立 `group-name-notification.json`，連續異動合併約 750 ms；網路失敗不阻塞或回滾活動操作，重試間隔上限 60 秒。接收端先原子保存 `webhook-state.json` 再 ACK，識別碼跨重啟去重；重讀失敗保留待處理訊號，最多 30 秒後再試，每秒最多開始一輪刷新。

請求與 ACK 都驗證 HMAC-SHA256 與 60 秒時間窗，通知內容只有協議版本與隨機識別碼。專用接收埠的獨立 IPv4 防火牆鏈只允許指定來源；OneBot 繼續只監聽本機回環。網站密鑰只在私人 web 環境檔，接收密鑰透過原 `LoadCredential` 配置交給 DynamicUser。正式配置、來源 IP、QQ 身份與群號不進公開倉庫。

沒有 schema 遷移，rebuild schema 18、legacy schema 20 保持不變；既有 HTTP 契約、業務資料、官方 bot outbox 格式／所有權、通知模板、待送／重試／不確定投遞狀態保持相容。刷新狀態獨立於業務 SQLite；新舊網站及新舊提醒服務可分別切換，停用即時鏈路時原輪詢仍可運行。

## 驗證與發布結果

- 新增 9 項 TypeScript 單元／整合測試、135 項既有相關回歸、28 項 Python 測試、嚴格 TypeScript 與 233 個 HTTP 操作的契約／存取覆核通過。真實 Python 接收迴圈與模擬 QQ 整合中，新增及取消活動均在 4 秒內更新模擬群名，未等待 300 秒輪詢。
- 實際保留的官方 bot 映像完成隔離 smoke：活動與唯讀 API、投遞／outbox、縮寫與 dispatch、ACK／Resume、不確定及模擬投遞、工作所有權、關閉／恢復等。沒有連接正式 QQ 投遞端。
- 2026-12-01 00:43:07（Asia/Taipei，UTC 2026-11-30T16:43:07.255607+00:00）取得正式資料最新一致性副本，範圍 26 場活動、144 筆報名、67 個使用者及成套刪除紀錄／檢查點。清除登入與授權憑證、待送工作，停用群通知，放在私人隔離目錄。
- 在該副本以實際舊→新→舊→新 web 映像演練，唯讀 API 相同，業務表、outbox、刪除紀錄與檢查點保全；取消副本中的既有活動後 1127 ms 收到簽名通知。容器禁止外部網路，前端對新 API 版本綁定通過。
- server5 上線後，server2 實際簽名訊號 68 ms 收到有效 ACK，接收端約 0.83 秒完成重讀。網站切換後，啟動通知於 02:13:34.468 收到，02:13:35.277 完成處理，兩側 pending 均為空。02:18:35 下一輪五分鐘檢查也 healthy、兩群 unchanged。這驗證正式通知鏈路與最新活動重讀，沒有在正式網站建立或取消測試活動，也沒有發送測試群消息。
- 正式群及測試群均 healthy、`unchanged`；提醒服務 active、NRestarts=0，觀察記憶體約 16 MiB，既有 128 MiB／無 swap、10% CPU、32 tasks 限額保留。專用防火牆服務 active。server2 web／官方 bot healthy、restart count 0，官方 bot 的 image ID、容器 ID 與 StartedAt 完全相同；server5 QQ runtime 同樣保留。實際改名延遲仍受網路與 QQ 回應影響，以上數值為此次觀察。
- 切換前後成套備份成功，核對資料庫、圖片、刪除權威與檢查點摘要、SQLite 完整性及外鍵。停 web 後至新 web 啟動完成的業務表、已完成 outbox、圖片索引、刪除紀錄與檢查點一致。備份 timer 保持 active。

第一輪 server2 切換因相同內容的 `.gz` 資產具有不同 gzip metadata，被不可變資產保護拒絕，自動回退原 web／前端；官方 bot 全程未重啟。核對 72 個碰撞檔解壓內容均與新原檔相同後，重新封裝時省略可選 `.gz`，保留原檔與 Brotli、保留既有不可變壓縮資產，更新 manifest 與封包摘要後重試成功。沒有覆寫已存在的資產。

## 保全與回退

server2 私人結果與配置備份位於 `/opt/qgroup-releases/name-webhook-20261201-3abf036`；正式版本清單為 `/opt/qgroup/release-manifest.json`。本次切換前後成套備份成功憑據分別為 `/var/backups/qgroup-unified/kanban-20261130-181326-932654.complete.json` 與 `kanban-20261130-181338-656449.complete.json`。server5 配置、unit、持有狀態、指標及維運紀錄的原版保存在 `/data/data1/qq-account-bot/reminder-webhook-20261201-3abf036`，配置及備份均限制權限。

網站回退只停 web，恢復保存的 web 映像、runtime／web 環境檔、前端指標 `releases/51f35989b6897b1c015c941f9cbb40abb87b5b89-4cee5c232c3eceec` 與 activation receipt，僅啟動 web。保留官方 bot 映像與執行容器，核對 health、API／前端版本、schema 及 manifest。舊 web 使用現有 schema 的相容性已演練，不覆蓋正式資料庫、刪除權威或檢查點。

提醒服務回退先停止它，還原原 unit、私人配置與 `current` 至 `73290a0b99efcb2a8233d6a50abc71c554220386`，daemon-reload 後只重啟提醒服務；保留最新群名持有／人工暫停狀態，不重播舊改名。確認來源限制服務後可停止專用接收埠防火牆服務；現有規則只影響已停用的專用埠。QQ runtime、官方 bot 與資料庫不跟隨回退。可分別停用網站通知或接收端並維持五分鐘輪詢；完整配置方法見[指南](../bot-group-name-reminder.md)。
