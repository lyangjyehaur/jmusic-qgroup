# 個人歌單與活動判斷修正發布

本文件修改範圍為 `none`，記錄已完成的 `both` 發布（web API、獨立前端與正式 TypeScript bot）。server2 於 2026-12-02 16:47（Asia/Taipei）完成切換；16:52 完成正式唯讀核對。沒有修改群設定、正式憑證、QQ runtime 或其他主機的提醒服務。

## 行為

- 「我的 → 我的歌單」可搜尋歌曲或自訂輸入，維護會唱／會部分、歌手與版本，只對本人開放；支援刪除、查重、跨裝置衝突與原操作恢復。
- 發起者本人保存重要安排變更時，僅本人有效報名自動接受新版並追加同意紀錄；其他參加者與代報同行仍待確認。協辦或管理員協助修改時，發起者也須確認；已退出本人不會重新加入。既有待確認紀錄不批次改寫。
- 明確標記缺席者排除參與總覽、公開成員明細與本人紀錄；更正出席即恢復計數。成團、報名及結算規則保留。

## 來源與產物

功能提交 `8e1676b0d111eb4438f370f3d0f48498473b663a` 先整合 main，正式來源固定為 `05c57a6505f30e4727ac37efe47aaa4c2ae2c077`，tree `35c95b660560331aac89f4e3e6f3e17689d95f13`。git.dan.tw 與 GitHub 的功能分支及 main 完整 SHA 均核對一致。乾淨工作目錄通過 `deploy/check_release_source.py --commit <完整 SHA>` 後，只封存此提交，在新目錄建置一次 linux/amd64 映像。

| 服務 | 發布前來源與 image ID | 發布後來源與 image ID |
| --- | --- | --- |
| web API | `cd4b7d4367f6076f0ba0d8dd41776b5f4268b52f`／`sha256:36af183b7c9dbd34737522ea9000e3073180943de853edf24b251a0b7fe2f6e8` | `05c57a6505f30e4727ac37efe47aaa4c2ae2c077`／`sha256:0dc8572b05f779aa44bcada26c626bc66bd3c72fe6dda5fae7d7014137bea80b` |
| 官方 TypeScript bot | `86b705445e98059e579137a26220e1ebb58a287d`／`sha256:b5396714d56e4fb7ff7efc262e58ba90875a2bac19477fbf0bb6c56eff338514` | 同上新版來源與映像 |
| 獨立前端 | `8d6deb7281ff9c896fc96c7e83a311eb3ded5a38-30e0d0e0e9c3a59b` | `05c57a6505f30e4727ac37efe47aaa4c2ae2c077-6f5ae65258f51df3` |

前端 PWA build ID 為 `e51ce690ced8717f725d381887546e7b990604edd3729564a26ddafe17fed3e6`，manifest SHA-256 `6f5ae65258f51df34d35ff25cdc7d8459698de3f7d17754a5c85cd1097eea663`；184 個檔案保留原檔與 Brotli，封裝時省略 77 個可選 `.gz`，避免已知 gzip metadata 造成不可變資源碰撞。前端 archive SHA-256 `c8e2905358c1bd7b352013a8eabdcb232eb07d8f12b21e53395dcb6b2ae7f254`。

映像 transport tar SHA-256 `8fcbd1f7fbbbb3f2c5cdf82a08755101e8f24d001bd47d03ceb22200e1aed3e6`；來源 context archive SHA-256 `a30124d2c09332926aa341687c802a1a2eb3ed8e4d035699f2f3fe4772fac26c`。原建置 index digest 為 `ac3ee09e48b21e8ca3e8a7443698c771b54023bf5315fd543d5b2496b2dafc48`；封裝相同 amd64 Config 與 12 層 RootFS，排除額外 OCI attestation index 後重新載入，沒有重建程式。Config SHA-256 `bab6d5d109f83b82c8140f75d12b9378731c134119298ffd8787d846d837a046`；本機與 server2 載入後的實際 image ID、RootFS、架構、來源與非 root 使用者均核對一致。

第一次 staging 將 Config 摘要誤作 image ID，檢查拒絕後停止，正式服務完全未變。核對兩端實際載入 ID 並更正私人發布 metadata 後，完整 staging 檢查通過；未略過來源、Config、RootFS 或傳輸摘要檢查。

## 驗證與相容性

