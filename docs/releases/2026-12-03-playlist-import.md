# 個人與活動歌單解析匯入發布

本文修改範圍為 `none`，記錄已完成的 `web`（frontend／api）發布。server2 於 2026-12-03 08:47:16（Asia/Taipei）完成切換與四平台解析，2026-12-03 08:50:43 完成正式唯讀核對。官方 bot、server4 轉送、server5 parser、QQ runtime 與群名提醒未更新或重啟。

## 行為

個人「我的歌單」與活動「歌單」提供「匯入歌單」：貼上網易雲、QQ 音樂、Spotify 或 Apple Music 的公開 HTTPS 歌單連結，解析、預覽、勾選後確認保存。解析本身不寫入歌單。個人可選會唱／會部分；活動管理者加入正式歌曲，已報名者投稿候選歌曲，由管理者採納。

沿用身份、邀請活動、同行認領、歌單啟用／鎖定與活動狀態限制。既有歌曲與來源重複項目略過，不覆蓋程度、回覆或候選狀態；整批交易、版本檢查及原 UUID 回執保留。草稿、未確認結果與並發衝突可恢復，詳見[匯入指南](../playlist-import.md)。

server2 僅轉送公開歌單網址與數量上限到 server5，不轉送本站身份、名冊、程度或 cookies；私人服務金鑰不進入瀏覽器。個人最多 500 首、活動最多 200 首，預覽最多 500 首，缺漏與上限明確提示。這次保存歌名、歌手與有效時長，不新增平台封面或來源連結欄位。

## 來源與產物

功能提交 `1ebc4a50e881e61777e52c4600b8f4720870ce69` 已先整合並雙推 main。正式來源為 `39c5265e9eed83024afec80e2dcf42a8ef6312bd`，tree `1837750e1346d693b85c3eb13c4f52af7d530fb7`，兩個遠端 main SHA 已核對一致。來源檢查通過後，只封存此完整 SHA，在乾淨目錄建置一次 linux/amd64 映像及獨立前端，不從工作目錄直接發布。

| 服務 | 發布前 | 發布後 |
| --- | --- | --- |
| web API | `05c57a6505f30e4727ac37efe47aaa4c2ae2c077`／`sha256:0dc8572b05f779aa44bcada26c626bc66bd3c72fe6dda5fae7d7014137bea80b` | `39c5265e9eed83024afec80e2dcf42a8ef6312bd`／`sha256:2a476b5d9cd60516a140cf0f95f3798106ec07106a5377696c319dde6af5189f` |
| 官方 TypeScript bot | `05c57a6505f30e4727ac37efe47aaa4c2ae2c077`／`sha256:0dc8572b05f779aa44bcada26c626bc66bd3c72fe6dda5fae7d7014137bea80b` | 同原來源與映像，容器未變 |
| 獨立前端 | `05c57a6505f30e4727ac37efe47aaa4c2ae2c077-6f5ae65258f51df3` | `39c5265e9eed83024afec80e2dcf42a8ef6312bd-f9c8b13c40fe59af`，相容 API `39c5265e9eed83024afec80e2dcf42a8ef6312bd` |
| server5 parser | `cc21877c2e26526221ad1d60ba9b619d0ebcc8a2`／`sha256:cfe36ef53a95814e16a81b46f320e3b530aa61407c301cba0d7ff6c629e44b56` | 同原來源與映像，容器未變 |
| server4 Spotify relay | `9e85b365b1753a18d9da76ba5c70c07faf639533` | 原來源、PID 與啟動時間保留 |

前端 PWA build ID `5d5d53b231a7116f74bdf056c3d6c799026a38bd136b60facaadb884a7d5ac30`；manifest SHA-256 `f9c8b13c40fe59af3f197897e42ddf53933487d90d0e47796860b6ebea6f2f3d`。archive 摘要：

| 產物 | SHA-256 |
| --- | --- |
| 映像傳輸包 | `a24feb9eafea97b9e9bbbf8418014ccb1e148f43d67520551080120cb07169b6` |
| 前端包 | `eed58b207d605e4985e2e7f992113ce032f6a66017e72bfe2cfd2dbcd70f3568` |
| 核准來源 context | `03f633ec6227e234d5bdec89dfe6ab5cd6dba2ab46cfbe2972f69ba7dacdba26` |

原 build index `sha256:d5d4f7101c5f1f9d774c28f212adf2eaefcccee6022f796f14db2921352ffaf2` 正規化為單一 amd64 manifest，保留同一次 build 的 Config `sha256:8415812eff76e6bd6bf2897cae9b8fdcbd8ad5568fbc4bd14e601f51dce9c208` 與全部 12 層 RootFS，沒有重新建置程式。本機與 server2 載入後的實際 image ID、RootFS、來源、架構及非 root 使用者核對一致。第一次 staging 因主機 Python 不支援 tar extraction filter 停止，未改動正式服務；私人工具逐項驗證路徑、拒絕連結及裝置後再解包，所有來源與摘要檢查保留，重跑通過。

## 驗證與相容性

