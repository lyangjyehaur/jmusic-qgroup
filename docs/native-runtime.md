# systemd 原生發布

發布範圍 `both`：web／bot 的程序管理改用 systemd，保留各自已驗證的程式版本、schema、outbox、設定及前端。工具已加入；正式切換結果以[服務總覽](service-map.md)與發布紀錄為準。

## 固定版本與位置

- API：`qgroup-native@web.service`；bot：`qgroup-native@bot.service`。使用 `qgroupsvc`，各限 512 MiB、0 swap、1 CPU、128 tasks，停止期限 15 秒。
- `qgroup-native-health@web.timer`／`@bot.timer` 每 30 秒核對健康。web 核對 HTTP 與來源；bot 沿用該版本的 `--check-health`，檢查 poll、連線與 ACK。失敗記錄狀態，不因探測失敗重啟 bot。
- 包在 `/opt/qgroup-native/releases/<service>-<commit>-<manifest摘要>`，web／bot 各有 `current`。包內包含 Node **22.22.3**、編譯後程式、production dependencies、來源與逐檔摘要；服務帳號不能修改。
- 工具在 `/opt/qgroup-native/tool-releases/<完整SHA>`，`tools` 指向核准版本。私人環境在 `/etc/qgroup-native/web.env`、`bot.env`，root 0600，不輸出或提交憑證。
- 正式資料仍在 `/var/lib/qgroup-unified/data`。服務的私人 mount namespace 維持 `/var/lib/qgroup` 入口；沒有搬資料庫。前端仍在 `/opt/qgroup-frontend`，服務內唯讀掛到原入口。
- web 可寫独立刪除權威；檢查點與前端唯讀。保留 `ProtectSystem=strict`、`NoNewPrivileges`、空 capability set、私有限額 tmpfs。Node JIT 不使用禁止可執行記憶體的設定。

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

傳輸包先核對 `archiveSha256`，只解到新的私人 staging，再用完整 `manifestSha256` 驗證。不得把工作目錄或移動中的分支當成正式產物。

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

回退核對 schema、固定產物與前端。首次遷移的 Docker 容器／映像保留為回退目標，正常運行時停用；後續使用原生包。任何回退都不覆蓋發布後資料庫、待送工作或最新刪除權威。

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
