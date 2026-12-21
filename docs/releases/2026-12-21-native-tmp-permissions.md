# 原生網站 SQLite 暫存權限修復

發布範圍 `web`（systemd 運行設定）。2026-12-21 16:32:07（Asia/Taipei）先修復現行 web 私有 `/tmp` 的權限；16:53:54 安裝永久設定並執行 `daemon-reload`，沒有重啟 web 或 bot，沒有更換應用、前端、資料庫或憑證。

## 原因與修正

當日活動建立 `POST /api/v2/activities/drafts` 在替發起者自動報名時回傳 HTTP 500，現有活動報名也出現同一錯誤。日誌為 `SqliteError: disk I/O error`、`SQLITE_IOERR_GETTEMPPATH`。服務的 tmpfs `/tmp` 由 root 擁有、權限 `0755`，`qgroupsvc` 無法寫入；`ProtectSystem=strict` 下 `/var/tmp` 為唯讀。主機尚有約 7.7 GiB 可用空間。

`deploy/native-systemd/qgroup-native@.service` 的掛載改為 `/tmp:rw,nosuid,nodev,noexec,size=64M,mode=1777`，維持原有容量、隔離與其他沙箱限制。現行 web 掛載以同一 inode 修正為 `1777`，服務帳號實際建立、寫入並刪除專用暫存檔通過。模板也使之後啟動的 bot 使用正確權限；本輪沒有修改現行 bot 掛載或重啟 bot。

永久設定來源 `59c906830523982ad785ff00d1739dc66a7c06a8`，先整合並推送兩邊 `main`，再由乾淨工作樹通過 `deploy/check_release_source.py`，僅使用該完整 SHA 的 Git archive 取得設定檔。安裝前逐 byte 核對原設定只差這一個掛載選項，`systemd-analyze verify` 通過。

## 驗證與運行組合

線上最新清理一致性副本包含 89 帳號、50 活動、278 報名，schema 22；清除正式登入／授權、請求收據與待送工作、替換憑證，關閉活動通知。核對未清除的業務資料投影、rowid、完整性與外鍵，保留刪除紀錄摘要。使用現行固定 Node 與實際 API bundle 的應用組裝，只切除程序啟動段以使用 HTTP inject，沒有改動應用函式。

隔離 systemd 單元限制記憶體 512 MiB、零 swap、半 CPU、64 tasks、75 秒期限，網路完全隔離。相同副本、輸入及時間下，`0755` 重現建立活動 HTTP 500；`1777` 的建立活動、發起者自動報名、報名預覽、另一人報名與兩種請求同鍵重試均通過 HTTP 200。名單共兩人，沒有重複報名、outbox 或外部投遞，完整性及外鍵通過。私人原始失敗與成功輸出保持。

17:02:22 唯讀核對：web PID 88682、bot PID 88359，均 active/running、NRestarts 0；兩者實際 exe／cwd 與固定版本目錄一致。API、bot、frontend 來源均保持 `c87c3a2d164aa858cb8cdbc994d5ac643186851d`，前端 API pin 相同。web native manifest 宣告 SHA `7a3d690038c012ae58760b2d62499ea91a002e10e11e96204eaa71534ec7256c`，bot 為 `a45292e05cd87ff80986e47bfa1894a28dc5e87848849329f36359a7df5c5505`。本輪沒有重新逐檔驗證全部原生 payload，配置修復不更換它們。

已安裝 unit SHA `0f9a3cef16fe21e2f2f296e1af87ae5727b9e9543e678c0d2bd5a97c137988b9`；systemd 載入的掛載明確含 `mode=1777`，現行 web `/tmp` 亦為 `1777`。健康端點通過；16:32:07 修復後的正式日誌已出現活動建立 HTTP 200，截至本次核對沒有 level 50 以上錯誤。

## 保全與回退

私人證據位於本機 `artifacts/private/activity-create-error-20261221/` 及 server2 `/var/lib/qgroup-native-health/tmp-permission-repair-20261221/`，包含原錯誤、原 unit／release manifest、清理副本摘要、隔離結果及修復前後 PID／掛載紀錄。release manifest 的 `temporaryFilesystemRepair` 引用本輪配置 SHA 與私人結果，沒有冒用為新的應用版本。

必要時按私人保全的 `unit.before` 原 uid／gid／mode 還原設定並 `daemon-reload`，不回退資料庫、登入、待送工作或應用。舊暫存權限會再次造成失敗，現行 web 的可寫 `/tmp` 應保留。任何後續服務啟動都須以服務帳號重新核對實際暫存寫入。
