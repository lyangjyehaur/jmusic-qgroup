# 活動推薦歌單 MVP 發布

正式切換完成於 `2026-11-28T16:53:10.988079+00:00`（UTC，Asia/Taipei 為 2026-11-29 00:53）。發布範圍 **`both`**：web frontend／api 與 bot。新增共用 schema 16；bot 的啟動與維護 worker 有精確 schema gate，因此同步更新 bot，沒有新增歌單群提醒或改變既有指令。

## 正式來源與版本

功能分支整合 main 後，origin（git.dan.tw）與 GitHub 的 main 均核對為 `59a3b95027682bea15354ae18dd93dcedefcd6b9`。在乾淨工作目錄通過 `python3 deploy/check_release_source.py --commit 59a3b95027682bea15354ae18dd93dcedefcd6b9`，僅封存該提交，於私人乾淨目錄建置 linux/amd64；沒有上傳未提交工作目錄。

| 服務 | 發布前來源 | 發布前實際映像 | 發布後來源 | 發布後實際映像 |
| --- | --- | --- | --- | --- |
| web | `5bd474bc052ecc54acae35930429bfefe83c481f` | `sha256:4eca7f900a5898a6329ea32c6d2a2977f8710a59b9723a72d220b0300b78c5fb` | `59a3b95027682bea15354ae18dd93dcedefcd6b9` | `sha256:a1288daf2ad468f238d118650ff903bbe7fef2151380189c65279f0880d55657` |
| bot | `5bd474bc052ecc54acae35930429bfefe83c481f` | `sha256:4eca7f900a5898a6329ea32c6d2a2977f8710a59b9723a72d220b0300b78c5fb` | `59a3b95027682bea15354ae18dd93dcedefcd6b9` | `sha256:a1288daf2ad468f238d118650ff903bbe7fef2151380189c65279f0880d55657` |

前端來源與相容 API 均為 `59a3b95027682bea15354ae18dd93dcedefcd6b9`；PWA build ID `d5900b8bb2b137443f6d519fd6501fe46195f01f663442a05e6f085b1f0c1764`，manifest SHA-256 `cd52086c89ebac25e1e00c16018b1bca27ec9ee47c9b2e78614cd548e9622eac`。正式目錄 `/opt/qgroup-frontend/releases/59a3b95027682bea15354ae18dd93dcedefcd6b9-cd52086c89ebac25`，上一版保留於 `releases/5bd474bc052ecc54acae35930429bfefe83c481f-81f2bab0d71e721b`。

發布包 `/opt/qgroup-releases/playlist-20261129-59a3b95` 保存不可變映像、前端包、來源封存、逐檔摘要、實際映像驗證、遷移與回退證據；runtime manifest 為 `/opt/qgroup/release-manifest.json`。Docker build 檔僅移除外部 syntax directive，原始及實際 build 檔摘要都有保存。

## 使用與資料變更

活動詳情新增「歌單」，由發起者或有安排權限的協辦啟用。可搜尋／手動新增、維護推薦歌曲、處理投稿及複製其他可存取活動的歌曲；报名前後可查看已採納歌曲，報名者可填會唱程度與想唱。同行沿用代報／認領權限。歌單作推薦用途，沒有演唱順序或領唱分工；操作與限制見 [MVP 說明](../activity-playlist-mvp.md)。

rebuild schema **15 → 16**，舊 schema_migrations 仍為 **20**。只新增 `activity_playlists`、`activity_songs`、`activity_song_replies`、索引及帳號刪除清理觸發器；遷移逐表摘要確認既有資料、outbox、登入／群設定及刪除 ledger 不變。每場預設未啟用，正式部署沒有放入示範歌曲或群友回覆。

原有 v15 不可變 erasure checkpoint 的摘要、lineage、authority head 與鎖仍需核對；新版讀取相容 v15 checkpoint，不改寫原檢查點。被標記為 recovery_required 的來源仍須原有離線審核與 activation，沒有放寬恢復許可。

## 驗證

