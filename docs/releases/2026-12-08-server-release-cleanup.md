# server2 舊版本清理排程

範圍 `none`（維護工具）。依使用者要求將本機排程改為 server2 crontab，使用[固定來源清理程式](../release-cleanup.md)。web／bot 不更新，不更換既有發布工具指標，不改資料庫或真實投遞。

已於 2026-12-08 安裝並啟用 `/etc/cron.d/qgroup-release-cleanup`；20:54:21 dry-run 通過，20:56:46 核對同一條排程命令的首次人工執行完成（Asia/Taipei）。每週日台北 04:00 自動執行，首次預定 2026-12-13；server2 cron 為 active，主機時區 UTC+8，其他 cron 檔案與 root 原有 crontab 摘要均未變。排程不依賴本機電腦。

維護工具來源固定 `3087c8c705003e0b8ea577f1e190de92bf392819`，兩個遠端 main SHA 核對一致並通過來源檢查後，從乾淨 archive 安裝至 `/opt/qgroup-maintenance/releases/3087c8c705003e0b8ea577f1e190de92bf392819`。`maintenance-source.json` 摘要 `e7177108a95686ffcfd0315c79c5ef9c8038977fdff3d0b6cebc2c46d6af5f36`，逐檔摘要通過；cron 摘要 `4572a4557e2022b9a31b9f2d0be50a28c2a21b8ce553ae95ed35fc7614df3290`。原生發布工具指標及其來源仍為 `b6e390e5838a7a843e34a0c63e19711cbfc3798f`，本次維護工具另行保存，不替換該指標。

兩次正式核對均無候選，六份線上／回退包完整驗證通過，首次執行 `completed`、刪除零項。web／bot PID 仍為 1829696／1830036，active、健康紀錄正常、exe／cwd、current 與環境摘要未變，備份及兩個健康 timer active。應用及前端仍為 `c492f3a8958ac8c22317f1187637c6ef98feef5c`，runtime manifest 未變；可用空間 16,811,044,864 bytes（約 15.7 GiB）。没有資料遷移、業務寫入或 QQ 投遞。

本機 Codex 排程 `92a0fa9b-8277-4df3-b952-5c257a900456` 已於 20:56:21 停用，工具回傳狀態 `PAUSED`，避免重複排程。完整正式計畫／執行紀錄在 `/var/lib/qgroup-release-cleanup/20261208T125248Z-2300ac38/` 與 `20261208T125515Z-bf9785a8/`；安裝、來源及最終核對證據在 `/opt/qgroup-releases/server-cleanup-3087c8c/`，本機忽略版控目錄 `artifacts/private/server-release-cleanup-20261208/` 保存副本，目錄 0700／檔案 0600。

首次工具來源 `5fb0281ecaba6827070852bfaf3e770f6e6cc8ff` 已通過 main 來源檢查並安装，但 20:45:51（Asia/Taipei）dry-run 因伺服器既有 zombie 程序 `/proc/<PID>/mountinfo` 回傳 EINVAL 停止，零刪除，未啟用 cron。修正只允許已確認 zombie、沒有 mappings／開啟描述符的程序略過已消失的掛載 namespace；活躍程序或權限不明仍拒絕，並新增隔離測試。

預定每週日 04:00（台北時間）；只有超過 14 天、完整驗證且無引用的原生／前端舊版本包才可自動刪除。已核准回退組合 API／前端 `d25b59afdb2939a6084349f01794e3a3f11d4286`、bot `057477b3a1281596654c150fd641a09870320c51` 持續保留，與線上版、各服務最近前版一起保護。封存、暫存、資料、備份與共用 hash 資源不自動刪除。

隔離測試涵蓋 dry-run／實際刪除、最近安裝保留、web／bot 混合發布鏈、回退包損壞或證據缺失、schema 改變、两把發布鎖、symlink／混入資料、引用新增、manifest 改變、共用 hardlink、已退出程序及活躍程序讀取失敗。14 項清理測試及相關發布測試共 37 項通過；正式核對另使用實際固定包、程序／掛載與保留政策，沒有對正式資料做測試寫入。
