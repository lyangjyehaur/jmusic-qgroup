# Bot 卡片星期與活動流程發布

發布識別：`20261207-bot-card-weekdays-d25b59a`。發布範圍：`both`（web API／frontend／bot）。API／前端於 2026-12-07 22:51:26、bot 於 22:52:44（Asia/Taipei）切換，成套發布於 22:53:13 完成；程序及唯讀 bot 查詢核對於 22:56:18 通過，公開 HTTPS 與保留服務／備份核對於 22:59:56 完成。後續文件同步範圍為 `none`。

## 已發布行為

系統產生的活動開始、報名截止、退出期限、安排變更、時間投票日期及截止均帶星期，統一為 `2026-12-07 星期一 19:00` 或 `2026-12-07 星期一`。日期範圍首尾各帶星期；按活動／投票時區計算。普通文字、Markdown、自訂模板變量與後台預覽一致，舊時間刪除線、新時間粗體、活動名稱按鈕及排行人數連結保留。完整位置盤點見[Bot 卡片日期與星期](../bot-card-weekdays.md)。

普通通知的舊 frozen context 與 queued payload 不改寫，已有通知保留原內容；提醒／投票仍依既有流程重建，加入星期。簡繁命令、身份限制、群政策、設定與歡迎文案、限流／勿擾、重試／不確定投遞語意及網站入口保留。手寫日期與活動名稱等使用者內容不自動替換。

本次來源另包含 main 已整合的活動操作與簡化發布／報名流程，使用匹配前端及 API pin 一併發布，前期操作驗證見[活動前期操作修正](../activity-core-interactions-2026-12-07.md)。bot 待辦同步可選管理規則：過期／結束活動不再要求確認新安排，手動成團、確認結束及尚未發布的結算不列為必做。管理／結算入口、退出申請及已發布未結清款項提示保留。

## 來源、產物及實際程序

應用與建置工具完整來源 `d25b59afdb2939a6084349f01794e3a3f11d4286` 已合入並推送 git.dan.tw 與 GitHub 的 main，兩邊 SHA 核對一致。`python3 deploy/check_release_source.py --commit d25b59afdb2939a6084349f01794e3a3f11d4286` 通過；只封存該提交，在乾淨目錄建置。正式部署工具維持 `b6e390e5838a7a843e34a0c63e19711cbfc3798f`，沒有替換工具或在正式機建置。

| 服務 | 發布前來源 | 發布後來源／實際程序 | manifest SHA-256 |
| --- | --- | --- | --- |
| web API | `c044f114e1331c0e155be48a784792cd8491f2ed` | `d25b59afdb2939a6084349f01794e3a3f11d4286`；PID 1362561 | `c5253c507f92ba73bf546900cc33a2070a898e90e39b8d87d69679136da79557` |
| 官方 bot | `ea5b228a2521d70691d7886f24ec3de69188ffe0` | `d25b59afdb2939a6084349f01794e3a3f11d4286`；PID 1363078 | `ad6c473cc8424bf5a50d91f4af4e897fd86959c7a5348b713c68ab5b31533020` |
| 前端 | source／API pin `c044f114e1331c0e155be48a784792cd8491f2ed` | source／API pin `d25b59afdb2939a6084349f01794e3a3f11d4286` | `dcaa786310c8108f580b59ab2b1c397bb066bae634fedd48fa38253007615222` |

兩個 systemd 程序均 active／healthy、restart 0；實際 `/proc/<PID>/exe` 及 cwd 對應各自固定版本包。固定 Node 22.22.3／npm 10.9.8，Node SHA-256 `e6ec2c188d83d813f81f2de8aea084d74dce603ac1abedd0a30ad941b10087b2`。每個服務限 512 MiB／0 swap／1 CPU／128 tasks，健康 timer 保持啟用；server4 以 1.5 GiB／0 swap／1 CPU／128 tasks／600 秒上限依序建置。

- API 包：`/opt/qgroup-native/releases/web-d25b59afdb2939a6084349f01794e3a3f11d4286-c5253c507f92ba73`；archive SHA-256 `1d21cb2a8dfe57a93b1d04a923b1c8359835d95a62ac33026f5d48aee39a070c`。
- bot 包：`/opt/qgroup-native/releases/bot-d25b59afdb2939a6084349f01794e3a3f11d4286-ad6c473cc8424bf5`；archive SHA-256 `566ff3856878e04169a9ae5b2ef2068dde8f55227b7fce965457ca677772189a`。
- 前端包：`/opt/qgroup-frontend/releases/d25b59afdb2939a6084349f01794e3a3f11d4286-dcaa786310c8108f`；archive SHA-256 `33a51c989de596e1cffb90a275efbd14fc051b120f2cafc376ebcb8b7b2b14eb`；build ID `65ab86483a84b3917e267298b2cad2bd48cc364aaa8e512cfe37fd957320ae50`。

包逐檔摘要、固定 Node／原生模組、來源與服務帳號可進入性核對通過，包根目錄為 0755，私人 staging 父目錄為 0700。前端 644 個檔案與已測試產物完全一致；兩份 Linux 包的 17 個 `.mjs` 摘要與已測試本機 bundles 一致。

## 驗證結果