- strict TypeScript、前後端建置及 221 個 HTTP 契約檢查通過。歌單 13 項、database 46 項、全 bot 與相關 API 回歸通過；通知生產端 activity／auth／admin bot 的 10 項另行通過。
- 配對備份、離線恢復、retained authority、checkpoint 與回退包相關測試通過；歷史目錄／Python overlay／看板歷史的 193 項通過，包含原 schema 13、14、15 和 16 檔案。
- 歌單四項與活動詳情／工作區十三項 Chrome 流程通過，包含手機寬度、搜尋／草稿、逐首回覆、投稿採納和斷線後原 UUID 重試。
- 本次使用 2026-11-28T16:07:41.307696Z 的唯讀一致性正式副本：21 場活動、117 筆報名、63 個帳號；保留刪除紀錄並核對逐檔摘要，清除登入／授權憑證與待送工作，停用正式通知。副本與圖片只存於忽略版控的私人目錄。
- 實際候選映像的 production API 在此副本上完成歌曲新增、原 UUID 重試、本人回覆、投稿與採納；原名冊、結算、財務及 803 筆成分選擇不變。五種隔離 outbox 狀態均保留。
- 實際映像的 bot transport／outbox／public／abbreviations／dispatch／native runtime 煙霧驗證通過，涵蓋 ACK、Resume、限制、去重、未確認／模擬狀態、owner 排他、SIGTERM、深連結与身份限制。B01–B15 的未變業務語意以全部 bot 回歸與通知生產端核對，schema 相關啟動則以實際映像重驗。未向真實 QQ 群發送測試消息。
- 兩個實際映像在同一隔離副本完成 **15 → 16 → 15 → 16** 循環；180 次公開 bot 查詢內容一致，新歌單／回覆及新備份保留，原 v15 checkpoint bytes 不變。没有還原舊資料庫覆蓋新寫入。
- 實際映像 UID 994／GID 992、唯讀 rootfs、SQLite／sharp、retained authority 鎖與 checkpoint 只讀驗證通過。原 status-only readiness probe 曾誤判就緒；私人驗證 helper 改為核對 HTTP JSON health body 後，完整原映像斷言通過，失敗與成功日誌均保留。此 helper 不在正式 runtime 執行。
- 外網核對 API／前端 commit、schema、歌單預設停用、96 個前端檔案摘要與快取規則；實際瀏覽器確認歌單頁籤與未啟用狀態。

沒有宣稱全倉歷史重播套件已完成；本次為受影響流程、現有 bot 功能與指定正式版本組合驗證。

## 切換與保全

部署鎖內重新核對兩個實際服務與前端基準、产物摘要及 Compose，只有兩個映像引用改動。先保存兩服務原映像／設定／前端指標，再完成正式備份，complete marker `/var/backups/qgroup-unified/kanban-20261128-165249-604939.complete.json`，摘要 `378b5cee5b712e5aa03f0a96afcf7f11dbef3501b04afebd91442432fc97a728`。

先停 bot，再停 web；以候選映像的 database bundle 離線遷移並核對所有原表及 ledger，切換前端後先啟動 web、再啟動 bot，沒有兩個投遞者同時工作。两服務均 healthy、restartCount=0；bot gateway_connected／policy_resolved 為 true，runtime_state 為 running。已送與模擬工作在 bot 啟動後仍保持原狀，備份再執行成功且 timer active。

## 回退

固定目標為上述發佈前 `5bd474bc052ecc54acae35930429bfefe83c481f` web／bot 映像及其前端包。不能讓這組舊服務直接啟動 schema 16。

已驗證的離線回退：先停 bot／web，以保存的候選 schema transition helper 核對完整歌單表、索引、觸發器及 integrity／FK／ledger；保留全部新資料，僅調整 rebuild schema marker 至 15。v16 配對備份核對逐檔摘要後移到 `paired-backups-v16-preserved`，保留原文，避免舊版備份讀取器被新格式阻擋。恢復固定舊前端與映像，依序啟動 web／bot並核對健康、版本與投遞狀態。

再次升級時須驗證保留的歌單結構完全匹配本版，再恢復 marker 16 並移回 v16 備份。結構、ledger、投遞語意或版本組合不符時停止並離線審核；**不得以舊備份覆蓋已有新寫入的正式資料庫**。
