# 歌單搜尋直選與封面發布

本文件與狀態更新範圍為 `none`，記錄已完成發布。正式切換時間 `2026-11-29T16:07:09.900338+00:00`（Asia/Taipei 2026-11-30 00:07）。實際發布範圍 **`web`（frontend／api）**，bot 沿用原容器，schema 維持 18，沒有資料遷移。

## 來源與實際版本

功能整合最新 main 後，origin（git.dan.tw）及 GitHub main 均核對為 `573107e44617bb458f43e6cff1b314efc07f1522`。乾淨工作目錄通過 `python3 deploy/check_release_source.py --commit 573107e44617bb458f43e6cff1b314efc07f1522`，只封存此提交，在乾淨私人目錄建置 linux/amd64 映像與獨立前端包。Dockerfile 只移除外部 syntax directive，保留原始／建置檔摘要。server2 載入後核對 image ID、Config、RootFS 及 architecture 一致。

| 服務 | 發布前來源／映像 | 發布後來源／映像 |
| --- | --- | --- |
| web | `790bca235a1fe05b6e5431f47ae677814855a45b`／`sha256:61c6f2bf5e0a8a34cea1b09f6e0e2ed133a9ec13a7f276efe285d0024f6eefac` | `573107e44617bb458f43e6cff1b314efc07f1522`／`sha256:1aedebbfc0e101f7ca95ddf771778e36cd1b31813a0314593748efdf93e3d4c0` |
| bot | `790bca235a1fe05b6e5431f47ae677814855a45b`／`sha256:61c6f2bf5e0a8a34cea1b09f6e0e2ed133a9ec13a7f276efe285d0024f6eefac` | 原來源及映像不變 |

bot 容器 `4d60ac4c33b02b2387f0f5c11bd8ec058e90d89ce8a13cd9939262b936b324aa` 與 startedAt `2026-11-29T15:39:08.363958471Z` 均未變。web 新容器 `27bfe5b9b5193a2943f689b3e07bff56c72606699750fd6ed0bede82e6c90bae`；兩者 healthy、restartCount=0。metadata relay、imgproxy、備份 wrapper、群設定與憑證均未改動。

前端來源及相容 API 均為 `573107e44617bb458f43e6cff1b314efc07f1522`；PWA build ID `335cdb3bf8dcae6a6ea0170ee73b66b532e10576422df030ee33a6990239e523`，manifest SHA-256 `90bbe0c7b5517d4c5cf5fa6a1e25e02642608ff9e4531d746c33589060a52d8e`。發布目錄 `/opt/qgroup-frontend/releases/573107e44617bb458f43e6cff1b314efc07f1522-90bbe0c7b5517d4c`，上一包 `releases/790bca235a1fe05b6e5431f47ae677814855a45b-3f70ab0fc03bf3a4` 保留。發布產物及私人操作證據位於 `/opt/qgroup-releases/playlist-direct-20261129-573107e`，runtime manifest `/opt/qgroup/release-manifest.json` 記錄兩個服務實際版本。

## 行為與驗證

- 搜尋結果直接加入／投稿，顯示封面、歌名、歌手與時長；保留自訂輸入、草稿、原 UUID 重試與投稿採納權限。placeholder 為「輸入歌名或歌手」。尚未新增按歌名／歌手／專輯的分類切換。
- 封面僅接受 Apple CDN HTTPS URL，固定 iTunes 日本商店查詢、快取及並發合併；故障時以音符取代。API 來源歌曲旁顯示 Apple 官方 Get it on iTunes 徽章與對應單曲連結，搜尋加入與商店連結為分離操作。沒有播放、歌詞、領唱、演唱順序或新 bot 通知。
- 完整前後端／bot 建置、strict TypeScript、233 個 HTTP 契約檢查通過。相關 API／契約／bot 合計 174 項通過；整合後更新過時的固定數量斷言並重驗三項契約測試。歌單與活動詳情 13 項、工作區六項瀏覽器流程通過。首次同埠測試的啟動競爭／逾時保留於私人日誌，隔離埠完整重驗通過，不算業務驗收成功。
- 正式一致性副本擷取於 `2026-11-29T15:52:04.493380+00:00`：21 場活動、117 筆報名、65 個帳號。清除正式登入／授權與待送工作，停用通知，保留刪除紀錄。實際候選映像通過 15 筆真實搜尋、封面補取、直接新增、原 UUID 重播、投稿／採納／本人回覆；101 個非歌單資料表在操作前後相同。
- 新版 web 加線上 bot 的實際原映像完成混合版本驗證。啟動例行維護後建立基準，180 次公開 bot 查詢在歌單操作及 web 回退／重升級後一致；五種隔離 outbox 狀態、新歌單寫入、ledger 與固定 checkpoint 保留。沒有恢復舊庫，也沒有真實 QQ 測試投遞。
- 實際候選映像通過 UID 994／GID 992、唯讀 rootfs、SQLite／sharp、權威鎖、唯讀 checkpoint、靜態檔與 PWA、語言／錯誤頁及 graceful stop 驗證。實際原 bot 映像 transport／outbox／public／縮寫／dispatch／native CLI ownership／SIGTERM／ACK／Resume／未確認／模擬／恢復阻擋驗證通過。模擬 amd64 的 bot 驗證在本機 1024 MiB／2 CPU 完成；先前較低資源的隔離測試被終止，未改正式資源限制。
- 實際映像 390／1440px 畫面及搜尋徽章連結驗證，無 pageerror／橫向溢出。外網核對前端／API 來源、build ID、schema 18、五個深連結、102 個未壓縮靜態檔摘要、快取及 CSP；番劇匿名隱私不變。正式 web 容器直連 iTunes 公共查詢與封面 URL 成功，bot gateway／policy／heartbeat 正常。

未宣稱全倉歷史測試全綠；B01–B15 未變業務語意以相關 bot 回歸、原映像煙霧驗證及公開查詢核對。沒有向真實 QQ 群發送驗收消息。

## 備份、切換與回退

部署鎖內核對原映像／前端指標及產物摘要，保存原 runtime 設定、manifest 與前端指標；只更改 `QGROUP_WEB_IMAGE`。正式備份成功後停 web、切換前端並啟動新版，bot 全程原容器。切換前後逐表核對名冊、帳務、群設定、番劇、原圖引用與歌單，schema／已完成投遞／ledger／checkpoint 保留。

發布前完整備份 marker `/var/backups/qgroup-unified/kanban-20261129-160659-500426.complete.json`，摘要 `01fa80fa78d5629fe3a25a2c83e06768977d149d80a799a7b05eab26b5127c44`；發布後 `/var/backups/qgroup-unified/kanban-20261129-160710-156231.complete.json`，摘要 `21d6c30ed27363145bc904bfbb27f447b16c2d8155596d1da9324f375b09610f`。兩份資料庫／圖片摘要、retained checkpoint／authority 與完整性核對通過，backup timer active。

回退固定 web 映像 `sha256:61c6f2bf5e0a8a34cea1b09f6e0e2ed133a9ec13a7f276efe285d0024f6eefac` 與前端 `releases/790bca235a1fe05b6e5431f47ae677814855a45b-3f70ab0fc03bf3a4`，bot 保持目前相同映像。schema 18 相容，無遷移或資料庫覆蓋；新歌單資料、回覆與封面 ID 在實際映像退版／重升級演練保留。取得部署鎖、先備份、停 web、恢復已保存的 runtime web 引用及前端指標後，只啟動 web，再核對兩服務、資料與健康。更早 schema 17 的成套恢復仍受上一版番劇發布的額外用途／原圖保全規則限制。