- bot／domain／通知與後台 23 檔／207 項通過。API／活動／投票／契約／前端函式 45 檔／733 項的初次兩個舊斷言失敗已修正，分別重跑 23 項與 8 項通過。Python bot 324 項、投票 15 項、44 個前端瀏覽器情境通過；初次失敗及修正原因保留於日期盤點文件。
- 最新一致正式副本於 2026-12-07 21:41:30（Asia/Taipei）擷取，含 35 場活動、183 筆報名、74 位使用者。清除登入／授權憑證和待送工作、停用群通知與外部投遞，保留刪除證據；核對 528 張通知、924 次非待辦查詢、4 場投票、96 組歷史日期、85 個獨立時間計算及 30 組簡繁命令，只有預期星期展示差異。
- 以同一正式副本核對訪客名單門檻、已保存成分的活動詳情、領域／細分人數連結與返回排行，共 4 個瀏覽器情境通過。前端／runtime 型別、完整建置及編譯後隔離 smoke 通過。
- 保留 Python／TypeScript worker 成套演練：532 次 HTTP、71 次 Python、9 次 TypeScript worker 呼叫，停止／交接、不確定投遞與模擬狀態保全通過。新版 API 與舊 ea5 bot 在過渡期使用的契約／投遞邊界沒有變更。
- 正式包在實際 bot mount namespace、以 `qgroupsvc` 唯讀查詢往期與排行，確認 8 個含星期日期、20 個排行人數連結。API health／version、frontend-version、程序 exe／cwd 與公開 HTTPS 來源匹配。初次查詢驗證因 nsenter 重置 cwd 而無法解析相對匯入；改用固定包絕對路徑後通過，沒有修改或重啟運行程式。
- 沒有向 QQ 發送測試消息；QQ 客戶端實際排版及點擊效果仍待正常使用確認。隔離預覽已停止、工作副本已刪除，117 個原始副本檔案摘要保持不變。私人資料及證據留在忽略版控目錄，權限 0700／0600。

## 保全與回退

schema 保持 **19**，沒有遷移。282 筆原有 outbox 的 ID、payload、去重鍵、收件資訊及時間均保留，271 筆終態／不確定狀態未改；核對時 pending 11、sent 252、skipped 19，沒有 sending。設定／歷史與私人環境非版本欄位摘要不變。先切 API／前端、保持舊 bot PID 881886；再停止舊 bot 並確認退出，最後啟動新 bot，API PID 保持 1362561。舊原生 PID 已退出，保留 Docker／Python worker 繼續停用，沒有兩個實際投遞者。

四份成套備份包含 SQLite、圖片、刪除權威及檢查點；完整摘要由各 preservation manifest 保存，成功 marker 已另行核對：

| 切換／階段 | 成套備份 marker | marker SHA-256 |
| --- | --- | --- |
| web／前 | `/var/backups/qgroup-unified/kanban-20261207-145123-875978.complete.json` | `397f7e890137d676f2122af8a654cb97872193a028b56ec8e3d2015df7e4b83d` |
| web／後 | `/var/backups/qgroup-unified/kanban-20261207-145152-882788.complete.json` | `b88c49b861585a83150867b65afda13d8fbc83f655b5f6a255eb1d9f705b0bb6` |
| bot／前 | `/var/backups/qgroup-unified/kanban-20261207-145243-215359.complete.json` | `89bbe4dd8e3650adb88ed717fbabcab6ea399c032f553bfe3c58a5ccb97c8fdb` |
| bot／後 | `/var/backups/qgroup-unified/kanban-20261207-145312-440677.complete.json` | `6079ff3689519b01c1cca23fb4cd166ceb6db8148032fd4722ce5f9029a4d711` |

正式 manifest：`/opt/qgroup/release-manifest.json`；發布證據：`/opt/qgroup-releases/bot-weekdays-d25b59a/release-manifest.final.json`，最後原生識別 `native-bot-d25b59afdb29-1796655193`。同目錄保存 `live-verification.json`、`preservation-verification.json` 及前後狀態；私人本機副本位於忽略版控的 `artifacts/private/bot-card-weekdays-release-20261207/`。

回退依序使用 `preservation-bot` 恢復 ea5 bot，再使用 `preservation-web` 恢復 c044 API／前端；每一步仍須核對實際版本、健康及 schema 相容性。舊 bot manifest `bb6edb083b508f3fda2b62697d5d7f015a81958a9b475ca788918446554dcb6c`，舊 API manifest `cec43efc1c15c1ec397681d9ec7a900722dc139ee304d0995ee10cbac3ec95f1`，舊前端 manifest `dc079c3a3630d0b607195d49b7a9509ebc9421c9a8dcb95365b34acaa45658f5`。舊版 schema、設定與 outbox 契約相容；不能覆蓋發布後資料庫、待送工作或最新刪除權威。

```sh
python3 /opt/qgroup-native/tools/deploy/native_deploy.py rollback \
  --preservation-directory /opt/qgroup-releases/bot-weekdays-d25b59a/preservation-bot
python3 /opt/qgroup-native/tools/deploy/native_deploy.py rollback \
  --preservation-directory /opt/qgroup-releases/bot-weekdays-d25b59a/preservation-web
```
