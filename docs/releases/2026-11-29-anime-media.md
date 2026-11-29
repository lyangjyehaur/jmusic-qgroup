# 番劇原圖、imgproxy 與廣泛關聯音樂發布

本文件及 README／模組狀態更新的提交範圍為 `none`，只記錄已完成發布。正式切換於 `2026-11-29T15:39:15.085570+00:00`（Asia/Taipei 2026-11-29 23:39）完成，實際發布範圍 **`both`**：web frontend／api 與 bot，共用 schema 17 → 18。bot 有精確 schema 門檻，因此一併切換已驗證的版本組合；沒有向 QQ 發送測試消息。

## 固定來源與實際版本

完整來源 `790bca235a1fe05b6e5431f47ae677814855a45b` 已先整合並推送 origin（git.dan.tw）及 GitHub main，兩邊核對同一 SHA；乾淨工作目錄通過 `python3 deploy/check_release_source.py --commit 790bca235a1fe05b6e5431f47ae677814855a45b`。僅封存該提交，在新的私人目錄建置 linux/amd64 映像與獨立前端包；未從工作目錄或未合併功能分支發布。Dockerfile 只移除外部 syntax directive，保留原始／實際建置檔摘要；映像只建置一次，server2 載入後核對 image ID、architecture、完整 Config 與 RootFS 相同。

web 與 bot 發布前均為來源 `04e3ddabc0a2f1e66b22fd76c3ebc452b3bf8b7e`、映像 `sha256:ced22526567891c0070fe861860ed4add66e003040fb922e80e494d5d0999bf3`。發布後兩者均為來源 `790bca235a1fe05b6e5431f47ae677814855a45b`、實際映像 **`sha256:61c6f2bf5e0a8a34cea1b09f6e0e2ed133a9ec13a7f276efe285d0024f6eefac`**。web 容器 `8e3a9602ebf2c9c56cac6572f799390086c94a032869aa1e0c6217d5a2211986`，bot 容器 `4d60ac4c33b02b2387f0f5c11bd8ec058e90d89ce8a13cd9939262b936b324aa`，兩者 healthy、restartCount=0。

前端來源／相容 API 均為 `790bca235a1fe05b6e5431f47ae677814855a45b`；PWA build ID `6da976c1682b76fb632cc29d0a5c3287b41ae8fea91ab7c6ae15c21d567b2bfd`，manifest SHA-256 `3f70ab0fc03bf3a4a98820c0692e68bb3a62bb94f9737449fdfba6948944f5be`。前端目錄 `/opt/qgroup-frontend/releases/790bca235a1fe05b6e5431f47ae677814855a45b-3f70ab0fc03bf3a4`；上一包 `releases/04e3ddabc0a2f1e66b22fd76c3ebc452b3bf8b7e-c2cac3c25b3937cf` 保留。

發布包 `/opt/qgroup-releases/anime-media-20261129-790bca2` 保存固定映像、前端包、原映像／私有設定、產物摘要、資料遷移／回退腳本及驗證證據；runtime manifest 為 `/opt/qgroup/release-manifest.json`。公開文件不含密鑰、環境檔原文或個人資料。

## 原圖與資料出口

[原圖保存及關聯音樂](../anime-music-posters.md)現已正式啟用。瀏覽器只取本站 `/api/v2/anime/poster`；已在番劇庫中的原圖於需要顯示時存到 server2 `data/anime-posters`，按 SHA-256 去重，由同機 loopback imgproxy 產生 WebP。搜尋結果的圖片使用暫存，不寫永久引用。原圖容量上限 500 MiB、磁碟保留 256 MiB；沒有 R2 寫入，也沒有一次下載全庫。既有原圖可在來源中斷及網站重啟後讀取。

沿用[已部署的 imgproxy](2026-11-29-server2-anime-imgproxy.md)：4.0.5、固定 digest `sha256:0ee51c8f1fe8eb81089f795228d92d0f330bb505084bb2a81d3315965f2cb836`、UID 994／GID 992、唯讀掛載原圖、128 MiB／無額外 swap、0.5 CPU／64 PID。只在 web 注入既有本機簽名設定，未重建或重啟這個基礎服務。原圖 0640、目錄 0750，實際讀取及簽名縮圖成功。

server4 [持久快取反代](2026-11-29-anime-cached-proxy.md)維持來源 `f9beea45fffa6b4e03aaddc213643f3fac84c857`，原私人位址、金鑰、服務與快取不變；只在原圖尚未保存時提供來源下載。部署前正式作品、關聯、原圖均返回 200，作品／關聯命中快取約 42～164 ms，原圖首次 175 ms。這不保證所有全新查詢必然成功，冷查仍受上游可用性與節奏限制。

## 曲目與 schema

同一 Bangumi ID 自動取得直接關聯的音樂發行並分頁讀取曲目，支援 OP、ED、插入曲、角色曲、印象曲、原聲帶與其他關聯，保留日文原名及來源。既有詞條可用「更新關聯音樂」補取新用途；本次沒有批次改寫線上歌曲或個人標記。來源不足時保留已取得資料並提示部分未完成，不能確認的用途不推定為 OP／ED。支援歌名／歌手／專輯篩選、用途選擇與每次四十個關聯的分頁。

schema 17 → 18 擴充 `anime_themes` 用途 CHECK，新增 `anime_poster_assets`、`anime_poster_sources`；legacy schema_migrations 維持 20。歌曲身份、觀看／會唱／分享、bot／outbox 契約不變。停服後以無網路、256 MiB／無額外 swap、1 CPU／64 PID、UID 994／GID 992 的候選映像遷移，逐表驗證原始資料與 ledger 不變。網站啟動後再次核對番劇／曲目／個人資料、名冊／財務／群設定、已送／不確定工作及固定 checkpoint，最後才啟動 bot。