- 完整回歸 249 檔、4351 項：4348 通過，3 項失敗。兩項舊相容測試仍期待發起者待確認，補入新規則精確斷言並保留其他原版欄位比對；另一項恢復子程序逾時。兩檔單 worker 重跑全部 61 項通過，沒有未處理失敗，也未宣稱再次重跑整套。
- 活動安排、出席、草稿、發布、bot 與參與統計 62 項通過；瀏覽器 29 項通過（首次 26 項，修正三項既有同行預覽 fixture 後重跑 3 項）；保留 Python bot 315 項、strict TypeScript、統一版建置及編譯產物 smoke 通過。
- B01–B15 的既有回歸涵蓋指令／別名、選場／往期、名冊、活動與結算通知、報名／退出合併、模板與群設定、模擬／重送、限流／勿擾、租約／重試／不確定投遞、Markdown／回呼、縮寫、診斷、gateway／ACK／Resume及身份／個人款項限制。實際候選映像另完成 bot 本機 HTTP／WebSocket、ACK／Resume、政策、縮寫、outbox、模擬／不確定狀態、所有權及 SIGTERM smoke；沒有連接真實 QQ 測試投遞。
- 2026-12-02 15:37:54（Asia/Taipei，UTC `07:37:54.050304`）取得正式唯讀一致性副本：27 場活動、153 筆報名、68 個帳號，核對刪除紀錄及檔案摘要。清除正式授權與待送工作、停用通知後，只在私人隔離副本驗證。
- 副本中發起者保存後自動接受，另 10 位參加者仍待確認；出席 API 標記缺席後，總覽、本人與公開明細同步扣除，更正出席後恢復，成團不變。歌單帳號隔離、實際歌曲搜尋 15 筆、保存與程度修改正常；360／390／768／1280px 無橫向溢出，手機列表及編輯視窗已檢視。
- 實際映像 schema 18 → 19 遷移保全 107 張既有表；保存一首本機歌單後，保留新增表與刪除 trigger，只還原 schema marker 18，原 web 與原 bot 可讀取，歌單資料不變。再次升級 19 保留歌曲，SQLite／外鍵正常。原 bot、新 bot、回退原 bot 的 675 次公開查詢摘要完全相同。
- 候選網站映像以無網路、唯讀 rootfs、512 MiB／無額外 swap、1 CPU、128 PID 的空隔離 fixture 驗證原生啟動、版本、靜態檔／PWA、安全標頭、簡繁、隱私刪除歷史、權威鎖與唯讀 checkpoint、bot 健康與正常停止。fixture 補入本機 imgproxy 格式設定，未使用正式設定或外部影像服務。

schema 19 僅新增本人歌單表、索引與帳號刪除 trigger，schema 18 bot 維護任務仍有精確版本閘門，因此兩服務成套切換。outbox 格式、群政策與設定、既有深連結、所有權及投遞語意保留；固定原 checkpoint 的 schema 18 仍由新版歷史／備份工具接受。

## 正式切換與唯讀核對

發布鎖內核對來源、完整產物與原版本組合，完成成套備份，再先停 bot、確認無 `sending` 工作，之後停 web。以服務使用者執行離線遷移，107 張既有表（含完整 outbox、身份、刪除紀錄與歷史）前後摘要一致。兩服務停止時切換已驗證前端；新 web 於 UTC `08:47:41.740007541` 啟動，健康及版本確認後，新 bot 於 `08:47:48.745793564` 啟動，沒有兩個正式投遞者並行。

截至 16:52（Asia/Taipei）：

- 正式 HTTPS `/api/v2/version` 與 `/frontend-version.json` 均回報核准完整 SHA，PWA build ID 正確；兩容器 healthy、restart count 0，新 bot gateway、ACK、poll 持續更新。
- schema 19，完整性 `ok`、外鍵錯誤 0。bot 設定 revision 7 及完整設定摘要保持不變；啟動後觀察 outbox pending 12、sent 198、skipped 13，沒有 `sending`。沒有修改或重播既有工作。
- 公開參與統計為 15 場、94 人次、43 個成員；核對首屏成員的 71 筆明細都對應正式且非缺席報名。正式庫有 1 筆正式報名被標記缺席。本人歌單匿名讀取為 401；沒有在正式庫建立測試歌曲、活動或出席變更。
- 切換前備份 `/var/backups/qgroup-unified/kanban-20261202-084737-062371.complete.json`，marker SHA-256 `89c827e4baabde13684e72a7739c01ad4f00f950f1712b022262cba487ef1a17`；切換後為 `kanban-20261202-084830-117264.complete.json`，marker SHA-256 `e0649a673e94f8b21d20837645f01d0c89d92088cb9658ea2565e9f28dd07b72`。資料庫、圖片、刪除權威與固定 checkpoint 均成套保留；前後權威及 checkpoint 摘要一致，backup timer active。

正式 manifest 為 `/opt/qgroup/release-manifest.json`；私人來源、產物、配置保全及操作證據位於 `/opt/qgroup-releases/personal-songs-20261202-05c57a6`。資料副本、圖片、身份及私人結果不提交版控。

## 回退

取得發布鎖並先做新成套備份，停止 bot、再停止 web，保全最新資料庫及 sidecar、刪除權威、checkpoint 和待送狀態。使用已演練的原 web `sha256:36af183b7c9dbd34737522ea9000e3073180943de853edf24b251a0b7fe2f6e8` 與原 bot `sha256:b5396714d56e4fb7ff7efc262e58ba90875a2bac19477fbf0bb6c56eff338514`；依保全的私人腳本只將 schema marker 19 改回 18，保留歌單表、資料與帳號刪除 trigger。恢復原 runtime／前端指標及 activation receipt，先啟動 web 並確認，再啟動唯一 bot，核對新的 ACK／poll 與資料完整性。

不得覆蓋成上線前舊資料庫，不刪除新增歌單，也不單獨將舊 bot 接到 marker 19。舊版沒有歌單介面；再次升級 19 時必須核對保留結構並保全既有歌曲。本輪正式切換沒有觸發回退。
