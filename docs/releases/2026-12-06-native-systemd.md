# 2026-12-06 web／bot 原生 systemd 切換

狀態：已正式發布。2026-12-06 00:44:58 啟動原生 web、00:45:27 啟動原生 bot，00:45:56 完成成套保全與發布紀錄，00:47:29 唯讀核對公開 HTTPS、兩個程序與健康計時器（Asia/Taipei）；01:04:43 清理測試環境後再次核對兩程序 PID 不變、restart 0、健康／poll／ACK／備份 timer 與 schema 19 正常。發布識別 `native-systemd-20261205-164556`，範圍 `both`：更換程序管理，保留 web／bot 各自已驗證的程式、前端、schema、設定與投遞語意。

發布工具來源 `b6e390e5838a7a843e34a0c63e19711cbfc3798f` 已合入並推送兩個遠端 main，核對相同完整 SHA、通過 `deploy/check_release_source.py`，只封存該提交的工具。應用來源仍是下表兩個既有提交；工具 SHA 不冒用為 API 或 bot 版本。首次版本包直接封裝原固定映像的執行檔、production dependencies 與 Node，不啟動映像或重編譯應用；核對來源、tree、逐檔摘要、權限與執行資訊。

## 實際版本

| 服務 | 程式來源（前後相同） | 切換前固定映像 | 切換後原生 manifest SHA-256 |
| --- | --- | --- | --- |
| web API | `ed87af4bc1c243a9ac79960a42f5b5e350155942` | `sha256:97a1b1f34022fb4df5778e03d480af7deb3177694a883a57ca7ed70a47f11e64` | `b390664068e96b1fac94f3f78d7a39cb2b73c89a69b1f80166e74ac02d1ddfc2` |
| 官方 bot | `05c57a6505f30e4727ac37efe47aaa4c2ae2c077` | `sha256:0dc8572b05f779aa44bcada26c626bc66bd3c72fe6dda5fae7d7014137bea80b` | `8de6561510ad8283b89a830307b8b1af585b08e8d47ce06798bc9e9cf287ac2f` |

- web：`qgroup-native@web.service`，PID 356935，版本包 `/opt/qgroup-native/releases/web-ed87af4bc1c243a9ac79960a42f5b5e350155942-b390664068e96b1f`。
- bot：`qgroup-native@bot.service`，PID 357215，版本包 `/opt/qgroup-native/releases/bot-05c57a6505f30e4727ac37efe47aaa4c2ae2c077-8de6561510ad8283`。
- Node `v22.22.3`，兩包執行檔 SHA-256 `e6ec2c188d83d813f81f2de8aea084d74dce603ac1abedd0a30ad941b10087b2`；服務使用 qgroupsvc（994:992），保留原容器 UTC 時區。宿主仍為 Asia/Taipei。
- 前端 root `/opt/qgroup-frontend`、來源 `ed87af4bc1c243a9ac79960a42f5b5e350155942`、相容 API 同提交；release `ed87af4bc1c243a9ac79960a42f5b5e350155942-922c0cf2a5bfff25`、manifest `922c0cf2a5bfff259afec3685b854a53c4e74f052061967abde2f3c769b68abe`、build ID `54b932c1600a5179fae5deed1112992e1e7377f5e718c33709f26e94b06b77f4`，均未切換。

兩個原生 unit 已 enabled／active，restart 0；每個服務限 512 MiB、0 swap、1 CPU、128 tasks，正常停止期限 15 秒。健康 timer 每 30 秒查來源與健康，bot 使用現有 poll／連線／ACK 判定；探測失敗記錄狀態，沒有因探測失敗而額外重啟 bot。`/proc/PID/exe` 摘要、cwd、實際 UID 與 unit 限額均核對。

## 驗證與建置

