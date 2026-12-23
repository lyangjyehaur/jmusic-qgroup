# systemd 原生發布

發布範圍 `both`：web／bot 的程序管理改用 systemd，保留各自已驗證的程式版本、schema、outbox、設定及前端。已於 2026-12-06 正式切換，見[發布紀錄](releases/2026-12-06-native-systemd.md)與[服務總覽](service-map.md)。

## 固定版本與位置

- API：`qgroup-native@web.service`；bot：`qgroup-native@bot.service`。使用 `qgroupsvc`，各限 512 MiB、0 swap、1 CPU、128 tasks，停止期限 15 秒。
- `qgroup-native-health@web.timer`／`@bot.timer` 每 30 秒核對健康。web 核對 HTTP 與來源；bot 沿用該版本的 `--check-health`，檢查 poll、連線與 ACK。失敗記錄狀態，不因探測失敗重啟 bot。
- 包在 `/opt/qgroup-native/releases/<service>-<commit>-<manifest摘要>`，web／bot 各有 `current`。包內包含 Node **22.22.3**、編譯後程式、production dependencies、來源與逐檔摘要；服務帳號不能修改。
- 工具在 `/opt/qgroup-native/tool-releases/<完整SHA>`，`tools` 指向核准版本。私人環境在 `/etc/qgroup-native/web.env`、`bot.env`，root 0600，不輸出或提交憑證。
- 正式資料仍在 `/var/lib/qgroup-unified/data`。服務的私人 mount namespace 維持 `/var/lib/qgroup` 入口；沒有搬資料庫。前端仍在 `/opt/qgroup-frontend`，服務內唯讀掛到原入口。
- web 可寫独立刪除權威；檢查點與前端唯讀。保留 `ProtectSystem=strict`、`NoNewPrivileges`、空 capability set、私有限額 tmpfs。Node JIT 不使用禁止可執行記憶體的設定。
- 私有 `/tmp` 掛載明確指定 `mode=1777`，讓 `qgroupsvc` 能建立 SQLite 暫存檔；保留 64 MiB、`nosuid,nodev,noexec` 限制。只核對健康 HTTP 不足以驗證寫入，發布驗證須以服務帳號檢查暫存寫入，並在隔離副本實際建立活動及報名。

## 建置與封裝

只在隔離的 **Linux amd64** 建置機編譯，不在正式服務旁安裝開發依賴。建置機一次備好 Node **22.22.3**、npm **10.9.8**、Python、make、g++；工具拒絕不同 npm 版本，避免安裝腳本政策改變。建置記憶體限額設 1.5 GiB、Node heap 設 1 GiB；運行服務維持 512 MiB。npm 下載快取保留在私人目錄，來源與 native outputs 每次由新的 archive 建置。正式機不需要 npm、TypeScript 或 Docker 建置。

```sh
python3 deploy/check_release_source.py --commit FULL_40_CHARACTER_COMMIT_SHA
NODE_OPTIONS=--max-old-space-size=1024 python3 deploy/native_release.py build \
  --commit FULL_40_CHARACTER_COMMIT_SHA --service web \
  --node /opt/build-runtimes/node-v22.22.3-linux-x64/bin/node \
  --cache /private/qgroup-npm-cache --output /private/releases/web-new
```

`build` 再核對完整 SHA 在 freshly fetched origin/main 歷史內，只封存該提交。`build:runtime` 以既有 strict 設定檢查 API／bot／共用程式，再產生 API／bot bundles；前端及測試檔的完整檢查仍由原有流程執行，不重建前端。`verify --execute` 核對 Node、實際程式來源、better-sqlite3 ABI 與 sharp，僅使用記憶體資料庫。

首次 `import-image` 從**現行固定映像 ID**複製已驗證的 Node、production dependencies 與編譯產物，核對來源、完整 SHA、tree 及每個檔案，不啟動映像。後續 `build` 不依賴 Docker。

server4 已備好無常駐程序的 `qgroupbuild` 建置帳號：固定 runtime `/opt/qgroup-build-runtimes/node-v22.22.3-npm10.9.8`（root 所有、服務帳號不可寫），公開來源 `/var/lib/qgroup-native-builder/repo`、私人 npm cache `/var/lib/qgroup-native-builder/npm-cache`、輸出 `/var/lib/qgroup-native-builder/releases`。沒有正式資料、bot 憑證或正式服務連線；建置工作使用 1.5 GiB／0 swap／1 CPU／128 tasks 與時間上限，不在 server2 建置。

