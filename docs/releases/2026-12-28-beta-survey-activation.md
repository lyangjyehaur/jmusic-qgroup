# Beta 意向調查正式啟用

發布範圍 **web（API + frontend）**；本文件同步範圍 `none`。2026-12-28 12:57:08（Asia/Taipei）完成資料表安裝及恢復 web，12:58:26 完成正式版本、資料與備份核對。公開 HTTPS 的 138 次請求通過。應用提交已先合入並同步兩個遠端 main，再以完整 SHA 通過來源檢查及乾淨建置；文件同步不再次部署。

前次[Beta 整合發布](2026-12-28-beta-integration.md)已包含調查程式，但選用資料表尚未安裝，因此發起頁隱藏入口。本輪完成帳號註銷、群組生命週期與備份／還原驗證並正式啟用；Beta 的「發起活動」現在提供「正式報名／意向調查」。調查可先收集意願，再進入日期／時段候選，並沿用同一連結轉成正式報名。介面沿用 Beta 欄位、草稿與手機操作。

| 服務 | 實際來源 | manifest SHA-256／程序 |
| --- | --- | --- |
| API | `9813503ccf572b5dbe7e690009f7a69bd6d5f44f` | `302a08cdfd4d69b957d705304ee927d0ff4c41277ea7ac23110a889ca4b0a370`；PID 3584559 |
| frontend | `dd627f87addba072631db39441d1a11764cef667`，API pin `9813503ccf572b5dbe7e690009f7a69bd6d5f44f` | `3ab08dce7bf4a80628f793599ade6d64d1caa9c377ce1743b9a4b094450613cc` |
| bot | `44ba51f5f6524f3d6295005f188b12c157348e39` | `7499c1c3a3ececb59833c72d56b243aa5f4770fa8906a3b6a96df5db3ef8927c`；PID 1287330 保持 |

PWA build ID：`14ff06820a06113c64c3f2d382e21c2d0e94ff54ad4efb13587236ec9bd28506`。API／bot active/running、NRestarts 0、healthy；固定 Node v22.22.3、實際 exe／cwd 及完整版本包摘要通過。既有 schema 22、直播 schema 2 保持；只新增核對過的 `activity-plans-v1`：三張表、一個索引及七個隱私 trigger。原 SQL 物件、設定、終態 outbox、直播配置及已完成直播投遞保持。web 環境只更新兩個版本管理條目，bot 環境與程序保持。

## 驗證與保全

188 個相關核心案例、型別檢查及 12 個前端發布 Python 案例通過。2026-12-28 11:58:51（Asia/Taipei）清理一致性副本含 51 場活動、292 筆報名及 93 位使用者；移除正式憑證、停用外部投遞後，10 個實際資料瀏覽器案例核對手機建立、意願回覆、日期階段、追加選項、320／390／768／1440 寬度及同連結正式發布。正式前端的 1,124 個檔案逐 byte 等於上述頁面驗證產物。

目前 bot 的 52 個回覆對照在正式活動發布前後通過；三個舊 API 對照只證明新選票格式讀取。相容性與恢復範圍由[固定 review](2026-12-28-beta-survey-bot-compatibility.json)記錄，沒有將單元測試或摘要相同宣稱為自動語意證明。帳號註銷清除本人回覆與站內提醒，結束本人未轉正式的調查；重播舊快照及資料庫 trigger 保持保護。群停用／成員暫停時拒絕存取，重新啟用保留原資料。

公開核對涵蓋新舊頁面 shell、API／frontend 完整版本、build ID 及入口／Beta 資源摘要。匿名 session 保持原狀，匿名活動仍為 403／`GROUP_ACCESS_REQUIRED`。本輪沒有 Android QQ 真機或真實 QQ 投遞驗收宣稱。

原生發布工具仍固定 `b6e390e5838a7a843e34a0c63e19711cbfc3798f`，備份 adapter 仍為 `95354d39b8f267a3152cc2af4e94e4213f198f5e`。API／frontend 在 server4／server5 以固定 Node v22.22.3、npm 10.9.8 及 lockfile 建置，正式機沒有建置。先切換相容 API／frontend，隨後停 web 完成安裝前備份、明確執行 bundled installer、核對原 SQL 及新增物件，再完成安裝後備份並啟動 web；bot 全程保持原程序。

最初 installer 使用不存在的服務帳號，第二次缺少網站私有資料掛載，均在安裝前失敗並恢復 web；原日誌與失敗結果保留。第三次先驗證實際 `qgroupsvc` 帳號與相同 bind mount 的讀寫權限，再完成安裝；沒有放寬原目錄權限或跳過備份。程序記憶體 256 MiB、swap 0、CPU 100%、Tasks 32、期限 60 秒。

API／frontend 切換保全目錄：`/opt/qgroup-releases/beta-survey-20261228-9813503ccf57-dd627f87`。安裝前後保全目錄：`/opt/qgroup-releases/beta-survey-schema-20261228-9813503ccf57-retry2`。四份完整備份的 SQLite、圖片、checkpoint 及最新刪除權威摘要均核對；切換前／後 marker 為 `kanban-20261228-044052-768026.complete.json`／`kanban-20261228-044125-901120.complete.json`，資料表安裝前／後 marker 為 `kanban-20261228-045700-156109.complete.json`／`kanban-20261228-045705-882041.complete.json`。原切換 manifest 不覆寫，最後實際 PID 另寫入 `release-manifest.verified.json` 與正式全域 manifest。

## 恢復與退役

資料啟用後的完整恢復基線為 API `9813503ccf572b5dbe7e690009f7a69bd6d5f44f` 及上述相容 frontend／bot，保留新表及新資料。正式 recovery 已指向 `/opt/qgroup-releases/beta-survey-schema-20261228-9813503ccf57-retry2/compatible-baseline.json` 與相鄰 `web.env.baseline`；`databaseRollbackAllowed: false`。`cc5a51a78a7e9a7e80092df39b7324ba1b8345df` 的讀取核對不核准其在新調查資料上的帳號／隱私／還原操作，不能使用原切換目錄直接降級到它。

恢復前核對固定包、相容 manifest、最新刪除權威／checkpoint 及投遞審查。不得刪調查表、覆蓋發布後資料庫或回灌較舊的調查資料。完整備份包含新表；會遺失較新調查資料的舊備份已驗證為拒絕還原。

私人證據位於 `artifacts/private/beta-survey-activation-20261228`。原驗證索引保持，發布索引只引用既有結果及摘要。server4／5 成功 build 展開、可再生 npm cache 及 server5 本輪 SDK／clone／編譯暫存，經固定 manifest、權限及程序引用核對後退役；來源完整 SHA、原 build 結果及 transport 保留。server2 重複 frontend staging 的 1,124 個檔案與已安裝包相同後移除，當前 API／frontend 與必要恢復包保持。

本機已測前端展開副本退役，最新捕獲 input 以既有 snapshot archive、完整 metadata 及兩個唯一 SQLite WAL／SHM 補充內容保全；兩次獨立實際還原通過後移除展開樹。共用 fixture 封存遇到既有 gzip alias 路徑核對失敗，原失敗保留，未改動該既有 alias；替代還原引用沒有再次複製整份來源或資料。後續舊驗證器讀取原 input 前，先按 `input.capture-reference.json.gz` 的 restoreCommand 還原，結束按 retireCommand 再退役。
