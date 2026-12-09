# 伺服器舊版本清理

範圍 `none`（維護工具）：只安裝版本整理程式與 cron，不發布或重啟 web／bot。程式來源依發布政策先合入並同步兩個遠端 main，通過 `deploy/check_release_source.py --commit <完整SHA>` 後，只封存该提交的 `deploy/release_cleanup.py`、`native_release.py`、`frontend_release.py` 與 cron 範本。不可上傳未提交工作目錄。

## 安裝與排程

固定工具目錄 `/opt/qgroup-maintenance/releases/<完整來源SHA>`，以 `maintenance-source.json` 記錄來源及逐檔摘要。cron 範本為 `deploy/qgroup-release-cleanup.cron`，安裝到 `/etc/cron.d/qgroup-release-cleanup` 前將 `SOURCE_COMMIT` 替換為核准完整 SHA；每週日 04:00 執行。server2 cron 主機時區為 Asia/Shanghai（UTC+8），與 Asia/Taipei 的預定時間一致；變更主機時區時須重新核對排程。

root 使用 `timeout` 900 秒、`nice` 10 及 idle `ionice` 執行。預設 dry-run，cron 明確加 `--apply` 才刪除。需要 Python、cron、systemctl、Docker 查詢權限與 root `/proc` 檢查權限；任何必要引用無法查明都停止。此排程獨立於管理者電腦和 Codex。

保留政策由 root 管理 `/etc/qgroup-release-cleanup.json`（0600），結構為 `version: 1`、`minimumAgeDays: 14`、`rollback`。`rollback` 包含已驗證的 `schema`、`services.web`／`services.bot` 的完整 `release`／`sourceCommit`／`manifestSha256`，以及 `frontend` 的 `root`／`release`／`commit`／`apiCommit`／`manifestSha256`。由真實固定版本與相容性證據產生，不填示範 SHA 作正式配置。最低天數不得小於 14。

政策中的核准回退組合持續保留，另外從當下 manifest、current、preservation 鏈找到各服務最近的前版，處理 web／bot 單邊發布及純前端更新。核准回退組合不会因版本較早而自動淘汰；要換掉它，須先驗證新的完整相容回退組合，再由管理者更新政策。schema 改變或前版缺失時拒絕清理，不能自動猜測新回退相容性。

## 刪除界線

只刪 `/opt/qgroup-native/releases` 與 `/opt/qgroup-frontend/releases` 下，完整 manifest／逐檔摘要驗證通過、沒有 current／程序／檔案／套件內掛載／容器引用，而且最後修改或建立狀態已超過 14 天的完整軟體版本包。包名必須匹配完整來源 SHA 和 manifest 摘要；每次最多十份。

始終保留線上包、核准回退組合與最近各服務前版。內部 symlink 必須符合原生封裝規則；拒絕包根 symlink、越界路徑、套件內掛載、特殊檔案及混入其他內容的包。共享前端父目錄是已知掛載，依 current／回退包保留殼，累積的 `/opt/qgroup-frontend/assets` 完整保留以供舊分頁讀 lazy chunk。

不清理傳輸封存、staging、source、部署工具、Docker、其他產品、資料、圖片、outbox、憑證、刪除權威、checkpoint、備份、preservation 或證據。這些目錄不在刪除入口內；若需整理，另做明確核對。原始回退傳輸包也保留。

整次操作同時持有 `/run/lock/qgroup-deploy.lock` 和 `/opt/qgroup-frontend/.release.lock` 非阻塞排他鎖，鎖忙碌即跳過。核對服務實際 PID／exe／cwd、current、健康紀錄與備份／健康 timers，先產生完整 dry-run 計畫；刪除前重新核對 manifest、政策、preservation、程序、引用及候選 inode／完整檔案狀態。刪除只移除路徑，不 chmod 共用不可變檔案；完成後再次完整驗證保留包。過程不讀寫業務資料、不觸發通知、不重啟程序。

## 維護入口

每次計畫、結果與進度保存在 `/var/lib/qgroup-release-cleanup/<時間>-<識別>/`，目錄 0700、檔案 0600；`latest.json` 是最近一次結果。執行摘要由 `logger -t qgroup-release-cleanup` 保存到系統日誌。`busy` 是發布鎖正在使用；`refused` 表示必要驗證失敗，結果會指出原因；不得為讓清理成功而放寬保留條件。

```sh
ssh server2 'cat /etc/cron.d/qgroup-release-cleanup'
ssh server2 'systemctl is-active cron'
ssh server2 'cat /var/lib/qgroup-release-cleanup/latest.json'
ssh server2 'journalctl -t qgroup-release-cleanup --since "7 days ago" --no-pager'
```

人工 dry-run 使用 cron 中固定來源工具路徑，移除 `--apply`；停用時只移走本專案 `/etc/cron.d/qgroup-release-cleanup`，不要改其他 cron 工作或停止整個 cron 服務。正式安装结果及核对时间以[本轮纪录](releases/2026-12-08-server-release-cleanup.md)为准。

人工清理部署 source／staging 前，另核對所有 systemd unit 的 WorkingDirectory、ExecStart 與 Python import 依賴，包含平時 inactive 的備份 oneshot。備份工具、preparation receipt 及刪除權威校驗來源不能按目錄日期當作過早應用刪除。2026-12-09 已[恢復誤刪的備份工具並驗證成套備份](releases/2026-12-09-activity-authoring-signup.md)。現行 cron 只處理原生／前端版本包，不能替代這項人工依賴核對。
