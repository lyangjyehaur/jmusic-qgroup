# 舊版本定期維護

本機排程已於 2026-12-08 20:56:21（Asia/Taipei）停用，狀態 `PAUSED` 已由排程工具回傳核對；現改為 [server2 crontab](2026-12-08-server-release-cleanup.md)，維護不再依賴管理者電腦。以下保留當時建立本機排程的歷史紀錄。

範圍 `none`：建立本機 Codex 排程及維護文件，沒有更新應用、部署工具、資料庫或 server2 服務。依使用者「能不能定時檢查自動刪除」授權，於 2026-12-08 建立 `qgroup 舊版本定期清理`，狀態 `ACTIVE`，並以排程檢視核對。排程識別 `92a0fa9b-8277-4df3-b952-5c257a900456`。

## 排程與依賴

每週日 04:00（Asia/Taipei），首次預定 2026-12-13。透過本機 Codex 的本聊天 heartbeat 執行，管理入口為本機 Scheduled。需要這台電腦開機、Codex 可運行、SSH `server2` 可連線及既有管理授權；沒有新增 server2 systemd timer，不保證本機關閉時仍執行。

排程是代理每次重新檢查、建立明確計畫並執行的維護工作，沒有安裝固定的伺服器自動清理程式。2026-12-08 的一次性清理脚本含當時的固定路徑與摘要，不能直接重播。若需新執行器，先在隔離暫存資料驗證保留清單、鎖、symlink／掛載／引用及 manifest 改變的拒絕行為，才可處理正式軟體包。

## 保留與刪除條件

- 每次重新讀取實際 manifest、current、程序 exe／cwd、容器掛載及 preservation 鏈，保留線上版本、完整上一套已驗證且相容的 API／前端／bot 回退組合、工具與依賴，以及核對過摘要的原始包。單邊切版須往前查到各服務的回退來源，不只依最後一份 before manifest。
- 沒有較新成套相容性及回退證據時，繼續保留[舊版本清理紀錄](2026-12-08-old-release-cleanup.md)中的最低回退組合：API／前端 `d25b59afdb2939a6084349f01794e3a3f11d4286`、bot `057477b3a1281596654c150fd641a09870320c51`，以及已保留的原始傳輸包。
- 只自動刪除最後修改超過 14 天、已退役且無引用的原生／前端完整版本包，或經 manifest／完整內容核對、另有保留完整副本的重複軟體解包與傳輸暫存。時間只是額外門檻，不能單憑日期刪除。
- 候選限於 `/opt/qgroup-native/releases`、`/opt/qgroup-frontend/releases` 的軟體包及 `/opt/qgroup-releases` 下可證明重複的軟體暫存。未辨識目錄、混有配置／資料／保全紀錄的目錄、只有時間依據的 source 目錄、Docker 與其他產品不納入自動刪除；不用全域 prune 或強制刪除。
- 正式及舊站資料、SQLite／outbox、圖片、待送工作、刪除權威、checkpoint、備份、憑證、preservation 與維護證據全部排除。保留前端共用 `/opt/qgroup-frontend/assets` 及備份仍使用的 `/opt/qgroup/deploy/backup.py`。

刪除前在同一生命週期取得 `/run/lock/qgroup-deploy.lock` 及前端 `/opt/qgroup-frontend/.release.lock` 非阻塞排他鎖；忙碌就跳過。鎖內重讀引用並完整驗證所有保留包，先產生完整路徑／inode 的 dry-run 計畫，再逐項重驗才刪除。拒絕 symlink、掛載、路徑越界及運行引用重疊。引用、健康、回退相容性或摘要無法確認時保留並記錄原因，不自行放寬條件。

不重啟服務、不更新程式、不遷移或改寫業務資料、不觸發 QQ 投遞。前後核對 PID、manifest／current、保留包及備份／健康 timer。計畫、結果、刪除清單與空間證據放在忽略版控的私人目錄及 server2 私人維護證據目錄，目錄 0700、檔案 0600。有實際清理或異常時回報，沒有候選則保存零刪除紀錄。

## 建立時核對

2026-12-08 20:26:23（Asia/Taipei）持兩個發布鎖唯讀核對：四份原生包、兩份前端包完整 manifest／逐檔摘要通過，已安裝版本包中無額外候選，本次刪除零項。web／bot 均 active，PID 仍為 1829696／1830036，實際 exe／cwd 與 current 匹配；應用仍為 `c492f3a8958ac8c22317f1187637c6ef98feef5c`，manifest 未變。備份及兩個健康 timer active，可用空間約 15.7 GiB。