- 個人／活動／批次 API 3 檔 33 項通過；HTTP、共用客戶端、錯誤簡繁與保留檢查點 7 檔 92 項通過，與前項有重疊。原歌單與匯入瀏覽器驗證共 18 個不同場景通過，含並發 revision、查重、權限、重載與原操作恢復。
- TypeScript bot 14 檔 144 項通過；strict TypeScript、完整建置、241 個 HTTP 操作契約／身份邊界與編譯產物 smoke 通過。現有指令／別名、名冊、活動／投票／結算、網站深連結、回呼、群政策、身份限制、縮寫、限流／勿擾、gateway、ACK／Resume、outbox 與投遞語意沿用既有 B01–B15 驗收。
- 2026-12-02 22:10:47（Asia/Taipei）取得正式唯讀一致性副本：28 場活動、156 筆報名、68 個帳號。清除正式登入憑證與待送工作，停用通知及外部投遞，只在私人隔離副本驗證。四平台實際解析均完整：網易雲 200／200、QQ 8／8、Spotify 50／50、Apple Music 50／50。
- 副本匯入個人 2 首（會部分）、活動正式 2 首與候選投稿 1 首；其他 101 張表、700 次 bot 公開查詢、原副本摘要及空 outbox 不變。360／390／768／1280px 無橫向溢出；手機視窗已檢視，頁面執行錯誤 0。
- 實際線上舊 bot 映像 `sha256:0dc8572b05f779aa44bcada26c626bc66bd3c72fe6dda5fae7d7014137bea80b` 分別讀取匯入前後副本，700 次查詢摘要完全一致、schema 19、完整性正常。該原映像的 HTTP／WebSocket、ACK／Resume、縮寫、政策、outbox、模擬／不確定狀態、所有權與 SIGTERM smoke 亦通過；macOS amd64 模擬下 native child 的 5 秒時限兩次不足，僅私人測試工具改為 30 秒後通過，正式程式與業務斷言未變。
- 實際候選映像使用無網路、唯讀 rootfs、512 MiB／無額外 swap、1 CPU、128 PID 的隔離空儲存驗證原生 runtime、schema、來源、簡繁／安全標頭、靜態檔／PWA、刪除權威鎖、唯讀 checkpoint 與正常停止。私人 fixture 補入合成 imgproxy 設定；另以容器 HTTP 驗證個人／活動整批匯入、查重、原 UUID 重播、未設定 parser 的 503 及空 outbox。這些檢查不構成自動發布授權，正式切換仍另核對實際版本組合及保全證據。

本次沒有 schema migration，前後均為 19；不改 outbox 格式、bot 設定、群政策、網站深連結或既有歌單資料語意。匯入只新增歌曲與回執，不產生通知。本次保留原 bot 的混合版本組合已驗證，不為版本一致重啟 bot。

## 正式切換與唯讀核對

發布鎖內核對原容器、來源與前端指標，完成成套備份後只停止 web，更新私人 web parser 配置及固定映像引用，切換核准前端，再只重建 web。web 啟動時間 UTC `2026-12-03T00:47:00.043132435Z`；bot 原啟動時間 UTC `2026-12-02T08:47:48.745793564Z`、容器 ID、映像與 restart count 完全保留。新 web 與 bot 均 healthy、restart count 0，bot gateway／ACK／poll 持續更新。

正式網站容器使用實際私人配置解析四平台公開歌單，數量均與上述樣本一致。正式 HTTPS API／前端回報核准完整 SHA、PWA build ID 正確，個人歌單、活動、指南與隱私入口正常，匿名解析為 401。schema 19、完整性 `ok`、外鍵錯誤 0，bot 設定摘要不變。切換時 outbox pending 14、sent 201、skipped 13；未修改或重播既有工作。server4／server5 的容器、PID、StartedAt、restart count 與來源指標前後一致，server2 imgproxy healthy、backup timer active。

正式驗收只讀版本、健康與公開 metadata；沒有在正式資料庫建立測試歌曲、活動或報名，也沒有向真實 QQ 發送測試通知。

| 成套備份 | 成功 marker | marker SHA-256 |
| --- | --- | --- |
| 切換前 | `/var/backups/qgroup-unified/kanban-20261203-004656-755925.complete.json` | `5599cad1a7072d3cb13b95a9b51b86e14ec7831e2823fe9a7bf4778a14cc03e5` |
| 切換後 | `/var/backups/qgroup-unified/kanban-20261203-004717-486158.complete.json` | `1d81d497d467ccd91b9f506650bc7513cb204d45e5ecfc8d9f3adb87f4793b53` |

兩份 SQLite、圖片、刪除權威與 checkpoint 摘要均核對；權威及 checkpoint 前後一致。正式 manifest `/opt/qgroup/release-manifest.json`；私人配置、產物、備份證據與回退指標保留於 `/opt/qgroup-releases/playlist-import-20261203-39c5265`。副本、身份、金鑰與私人驗收結果不提交。

## 回退

取得發布鎖、先做新成套備份，再只停止 web。恢復已保存的原 web 映像 `sha256:0dc8572b05f779aa44bcada26c626bc66bd3c72fe6dda5fae7d7014137bea80b`、原私人 web 環境／runtime、前端指標 `05c57a6505f30e4727ac37efe47aaa4c2ae2c077-6f5ae65258f51df3` 與 activation receipt，再只啟動 web。保留目前 bot `sha256:0dc8572b05f779aa44bcada26c626bc66bd3c72fe6dda5fae7d7014137bea80b`、正式 SQLite、刪除權威、checkpoint、既有歌單及待送狀態；不恢復成上線前舊資料庫、不改 schema marker，也不重啟 parser 或 Spotify relay。

原 web 與原 bot 均接受 schema 19，匯入資料沿用現有歌曲格式。回退後核對兩服務實際來源／映像、前端版本綁定、資料完整性、bot ACK／poll 與原設定。此次正式發布沒有觸發回退。
