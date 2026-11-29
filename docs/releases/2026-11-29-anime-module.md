# 番劇模組與全站即時提示發布

本文件與 README／模組狀態更新的提交範圍為 `none`，只記錄已完成發布。

正式切換完成於 `2026-11-29T13:28:34.280859+00:00`（UTC，Asia/Taipei 為 2026-11-29 21:28）。發布範圍 **`both`**：web frontend／api 與 bot。共用 schema 16 → 17，bot 有精確 schema 啟動檢查，故一併發布已驗證的版本組合。正式入口為 `/anime`、`/me/anime`、`/people/anime`。

## 來源與實際版本

功能及私人轉發提交先整合並推送至 origin（git.dan.tw）與 GitHub 的 main。兩邊 main 核對為 `26c41e35efb444b9af31d04663c627a7bdf9500c`；API／bot／前端使用其歷史內的完整來源 `04e3ddabc0a2f1e66b22fd76c3ebc452b3bf8b7e`，在乾淨工作目錄通過 `python3 deploy/check_release_source.py --commit 04e3ddabc0a2f1e66b22fd76c3ebc452b3bf8b7e`。僅封存該提交，在私人乾淨目錄建置一次 linux/amd64，server2 載入後核對 image ID、architecture、Config、RootFS 與來源標籤一致。最後一筆只調整 server4 unit，不重建 API／bot 映像。

| 服務 | 發布前來源 | 發布前實際映像 | 發布後來源 | 發布後實際映像 |
| --- | --- | --- | --- | --- |
| web | `59a3b95027682bea15354ae18dd93dcedefcd6b9` | `sha256:a1288daf2ad468f238d118650ff903bbe7fef2151380189c65279f0880d55657` | `04e3ddabc0a2f1e66b22fd76c3ebc452b3bf8b7e` | `sha256:ced22526567891c0070fe861860ed4add66e003040fb922e80e494d5d0999bf3` |
| bot | `59a3b95027682bea15354ae18dd93dcedefcd6b9` | `sha256:a1288daf2ad468f238d118650ff903bbe7fef2151380189c65279f0880d55657` | `04e3ddabc0a2f1e66b22fd76c3ebc452b3bf8b7e` | `sha256:ced22526567891c0070fe861860ed4add66e003040fb922e80e494d5d0999bf3` |

前端來源／相容 API 均為 `04e3ddabc0a2f1e66b22fd76c3ebc452b3bf8b7e`；上一前端來源為 `dbfb8100ac4782fe9d5d3d5ec52831f130cd103f`。PWA build ID `657b4d4ac022bf2f26a34219c37b3408293dce08afb2f6d6f4fdeefacb6d7829`，manifest SHA-256 `c2cac3c25b3937cf9a9ffd042ff6a952dd3812477d035473028233b0db77de2c`。正式目錄 `/opt/qgroup-frontend/releases/04e3ddabc0a2f1e66b22fd76c3ebc452b3bf8b7e-c2cac3c25b3937cf`；上一包 `releases/dbfb8100ac4782fe9d5d3d5ec52831f130cd103f-095a55843afcbf50` 保留。

發布包 `/opt/qgroup-releases/anime-20261129-04e3dda` 保存來源、映像、前端包、原映像／私有設定、逐檔摘要、驗證及離線遷移／回退證據。runtime manifest 為 `/opt/qgroup/release-manifest.json`；公開文件不包含金鑰、環境檔原文或正式個人資料。

## 功能與資料契約

[番劇模組](../anime-module.md)提供先搜尋公開資料、確認匯入作品及同一 Bangumi ID 的日文 OP／ED、查無結果／來源不可用時手動新增、觀看／進度／喜好及會唱標記。列表預設年份由新到舊；新增番劇與我的觀看沿用音樂頁按鈕，番劇同好放在同好頁。管理員可維護所有番劇，建立者只維護自己新增的詞條，後端再次核對角色與版本。個人標記需自行保存，共享預設關閉，登入会员的匹配只使用已分享紀錄。