- 11 項發布工具測試通過，涵蓋 manifest／來源／權限／symlink 竄改、literal 環境值、終態與設定，以及停止失敗時禁止啟動第二個 bot。固定 npm 10.9.8，拒絕會改變安裝腳本政策的不同版本。
- 隔離 Debian 12 amd64 主機，以同一正式 Node／應用版本包實際啟動 systemd；512 MiB、0 swap、1 CPU、128 tasks、只允許 loopback。驗證 web 的來源、匿名門檻 API、獨立前端、唯讀程式／前端／檢查點、刪除權威獨占鎖，錯誤 manifest 拒絕啟動、恢復原包與正常停止後釋放鎖。
- 副本擷取於 2026-12-05 22:11:58，31 活動、174 報名、74 帳號；清除正式憑證與待送、停用通知、保留並核對刪除紀錄。切換前另於 2026-12-05 23:32:17 擷取新副本，數量相同；完整性、刪除紀錄與傳輸摘要核對。只使用私人隔離資料及測試身份。
- 實際原生 bot 在 mock HTTP／WebSocket 下驗證新程序的 poll／ACK、正常 SIGTERM、獨占 owner、唯讀權威與檢查點，沒有真實 QQ 投遞。既有 compiled smoke 匯入實際固定 bot 產物，保留回覆 token、縮寫、outbox、不確定投遞、ACK／Resume 與停止釋放鎖等斷言；測試 helper 單獨限 768 MiB，兩個正式配置的 512 MiB unit 已另外通過。
- B01–B15 的既有已驗收版本與混合 API／bot 組合保留，參見[bot 驗收](../unified-rebuild/236-bot-parent-acceptance.md)及[前輪發布](2026-12-05-frontend-audit.md)。本次沒有更換應用 bytes、schema 或群政策；健康核對不替代完整平台功能驗收，也沒有新增真人 QQ 測試聲明。
- 後續不依賴 Docker 的 `native_release.py build` 對核准 main `b6e390e5838a7a843e34a0c63e19711cbfc3798f` 以 fresh archive／固定 Node 22.22.3、npm 10.9.8、production dependencies 分別完成 web／bot 建置、封裝、來源與 better-sqlite3／sharp 執行驗證。單 CPU、1.5 GiB、0 swap、Node heap 1 GiB，帶下載快取的 web 55.915 秒、bot 54.694 秒；這是隔離建置量測，不包含傳輸、備份與正式切換，也不是與舊 Docker 的配對效能比較。測試產物未發布。
- `build:runtime` 以既有 strict 設定檢查 API、bot 與共用程式，前端／全部測試檔仍由原流程檢查。完整前端與全部測試 typecheck 在小建置限額下曾耗盡 heap，分離發布範圍後兩個原生建置通過。前端獨立發布照常只切靜態包。

## 正式交接與保全

持有 `/run/lock/qgroup-deploy.lock`，先保存現行 manifest、私人環境與兩個容器，核對各自固定映像／来源與健康，再做成套備份。順序停止 web、確認 exit 0 並取消 Docker restart，啟動原生 web且健康；再以相同步驟交接 bot，沒有兩個投遞者並行。兩個舊容器均 stopped／exit 0／restart no，原映像保留。

schema 前後均 19，未執行資料遷移；bot／site 設定摘要相同，原 sent／skipped 終態全部保留。正式資料仍在 `/var/lib/qgroup-unified/data`，私人 mount namespace 維持 `/var/lib/qgroup` 語意，沒有搬資料库、覆蓋待送或回退刪除權威。web 可寫 `/var/lib/qgroup-erasure`，前端與 `/var/lib/qgroup-checkpoint` 唯讀；bot 只能寫共用業務資料。新程序正常連線 QQ，poll／ACK 正常；公開 HTTPS 健康、API／前端來源與成分門檻 enabled／revision 1 核對通過。

切換前 `kanban-20261205-164454-553332.complete.json`、切換後 `kanban-20261205-164555-285519.complete.json` 成套備份成功，資料庫、圖片、刪除權威與檢查點摘要均核對。現有 `qgroup-backup.service`／timer 保留，發布證據及私人環境保存在 `/opt/qgroup-releases/native-systemd-20261205-806da33/preservation`；實際 manifest `/opt/qgroup/release-manifest.json`，工具 `/opt/qgroup-native/tools` 指向核准工具 SHA。本機忽略目錄保留驗證證據，不提交資料庫、圖片或憑證。

已保留 server4 的可重用建置環境：root 所有的固定 Node／npm `/opt/qgroup-build-runtimes/node-v22.22.3-npm10.9.8`，建置帳號 `qgroupbuild`（995:991），公開來源及私人下載 cache／输出 `/var/lib/qgroup-native-builder`。新帳號的來源檢查與 runtime 版本核對通過，沒有常駐程序或正式憑證。

只切換自家 web／官方 bot。server2 第三方 imgproxy 仍由 Docker 管理，server4／server5 常駐服務及設定未切換。隔離演練的 unit、模擬平台、資料、版本包與臨時帳號／群組已清理；正式舊容器／映像不作為無用項目刪除。

## 回退與維護

首次回退保留版本組合：web `ed87af4bc1c243a9ac79960a42f5b5e350155942`／映像 `sha256:97a1b1f34022fb4df5778e03d480af7deb3177694a883a57ca7ed70a47f11e64`、bot `05c57a6505f30e4727ac37efe47aaa4c2ae2c077`／映像 `sha256:0dc8572b05f779aa44bcada26c626bc66bd3c72fe6dda5fae7d7014137bea80b`，前端維持上述版本，schema 19。使用[原生發布工具](../native-runtime.md) `rollback --preservation-directory` 指向本次保全目錄；先核對相容性，停止所有原生程序並確認實際退出，才恢復保留的 Docker 容器與原 restart policy。不得覆蓋發布後資料庫或最新刪除權威。

後續 API／bot 只部署受影響的固定原生包，核對另一服務實際 PID／版本與成套相容性；API 來源改變須配合相容前端 pin。純前端沿用獨立靜態切換，不重啟 API 或 bot。維護命令及位置見[原生指南](../native-runtime.md)與[服務總覽](../service-map.md)。

本紀錄、README、服務總覽及原生指南的後續文件同步範圍 `none`，不再部署或重啟。文件 main 的後續 SHA 不代表線上應用版本。