在來源已推送 main 並核准後，可由 server4 以明確 SHA 啟動一次性建置，將 `web` 換成 `bot` 即為另一服務；輸出目錄每次使用新名稱：

```sh
systemd-run --wait --pipe --collect --unit=qgroup-native-build \
  --property=User=qgroupbuild --property=Group=qgroupbuild \
  --property=MemoryMax=1536M --property=MemorySwapMax=0 \
  --property=CPUQuota=100% --property=TasksMax=128 --property=RuntimeMaxSec=600 \
  --property=ProtectSystem=strict --property=ProtectHome=yes --property=PrivateTmp=yes \
  --property=NoNewPrivileges=yes --property=ReadWritePaths=/var/lib/qgroup-native-builder \
  --setenv=NODE_OPTIONS=--max-old-space-size=1024 \
  python3 /var/lib/qgroup-native-builder/repo/deploy/native_release.py build \
  --commit FULL_40_CHARACTER_COMMIT_SHA --service web \
  --node /opt/qgroup-build-runtimes/node-v22.22.3-npm10.9.8/bin/node \
  --cache /var/lib/qgroup-native-builder/npm-cache \
  --output /var/lib/qgroup-native-builder/releases/web-NEW_RELEASE
```

建置來源 checkout 須保持乾淨，更新發布工具時用 `qgroupbuild` 身份快轉至核准 main；每次應用建置仍由工具重新抓取 origin/main 並 archive 指定提交。建置工作完成後沒有 daemon；部署及資料保全只在 server2 進行。

傳輸包先核對 `archiveSha256`，只解到新的私人 staging，再用完整 `manifestSha256` 驗證。不得把工作目錄或移動中的分支當成正式產物。私人 staging 父目錄維持 0700，但解包後的程式包根目錄須為 0755；封裝不包含根目錄 mode，安裝會沿用其權限。切換前以正式服務帳號核對已安裝包的可進入性、來源與執行能力，避免 CHDIR 遭拒。

原生 runtime 建置與 prune 只選取根套件、API、bot 及全部 `packages` workspace，不安裝 `apps/web` 的額外依賴；來源仍為完整固定 SHA，根套件的編譯器與 production dependencies 不變。前端發布沿用獨立流程。編譯產物與 production dependencies 移至輸出，不同時保存兩份；暫存來源先退役，再配置最終傳輸 tar，以降低同時佔用。

## 切換與回退

工具不替代程式相容性驗收。先用最新清除憑證／待送的正式資料副本，驗證實際版本組合、功能矩陣及停止／恢復；保留刪除紀錄，不發 QQ 測試消息。

首次 `native_deploy.py migrate` 指定兩個 artifact／manifest 摘要、核准的 tools commit 與新的 preservation directory。取得 `/run/lock/qgroup-deploy.lock`，核對實際版本、執行檔、schema／設定／終態投遞與成套備份。先停止並取消 web 舊容器自動重啟，健康通過後再順序交接 bot；兩個投遞者不並行。成功後啟用原生開機服務，記錄實際 PID、Node 摘要、版本包、來源與兩份備份。

後續只更新受影響服務：

```sh
python3 /opt/qgroup-native/tools/deploy/native_deploy.py activate \
  --service bot --artifact /private/staging/bot-new \
  --manifest-sha256 FULL_SHA256 \
  --preservation-directory /opt/qgroup-releases/NEW_RELEASE
```

API commit 變更須同時提供 `--frontend-artifact`／`--frontend-manifest-sha256`，使前端 API pin 匹配。web 停止後才切前端並啟動 API；bot PID 不變。純前端沿用[獨立靜態發布](frontend-release.md)，不重啟服務。

失敗先停止新程序並確認 PID 退出，再恢復原環境、指標與程序。人工回退使用該次 preservation directory：

```sh
python3 /opt/qgroup-native/tools/deploy/native_deploy.py rollback \
  --preservation-directory /opt/qgroup-releases/PREVIOUS_ACTIVATION
```

回退核對 schema、固定產物與前端。2026-12-08 已依使用者授權[清理早期版本](releases/2026-12-08-old-release-cleanup.md)，首次遷移的 Docker 容器／映像已退役；目前保留線上版本及上一套已驗證的原生回退組合。任何回退都不覆蓋發布後資料庫、待送工作或最新刪除權威。