[全站即時提示](../operation-feedback.md)統一使用 Yahha Toast；成功自動關閉，錯誤與需核對結果保留至手動關閉，草稿／pending／原 UUID 與恢復入口仍保留。

rebuild schema **16 → 17**，legacy schema_migrations 仍為 **20**。新增七個 `anime_*` 表、索引及帳號刪除清理觸發器。離線遷移逐表核對既有業務、登入／群設定、outbox 及 erasure ledger 未變。原固定 checkpoint 與刪除權威沿用，沒有放寬 recovery activation。正式庫初始沒有番劇示範詞條或人為觀看／會唱標記。

## 私人資料出口

server2 直接連線 Bangumi 的 DNS／HTTPS 不可用；依使用者授權在 server4 安裝私人 metadata relay。server4 unit 來源 `26c41e35efb444b9af31d04663c627a7bdf9500c`，程式來源與 API 候選一致。程式 SHA-256 `c3bf20b12d5c2f14f85f22841bdf53ca81e57347b594c34e526d3c1ad46ba776`，服務 unit SHA-256 `17a7420796d0f1de05c769344e2b0cc833bce41a4f2289b4b595595e1bc91d17`，access unit SHA-256 `fe8cc4a9c6e541c5d8b406d6681f3ea7b8b91ed355ff4c7a565af16ffc2650bc`。

服務 `qgroup-anime-metadata.service` 僅監聽既有加密私人網路，要求私有金鑰，固定 Bangumi／AnimeThemes／Jikan 路徑與方法、拒絕重新導向、帳號 Cookie／Authorization 及任意目的地，限制四個來源請求、8 秒逾時、2 MB 回應／8 KB 請求。DynamicUser、128 MiB／無額外 swap、半個 CPU、32 tasks。`qgroup-anime-metadata-access.service` 只放行指定私人介面與網站主機到單一連接埠；32 MiB／無額外 swap、8 tasks、只保留 CAP_NET_ADMIN，停止時移除同一規則。两個 unit 均 active。此出口只用於公開番劇 metadata，QQ／bot／登入及其他網站請求保持原有 transport。

web 私有環境檔新增 `REBUILD_ANIME_RELAY_ORIGIN`／`REBUILD_ANIME_RELAY_KEY`；bot 環境檔不變。正式主機和新版 web 容器均已成功讀取 Bangumi 328609，沒有為驗證寫入正式番劇或發送 QQ 消息。來源暫時失敗仍有查詢錯誤、手動新增及 OP／ED 重試入口；海報由瀏覽器讀取公開圖片。

## 驗證結果與範圍

- 受影響 backend／database／bot 43 個測試檔共 387 項：首輪 386 通過、縮寫投遞 oracle 一項超過 5 秒。該檔原 12 項以 15 秒逾時重跑全通過，產品程式及斷言未改。新出口的 31 項 TypeScript 與 3 項 Python 測試通過；strict typecheck、完整建置及 HTTP 契約檢查通過。
- 番劇十二項及新增管理員／建立者瀏覽器情境通過。既有 PWA strong-role 選擇器、導覽「管理分工」預期與音樂 return URL 查詢保留預期仍有三項歷史失敗；沒有宣稱全部瀏覽器套件全綠。
- 使用 **2026-11-29T12:11:00.768831Z** 唯讀擷取的一致性正式副本：21 場活動、117 筆報名、63 個帳號、804 筆成分選擇。核對 erasure ledger，清除正式登入／授權及待送工作、停用群通知和外部投遞；副本與圖片保留於忽略版控的私人目錄。
- 實際候選映像在此副本完成公開來源匯入、同一 UUID 重試、同一作品日文 OP／ED、管理員／建立者／其他會員權限、觀看／會唱、opt-in 匹配，既有業務逐表摘要和五種隔離 outbox 狀態不變。獨立瀏覽器核對 430×932／桌面、年份排序、雙按鈕、維護可見性、保存進度 Toast、海報實際載入及無橫向溢出／pageerror。
- 候選映像的實際 bot transport／outbox／public／abbreviations／dispatch／native runtime 通過，包括 ACK／Resume、owner 排他／SIGTERM、身份及深連結、未確認／模擬／恢復阻擋。B01–B15 既有業務依全部 bot 與相關通知回歸核對，schema 啟動以實際映像驗證；全程沒有真實 QQ 測試投遞。amd64 本機模擬 harness 延长就緒等待至 30 秒，runtime 及斷言未變。
- 指定新舊實際映像在同一隔離副本完成 **16 → 17 → 16 → 17**，180 項公開 bot 查詢結果一致，新番劇／個人紀錄／新備份及固定 checkpoint bytes 保留。回退沒有以舊庫覆蓋新寫入。
- 外網確認 API／前端版本、schema 17、七個公開深連結、匿名資料隱私及 101 個 HTTP 前端檔案摘要。壓縮伴隨檔只由 Content-Encoding 協商提供，不作直接 `.br`／`.gz` 公開網址驗收。公開手機／桌面瀏覽器載入和登入守衛通過，沒有正式寫入。