## 驗證及備份

- 使用 `2026-11-29T15:16:25.834968+00:00` 唯讀擷取的一致性正式副本：21 場活動、117 筆報名、65 個帳號、74 部番劇、145 個曲目關聯。清除正式登入／授權與待送工作，停用通知及外部投遞，核對刪除紀錄；私人副本與圖片不入 Git。
- 候選實際映像的 schema 18／權威鎖／唯讀 checkpoint、語言／錯誤頁、靜態檔與 PWA 清單、graceful stop 通過。實際 bot bundle 的 transport／outbox／public／縮寫／dispatch／native CLI ownership／SIGTERM／ACK／Resume／未確認／模擬／恢復阻擋通過；以本機平台驗證，沒有真實 QQ 測試投遞。既有 B01–B15 及活動／通知的回歸與限制見模組驗證紀錄，未變更其業務行為。
- 實際公開資料截取在副本更新《孤獨搖滾！》得到 118 個關聯，包含 21 個角色曲關聯及 53 個原聲帶關聯；一筆發行原始擷取逾時，結果標示部分未完成。既有觀看／會唱／分享、活動及音樂成分逐表不變，同一 UUID 回執不重複寫入。
- 430×932／1440×1000 的實際映像頁面驗證 74 部番劇、年份排序、雙按鈕、四十個關聯分頁、角色曲篩選、共用 Select、同源 WebP、無 pageerror／橫向溢出／直接圖床請求。海報為 49,588 bytes。關閉隔離來源後重啟候選網站，仍能取得相同本機 WebP。
- 真正新舊映像在同一副本完成 17 → 18 → 17 → 18，保留 108 個新用途關聯、原圖、個人資料及舊版期間寫入的觀看進度；180 項公開 bot 查詢結果一致，五種隔離 outbox 狀態、ledger／固定 checkpoint 保留，沒有用舊庫覆蓋新資料。
- 發布前後完成正式系統備份，保留原 wrapper 的 erasure authority／checkpoint 邏輯，只將 `backup` 載入改為此核准來源的 `backup.py`。其摘要為 `f731de866d6c620cf30c5610d296d45c102094c0e8c56911b530fadaa5027f52`。系統備份與應用 paired backups 均納入原圖；本機及正式圖片包核對資料庫引用、大小、SHA-256。
- 正式首張原圖／縮圖已實際驗證，原圖數 1、WebP 49588 bytes。發布後完整 marker `/var/backups/qgroup-unified/kanban-20261129-153915-390063.complete.json` 通過資料庫／原圖摘要，backup timer active；bot gateway／policy／heartbeat 正常，已送／未確認紀錄及 ledger／checkpoint 未變。後續瀏覽會逐步保存其他原圖。

受影響功能的 strict TypeScript、完整建置、HTTP 契約、database／offline restore／bot 與海報儲存回歸已通過，詳細項目與已知非本次瀏覽器套件限制見[模組紀錄](../anime-music-posters.md)，不宣稱全站所有歷史瀏覽器測試全綠。

外網最後核對 API／前端來源與 build ID、schema 18、七個深連結、匿名人數隱私及 101 個靜態檔摘要；430×932／1440×1000 公開頁面海報成功顯示，無 pageerror、直接圖床請求或橫向溢出。瀏覽後再次備份，已有 32 張原圖、共 1,720,095 bytes，全部原圖與檔案權限核對通過，完整 marker `/var/backups/qgroup-unified/kanban-20261129-154235-916657.complete.json`。imgproxy 沿用原容器，網站與 bot 於 23:42 再次驗證 healthy／restartCount=0、gateway／policy／heartbeat 正常。

部署及回退腳本為按摘要保存的私人操作產物；應用、前端及新版 `backup.py` 均來自上述核准來源。原始碼推送與本次正式切換分別記錄，文件提交不再觸發部署。

## 固定回退與限制

目標為發布前固定 04e3dda web／bot 映像與 c2cac3c25b3937cf 前端包。舊程式不能直接讀取 marker 18，且不認識四個新增曲目用途；不能只改 marker 或覆蓋成舊資料庫。使用發布包內 `schema-transition.mjs`（SHA-256 `afae1327e1b7fe9e6eaedc0cdf24e4009bb94d3285c08fb6306f6ab29073b537`），取得部署鎖、先備份、停 bot／web，再核對精確 v18 DDL、integrity／FK 及 ledger。

腳本保留 v18 表結構與海報引用，將舊版不支援的用途完整保存在同庫 `release_recovery_themes`，只向舊程式提供 OP／ED／插入曲，切回 marker 17。這些新用途在退版期間暫時隱藏，歌曲／技能及原圖不刪除；保留番劇外鍵與刪除語意。先逐檔核對並移開 v18 paired backups，再恢復固定舊映像、原 web 設定及前端指標；備份 wrapper 繼續使用新版以保全原圖。

再升級必須使用同一腳本：核對保留的 v18 結構、正常升回 marker 18，合回新用途並保留舊版期間寫入。退版期間舊應用產生的 v17 paired backups 不會附帶新原圖，因此保存到 `paired-backups-v17-compat-preserved` 供離線審核，不放回普通恢復清單；該期間應使用已包含原圖的完整系統備份。原 v18 paired backups 經摘要核對後移回。不能跳過腳本直接啟動新程式，否則保存區的新用途尚未合回。

回退及重升級都須重新核對服務版本組合、待送／重試／未確認工作、刪除權威、checkpoint 與圖片備份；結構或摘要不符時停止並離線審核，不刪除資料以通過檢查。這是已演練的人工流程，尚無自動化相容性保障。