版本整理先列出實際 current、完整回退組合、manifest、保全紀錄及程序／掛載引用；保留目前與上一套已驗證版本，已安裝且核對過摘要的重複解包與傳輸暫存可移除。資料、備份、刪除權威及維護證據不納入軟體版本清單，前端共用 hash 資源保留。整理不重啟服務，原始封存須另有經摘要核對的保存位置。2026-12-08 已改由 [server2 cron 每週清理](release-cleanup.md)，本機 Codex 排程停用。自動刪除限於超過 14 天、完整驗證且無引用的原生／前端軟體版本包，核准回退組合持續保留；staging 與傳輸封存仍另做人工核對。實際安裝及試跑見[紀錄](releases/2026-12-08-server-release-cleanup.md)。

## 多群與排程備份

2026-12-21 已完成 schema 22 的成套交接，web／bot／frontend 實際來源及操作證據見[發布紀錄](releases/2026-12-21-multi-group.md)。單邊 `activate` 不承擔這次 schema／授權／outbox 交接；不能連跑兩次代替成套 fence。

每日 `qgroup-backup.service` 使用固定來源的 `deploy/backup_unified.py` 及編譯的 `verify-native-backup.ts`，配置 `/etc/qgroup-native/backup.json` 維持 0600，固定 Node／verifier 摘要及 canonical 路徑。新版接受已驗證的 scoped erasure，保留 SQLite、媒體、獨立 authority、原 checkpoint 與 ledger；驗證後最後發布 `.complete.json`，失败資料保持。原 timer、資源限制及 14 份／14 天保留策略保持，詳見[服務入口](service-map.md)。

正式回退先擷取最新完整 group checkpoint；有新 scoped 權威時不得回退舊 native runtime 或重寫 authority，依發布紀錄進行完整多群 forward recovery。

## 直播備份與離線恢復

2026-12-23 [直播發布](releases/2026-12-23-beta-access-live.md)後，每日 `qgroup-backup.service` 使用固定 adapter `/opt/qgroup-native/backup-tools/95354d39b8f267a3152cc2af4e94e4213f198f5e-daa45cae8a24a47a/backup_unified.py`，原 scoped verifier／固定 Node／配置／timer 保留。除了原業務、圖片與刪除保全，每份完整 marker 的 `liveMonitoring` 記錄同名 `.live.sqlite3` 一致快照、獨立 schema 2、完整摘要、計數與投遞狀態。不能只複製正在寫入的 `live-monitor.sqlite3` 主檔而漏掉 WAL。

使用完整 `.complete.json` marker，先產生新的 canonical 私人離線目錄；不啟動正式服務或投遞：

```sh
PYTHONDONTWRITEBYTECODE=1 python3 /opt/qgroup-native/backup-tools/95354d39b8f267a3152cc2af4e94e4213f198f5e-daa45cae8a24a47a/live_restore.py \
  --marker /var/backups/qgroup-unified/FULL_BACKUP.complete.json \
  --output /opt/qgroup-releases/NEW_PRIVATE_OFFLINE_RECOVERY
```

工具核對完整快照、schema 與摘要，關閉通知、清除離線租約，把 pending／sending 改為 skipped，保留已送和未確認記錄；結果明示未正式啟用及需核對最新投遞。正式替換前停止所有 API／直播 bot 消費者、保存目前直播庫與最新投遞紀錄，人工核對備份後消息並以最新結果前進恢復；不要將已送／未確認變成待送或覆蓋業務庫。切回 E26 API／frontend＋C87 bot 時保留直播庫，通知保持關閉；舊程式不讀寫此庫。

## 唯讀維護

```sh
systemctl status qgroup-native@web.service qgroup-native@bot.service
systemctl list-timers 'qgroup-native-health@*'
journalctl -u qgroup-native@web.service --since '10 min ago' --no-pager
journalctl -u qgroup-native@bot.service --since '10 min ago' --no-pager
curl -fsS http://127.0.0.1:8791/api/v2/health
curl -fsS http://127.0.0.1:8791/api/v2/version
curl -fsS http://127.0.0.1:8791/frontend-version.json
```

以 release manifest、`/proc/<PID>/exe`／`cwd`、unit 與私人健康紀錄核對實際版本。main 與工具提交不代表應用版本。日誌沿用主機 journal 保留政策，unit 另設速率限制；不列印完整環境或私人配置。