## 正式切換與備份

取得 `/run/lock/qgroup-deploy.lock` 後重新核對原服務／前端、來源及產物摘要，保存原映像、runtime／web 環境檔、manifest 與前端指標。完整備份 marker `/var/backups/qgroup-unified/kanban-20261129-132813-236642.complete.json`，摘要 `da96a24336332d078bdef03d3d5b551d298b8c68709fda1bbcc820786c3675aa`；核對 SQLite、圖片包、retained authority／checkpoint 摘要及 integrity／FK。

Compose 比較只允許 web／bot 兩個映像與 web 私人 metadata 兩欄改動，其他設定相同，執行資源與唯讀 rootfs 驗證通過。先停 bot、再停 web，候選映像以 UID 994／GID 992 在無網路、256 MiB／無額外 swap、1 CPU／64 PID 的容器完成離線遷移。先切換前端並啟動 web，核對名冊／結算／財務／群設定、ledger／checkpoint 和已送／不確定工作，再啟動 bot。

切換後 web／bot 都 healthy、restartCount=0，bot gateway_connected／policy_resolved 為 true、runtime_state 為 running。`2026-11-29T13:31:54.295383+00:00` 再次核對新鮮 heartbeat、已送／模擬／未確認工作及固定 checkpoint／ledger 未變。切換後 marker `/var/backups/qgroup-unified/kanban-20261129-132834-551290.complete.json` 完整備份與摘要通過，backup timer active。

## 已驗證回退

固定目標為本次發布前 `59a3b95027682bea15354ae18dd93dcedefcd6b9` web／bot 映像與 `dbfb8100ac4782fe9d5d3d5ec52831f130cd103f` 前端包。舊服務不可直接使用 schema 17；使用發布包內已保存且核對摘要的 `schema-transition.mjs`：先停 bot／web，核對番劇 DDL、索引／觸發器、integrity／FK、ledger／checkpoint，保留全部資料並僅把 schema marker 改回 16。逐檔驗證 v17 paired backups，再移至 `paired-backups-v17-preserved`，不改寫原備份內容。恢復原私有環境檔與固定前端指標／映像，依序啟動 web、bot，核對版本組合、健康和投遞狀態。

再次升級須核對番劇結構与本版完全一致，再恢復 marker 17 並移回 v17 備份。結構、權威／ledger 或版本組合不符時停止並離線審核。**不得直接用發布前資料庫覆蓋已有新寫入的正式庫**。原私人 relay 可保留但舊版不使用；若移除，先停止 relay／access unit，移除的只是本服務規則。

## 功能限制

自動曲目限於可確認同一 Bangumi 作品的 OP／ED，來源覆蓋率不保證完整；插入曲暫時手動補充。番劇匹配獨立呈現，尚未合併成分總分，也不自動寫入活動歌單。公開來源與 server4 私人出口均有可用性依賴。
